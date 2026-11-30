import { Express } from "express";
import { prisma } from "./prisma";
import { handler } from "./portfolio";
import { gmailConnected, getMail, listMails } from "./gmail";
import { money } from "./wecity-parse";

// Apuestas without typing: deposits and withdrawals of the betting houses come in by themselves, once each
// ("sourceId", supabase/betting-auto.sql), from two places:
// - the bank (page Gastos): every movement to or from a betting house, also through PayPal ("PAYPAL *WINAMAX");
// - Winamax's e-mails (both Gmail accounts): deposits by any method (Google Pay, another card) and withdrawals.
// The same money seen in both (same house, type and amount, ±3 days) goes in once: the second one is recorded as
// paired with the first (betting_ignored."pairedWith"). Only from the day after the last movement the user typed for
// that house: older ones are already in it. Runs after each bank read (banking.ts) and when the Apuestas page opens.

/** Text in the bank movement → betting house (the user's own house with that name, or a new one). */
export const BETTING_HOUSES: Array<[RegExp, string]> = [
  [/WINAMAX/i, "Winamax"], [/BET ?365/i, "Bet365"], [/BETFAIR/i, "Betfair"], [/SPORTIUM/i, "Sportium"],
  [/WILLIAM ?HILL/i, "WilliamHill"], [/CODERE/i, "Codere"], [/\bBWIN\b/i, "Bwin"], [/POKERSTARS/i, "PokerStars"],
  [/RETABET/i, "Retabet"], [/LUCKIA/i, "Luckia"], [/KIROLBET/i, "Kirolbet"], [/MARCA ?APUESTAS/i, "Marca Apuestas"],
  [/DAZN ?BET/i, "DAZN Bet"], [/BETWAY/i, "Betway"], [/PAF\.ES|\bPAF\b/i, "Paf"],
];

export function bettingHouseOf(text: string): string | null {
  for (const [re, name] of BETTING_HOUSES) if (re.test(text)) return name;
  return null;
}

export type BettingMail = { type: "DEPOSIT" | "WITHDRAWAL"; day: string; amount: number; method: string | null };
/** Winamax e-mail: "Confirmación de depósito", "Depósito confirmado", "Retirada instantánea validada" or "Retirada en proceso…". */
export function parseWinamaxMail(subject: string, body: string): BettingMail | null {
  const type = /dep[oó]sito/i.test(subject) ? "DEPOSIT" : /retirada/i.test(subject) ? "WITHDRAWAL" : null;
  if (!type) return null;
  const amount = money(/Importe:\s*([^\n]*)/i.exec(body)?.[1] ?? "");
  const f = /Fecha:\s*(\d{4})-(\d{2})-(\d{2})|Fecha:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(body);
  if (!amount || !(amount > 0) || !f) return null;
  const day = f[1] ? `${f[1]}-${f[2]}-${f[3]}` : `${f[6]}-${f[5]}-${f[4]}`;
  return { type, day, amount, method: /M[eé]todo de dep[oó]sito:\s*([^\n]+)/i.exec(body)?.[1].trim() ?? null };
}

const WINAMAX_QUERY = 'from:winamax (subject:"Confirmación de depósito" OR subject:"Depósito confirmado" OR subject:"Retirada instantánea validada" OR subject:"Retirada en proceso") newer_than:500d';

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
type House = { id: string; name: string; lastTyped: string | null };
type Found = { sourceId: string; day: string; amount: number; type: "DEPOSIT" | "WITHDRAWAL"; house: string; note: string };

async function houses(): Promise<House[]> {
  return prisma.$queryRawUnsafe<House[]>(
    `select h.id, h.name, to_char(max(t.date) filter (where t."sourceId" is null), 'YYYY-MM-DD') as "lastTyped"
       from betting_houses h left join betting_transactions t on t."bettingHouseId" = h.id group by h.id, h.name`
  );
}

/** Adds what is not there yet; the same money already there from the other source is paired, not added. */
async function addAll(found: Found[]): Promise<number> {
  if (!found.length) return 0;
  const list = await houses();
  let added = 0;
  for (const r of found) {
    let house = list.find((h) => norm(h.name) === norm(r.house));
    if (!house) {
      const created = await prisma.bettingHouse.create({ data: { name: r.house } });
      house = { id: created.id, name: created.name, lastTyped: null };
      list.push(house);
    }
    // Typed by hand up to that day: those movements are already counted.
    if (house.lastTyped && r.day <= house.lastTyped) {
      // Remembered as seen, so the e-mail is not downloaded again on every sync.
      await prisma.$executeRawUnsafe(`insert into betting_ignored ("sourceId") values ($1) on conflict do nothing`, r.sourceId);
      continue;
    }
    const other = r.sourceId.startsWith("mail:") ? "bank:%" : "mail:%";
    const [twin] = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `select t.id from betting_transactions t
        where t."bettingHouseId" = $1 and t.type::text = $2 and abs(t.amount - $3) < 0.01
          and abs(t.date::date - $4::date) <= 3 and t."sourceId" like $5
          and not exists (select 1 from betting_ignored i where i."pairedWith" = t.id)
        order by abs(t.date::date - $4::date) limit 1`,
      house.id, r.type, r.amount, r.day, other
    );
    if (twin) {
      await prisma.$executeRawUnsafe(`insert into betting_ignored ("sourceId", "pairedWith") values ($1, $2) on conflict do nothing`, r.sourceId, twin.id);
      // The note says it was seen in both places.
      const both = r.sourceId.startsWith("mail:") ? " · también en el correo" : " · también en el banco";
      await prisma.$executeRawUnsafe(`update betting_transactions set note = left(coalesce(note, '') || $2, 200) where id = $1 and coalesce(note, '') not like '%también en el%'`, twin.id, both);
      continue;
    }
    await prisma.$executeRawUnsafe(
      `insert into betting_transactions (id, "bettingHouseId", type, amount, date, note, "sourceId", "createdAt", "updatedAt")
       values (gen_random_uuid()::text, $1, $2::"BettingTransactionType", $3, $4::date, $5, $6, now(), now())
       on conflict do nothing`,
      house.id, r.type, r.amount, r.day, r.note, r.sourceId
    );
    added++;
  }
  return added;
}

const seen = `not exists (select 1 from betting_transactions b where b."sourceId" = $SRC) and not exists (select 1 from betting_ignored i where i."sourceId" = $SRC)`;

/** Bank movements of betting houses not yet in Apuestas. */
export async function syncBettingFromBank(): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; day: string; amount: number; text: string }>>(
    `select t.id, to_char(t."bookingDate", 'YYYY-MM-DD') as day, t.amount::float as amount,
            coalesce(t.description, '') || ' ' || coalesce(t.counterparty, '') as text
       from bank_transactions t join bank_accounts a on a.id = t."accountId" and not a.hidden
      where ${seen.replace(/\$SRC/g, "'bank:' || t.id")}`
  );
  const found: Found[] = [];
  for (const r of rows) {
    const house = bettingHouseOf(r.text);
    if (!house || Math.abs(r.amount) < 0.01) continue;
    found.push({ sourceId: `bank:${r.id}`, day: r.day, amount: Math.abs(r.amount), type: r.amount < 0 ? "DEPOSIT" : "WITHDRAWAL", house,
                 note: `Del banco: ${r.text.replace(/\s+/g, " ").trim().slice(0, 60)}` });
  }
  return addAll(found);
}

/** Winamax's e-mails not yet in Apuestas (only where Gmail is connected: the owner's computer). */
export async function syncBettingFromMail(): Promise<number> {
  if (!gmailConnected()) return 0;
  const mails = await listMails(WINAMAX_QUERY, 500);
  const known = new Set((await prisma.$queryRawUnsafe<Array<{ s: string }>>(
    `select "sourceId" as s from betting_transactions where "sourceId" like 'mail:%' union select "sourceId" from betting_ignored where "sourceId" like 'mail:%'`
  )).map((r) => r.s));
  const found: Found[] = [];
  for (const m of mails) {
    const sourceId = `mail:${m.id}`;
    if (known.has(sourceId)) continue;
    const p = parseWinamaxMail(m.subject, String((await getMail(m.id)).body ?? ""));
    if (!p) {
      await prisma.$executeRawUnsafe(`insert into betting_ignored ("sourceId") values ($1) on conflict do nothing`, sourceId);
      continue;
    }
    found.push({ sourceId, day: p.day, amount: p.amount, type: p.type, house: "Winamax",
                 note: `Del correo: ${p.type === "DEPOSIT" ? "depósito" : "retirada"}${p.method ? ` (${p.method})` : ""}` });
  }
  return addAll(found);
}

export function registerBettingAutoRoutes(app: Express): void {
  app.post("/api/v2/betting/sync", handler(async (_req, res) => {
    const bank = await syncBettingFromBank();
    const mail = await syncBettingFromMail().catch((e) => { console.error("[apuestas] correo:", (e as Error).message); return 0; });
    res.json({ added: bank + mail, bank, mail });
  }));
}
