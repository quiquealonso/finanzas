// Tests of the IRPF savings-base estimate (src/tax-engine.ts). Run after `npm run build`: `npm test`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { replayFiscal, taxOnSavings, offsetYear } = require("../dist/tax-engine");

let n = 0;
const op = (o) => ({ id: `op${++n}`, key: o.key ?? "STOCK:ABC", assetId: o.assetId ?? "a1", assetName: o.name ?? "ABC", bankName: o.bank ?? "Banco",
  typeCode: o.type ?? "STOCK", day: o.day, side: o.side, quantity: o.qty, netEur: o.eur, kind: o.kind ?? null, groupId: o.group ?? null });

test("tramos del ahorro 2026: 19/21/23/27/30", () => {
  assert.equal(taxOnSavings(6000, 2026).taxEur, 1140);
  assert.equal(taxOnSavings(10000, 2026).taxEur, 1140 + 840);
  // 6000·19% + 44000·21% + 150000·23% + 100000·27% + 100000·30%
  assert.equal(taxOnSavings(400000, 2026).taxEur, 1140 + 9240 + 34500 + 27000 + 30000);
  // 2024: el último tramo era el 28 %
  assert.equal(taxOnSavings(400000, 2024).taxEur, 1140 + 9240 + 34500 + 27000 + 28000);
});

test("FIFO entre bancos: el mismo valor en dos bancos es una sola cola", () => {
  const { sales } = replayFiscal([
    op({ day: "2025-01-10", side: "BUY", qty: 10, eur: 100, bank: "A", assetId: "a1" }),
    op({ day: "2025-03-10", side: "BUY", qty: 10, eur: 200, bank: "B", assetId: "a2" }),
    op({ day: "2026-05-10", side: "SELL", qty: 10, eur: 300, bank: "B", assetId: "a2" }),
  ]);
  // Hacienda vende primero las de A (las más antiguas), aunque la venta sea en B.
  assert.equal(sales[0].acquisitionEur, 100);
  assert.equal(sales[0].resultEur, 200);
});

test("traspaso entre fondos: no tributa y el fondo nuevo hereda coste y fechas", () => {
  const { sales, switches } = replayFiscal([
    op({ key: "f1", type: "FUND", day: "2024-01-01", side: "BUY", qty: 100, eur: 1000 }),
    op({ key: "f1", type: "FUND", day: "2026-02-01", side: "SELL", qty: 100, eur: 1500, kind: "transfer_out", group: "g1" }),
    op({ key: "f2", type: "FUND", name: "Fondo 2", day: "2026-02-01", side: "BUY", qty: 50, eur: 1500, kind: "transfer_in", group: "g1" }),
    op({ key: "f2", type: "FUND", name: "Fondo 2", day: "2026-06-01", side: "SELL", qty: 50, eur: 1600 }),
  ]);
  assert.equal(switches.length, 1);
  assert.equal(switches[0].deferredGainEur, 500);
  assert.equal(sales.length, 1);
  assert.equal(sales[0].acquisitionEur, 1000);
  assert.equal(sales[0].resultEur, 600);
  assert.equal(sales[0].firstBuyDay, "2024-01-01");
});

test("permuta de cripto: tributa", () => {
  const { sales } = replayFiscal([
    op({ key: "btc", type: "CRYPTO", day: "2025-01-01", side: "BUY", qty: 1, eur: 100 }),
    op({ key: "btc", type: "CRYPTO", day: "2026-01-01", side: "SELL", qty: 1, eur: 300, kind: "transfer_out", group: "g2" }),
    op({ key: "eth", type: "CRYPTO", day: "2026-01-01", side: "BUY", qty: 5, eur: 300, kind: "transfer_in", group: "g2" }),
  ]);
  assert.equal(sales[0].resultEur, 200);
  assert.equal(sales[0].swap, true);
});

test("regla de los dos meses: la pérdida recomprada no cuenta este año (en proporción)", () => {
  const { sales } = replayFiscal([
    op({ day: "2025-01-01", side: "BUY", qty: 10, eur: 1000 }),
    op({ day: "2026-03-01", side: "SELL", qty: 10, eur: 600 }),
    op({ day: "2026-04-15", side: "BUY", qty: 5, eur: 300 }),
  ]);
  assert.equal(sales[0].resultEur, -400);
  assert.equal(sales[0].deferredEur, 200);
});

test("cripto: sin regla de los dos meses", () => {
  const { sales } = replayFiscal([
    op({ key: "btc", type: "CRYPTO", day: "2025-01-01", side: "BUY", qty: 1, eur: 1000 }),
    op({ key: "btc", type: "CRYPTO", day: "2026-03-01", side: "SELL", qty: 1, eur: 600 }),
    op({ key: "btc", type: "CRYPTO", day: "2026-03-05", side: "BUY", qty: 1, eur: 600 }),
  ]);
  assert.equal(sales[0].deferredEur, 0);
});

test("crowdfunding: el beneficio es rendimiento del capital (intereses), no ganancia", () => {
  const { sales, crowdfunding } = replayFiscal([
    op({ key: "t1", type: "REAL_ESTATE", day: "2025-01-01", side: "BUY", qty: 1, eur: 1000 }),
    op({ key: "t1", type: "REAL_ESTATE", day: "2026-01-01", side: "SELL", qty: 1, eur: 1100 }),
  ]);
  assert.equal(sales.length, 0);
  assert.equal(crowdfunding[0].grossEur, 100);
});

test("compensación: pérdidas del año contra el 25 % de los intereses; el resto, 4 años", () => {
  const r = offsetYear(2026, -1000, 400, []);
  assert.equal(r.rcmAfter, 300);
  assert.equal(r.baseEur, 300);
  assert.deepEqual(r.pending, [{ year: 2026, kind: "gp", amountEur: 900 }]);
  // Al año siguiente las ganancias se comen la pérdida pendiente.
  const next = offsetYear(2027, 2000, 0, r.pending);
  assert.equal(next.gpAfter, 1100);
  assert.deepEqual(next.pending, []);
  // Más de 4 años: caduca.
  assert.equal(offsetYear(2031, 2000, 0, r.pending).gpAfter, 2000);
});
