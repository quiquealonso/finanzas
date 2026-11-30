import { Express } from "express";
import { randomUUID } from "crypto";
import { prisma } from "./prisma";
import { listMails, getMail } from "./gmail";
import {
  addOp, handler, HttpError, madridToday, nonNegative, num, parseDay, positive, recalcAsset, refreshSnapshots, TX_OPTIONS, ymd,
} from "./portfolio";
import { parseAmortization, parseOffer, parseTopup, sameProject, yourShare } from "./wecity-parse";

// WeCity (page Inmobiliario). WeCity does not e-mail when you invest, so:
// - Money into the wallet: "Ingreso Recibido" e-mails, and bank payments to WeCity / Lemon Way (its wallet provider)
//   from the Gastos page. Both are proposed as deposits into the wallet ("Saldo WeCity", a cash asset of the bank).
// - New tickets: created by the user, paid from the wallet; the open projects ("🚀 Ciudad 11 % anual - 12 meses")
//   fill rate and term.
// - Repayments: "<Proyecto> - Amortización Parcial/Total" → your part (ticket × % of the nominal, interest in
//   proportion) is a partial sale of the ticket paid into the wallet.
// Reading Gmail only works on the owner's computer (INTEGRATIONS=off on the server); applying works everywhere.

const BANK = "WeCity";
const WALLET = "Saldo WeCity";
/** Bank payments that are money sent to the WeCity wallet. */
const TO_WALLET = /WECITY|LEMON ?WAY|\bLMW\b/i;

type Item = { sourceId: string; kind: string; day: string; subject: string | null; data: any; status: string; groupId: string | null };

async function state(): Promise<{ since: string | null; lastScanAt: string | null }> {
  const [s] = await prisma.$queryRawUnsafe<any[]>(`select since, "lastScanAt" from wecity_state`);
  return { since: s?.since ? ymd(new Date(s.since)) : null, lastScanAt: s?.lastScanAt ? new Date(s.lastScanAt).toISOString() : null };
}

async function setState(fields: { since?: string; lastScanAt?: Date }): Promise<void> {
  await prisma.$executeRawUnsafe(
    `insert into wecity_state (since, "lastScanAt") values ($1::date, $2)
     on conflict ("userId") do update set since = coalesce($1::date, wecity_state.since), "lastScanAt" = coalesce($2, wecity_state."lastScanAt")`,
    fields.since ?? null, fields.lastScanAt ?? null
  );
}

async function bankId(tx: any): Promise<string> {
  const bank = (await tx.bank.findUnique({ where: { name: BANK } })) ?? (await tx.bank.create({ data: { name: BANK } }));
  return bank.id;
}

/** The wallet: the first cash asset of the WeCity bank, created when needed. */
async function wallet(tx: any): Promise<{ id: string }> {
  const id = await bankId(tx);
  const found = await tx.asset.findFirst({ where: { bankId: id, assetType: { isLiquidity: true } }, orderBy: { createdAt: "asc" } });
  if (found) return found;
  const type = await tx.assetTypeEntity.findFirst({ where: { isLiquidity: true } });
  return tx.asset.create({ data: { bankId: id, name: WALLET, currency: "EUR", assetTypeId: type.id, marketPriceLocal: 1, marketPriceEur: 1 } });
}

/** Tickets of WeCity with what is left of each (the ticket is 1 unit = the invested amount). */
async function tickets(): Promise<Array<{ id: string; name: string; investedEur: number; quantity: number }>> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `select a.id, a.name, a.quantity, coalesce(d."investedAmountEur", a."investedCostEur") as invested
       from assets a join banks b on b.id = a."bankId" join asset_types t on t.id = a."assetTypeId"
       left join real_estate_details d on d."assetId" = a.id
      where b.name = $1 and t.code = 'REAL_ESTATE'`, BANK
  );
  return rows.map((r) => ({ id: r.id, name: r.name, investedEur: num(r.invested), quantity: num(r.quantity) }));
}

async function markItem(sourceId: string, status: string, groupId: string | null, base?: Partial<Item>): Promise<void> {
  await prisma.$executeRawUnsafe(
    `insert into wecity_items ("sourceId", kind, day, subject, data, status, "groupId") values ($1, $2, $3::date, $4, $5::jsonb, $6, $7)
     on conflict ("userId", "sourceId") do update set status = excluded.status, "groupId" = excluded."groupId", "updatedAt" = now()`,
    sourceId, base?.kind ?? "topup", base?.day ?? madridToday(), base?.subject ?? null, JSON.stringify(base?.data ?? {}), status, groupId
  );
}

/** Reads WeCity's e-mails (top-ups, repayments, open projects) and keeps the new ones. */
async function scan(): Promise<{ read: number; added: number }> {
  const mails = await listMails("from:wecity newer_than:400d -subject:\"Resumen Semanal\"", 500);
  const known = new Set((await prisma.$queryRawUnsafe<any[]>(`select "sourceId" from wecity_items`)).map((r) => r.sourceId));
  let added = 0;
  for (const m of mails) {
    const sourceId = `mail:${m.id}`;
    if (known.has(sourceId)) continue;
    const day = ymd(new Date(m.date));
    const offer = parseOffer(m.subject);
    let kind: string | null = null;
    let data: any = null;
    if (offer) {
      kind = "offer"; data = offer;
    } else if (/Ingreso Recibido/i.test(m.subject)) {
      const t = parseTopup(String((await getMail(m.id)).body ?? ""));
      if (t) { kind = "topup"; data = t; }
    } else if (/Amortizaci[oó]n/i.test(m.subject)) {
      const a = parseAmortization(m.subject, String((await getMail(m.id)).body ?? ""));
      if (a) { kind = "amortization"; data = a; }
    }
    if (!kind) continue;
    await prisma.$executeRawUnsafe(
      `insert into wecity_items ("sourceId", kind, day, subject, data) values ($1, $2, $3::date, $4, $5::jsonb) on conflict do nothing`,
      sourceId, kind, day, m.subject.slice(0, 200), JSON.stringify(data)
    );
    added++;
  }
  await setState({ lastScanAt: new Date() });
  return { read: mails.length, added };
}

/** Day from which news count: the day after the last ticket noted by hand, unless the user set another. */
async function sinceDay(): Promise<string> {
  const s = await state();
  if (s.since) return s.since;
  const [last] = await prisma.$queryRawUnsafe<any[]>(
    `select max(o."occurredAt")::date as d from asset_operations o join assets a on a.id = o."assetId" join banks b on b.id = a."bankId"
      where b.name = $1`, BANK
  );
  return last?.d ? ymd(new Date(new Date(last.d).getTime() + 86_400_000)) : "2000-01-01";
}

export function registerWecityRoutes(app: Express): void {
  app.post("/api/v2/wecity/scan", handler(async (_req, res) => {
    res.json(await scan());
  }));

  app.get("/api/v2/wecity", handler(async (_req, res) => {
    const since = await sinceDay();
    const st = await state();
    const items = await prisma.$queryRawUnsafe<any[]>(
      `select "sourceId", kind, to_char(day, 'YYYY-MM-DD') as day, subject, data, status, "groupId" from wecity_items order by day desc`
    );
    // Bank payments to the wallet (Gastos), not already noted.
    const bank = await prisma.$queryRawUnsafe<any[]>(
      `select t.id, to_char(t."bookingDate", 'YYYY-MM-DD') as day, -t.amount::float as amount, t.description, t.counterparty, l.aspsp
         from bank_transactions t join bank_accounts a on a.id = t."accountId" and not a.hidden join bank_links l on l.id = a."linkId"
        where t.amount < 0 and t."bookingDate" >= $1::date`, since
    ).catch(() => [] as any[]);
    const done = new Map(items.map((i) => [i.sourceId, i]));
    const mailTopups = items.filter((i) => i.kind === "topup");
    const topups: any[] = [];
    for (const i of mailTopups) {
      if (i.day < since) continue;
      topups.push({ sourceId: i.sourceId, day: i.day, amountEur: num(i.data.amountEur), source: `Correo de WeCity${i.data.method ? ` (${i.data.method.toLowerCase()})` : ""}`, status: i.status });
    }
    for (const b of bank) {
      if (!TO_WALLET.test(`${b.description ?? ""} ${b.counterparty ?? ""}`)) continue;
      // The same money also e-mailed as "Ingreso Recibido" (±5 days): one top-up, not two.
      const twin = topups.find((t) => !t.bankId && Math.abs(t.amountEur - b.amount) < 0.01 && Math.abs(Date.parse(t.day) - Date.parse(b.day)) <= 5 * 86_400_000);
      if (twin) { twin.bankId = b.id; twin.source += ` · pago en ${b.aspsp}`; continue; }
      const sourceId = `bank:${b.id}`;
      topups.push({ sourceId, day: b.day, amountEur: round2(b.amount), source: `Pago desde ${b.aspsp}`, status: done.get(sourceId)?.status ?? "new" });
    }
    const all = await tickets();
    const amortizations = items
      .filter((i) => i.kind === "amortization" && i.day >= since)
      .map((i) => {
        // The ticket of that project still open (a project split in two tickets has one already collected).
        const same = all.filter((x) => sameProject(x.name, i.data.project));
        const t = same.filter((x) => x.quantity > 1e-9).sort((a, b) => b.quantity - a.quantity)[0] ?? null;
        const left = t ? t.investedEur * t.quantity : 0;
        const share = t ? yourShare(i.data, t.investedEur, left) : null;
        return { sourceId: i.sourceId, day: i.day, project: i.data.project, total: i.data.total, nominalPct: i.data.nominalPct,
                 assetId: t?.id ?? null, ticketName: t?.name ?? null, leftEur: round2(left), ...share,
                 // No open ticket: already collected by hand (same project found) or never noted (none found).
                 problem: t ? null : same.length ? "collected" : "missing", status: i.status };
      });
    const offers = items.filter((i) => i.kind === "offer").slice(0, 30)
      .map((i) => ({ day: i.day, subject: i.subject, ...i.data }));

    const [w] = await prisma.$queryRawUnsafe<any[]>(
      `select a.id, a.quantity from assets a join banks b on b.id = a."bankId" join asset_types t on t.id = a."assetTypeId"
        where b.name = $1 and t."isLiquidity" order by a."createdAt" limit 1`, BANK
    );
    const pendingIn = topups.filter((t) => t.status === "new").reduce((s, t) => s + t.amountEur, 0)
      + amortizations.filter((a) => a.status === "new" && !a.problem).reduce((s, a) => s + (a.principalEur ?? 0) + (a.interestEur ?? 0), 0);
    res.json({
      since, lastScanAt: st.lastScanAt,
      wallet: { assetId: w?.id ?? null, balanceEur: round2(num(w?.quantity)), pendingEur: round2(pendingIn) },
      topups: topups.sort((a, b) => (a.day < b.day ? 1 : -1)),
      amortizations,
      offers,
    });
  }));

  /** A top-up becomes a deposit into the wallet. */
  app.post("/api/v2/wecity/topups", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    if (!/^(mail|bank):/.test(sourceId)) throw new HttpError(400, "Recarga no válida.");
    const day = parseDay(req.body?.day);
    const amount = positive(req.body?.amountEur, "El importe");
    const groupId = randomUUID();
    let walletId = "";
    await prisma.$transaction(async (tx: any) => {
      const w = await wallet(tx);
      walletId = w.id;
      await addOp(tx, { assetId: w.id, type: "BUY", kind: "deposit", day, quantity: amount, priceLocal: 1, fxToEur: 1, groupId, note: "Recarga del wallet de WeCity" });
      await recalcAsset(tx, w.id);
    }, TX_OPTIONS);
    await markItem(sourceId, "applied", groupId, { kind: "topup", day, data: { amountEur: amount } });
    if (sourceId.startsWith("bank:")) {
      await prisma.$executeRawUnsafe(`update bank_transactions set "invStatus" = 'done' where id = $1`, sourceId.slice(5)).catch(() => undefined);
    }
    await refreshSnapshots([walletId], day);
    res.status(201).json({ ok: true });
  }));

  /** Your part of a repayment: a partial (or total) sale of the ticket, paid into the wallet. */
  app.post("/api/v2/wecity/amortizations", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    const assetId = String(req.body?.assetId ?? "");
    const day = parseDay(req.body?.day);
    const principal = nonNegative(req.body?.principalEur, "El capital");
    const interest = nonNegative(req.body?.interestEur, "Los intereses");
    if (principal + interest <= 0) throw new HttpError(400, "No hay nada que cobrar.");
    const groupId = randomUUID();
    const touched = [assetId];
    await prisma.$transaction(async (tx: any) => {
      const t = (await tickets()).find((x) => x.id === assetId);
      if (!t) throw new HttpError(404, "Ticket no encontrado.");
      if (t.quantity <= 1e-9) throw new HttpError(400, "Este ticket ya está cobrado.");
      // Units back: the ticket is 1 unit = what was invested. All that is left if the principal covers it.
      let units = t.investedEur > 0 ? principal / t.investedEur : t.quantity;
      if (units >= t.quantity - 1e-4) units = t.quantity;
      if (units <= 0) throw new HttpError(400, "Para cobrar solo intereses, apunta el capital que devuelven (aunque sea poco).");
      await addOp(tx, { assetId, type: "SELL", kind: "sell", day, quantity: units, priceLocal: (principal + interest) / units, fxToEur: 1, groupId,
                        note: units === t.quantity ? "Amortización total (WeCity)" : "Amortización parcial (WeCity)" });
      const w = await wallet(tx);
      touched.push(w.id);
      await addOp(tx, { assetId: w.id, type: "BUY", kind: "deposit", day, quantity: principal + interest, priceLocal: 1, fxToEur: 1, groupId, note: `Amortización ${t.name}` });
      for (const id of touched) await recalcAsset(tx, id);
    }, TX_OPTIONS);
    await markItem(sourceId, "applied", groupId, { kind: "amortization", day });
    await refreshSnapshots(touched, day);
    res.status(201).json({ ok: true });
  }));

  app.post("/api/v2/wecity/items/ignore", handler(async (req, res) => {
    const sourceId = String(req.body?.sourceId ?? "");
    if (!/^(mail|bank):/.test(sourceId)) throw new HttpError(400, "Elemento no válido.");
    await markItem(sourceId, req.body?.undo ? "new" : "ignored", null, { kind: String(req.body?.kind ?? "topup"), day: String(req.body?.day ?? madridToday()).slice(0, 10) });
    res.json({ ok: true });
  }));

  /**
   * The real balance (from WeCity's website): the wallet is set to it with a deposit or withdrawal of the difference,
   * and only news from today on count.
   */
  app.post("/api/v2/wecity/balance", handler(async (req, res) => {
    const target = nonNegative(req.body?.balanceEur, "El saldo");
    const day = madridToday();
    let walletId = "";
    await prisma.$transaction(async (tx: any) => {
      const w = await wallet(tx);
      walletId = w.id;
      await recalcAsset(tx, w.id);
      const current = num((await tx.asset.findUnique({ where: { id: w.id } })).quantity);
      const diff = Math.round((target - current) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        await addOp(tx, { assetId: w.id, type: diff > 0 ? "BUY" : "SELL", kind: diff > 0 ? "deposit" : "withdraw", day, quantity: Math.abs(diff), priceLocal: 1, fxToEur: 1,
                          groupId: randomUUID(), note: "Ajuste al saldo real de WeCity" });
        await recalcAsset(tx, w.id);
      }
    }, TX_OPTIONS);
    await setState({ since: day });
    await refreshSnapshots([walletId], day);
    res.json({ ok: true });
  }));
}

const round2 = (n: number) => Math.round(n * 100) / 100;
