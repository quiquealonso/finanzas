// Screenshots of the demo for the presentation site (front/site/assets/capturas). Needs the front running
// (npx ng serve) and Playwright with Chromium (any install: PLAYWRIGHT=path/to/node_modules/playwright).
//   node scripts/capturas.mjs [http://localhost:4200]
// Demo data only (invented portfolio): never point it at a real account.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.argv[2] ?? 'http://localhost:4200';
const out = path.join(here, '..', 'site', 'assets', 'capturas');
const pw = process.env.PLAYWRIGHT ? await import(pathToFileURL(path.join(process.env.PLAYWRIGHT, 'index.mjs')).href) : await import('playwright');
const { chromium } = pw.default ?? pw;

// page → file name, and what to wait for before the shot.
const SHOTS = [
  ['resumen', 'resumen', '[data-tour="ov-hero"]'],
  ['activos', 'activos', '[data-tour="hold-list"]'],
  ['calendario', 'calendario', '[data-tour="cal-months"]'],
  ['comparar', 'comparar', '[data-tour="cmp-chart"]'],
  ['fiscalidad', 'fiscalidad', '[data-tour="tax-kpis"]'],
  ['gastos', 'gastos', '[data-tour="spend-cats"]'],
  ['sentimiento', 'sentimiento', '[data-tour="sent-gauge"]'],
  ['distribucion', 'distribucion', '[data-tour="charts-grid"]'],
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark', locale: 'es-ES' });
const page = await ctx.newPage();
await page.goto(base);
await page.evaluate(() => {
  localStorage.setItem('finanzas.demo', '1');
  localStorage.setItem('finanzas.demo.state', JSON.stringify({ tour: { index: 0, done: true } }));
});
for (const [route, name, ready] of SHOTS) {
  await page.goto(`${base}/${route}`);
  await page.waitForSelector(ready, { timeout: 20_000 }).catch(() => console.warn(`  ${route}: sin ${ready}`));
  // Resumen: the 1-year chart (the 1-day one is almost flat).
  if (route === 'resumen') await page.getByRole('button', { name: '1A', exact: true }).click().catch(() => undefined);
  await page.waitForTimeout(2500); // charts measure their width and animate
  await page.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 82 });
  console.log(`  ${name}.jpg`);
}
await browser.close();
