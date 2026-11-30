// Tests of the public-server switches (src/server-mode.ts) and of tokens of self-registered users (src/auth.ts).
// Run after `npm run build`: `npm test`. No database: only which requests get through.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.AUTH_SECRET = "test-secret-only-for-tests-0123456789abcdef";
const { integrationGuard, ownerGuard, allowedOrigins } = require("../dist/server-mode");
const { requireUser } = require("../dist/auth");
const { withUser } = require("../dist/prisma");

/** Runs a middleware; resolves with the status sent, or "next" when it lets the request through. */
function run(mw, req, user) {
  return new Promise((resolve) => {
    const res = { status: (code) => ({ json: () => resolve(code) }) };
    const go = () => mw({ header: () => undefined, ...req }, res, () => resolve("next"));
    user ? withUser(user, go) : go();
  });
}

test("INTEGRATIONS=off: Gmail, scan del correo y bancos dan 403; lo demás pasa", async () => {
  process.env.INTEGRATIONS = "off";
  for (const path of ["/api/v2/gmail/status", "/api/v2/gmail/callback", "/api/v2/mail-import/scan", "/api/v2/banking/sync",
                      "/api/v2/banking/connect", "/api/banking/callback", "/api/v2/mail-templates/generate"]) {
    assert.equal(await run(integrationGuard, { path, method: "POST" }), 403, path);
  }
  for (const path of ["/api/v2/banking/transactions", "/api/v2/overview", "/api/v2/mail-import/abc/apply"]) {
    assert.equal(await run(integrationGuard, { path, method: "GET" }), "next", path);
  }
  delete process.env.INTEGRATIONS;
  assert.equal(await run(integrationGuard, { path: "/api/v2/gmail/status", method: "GET" }), "next");
});

test("solo el dueño lanza las actualizaciones de datos compartidos", async () => {
  const req = { path: "/api/v2/sentiment/refresh", method: "POST" };
  assert.equal(await run(ownerGuard, req, "user1"), "next");
  assert.equal(await run(ownerGuard, req, "user2"), 403);
  assert.equal(await run(ownerGuard, req, "u_0123456789abcdef"), 403);
  assert.equal(await run(ownerGuard, { path: "/api/v2/sentiment", method: "GET" }, "user2"), "next");
});

test("CORS: por defecto solo el front local; si no, CORS_ORIGINS", () => {
  delete process.env.CORS_ORIGINS;
  assert.deepEqual(allowedOrigins(), ["http://localhost:4200", "http://127.0.0.1:4200"]);
  process.env.CORS_ORIGINS = "https://quiquealonso.github.io/ , ";
  assert.deepEqual(allowedOrigins(), ["https://quiquealonso.github.io"]);
  delete process.env.CORS_ORIGINS;
});

test("token del usuario demo o con id inventado: 401", async () => {
  const sign = (sub) => `Bearer ${jwt.sign({ sub, name: "x" }, process.env.AUTH_SECRET, { algorithm: "HS256", expiresIn: "1h" })}`;
  for (const sub of ["demo", "u_xyz", "user3", "../user1"]) {
    const status = await new Promise((resolve) => {
      const req = { header: (n) => (n.toLowerCase() === "authorization" ? sign(sub) : undefined) };
      requireUser(req, { status: (code) => ({ json: () => resolve(code) }) }, () => resolve("next"));
    });
    assert.equal(status, 401, sub);
  }
});

test("casas de apuestas: el texto del banco dice qué casa es (también por PayPal)", () => {
  const { bettingHouseOf } = require("../dist/betting-auto");
  assert.equal(bettingHouseOf("WINAMAX SPAIN   4281003"), "Winamax");
  assert.equal(bettingHouseOf("PAYPAL *WINAMAX"), "Winamax");
  assert.equal(bettingHouseOf("PAYPAL *BETFAIRINTE BETFA"), "Betfair");
  assert.equal(bettingHouseOf("BET365"), "Bet365");
  assert.equal(bettingHouseOf("MERCADONA VALENCIA"), null);
  assert.equal(bettingHouseOf("Bizum a 888 amigos"), null);
});

test("correos de Winamax: depósitos y retiradas con fecha e importe", () => {
  const { parseWinamaxMail } = require("../dist/betting-auto");
  assert.deepEqual(parseWinamaxMail("Confirmación de depósito", "Has realizado un depósito.\nFecha: 2026-10-12 18:22:11\nImporte: 20,00 €"),
    { type: "DEPOSIT", day: "2026-10-12", amount: 20, method: null });
  assert.deepEqual(parseWinamaxMail("Depósito confirmado ✅", "Fecha: 05/11/2026 10:00:00\nImporte: 1.050,50 €\nMétodo de depósito: Google Pay\n"),
    { type: "DEPOSIT", day: "2026-11-05", amount: 1050.5, method: "Google Pay" });
  assert.equal(parseWinamaxMail("Retirada instantánea validada", "  Fecha: 2026-11-20 09:00:00\n  Importe: 150,00 €").type, "WITHDRAWAL");
  assert.equal(parseWinamaxMail("Sube la temperatura en las mesas", "Fecha: 2026-11-20\nImporte: 5,00 €"), null);
});

test("compraventas en las wallets: una bajada y una subida del mismo dinero (±6 %)", () => {
  const { findSwaps } = require("../dist/wallets");
  const d = (token, diff, priceEur) => ({ chain: "solana", token, diff, priceEur });
  // 100 USDC (≈ 92 €) fuera, 1.000.000 RIBBIT (≈ 90 €) dentro: compraventa.
  assert.deepEqual(findSwaps([d("usdc", -100, 0.92), d("ribbit", 1_000_000, 0.00009)]).map((s) => [s.from, s.to]), [[0, 1]]);
  // Mucha diferencia de valor: no.
  assert.equal(findSwaps([d("usdc", -100, 0.92), d("ribbit", 1_000_000, 0.00005)]).length, 0);
  // La que entra sin precio, siendo la única pareja posible: sí, con el valor de lo que salió.
  const s = findSwaps([d("usdc", -100, 0.92), d("nuevo", 5, 0)]);
  assert.equal(s.length, 1);
  assert.equal(s[0].inEur, null);
  // Dos subidas: se queda con la más parecida en valor.
  assert.equal(findSwaps([d("usdc", -100, 1), d("a", 1, 80), d("b", 1, 99)])[0].to, 2);
});

test("correos de Neverless: depósitos en euros y envíos de cripto", () => {
  const { parseNeverlessMail } = require("../dist/neverless");
  assert.deepEqual(parseNeverlessMail("🔥 Se ha añadido dinero", "Ya está generando\u200e un 4.00% TAE\n 1.000 € ha sido añadido\n Acabas de recibir un depósito de 1.000 € .\n"),
    { kind: "deposit", amountEur: 1000 });
  assert.deepEqual(parseNeverlessMail("Tu transferencia se ha completado", " To: Metamask\n Network: Ethereum\n Sent: ETH 0,12345\n On: 21 November 2026, 12:00 (CET)\n"),
    { kind: "transfer", symbol: "ETH", quantity: 0.12345, day: "2026-11-21", to: "Metamask", network: "Ethereum" });
  assert.equal(parseNeverlessMail("Your app just got better", "nada"), null);
});

test("consentimiento en ventana emergente: la página se cierra sola y guarda el resultado", () => {
  const { finishConsent } = require("../dist/consent-result");
  let html = "";
  finishConsent({ send: (s) => { html = s; } }, "st-1", "usuario1", { ok: true, title: "Gmail conectado", text: "a &amp; b" });
  assert.match(html, /window\.close\(\)/);
  assert.match(html, /finanzasConsent/);
  assert.match(html, /<h2>Gmail conectado<\/h2>/);
});
