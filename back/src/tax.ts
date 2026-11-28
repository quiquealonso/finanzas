import { Express } from "express";
import { prisma } from "./prisma";
import { handler, HttpError, num, ymd } from "./portfolio";
import { IncomeItem, offsetYear, Pending, replayFiscal, taxOnSavings, TaxOp } from "./tax-engine";

// Page Fiscalidad: estimate of the savings part of the Spanish income tax (IRPF) for one year, from the user's own
// operations (row level security). Rules in src/tax-engine.ts; numbers in docs/04-calculos.md#fiscalidad.
// It is an estimate to prepare the tax return, not tax advice: the page says so.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Bank movements that are interest or dividends (Gastos page), as received. */
const INCOME_TEXT = /INTER[EÉ]S|INTEREST|REMUNERACI[OÓ]N|DIVIDEND|RENDIMIENTO/i;

async function loadOps(): Promise<TaxOp[]> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `select o.id, o."assetId", a.name as "assetName", b.name as "bankName", t.code as "typeCode", a."marketSymbol",
            o."occurredAt", o."operationType" as side, o.quantity, o."netEur", o.kind, o."groupId"
       from asset_operations o
       join assets a on a.id = o."assetId"
       join asset_types t on t.id = a."assetTypeId"
       join banks b on b.id = a."bankId"
      order by o."occurredAt", o."createdAt"`
  );
  return rows.map((r) => ({
    id: r.id,
    // Homogeneous securities: the same ticker in two banks is one FIFO queue (art. 37.2 LIRPF).
    key: r.marketSymbol ? `${r.typeCode}:${String(r.marketSymbol).toUpperCase()}` : r.assetId,
    assetId: r.assetId,
    assetName: r.assetName,
    bankName: r.bankName,
    typeCode: r.typeCode,
    day: ymd(new Date(r.occurredAt)),
    side: r.side,
    quantity: num(r.quantity),
    netEur: num(r.netEur),
    kind: r.kind,
    groupId: r.groupId,
  }));
}

async function bankIncome(): Promise<IncomeItem[]> {
  const rows = await prisma.$queryRawUnsafe<any[]>(
    `select t."bookingDate", t.amount, t.description, t.counterparty, l.aspsp
       from bank_transactions t
       join bank_accounts a on a.id = t."accountId" and not a.hidden
       join bank_links l on l.id = a."linkId"
      where t.amount > 0 and not t.internal and t.category = 'otros_ingresos'`
  ).catch(() => [] as any[]);
  return rows
    .filter((r) => INCOME_TEXT.test(`${r.description ?? ""} ${r.counterparty ?? ""}`))
    .map((r) => ({
      day: ymd(new Date(r.bookingDate)),
      source: r.aspsp,
      concept: String(r.counterparty || r.description || "Intereses").slice(0, 80),
      grossEur: round2(num(r.amount)),
    }));
}

type Inputs = { dividendsEur: number; otherIncomeEur: number; withheldEur: number; priorGpLossEur: number; priorRcmLossEur: number };
const EMPTY: Inputs = { dividendsEur: 0, otherIncomeEur: 0, withheldEur: 0, priorGpLossEur: 0, priorRcmLossEur: 0 };

async function loadInputs(): Promise<Map<number, Inputs>> {
  const rows = await prisma.$queryRawUnsafe<any[]>(`select * from tax_inputs`).catch(() => [] as any[]);
  return new Map(rows.map((r) => [Number(r.year), {
    dividendsEur: num(r.dividendsEur), otherIncomeEur: num(r.otherIncomeEur), withheldEur: num(r.withheldEur),
    priorGpLossEur: num(r.priorGpLossEur), priorRcmLossEur: num(r.priorRcmLossEur),
  }]));
}

export function registerTaxRoutes(app: Express): void {
  app.get("/api/v2/tax", handler(async (req, res) => {
    const [ops, income, inputs] = await Promise.all([loadOps(), bankIncome(), loadInputs()]);
    const { sales, switches, crowdfunding } = replayFiscal(ops);
    const now = new Date().getFullYear();
    const allYears = new Set<number>([now, ...inputs.keys()]);
    for (const x of [...sales, ...switches, ...crowdfunding, ...income]) allYears.add(Number(x.day.slice(0, 4)));
    const years = [...allYears].sort((a, b) => a - b);
    const year = Number(req.query.year) || now;
    if (!years.includes(year)) years.push(year);
    years.sort((a, b) => a - b);

    // Every year in order, so the losses carried forward come from the earlier ones.
    let pending: Pending[] = [];
    let result: any = null;
    for (const y of years.filter((x) => x <= year)) {
      const inYear = <T extends { day: string }>(list: T[]) => list.filter((x) => x.day.startsWith(String(y)));
      const ySales = inYear(sales);
      const input = inputs.get(y) ?? EMPTY;
      // Balances from returns made before the app: they enter as last year's, so they live 4 more years at most.
      if (input.priorGpLossEur > 0) pending.push({ year: y - 1, kind: "gp", amountEur: input.priorGpLossEur });
      if (input.priorRcmLossEur > 0) pending.push({ year: y - 1, kind: "rcm", amountEur: input.priorRcmLossEur });
      const gains = ySales.filter((s) => s.resultEur > 0).reduce((s, x) => s + x.resultEur, 0);
      const losses = ySales.filter((s) => s.resultEur < 0).reduce((s, x) => s + x.resultEur, 0);
      const deferred = ySales.reduce((s, x) => s + x.deferredEur, 0);
      const gp = gains + losses + deferred;
      const incomeItems = [...inYear(crowdfunding), ...inYear(income)];
      const rcm = incomeItems.reduce((s, x) => s + x.grossEur, 0) + input.dividendsEur + input.otherIncomeEur;
      const before = pending;
      const off = offsetYear(y, gp, rcm, pending);
      pending = off.pending;
      if (y !== year) continue;
      const tax = taxOnSavings(off.baseEur, y);
      result = {
        year,
        sales: ySales.sort((a, b) => (a.day < b.day ? 1 : -1)),
        switches: inYear(switches),
        income: incomeItems.sort((a, b) => (a.day < b.day ? 1 : -1)),
        inputs: input,
        totals: {
          gainsEur: round2(gains), lossesEur: round2(losses), deferredEur: round2(deferred), gpEur: round2(gp),
          incomeEur: round2(incomeItems.reduce((s, x) => s + x.grossEur, 0)),
          rcmEur: round2(rcm), gpAfterEur: off.gpAfter, rcmAfterEur: off.rcmAfter, baseEur: off.baseEur,
          taxEur: tax.taxEur, withheldEur: round2(input.withheldEur), toPayEur: round2(tax.taxEur - input.withheldEur),
          effectiveRate: off.baseEur > 0 ? tax.taxEur / off.baseEur : 0,
        },
        brackets: tax.brackets,
        pendingBefore: before.filter((p) => p.year >= year - 4),
        pendingAfter: off.pending,
        steps: off.steps,
      };
    }

    // Positions with a loss today (what is not sold yet) and whether a sale now would fall in the two-month rule.
    const assets = await prisma.$queryRawUnsafe<any[]>(
      `select a.id, a.name, b.name as "bankName", t.code as "typeCode", a.quantity, a."marketPriceEur", a."investedCostEur",
              (select max(o."occurredAt") from asset_operations o where o."assetId" = a.id and o."operationType" = 'BUY') as "lastBuy"
         from assets a join asset_types t on t.id = a."assetTypeId" join banks b on b.id = a."bankId"
        where a.quantity > 0 and t.code in ('STOCK', 'ETF', 'FUND', 'CRYPTO')`
    );
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
    const latent = assets
      .map((a) => {
        const value = num(a.quantity) * num(a.marketPriceEur);
        const cost = num(a.investedCostEur);
        return {
          id: a.id, name: a.name, bankName: a.bankName, typeCode: a.typeCode,
          valueEur: round2(value), costEur: round2(cost), resultEur: round2(value - cost),
          recentBuy: a.typeCode !== "CRYPTO" && !!a.lastBuy && new Date(a.lastBuy) >= twoMonthsAgo,
        };
      })
      .filter((a) => a.resultEur < -0.5)
      .sort((a, b) => a.resultEur - b.resultEur);

    if (!result) throw new HttpError(404, "Año no válido.");
    res.json({ ...result, years: years.filter((y) => y <= now), latent, scale: taxOnSavings(0, year).brackets.map((b) => ({ from: b.from, to: b.to, rate: b.rate })) });
  }));

  app.put("/api/v2/tax/inputs/:year", handler(async (req, res) => {
    const year = Number(req.params.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, "Año no válido.");
    const field = (name: keyof Inputs) => {
      const v = Number(req.body?.[name] ?? 0);
      if (!Number.isFinite(v) || v < 0 || v > 1e9) throw new HttpError(400, "Los importes deben ser cero o positivos.");
      return round2(v);
    };
    const v = { dividendsEur: field("dividendsEur"), otherIncomeEur: field("otherIncomeEur"), withheldEur: field("withheldEur"),
                priorGpLossEur: field("priorGpLossEur"), priorRcmLossEur: field("priorRcmLossEur") };
    await prisma.$executeRawUnsafe(
      `insert into tax_inputs (year, "dividendsEur", "otherIncomeEur", "withheldEur", "priorGpLossEur", "priorRcmLossEur")
       values ($1, $2, $3, $4, $5, $6)
       on conflict ("userId", year) do update set "dividendsEur" = excluded."dividendsEur", "otherIncomeEur" = excluded."otherIncomeEur",
         "withheldEur" = excluded."withheldEur", "priorGpLossEur" = excluded."priorGpLossEur",
         "priorRcmLossEur" = excluded."priorRcmLossEur", "updatedAt" = now()`,
      year, v.dividendsEur, v.otherIncomeEur, v.withheldEur, v.priorGpLossEur, v.priorRcmLossEur
    );
    res.json({ ok: true });
  }));
}
