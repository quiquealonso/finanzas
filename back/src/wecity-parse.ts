// What can be read from WeCity's e-mails (plain text bodies). Pure functions: src/wecity.ts uses them, test/wecity.test.js
// checks them. WeCity sends no e-mail when you invest; it does when money reaches your wallet ("Ingreso Recibido"),
// when one of your projects pays ("<Proyecto> - Amortización Parcial/Total") and when a project opens ("🚀 Ciudad
// 11 % anual - 12 meses"). The "informes de seguimiento" e-mail lists projects of every investor: not used.

/** "1.250,00 €" / "500,00€" / "500 €" → 1250 / 500 / 500. */
export function money(text: string): number | null {
  const m = /(-?\d{1,3}(?:\.\d{3})*(?:,\d+)?|-?\d+(?:,\d+)?)\s*€/.exec(text);
  if (!m) return null;
  return Number(m[1].replace(/\./g, "").replace(",", "."));
}

const pct = (s: string) => Number(s.replace(",", "."));

export type Topup = { amountEur: number; method: string | null };
/** "Ingreso Recibido": money that reached the wallet. */
export function parseTopup(body: string): Topup | null {
  const line = /Ingreso realizado:\s*([^\n]*)/i.exec(body);
  const amount = line ? money(line[1]) : null;
  if (amount === null || !(amount > 0)) return null;
  const method = /mediante:\s*([A-Za-zÁÉÍÓÚáéíóúñ ]+)/i.exec(body)?.[1].trim() ?? null;
  return { amountEur: amount, method };
}

export type Amortization = {
  project: string;
  total: boolean;
  /** Share of the loan's nominal paid back now (%), as the e-mail says: your principal = your ticket × this. */
  nominalPct: number | null;
  /** Totals of the whole loan (the e-mail gives the loan's figures; yours are the proportional part). */
  loanPrincipalEur: number | null;
  loanInterestEur: number;
};
/** "<Proyecto> - Amortización Parcial" (or Total): the subject names the project. */
export function parseAmortization(subject: string, body: string): Amortization | null {
  const s = /^\W*(.+?)\s+-\s+Amortizaci[oó]n\s+(Parcial|Total)/i.exec(subject.trim());
  if (!s) return null;
  const nominal = /referente al\s+([\d.,]+)\s*%\s+del nominal/i.exec(body);
  const principal = /Principal:\s*([^\n]*)/i.exec(body);
  const ordinary = /Intereses Ordinarios[^:]*:\s*([^\n]*)/i.exec(body);
  const late = /Intereses de demora[^:]*:\s*([^\n]*)/i.exec(body);
  return {
    project: s[1].trim(),
    total: /total/i.test(s[2]),
    nominalPct: nominal ? pct(nominal[1]) : null,
    loanPrincipalEur: principal ? money(principal[1]) : null,
    loanInterestEur: (ordinary ? money(ordinary[1]) ?? 0 : 0) + (late ? money(late[1]) ?? 0 : 0),
  };
}

/**
 * Your part of a repayment: principal = ticket × nominal %, interest in the same proportion as the loan's principal.
 * A total repayment (or a principal bigger than what is left) returns everything that is left.
 */
export function yourShare(a: Amortization, investedEur: number, leftEur: number): { principalEur: number; interestEur: number } {
  let principal = a.nominalPct !== null ? (investedEur * a.nominalPct) / 100 : a.total ? leftEur : 0;
  if (a.total || principal > leftEur) principal = leftEur;
  const interest = a.loanPrincipalEur && a.loanPrincipalEur > 0 ? (a.loanInterestEur * principal) / a.loanPrincipalEur : 0;
  return { principalEur: Math.round(principal * 100) / 100, interestEur: Math.round(interest * 100) / 100 };
}

export type Offer = { city: string; ratePct: number; rateKind: "anual" | "total"; termMonths: number | null };
/** "🚀 Madrid 11% anual - 12 meses" / "👉 Pisa 14% total" / "🔔 Lucca 12% anual - 18 meses". */
export function parseOffer(subject: string): Offer | null {
  const m = /^[^\p{L}]*([\p{L}][\p{L} .'-]*?)\s+([\d.,]+)\s*%\s*(anual|total)(?:\s*-\s*(\d+)\s*meses)?\s*$/iu.exec(subject.trim());
  if (!m) return null;
  return { city: m[1].trim(), ratePct: pct(m[2]), rateKind: m[3].toLowerCase() as "anual" | "total", termMonths: m[4] ? Number(m[4]) : null };
}

/** Same project name, whatever the accents, case, dashes or the "(devuelto)" note of a split ticket. */
export function sameProject(a: string, b: string): boolean {
  const n = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return n(a) === n(b);
}
