import { Express } from "express";
import { randomUUID } from "crypto";
import { prisma } from "./prisma";
import { getMail, gmailConnected, listMails } from "./gmail";
import { addOp, createMovement, fxOn, handler, HttpError, madridToday, num, parseDay, positive, recalcAsset, refreshSnapshots, TX_OPTIONS, ymd } from "./portfolio";
import { money } from "./wecity-parse";

// Neverless (crypto app, no public API): read from its e-mails (both Gmail accounts) and from the bank, and proposed to
// the user like WeCity (nothing is booked without "Apuntar"):
// - "Se ha añadido dinero": euros into the Neverless balance ("Saldo Neverless", a cash asset of the Neverless bank).
//   The bank transfer to Neverless of the same money (±5 days) is the same deposit, not another one.
// - "Tu transferencia se ha completado": crypto sent out (to Metamask…). Booked as a transfer from the Neverless asset of
//   that coin to the same coin in the wallets (bank of the on-chain wallets), so it is not counted twice once the
//   wallet sync sees it arrive; without such an asset, as a withdrawal.
// Buys inside Neverless are not e-mailed: they are still noted by hand (paid from the balance).

const PLATFORM = "neverless";
const BANK = "Neverless";
const WALLET = "Saldo Neverless";
const TO_NEVERLESS = /NEVERLESS/i;
const clean = (s: string) => s.replace(/[​-‏­͏⁠-⁤﻿]/g, "").replace(/[ \t]+/g, " ");

export type NeverlessMail =
  | { kind: "deposit"; amountEur: number }
  | { kind: "transfer"; symbol: string; quantity: number; to: string | null; network: string | null; day: string | null };

const MONTHS: Record<string, number> = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

export function parseNeverlessMail(subject: string, rawBody: string): NeverlessMail | null {
  const body = clean(rawBody);
  if (/a[ñn]adido dinero/i.test(subject)) {
    const m = /dep[oó]sito de\s*([^\n]*?€)/i.exec(body) ?? /([\d.,]+\s*€)\s*ha sido a[ñn]adido/i.exec(body);
    const amount = m ? money(m[1]) : null;
    return amount && amount > 0 ? { kind: "deposit", amountEur: amount } : null;
  }
  if (/transferencia se ha completado/i.test(subject)) {
    const sent = /(?:Sent|Enviado):\s*([A-Z0-9]{2,10})\s+([\d.,]+)/i.exec(body);
    if (!sent) return null;
    const qty = Number(sent[2].replace(/\./g, "").replace(",", "."));
    if (!(qty > 0)) return null;
    const on = /(?:On|Cuándo|El):\s*(\d{1,2})\s+([A-Za-zé]+)\s+(\d{4})/i.exec(body);
    const month = on ? MONTHS[on[2].toLowerCase()] : undefined;
    const day = on && month ? `${on[3]}-${String(month).padStart(2, "0")}-${on[1].padStart(2, "0")}` : null;
    return {
      kind: "transfer", symbol: sent[1].toUpperCase(), quantity: qty, day,
      to: /(?:To|A):\s*([^\n]+)/i.exec(body)?.[1].trim() ?? null, network: /(?:Network|Red):\s*([^\n]+)/i.exec(body)?.[1].trim() ?? null,
    };
  }
  return null;
}

async function bankOf(tx: any): Promise<string> {
  const bank = (await tx.bank.findUnique({ where: { name: BANK } })) ?? (await tx.bank.create({ data: { name: BANK } }));
  return bank.id;
}

async function wallet(tx: any): Promise<{ id: string }> {
  const id = await bankOf(tx);
  const found = await tx.asset.findFirst({ where: { bankId: id, assetType: { isLiquidity: true } }, orderBy: { createdAt: "asc" } });
  if (found) return found;
  const type = await tx.assetTypeEntity.findFirst({ where: { isLiquidity: true } });
  return tx.asset.create({ data: { bankId: id, name: WALLET, currency: "EUR", assetTypeId: type.id, marketPriceLocal: 1, marketPriceEur: 1 } });
}

async function mark(sourceId: string, kind: string, day: string, status: string, groupId: string | null, data: unknown = {}): Promise<void> {
  await prisma.$executeRawUnsafe(
    `insert into platform_items (platform, "sourceId", kind, day, data, status, "groupId") values ($1, $2, $3, $4::date, $5::jsonb, $6, $7)
     on conflict ("userId", "sourceId") do update set status = excluded.status, "groupId" = excluded."groupId", "updatedAt" = now()`,
    PLATFORM, sourceId, kind, day, JSON.stringify(data), status, groupId
  );
}

/** Reads Neverless's e-mails and keeps the deposits and transfers not seen yet. */
async function scan(): Promise<{ added: number }> {
  if (!gmailConnected()) throw new HttpError(400, "Conecta Gmail (Movimientos → Importar del correo).");
  const mails = await listMails('from:neverless (subject:"añadido dinero" OR subject:"transferencia se ha completado") newer_than:500d', 300);
  const known = new Set((await prisma.$queryRawUnsafe<any[]>(`select "sourceId" from platform_items where platform = $1`, PLATFORM)).map((r) => r.sourceId));
  let added = 0;
  for (const m of mails) {
    const sourceId = `mail:${m.id}`;
    if (known.has(sourceId)) continue;
    const p = parseNeverlessMail(m.subject, String((await getMail(m.id)).body ?? ""));
    if (!p) continue;
    const day = p.kind === "transfer" && p.day ? p.day : m.date.slice(0, 10);
    await prisma.$executeRawUnsafe(
      `insert into platform_items (platform, "sourceId", kind, day, data) values ($1, $2, $3, $4::date, $5::jsonb) on conflict do nothing`,
      PLATFORM, sourceId, p.kind, day, JSON.stringify(p)
    );
    added++;
  }
  return { added };
}

/** News count from the day after the last Neverless movement noted by hand (older ones are already in the app). */
async function sinceDay(): Promise<string> {
  const [last] = await prisma.$queryRawUnsafe<any[]>(
    `select max(o."occurredAt")::date as d from asset_operations o join assets a on a.id = o."assetId" join banks b on b.id = a."bankId"
      where b.name = $1 and not exists (select 1 from platform_items p where p."groupId" = o."groupId")`, BANK
  );
  return last?.d ? ymd(new Date(new Date(last.d).getTime() + 86_400_000)) : "2000-01-01";
}

/** The crypto asset a transfer goes to: same coin in the bank of the on-chain wallets. */
async function destinationFor(symbol: string): Promise<{ id: string; name: string } | null> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string }>>(
    `select a.id, a.name from assets a join asset_types t on t.id = a."assetTypeId"
      where t.code = 'CRYPTO' and a."bankId" in (select "bankId" from wallet_accounts)
        and (upper(a.name) = $1 or upper(a."marketSymbol") like $1 || '-%' or a.id in (select "assetId" from wallet_tokens where upper(symbol) = $1))
      order by a.quantity desc limit 1`, symbol.toUpperCase()
  ).catch(() => []);
  return rows[0] ?? null;
}

async function sourceFor(symbol: string): Promise<{ id: string; name: string; quantity: number } | null> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; quantity: unknown }>>(
    `select a.id, a.name, a.quantity from assets a join banks b on b.id = a."bankId" join asset_types t on t.id = a."assetTypeId"
      where b.name = $1 and t.code = 'CRYPTO' and (upper(a.name) = $2 or upper(a."marketSymbol") like $2 || '-%') order by a.quantity desc limit 1`, BANK, symbol.toUpperCase()
  );
  return rows[0] ? { ...rows[0], quantity: num(rows[0].quantity) } : null;
}

export function registerNeverlessRoutes(app: Express): void {
  app.post("/api/v2/neverless/scan", handler(async (_req, res) => {
    res.json(await scan());
  }));

  app.get("/api/v2/neverless", handler(async (_req, res) => {
    const since = await sinceDay();
    const items = await prisma.$queryRawUnsafe<any[]>(
      `select "sourceId", kind, to_char(day, 'YYYY-MM-DD') as day, data, status from platform_items where platform = $1 order by day desc`, PLATFORM
    );
    const done = new Map(items.map((i) => [i.sourceId, i]));
    const deposits: any[] = items.filter((i) => i.kind === "deposit" && i.day >= since)
      .map((i) => ({ sourceId: i.sourceId, day: i.day, amountEur: num(i.data.amountEur), source: "Correo de Neverless", status: i.status }));
    const bank = await prisma.$queryRawUnsafe<any[]>(
      `select t.id, to_char(t."bookingDate", 'YYYY-MM-DD') as day, -t.amount::float as amount, t.description, t.counterparty, l.aspsp
         from bank_transactions t join bank_accounts a on a.id = t."accountId" and not a.hidden join bank_links l on l.id = a."linkId"
        where t.amount < 0 and t."bookingDate" >= $1::date`, since
    ).catch(() => [] as any[]);
    for (const b of bank) {
      if (!TO_NEVERLESS.test(`${b.description ?? ""} ${b.counterparty ?? ""}`)) continue;
      const twin = deposits.find((d) => !d.bankId && Math.abs(d.amountEur - b.amount) < 0.01 && Math.abs(Date.parse(d.day) - Date.parse(b.day)) <= 5 * 86_400_000);
      if (twin) { twin.bankId = b.id; twin.source += ` · transferencia desde ${b.aspsp}`; continue; }
      const sourceId = `bank:${b.id}`;
      deposits.push({ sourceId, day: b.day, amountEur: Math.round(b.amount * 100) / 100, source: `Transferencia desde ${b.aspsp}`, status: done.get(sourceId)?.status ?? "new" });
    }
    const transfers = [];
    for (const i of items.filter((x) => x.kind === "transfer" && x.day >= since)) {
      const from = await sourceFor(i.data.symbol);
      const to = await destinationFor(i.data.symbol);
      transfers.push({ sourceId: i.sourceId, day: i.day, symbol: i.data.symbol, quantity: num(i.data.quantity), to: i.data.to, network: i.data.network,
                       fromAsset: from?.name ?? null, fromQuantity: from?.quantity ?? null, toAsset: to?.name ?? null, status: i.status });
    }
    const [w] = await prisma.$queryRawUnsafe<any[]>(
      `select a.quantity from assets a join banks b on b.id = a."bankId" join asset_types t on t.id = a."assetTypeId"
        where b.name = $1 and t."isLiquidity" order by a."createdAt" limit 1`, BANK
    );
    const [st] = await prisma.$queryRawUnsafe<any[]>(`select max("updatedAt") as at from platform_items where platform = $1`, PLATFORM);
    res.json({
      since, lastScanAt: st?.at ? new Date(st.at).toISOString() : null, balanceEur: Math.round(num(w?.quantity) * 100) / 100,
      deposits: deposits.sort((a, b) => (a.day < b.day ? 1 : -1)), transfers,
    });
  }));

  app.post("/api/v2/neverless/deposits", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    if (!/^(mail|bank):/.test(sourceId)) throw new HttpError(400, "Depósito no válido.");
    const day = parseDay(req.body?.day);
    const amount = positive(req.body?.amountEur, "El importe");
    const groupId = randomUUID();
    let id = "";
    await prisma.$transaction(async (tx: any) => {
      const w = await wallet(tx);
      id = w.id;
      await addOp(tx, { assetId: w.id, type: "BUY", kind: "deposit", day, quantity: amount, priceLocal: 1, fxToEur: 1, groupId, note: "Depósito en Neverless" });
      await recalcAsset(tx, w.id);
    }, TX_OPTIONS);
    await mark(sourceId, "deposit", day, "applied", groupId, { amountEur: amount });
    if (sourceId.startsWith("bank:")) await prisma.$executeRawUnsafe(`update bank_transactions set "invStatus" = 'done' where id = $1`, sourceId.slice(5)).catch(() => undefined);
    await refreshSnapshots([id], day);
    res.status(201).json({ ok: true });
  }));

  /** Crypto sent out: transfer to the same coin in the wallets (or a withdrawal when there is none). */
  app.post("/api/v2/neverless/transfers", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    const [item] = await prisma.$queryRawUnsafe<any[]>(`select data, to_char(day, 'YYYY-MM-DD') as day from platform_items where "sourceId" = $1 and platform = $2`, sourceId, PLATFORM);
    if (!item) throw new HttpError(404, "Transferencia no encontrada.");
    const day = parseDay(req.body?.day ?? item.day);
    const from = await sourceFor(item.data.symbol);
    if (!from) throw new HttpError(400, `No tienes ${item.data.symbol} en Neverless en la app.`);
    const quantity = Math.min(num(item.data.quantity), from.quantity);
    if (!(quantity > 0)) throw new HttpError(400, `En la app no queda ${item.data.symbol} en Neverless.`);
    const asset = await prisma.asset.findUnique({ where: { id: from.id } });
    const price = num(asset?.marketPriceLocal);
    if (!(price > 0)) throw new HttpError(400, `${from.name} no tiene precio.`);
    const to = await destinationFor(item.data.symbol);
    let result;
    if (to) {
      // Same coin on both sides: the destination gets exactly the units sent (the network fee is adjusted by the wallet sync).
      const fromFx = await fxOn(String(asset!.currency), day);
      const toAsset = await prisma.asset.findUnique({ where: { id: to.id } });
      const toFx = await fxOn(String(toAsset!.currency), day);
      const buyPrice = (quantity * price * fromFx) / (quantity * toFx);
      // If the wallet in the app already has those coins (adjusted to the chain before this e-mail was noted), the
      // destination keeps its quantity: the transfer moves the cost and an adjustment takes the extra units back out.
      const before = num(toAsset!.quantity);
      const [chain] = await prisma.$queryRawUnsafe<Array<{ q: unknown }>>(
        `select coalesce(sum(b.amount), 0) as q from wallet_balances b join wallet_tokens t on t.chain = b.chain and t.token = b.token where t."assetId" = $1`, to.id
      );
      const alreadyThere = num(chain?.q) - before < quantity * 0.5;
      result = await createMovement({ kind: "transfer", fromAssetId: from.id, toAssetId: to.id, quantity, sellPrice: price, buyPrice, fee: 0, date: day,
                                      note: `Envío de ${item.data.symbol} a ${item.data.to ?? "tu wallet"} (Neverless)` });
      if (alreadyThere && before > 0) {
        await createMovement({ kind: "adjust", assetId: to.id, quantity: before, date: day, note: "Ya estaba en la wallet (envío desde Neverless)" });
      }
    } else {
      result = await createMovement({ kind: "sell", assetId: from.id, quantity, price, fee: 0, date: day, note: `Envío de ${item.data.symbol} fuera de Neverless` });
    }
    await mark(sourceId, "transfer", day, "applied", result.groupId);
    await refreshSnapshots(result.assetIds, result.day);
    res.status(201).json({ ok: true });
  }));

  app.post("/api/v2/neverless/ignore", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    if (!/^(mail|bank):/.test(sourceId)) throw new HttpError(400, "Elemento no válido.");
    await mark(sourceId, String(req.body?.kind ?? "deposit"), String(req.body?.day ?? madridToday()).slice(0, 10), req.body?.undo ? "new" : "ignored", null);
    res.json({ ok: true });
  }));
}
