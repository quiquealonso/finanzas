import { Express } from "express";
import { prisma } from "./prisma";
import { handler } from "./portfolio";

// Apuestas without typing: every bank movement (page Gastos) to or from a betting house becomes a deposit or a
// withdrawal of that house in Apuestas, by itself and once ("sourceId", supabase/betting-auto.sql). Paid through
// PayPal too ("PAYPAL *WINAMAX"). Only from the day after the last movement the user typed for that house: older ones
// are already in it. Runs after each bank read (banking.ts) and when the Apuestas page opens.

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

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Adds the bank movements of betting houses not yet in Apuestas. Returns how many were added. */
export async function syncBettingFromBank(): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; day: string; amount: number; text: string }>>(
    `select t.id, to_char(t."bookingDate", 'YYYY-MM-DD') as day, t.amount::float as amount,
            coalesce(t.description, '') || ' ' || coalesce(t.counterparty, '') as text
       from bank_transactions t join bank_accounts a on a.id = t."accountId" and not a.hidden
      where not exists (select 1 from betting_transactions b where b."sourceId" = 'bank:' || t.id)
        and not exists (select 1 from betting_ignored i where i."sourceId" = 'bank:' || t.id)`
  );
  const found = rows.map((r) => ({ ...r, house: bettingHouseOf(r.text) })).filter((r) => r.house && Math.abs(r.amount) >= 0.01);
  if (!found.length) return 0;
  const houses = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; lastTyped: string | null }>>(
    `select h.id, h.name, to_char(max(t.date) filter (where t."sourceId" is null), 'YYYY-MM-DD') as "lastTyped"
       from betting_houses h left join betting_transactions t on t."bettingHouseId" = h.id group by h.id, h.name`
  );
  let added = 0;
  for (const r of found) {
    let house = houses.find((h) => norm(h.name) === norm(r.house!));
    if (!house) {
      const created = await prisma.bettingHouse.create({ data: { name: r.house! } });
      house = { id: created.id, name: created.name, lastTyped: null };
      houses.push(house);
    }
    // Typed by hand up to that day: those movements are already counted.
    if (house.lastTyped && r.day <= house.lastTyped) continue;
    await prisma.$executeRawUnsafe(
      `insert into betting_transactions (id, "bettingHouseId", type, amount, date, note, "sourceId", "createdAt", "updatedAt")
       values (gen_random_uuid()::text, $1, $2::"BettingTransactionType", $3, $4::date, $5, $6, now(), now())
       on conflict do nothing`,
      house.id, r.amount < 0 ? "DEPOSIT" : "WITHDRAWAL", Math.abs(r.amount), r.day,
      `Del banco: ${r.text.replace(/\s+/g, " ").trim().slice(0, 60)}`, `bank:${r.id}`
    );
    added++;
  }
  return added;
}

export function registerBettingAutoRoutes(app: Express): void {
  app.post("/api/v2/betting/sync", handler(async (_req, res) => {
    res.json({ added: await syncBettingFromBank() });
  }));
}
