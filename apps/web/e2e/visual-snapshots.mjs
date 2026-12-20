// Visual snapshots for the Frosted Rim redesign (ADR-010): before/after sets with the same file names.
// Not part of the E2E gate. Run after `corepack pnpm --filter @railrouter/web build`:
//   node apps/web/e2e/visual-snapshots.mjs <out-dir> [only-prefix…]
// Serves the real static export (out/) with the E2E server, so the relay and map tiles are blocked:
// every time shown is scheduled timetable data. The clock is fixed to tomorrow 07:35 New York time.
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startStaticServer } from './static-server.mjs';

const [outArg, ...only] = process.argv.slice(2);
if (!outArg) throw new Error('usage: node visual-snapshots.mjs <out-dir> [only-prefix…]');
const outDir = resolve(outArg);
await mkdir(outDir, { recursive: true });

const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;
const VIEW = { d: { width: 1440, height: 900 }, t: { width: 768, height: 1024 }, m: { width: 390, height: 844 }, s: { width: 320, height: 640 } };

function nyDate(offset = 1) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (kind) => Number(parts.find((p) => p.type === kind).value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day') + offset)).toISOString().slice(0, 10);
}
function nyInstant(date, hhmm) {
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${date}T12:00:00Z`)).find((p) => p.type === 'timeZoneName').value;
  return new Date(`${date}T${hhmm}:00${zone.replace('GMT', '')}`);
}
const DATE = nyDate();
const NOW = nyInstant(DATE, '07:35');
const link = (from, to, time = '08:00', extra = '') => `/?${new URLSearchParams({ from, to, mode: 'depart', at: `${DATE}T${time}` })}${extra}`;
const RESULTS = link('njt-rb', 'bellmore');
const JOURNEY = link('ninth-st-congress', 'bellmore', '07:45');

const server = await startStaticServer(PORT);
const browser = await chromium.launch();
const want = (name) => only.length === 0 || only.some((p) => name.startsWith(p));

// Chromium inherits the OS "reduce transparency" preference (e.g. Windows with transparency effects
// off), which shows the solid fallback. Snapshot the default frost unless RR_SOLID=1.
async function frost(p) {
  if (process.env.RR_SOLID) return;
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] });
}

async function page(view, scheme, { storage, late = false } = {}) {
  const context = await browser.newContext({ viewport: VIEW[view], colorScheme: scheme, deviceScaleFactor: 1, serviceWorkers: 'allow' });
  await context.route('**/*', (route) => (new URL(route.request().url()).origin === BASE ? route.continue() : route.abort('blockedbyclient')));
  const p = await context.newPage();
  // A CDP session opened before context.setOffline() breaks the offline reload: the offline job applies it late.
  if (!late) await frost(p);
  await p.clock.setFixedTime(NOW);
  await context.addInitScript(([theme, entries]) => {
    if (sessionStorage.getItem('rr-shot-init')) return;
    sessionStorage.setItem('rr-shot-init', '1');
    localStorage.clear();
    localStorage.setItem('rr-theme', theme);
    for (const [k, v] of entries) localStorage.setItem(k, v);
  }, [scheme, Object.entries(storage ?? {})]);
  return p;
}
const settle = (p) => p.waitForTimeout(900);
async function results(p) {
  await p.getByRole('article').first().waitFor();
  await settle(p);
}
async function shot(p, name, fullPage = true) {
  await p.screenshot({ path: resolve(outDir, `${name}.png`), fullPage });
  console.log(name);
}

const jobs = [];
for (const view of ['d', 't', 'm', 's']) for (const scheme of ['light', 'dark']) {
  const tag = `${view}-${scheme}`;
  jobs.push([`home-${tag}`, async () => {
    const p = await page(view, scheme, { storage: { 'rr-recents': JSON.stringify([{ fromId: 'hoboken', toId: 'ny-penn', at: NOW.getTime() - 3600e3 }]) } });
    await p.goto('/'.replace(/^/, BASE));
    await p.getByRole('combobox', { name: 'From', exact: true }).waitFor();
    await settle(p);
    await shot(p, `home-${tag}`);
  }]);
  jobs.push([`pins-${tag}`, async () => {
    const p = await page(view, scheme, { storage: { 'rr-pins': JSON.stringify([{ fromId: 'njt-rb', toId: 'bellmore' }, { fromId: 'hoboken', toId: 'ny-penn' }]) } });
    await p.goto(BASE + '/');
    await p.getByRole('combobox', { name: 'From', exact: true }).waitFor();
    await p.waitForTimeout(2500);
    await shot(p, `pins-${tag}`);
  }]);
  jobs.push([`results-${tag}`, async () => {
    const p = await page(view, scheme);
    await p.goto(BASE + RESULTS);
    await results(p);
    await shot(p, `results-${tag}`);
  }]);
  jobs.push([`noservice-${tag}`, async () => {
    const p = await page(view, scheme);
    await p.goto(BASE + link('union-nj', 'bellmore', '08:00', '&xfer=0'));
    await p.getByText('No rail connection found', { exact: true }).waitFor();
    await settle(p);
    await shot(p, `noservice-${tag}`);
  }]);
  jobs.push([`journey-${tag}`, async () => {
    const p = await page(view, scheme);
    await p.goto(BASE + JOURNEY);
    await results(p);
    const card = p.getByRole('article').first();
    const start = card.getByRole('button', { name: 'Start journey', exact: true });
    if (!(await start.isVisible())) await card.getByRole('button', { expanded: false }).first().click();
    await start.click();
    await p.getByRole('heading', { level: 1, name: 'Journey to Bellmore', exact: true }).waitFor();
    await settle(p);
    await shot(p, `journey-${tag}`);
    await p.getByRole('button', { name: 'Back', exact: false }).first().click();
    await p.getByRole('article').first().waitFor();
    await settle(p);
    await shot(p, `journeybar-${tag}`, false);
  }]);
  jobs.push([`map-${tag}`, async () => {
    const p = await page(view, scheme);
    await p.goto(BASE + RESULTS);
    await results(p);
    await p.getByRole('article').first().getByRole('button', { name: 'Show on map', exact: true }).click();
    await p.getByRole('complementary', { name: 'Route map' }).waitFor();
    await settle(p);
    await shot(p, `map-${tag}`, false);
  }]);
}
for (const scheme of ['light', 'dark']) {
  jobs.push([`editopen-m-${scheme}`, async () => {
    const p = await page('m', scheme);
    await p.goto(BASE + RESULTS);
    await results(p);
    const edit = p.getByRole('button', { name: /^(Edit|Close) search$/ });
    await edit.click();
    await expect(edit).toHaveAttribute('aria-expanded', 'true');
    await expect(p.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
    await expect(p.getByRole('combobox', { name: 'To', exact: true })).toBeVisible();
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await settle(p);
    await shot(p, `editopen-m-${scheme}`, false);
  }]);
  jobs.push([`dropdown-m-${scheme}`, async () => {
    const p = await page('m', scheme);
    await p.goto(BASE + '/');
    const from = p.getByRole('combobox', { name: 'From', exact: true });
    await from.fill('Hob');
    await p.getByRole('option').first().waitFor();
    await settle(p);
    await shot(p, `dropdown-m-${scheme}`, false);
  }]);
  jobs.push([`offline-m-${scheme}`, async () => {
    const p = await page('m', scheme, { late: true });
    await p.goto(BASE + RESULTS);
    await results(p);
    await p.evaluate(async () => { await navigator.serviceWorker.ready; });
    for (let i = 0; i < 40 && !(await p.evaluate(() => !!navigator.serviceWorker.controller)); i++) await p.waitForTimeout(250);
    await p.waitForTimeout(4000);
    await p.context().setOffline(true);
    await p.reload();
    await p.getByText('Offline · scheduled times only.', { exact: true }).waitFor();
    await frost(p);
    await results(p);
    await shot(p, `offline-m-${scheme}`, false);
  }]);
}
jobs.push(['switch-m-light', async () => {
  const p = await page('m', 'light');
  await p.goto(BASE + RESULTS);
  await results(p);
  const cards = p.getByRole('article');
  await cards.nth(1).getByRole('button').first().click();
  await expect(cards.nth(1).getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
  await expect(cards.first().getByRole('button').first()).toHaveAttribute('aria-expanded', 'false');
  await settle(p);
  await shot(p, 'switch-m-light');
}]);
jobs.push(['expand-mid-m', async () => {
  const p = await page('m', 'light');
  await p.goto(BASE + RESULTS);
  await results(p);
  const second = p.getByRole('article').nth(1);
  await second.scrollIntoViewIfNeeded();
  await second.getByRole('button', { expanded: false }).first().click();
  await p.waitForTimeout(60);
  await shot(p, 'expand-mid-m', false);
}]);

let failed = 0;
for (const [name, run] of jobs) {
  if (!want(name)) continue;
  try { await run(); } catch (e) { failed++; console.error(`FAILED ${name}: ${e.message.split('\n')[0]}`); }
}
await Promise.all(browser.contexts().map((c) => c.close()));
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
