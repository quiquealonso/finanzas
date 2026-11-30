// Tests of what is read from WeCity's e-mails (src/wecity-parse.ts). Run after `npm run build`: `npm test`.
// The texts are made up, with the shape of the real e-mails.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { money, parseTopup, parseAmortization, yourShare, parseOffer, sameProject } = require("../dist/wecity-parse");

test("importes en formato español", () => {
  assert.equal(money("1.250,00 €"), 1250);
  assert.equal(money("500,00€"), 500);
  assert.equal(money("Principal: 40.000,50 €"), 40000.5);
  assert.equal(money("sin euros"), null);
});

test("recarga del wallet", () => {
  const body = "Información de la operación\nIngreso realizado: 500,00€\nTitular del wallet: Alguien\nIngreso de saldo en tu wallet mediante: Tarjeta¡Invierte!";
  assert.deepEqual(parseTopup(body), { amountEur: 500, method: "Tarjeta" });
  assert.equal(parseTopup("Hola, nada que ver"), null);
});

test("amortización parcial: tu parte es tu ticket × % del nominal, intereses en proporción", () => {
  const body = [
    "Te confirmamos que hemos procedido a la realización del pago de la Amortización Parcial referente al 20% del nominal del préstamo.",
    "- Fecha de firma: 01-02-2025",
    "- Principal: 40.000,00 €",
    "- Intereses Ordinarios (10%): 2.000,00 €",
    "- Intereses de demora (2%): 400,00 €",
  ].join("\n");
  const a = parseAmortization("🔔 Valencia La Cañada III - Amortización Parcial ", body);
  assert.equal(a.project, "Valencia La Cañada III");
  assert.equal(a.total, false);
  assert.equal(a.nominalPct, 20);
  assert.equal(a.loanPrincipalEur, 40000);
  assert.equal(a.loanInterestEur, 2400);
  // Ticket de 1.000 €: 200 € de capital y 2.400 × 200 / 40.000 = 12 € de intereses.
  assert.deepEqual(yourShare(a, 1000, 1000), { principalEur: 200, interestEur: 12 });
  // Si queda menos capital que eso, devuelve lo que queda.
  assert.equal(yourShare(a, 1000, 150).principalEur, 150);
  // Total: todo lo que queda.
  assert.equal(yourShare({ ...a, total: true }, 1000, 600).principalEur, 600);
});

test("ofertas: ciudad, rentabilidad y plazo del asunto", () => {
  assert.deepEqual(parseOffer("🚀 Madrid 11% anual - 12 meses"), { city: "Madrid", ratePct: 11, rateKind: "anual", termMonths: 12 });
  assert.deepEqual(parseOffer("👉 Pisa 14,5% total"), { city: "Pisa", ratePct: 14.5, rateKind: "total", termMonths: null });
  assert.deepEqual(parseOffer("🚀 Gran Canaria 10% anual"), { city: "Gran Canaria", ratePct: 10, rateKind: "anual", termMonths: null });
  assert.equal(parseOffer("🔔 Resumen Semanal"), null);
  assert.equal(parseOffer("🔥 Pisa 80% Financiado"), null);
});

test("mismo proyecto sin acentos ni notas", () => {
  assert.equal(sameProject("Valencia La Cañada III", "Valencia La Canada III (devuelto)"), true);
  assert.equal(sameProject("Valencia La Cañada III", "Valencia La Cañada II"), false);
});
