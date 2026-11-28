// Spanish income tax (IRPF) on the savings base, computed from the portfolio operations. Pure functions (no
// database): src/tax.ts reads the data and calls them; test/tax.test.js checks them. See docs/04-calculos.md#fiscalidad.
//
// What it follows (Ley 35/2006 del IRPF):
// - Gains and losses on sales (art. 33-37): transfer value minus acquisition value, both with their costs, in euros at
//   each day's rate. FIFO per homogeneous security (art. 37.2): the same security bought in two banks is one queue.
// - Switches between investment funds (traspasos, art. 94): not taxed; the new fund keeps the old cost and dates.
// - Anti-avoidance rule (art. 33.5.f): a loss on a listed security (shares, ETFs, funds) is not counted while
//   homogeneous ones were bought within two months before or after; it counts when those are sold. Not for crypto.
// - Swapping one crypto for another is a sale (it is taxed like any other).
// - Offsetting (art. 49): gains/losses and capital income (interest, dividends) each net on their own; a negative
//   balance offsets up to 25 % of the other one; what is left is carried forward 4 years.
// - Savings base scale (art. 66 and 76, state + regional together): 19 / 21 / 23 / 27 / 30 %.

export type TaxAssetType = "STOCK" | "ETF" | "FUND" | "CRYPTO" | "REAL_ESTATE" | "LIQUID" | string;

export type TaxOp = {
  id: string;
  /** Homogeneous security: same symbol across banks; else the asset itself. */
  key: string;
  assetId: string;
  assetName: string;
  bankName: string;
  typeCode: TaxAssetType;
  day: string; // YYYY-MM-DD
  side: "BUY" | "SELL";
  quantity: number;
  /** Net money in euros: what was paid with costs (buy) or received after costs (sale). */
  netEur: number;
  kind: string | null;
  groupId: string | null;
};

export type TaxSale = {
  id: string;
  day: string;
  assetName: string;
  bankName: string;
  typeCode: string;
  quantity: number;
  /** Valor de transmisión (after costs). */
  transferEur: number;
  /** Valor de adquisición (with costs), FIFO. */
  acquisitionEur: number;
  resultEur: number;
  firstBuyDay: string | null;
  /** Swap of one crypto for another (permuta). */
  swap: boolean;
  /** Loss not counted this year (anti-avoidance rule): euros and why. */
  deferredEur: number;
  deferredNote: string | null;
};

export type TaxSwitch = { id: string; day: string; fromName: string; toName: string; deferredGainEur: number };

export type IncomeItem = { day: string; source: string; concept: string; grossEur: number };

const LISTED_SECURITIES = new Set(["STOCK", "ETF", "FUND"]);
const TAXED_ON_SALE = new Set(["STOCK", "ETF", "FUND", "CRYPTO"]);
const round2 = (n: number) => Math.round(n * 100) / 100;

function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(d, last));
  return date.toISOString().slice(0, 10);
}

type Lot = { qty: number; costEur: number; day: string };

/**
 * Replays every operation (all years, in order) with fiscal rules. Returns each taxable sale with its result, the fund
 * switches (not taxed) and the gains of crowdfunding tickets (capital income, not a gain).
 */
export function replayFiscal(ops: TaxOp[]): { sales: TaxSale[]; switches: TaxSwitch[]; crowdfunding: IncomeItem[] } {
  const sorted = [...ops].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const lots = new Map<string, Lot[]>();
  const byGroup = new Map<string, TaxOp[]>();
  for (const op of sorted) if (op.groupId) byGroup.set(op.groupId, [...(byGroup.get(op.groupId) ?? []), op]);
  /** Lots taken out by a fund switch, waiting for the BUY of the same group. */
  const carried = new Map<string, Lot[]>();
  const sales: TaxSale[] = [];
  const switches: TaxSwitch[] = [];
  const crowdfunding: IncomeItem[] = [];

  const take = (key: string, qty: number) => {
    const queue = lots.get(key) ?? [];
    const out: Lot[] = [];
    let left = qty;
    while (left > 1e-12 && queue.length) {
      const lot = queue[0];
      const q = Math.min(left, lot.qty);
      const share = q / lot.qty;
      out.push({ qty: q, costEur: lot.costEur * share, day: lot.day });
      lot.qty -= q;
      lot.costEur -= lot.costEur * share;
      left -= q;
      if (lot.qty <= 1e-12) queue.shift();
    }
    lots.set(key, queue);
    return out;
  };

  for (const op of sorted) {
    if (op.typeCode === "LIQUID") continue;
    const partner = op.groupId ? (byGroup.get(op.groupId) ?? []).find((o) => o.id !== op.id) : undefined;

    if (op.side === "BUY") {
      const fromSwitch = op.groupId ? carried.get(op.groupId) : undefined;
      if (fromSwitch && op.kind === "transfer_in") {
        // Traspaso: same total cost and the old dates, spread over the new number of units.
        const total = fromSwitch.reduce((s, l) => s + l.qty, 0);
        const queue = lots.get(op.key) ?? [];
        for (const l of fromSwitch) queue.push({ qty: (l.qty / total) * op.quantity, costEur: l.costEur, day: l.day });
        lots.set(op.key, queue);
        carried.delete(op.groupId!);
      } else {
        lots.set(op.key, [...(lots.get(op.key) ?? []), { qty: op.quantity, costEur: op.netEur, day: op.day }]);
      }
      continue;
    }

    // SELL
    const taken = take(op.key, op.quantity);
    const acquisition = taken.reduce((s, l) => s + l.costEur, 0);
    if (op.kind === "adjust") continue; // quantity correction, not a sale
    if (op.typeCode === "REAL_ESTATE") {
      // Crowdfunding ticket paid back: the profit is interest (capital income), not a capital gain.
      const profit = op.netEur - acquisition;
      if (Math.abs(profit) > 0.005) crowdfunding.push({ day: op.day, source: op.bankName, concept: `Intereses de ${op.assetName}`, grossEur: round2(profit) });
      continue;
    }
    if (!TAXED_ON_SALE.has(op.typeCode)) continue;
    if (op.kind === "transfer_out" && op.typeCode === "FUND" && partner?.typeCode === "FUND" && op.groupId) {
      carried.set(op.groupId, taken);
      switches.push({ id: op.id, day: op.day, fromName: op.assetName, toName: partner.assetName, deferredGainEur: round2(op.netEur - acquisition) });
      continue;
    }
    const result = op.netEur - acquisition;
    let deferred = 0;
    let note: string | null = null;
    if (result < 0 && LISTED_SECURITIES.has(op.typeCode)) {
      const from = addMonths(op.day, -2), to = addMonths(op.day, 2);
      const rebought = sorted
        .filter((o) => o.key === op.key && o.side === "BUY" && o.id !== op.id && o.day >= from && o.day <= to && (!op.groupId || o.groupId !== op.groupId))
        .reduce((s, o) => s + o.quantity, 0);
      if (rebought > 0) {
        const share = Math.min(1, rebought / op.quantity);
        deferred = round2(-result * share);
        note = `Recompraste ${round2(rebought)} en los dos meses de antes o después: la pérdida cuenta cuando vendas esas.`;
      }
    }
    sales.push({
      id: op.id, day: op.day, assetName: op.assetName, bankName: op.bankName, typeCode: op.typeCode, quantity: op.quantity,
      transferEur: round2(op.netEur), acquisitionEur: round2(acquisition), resultEur: round2(result),
      firstBuyDay: taken[0]?.day ?? null,
      swap: op.typeCode === "CRYPTO" && op.kind === "transfer_out" && partner?.typeCode === "CRYPTO",
      deferredEur: deferred, deferredNote: note,
    });
  }
  return { sales, switches, crowdfunding };
}

/** Savings base scale of each year (state + regional). From 2025 the top bracket is 30 % (Ley 7/2024). */
export function savingsScale(year: number): Array<{ upTo: number | null; rate: number }> {
  const top = year >= 2025 ? 0.30 : year >= 2023 ? 0.28 : 0.26;
  const base = [
    { upTo: 6_000, rate: 0.19 },
    { upTo: 50_000, rate: 0.21 },
    { upTo: 200_000, rate: 0.23 },
  ];
  if (year <= 2022) return [...base, { upTo: null, rate: 0.26 }];
  return [...base, { upTo: 300_000, rate: 0.27 }, { upTo: null, rate: top }];
}

export function taxOnSavings(base: number, year: number) {
  const brackets: Array<{ from: number; to: number | null; rate: number; amountEur: number; taxEur: number }> = [];
  let from = 0, tax = 0;
  for (const b of savingsScale(year)) {
    const to = b.upTo;
    const amount = Math.max(0, Math.min(base, to ?? Infinity) - from);
    brackets.push({ from, to, rate: b.rate, amountEur: round2(amount), taxEur: round2(amount * b.rate) });
    tax += amount * b.rate;
    if (to === null) break;
    from = to;
  }
  return { taxEur: round2(tax), brackets };
}

export type Pending = { year: number; kind: "gp" | "rcm"; amountEur: number };

/**
 * Offsetting of one year (art. 49). gp = net of gains and losses, rcm = capital income. pending = negative balances of
 * earlier years still alive (oldest first, at most 4 years back). Returns what goes into the savings base and what is
 * left pending for the next years.
 */
export function offsetYear(year: number, gp: number, rcm: number, pending: Pending[]) {
  let g = gp, r = rcm;
  const steps: string[] = [];
  // 25 % of each positive balance, shared by this year's cross-offset and the old balances.
  let roomInR = r > 0 ? 0.25 * r : 0;
  let roomInG = g > 0 ? 0.25 * g : 0;
  if (g < 0 && r > 0) {
    const use = Math.min(-g, roomInR);
    g += use; r -= use; roomInR -= use;
    if (use > 0) steps.push(`Pérdidas del año compensan ${round2(use)} € de intereses y dividendos (máx. 25 %).`);
  } else if (r < 0 && g > 0) {
    const use = Math.min(-r, roomInG);
    r += use; g -= use; roomInG -= use;
    if (use > 0) steps.push(`Rendimientos negativos compensan ${round2(use)} € de ganancias (máx. 25 %).`);
  }
  const alive = pending.filter((p) => p.year >= year - 4 && p.year < year && p.amountEur > 0.005).sort((a, b) => a.year - b.year);
  const left: Pending[] = [];
  for (const p of alive) {
    let amount = p.amountEur;
    if (p.kind === "gp") {
      const same = Math.min(amount, Math.max(0, g)); g -= same; amount -= same;
      const other = Math.min(amount, Math.max(0, roomInR), Math.max(0, r)); r -= other; roomInR -= other; amount -= other;
      if (same + other > 0) steps.push(`Pérdidas de ${p.year}: se compensan ${round2(same + other)} €.`);
    } else {
      const same = Math.min(amount, Math.max(0, r)); r -= same; amount -= same;
      const other = Math.min(amount, Math.max(0, roomInG), Math.max(0, g)); g -= other; roomInG -= other; amount -= other;
      if (same + other > 0) steps.push(`Rendimientos negativos de ${p.year}: se compensan ${round2(same + other)} €.`);
    }
    if (amount > 0.005) left.push({ ...p, amountEur: round2(amount) });
  }
  if (g < 0) left.push({ year, kind: "gp", amountEur: round2(-g) });
  if (r < 0) left.push({ year, kind: "rcm", amountEur: round2(-r) });
  const base = Math.max(0, g) + Math.max(0, r);
  return { gpAfter: round2(Math.max(0, g)), rcmAfter: round2(Math.max(0, r)), baseEur: round2(base), pending: left, steps };
}
