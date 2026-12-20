// Frame timing for the main UI animations (not part of the E2E gate). Run after a site build:
//   node apps/web/e2e/motion-perf.mjs [label] [runs]
// Chromium stand-in for a phone: 390×844 at DPR 3, 4× CPU throttling, dark theme, the frost forced on
// (this PC prefers reduced transparency). It is NOT iOS WebKit: use it to compare builds, not as an
// iPhone frame rate. The static export is served through request interception; MapLibre tiles come
// from OpenFreeMap over the network (the relay stays blocked, so every time is scheduled data).
// Prints per scenario: the motion phase (while CSS animations run: duration, dropped frames > 25 ms,
// p95 frame time), the longest frame after motion ends, whole-window dropped frames, and main-thread
// time. Env: RR_OUT=<build dir> (compare builds), RR_ONLY=<name prefixes>, RR_CSS=<css> (ablation),
// RR_TRACE=1 (per-frame intervals; settle-phase frames in brackets).
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [label = 'run', runsArg = '3'] = process.argv.slice(2);
const RUNS = Number(runsArg);
const OUT = process.env.RR_OUT ? resolve(process.env.RR_OUT) : resolve(fileURLToPath(new URL('../out/', import.meta.url)));
const BASE = 'http://perf.railrouter.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/octet-stream' };
const TILE_HOSTS = ['tiles.openfreemap.org'];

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
// Red Bank → Bellmore: several cards, 3–4 rides each (long pill rows, long timelines).
const RESULTS = `${BASE}/?${new URLSearchParams({ from: 'njt-rb', to: 'bellmore', mode: 'depart', at: `${DATE}T08:00` })}`;

const browser = await chromium.launch();

async function open() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, colorScheme: 'dark', serviceWorkers: 'block', isMobile: true, hasTouch: true });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === BASE) {
      const path = decodeURIComponent(url.pathname);
      let file = resolve(OUT, `.${path === '/' ? '/index.html' : path}`);
      if (!extname(file)) file += '.html';
      try {
        return await route.fulfill({ status: 200, body: await readFile(file), headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });
      } catch {
        return route.fulfill({ status: 404, body: '' });
      }
    }
    if (TILE_HOSTS.includes(url.hostname)) return route.continue();
    return route.abort('blockedbyclient');
  });
  await context.addInitScript(() => {
    if (sessionStorage.getItem('rr-perf-init')) return;
    sessionStorage.setItem('rr-perf-init', '1');
    localStorage.clear();
    localStorage.setItem('rr-theme', 'dark');
  });
  // RR_INIT: extra init script for experiments (runs before page scripts).
  if (process.env.RR_INIT) await context.addInitScript(process.env.RR_INIT);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await cdp.send('Performance.enable');
  await page.clock.setFixedTime(NOW);
  await page.goto(RESULTS);
  await page.locator('article').first().waitFor();
  // RR_CSS: extra CSS for ablation experiments (e.g. switch one technique off).
  if (process.env.RR_CSS) await page.addStyleTag({ content: process.env.RR_CSS });
  await page.waitForTimeout(1200);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return { context, page, cdp };
}

const METRICS = ['LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration', 'TaskDuration', 'LayoutCount'];
async function metrics(cdp) {
  const { metrics: list } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(list.filter((m) => METRICS.includes(m.name)).map((m) => [m.name, m.value]));
}

/**
 * Run `action`, then record rAF frames for `ms`. The motion phase runs from the action until the
 * last frame on which a CSS animation/transition was running; the settle phase is the rest of the
 * window (one-off repaints after motion ends land there, not in the motion figures). MapLibre
 * camera moves are not CSS animations, so map camera scenarios only have whole-window figures.
 */
async function measure(page, cdp, action, ms = 900) {
  await page.evaluate(() => {
    window.__frames = [];
    const tick = (t) => {
      // Time-based only: the header's scroll-linked frost reports "running" whenever the page is scrolled.
      window.__frames.push([t, document.getAnimations().some((a) => a.playState === 'running' && a.timeline === document.timeline)]);
      if (window.__frames.length < 2000) window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  const before = await metrics(cdp);
  const t0 = await page.evaluate(() => performance.now());
  await action();
  await page.waitForTimeout(ms);
  const after = await metrics(cdp);
  const frames = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__frames; });
  const gapsOf = (list) => list.slice(1).map(([t], i) => t - list[i][0]);
  const stats = (gaps) => {
    const sorted = [...gaps].sort((a, b) => a - b);
    return { dropped: gaps.filter((g) => g > 25).length, p95: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] ?? NaN, max: sorted.at(-1) ?? NaN };
  };
  const window0 = frames.filter(([t]) => t >= t0);
  const lastMoving = window0.findLastIndex(([, moving]) => moving);
  const motion = lastMoving > 0 ? window0.slice(0, lastMoving + 1) : [];
  const settle = lastMoving > 0 ? window0.slice(lastMoving) : window0;
  if (process.env.RR_TRACE) console.log(`trace ${gapsOf(window0).map((g, i) => (i < lastMoving ? Math.round(g) : `[${Math.round(g)}]`)).join(' ')}`);
  const m = stats(gapsOf(motion));
  const w = stats(gapsOf(window0));
  return {
    motionMs: motion.length > 1 ? motion.at(-1)[0] - motion[0][0] : NaN,
    motionDropped: motion.length > 1 ? m.dropped : NaN,
    motionP95: motion.length > 1 ? m.p95 : NaN,
    settleMax: stats(gapsOf(settle)).max,
    dropped: w.dropped,
    p95: w.p95,
    taskMs: (after.TaskDuration - before.TaskDuration) * 1000,
    scriptMs: (after.ScriptDuration - before.ScriptDuration) * 1000,
    styleLayoutMs: (after.RecalcStyleDuration - before.RecalcStyleDuration + after.LayoutDuration - before.LayoutDuration) * 1000,
    layouts: after.LayoutCount - before.LayoutCount,
  };
}

const head = (i) => (p) => p.locator('.rr-card-head').nth(i).click();
const SCENARIOS = [
  ['card switch (1→2, anchored)', head(1)],
  ['card close', head(1)],
  ['card open', head(0)],
  ['scroll results', async (p) => { for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 180); await p.waitForTimeout(60); } }],
  ['map open', (p) => p.getByRole('button', { name: 'Show on map' }).first().click(), 1500],
  ['map collapse', (p) => p.getByRole('button', { name: 'Collapse map' }).click()],
  ['map expand', (p) => p.getByRole('button', { name: 'Expand map' }).click()],
  ['map focus leg', (p) => p.getByRole('button', { name: /^Show the .* ride on the map$/ }).nth(1).click(), 1100],
  ['map whole trip', (p) => p.getByRole('button', { name: 'Whole trip' }).click(), 1100],
];

// RR_ONLY: comma-separated scenario name prefixes.
const ONLY = process.env.RR_ONLY?.split(',');
const RUN = ONLY ? SCENARIOS.filter(([name]) => ONLY.some((o) => name.startsWith(o))) : SCENARIOS;
const all = new Map(RUN.map(([name]) => [name, []]));
for (let run = 0; run < RUNS; run++) {
  const { context, page, cdp } = await open();
  await page.mouse.move(195, 400);
  for (const [name, action, ms] of RUN) {
    try {
      if (name === 'map collapse') await page.waitForTimeout(2500); // tiles + style settle first
      all.get(name).push(await measure(page, cdp, () => action(page), ms));
      await page.waitForTimeout(400);
    } catch (e) {
      console.warn(`${name}: ${e.message.split('\n')[0]}`);
    }
  }
  await context.close();
}
await browser.close();

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const f = (n, d = 0) => (Number.isFinite(n) ? n.toFixed(d) : '–');
console.log(`\n${label}: medians of ${RUNS} runs (390×844 @3x, 4× CPU, dark, frost on)`);
console.log('scenario                     | motion ms | motion dropped>25ms | motion p95 | settle max | window dropped | task ms | script ms | style+layout ms | layouts');
for (const [name, rows] of all) {
  const m = (k) => median(rows.map((r) => r[k]));
  console.log(`${name.padEnd(28)} | ${f(m('motionMs')).padStart(9)} | ${f(m('motionDropped')).padStart(19)} | ${f(m('motionP95'), 1).padStart(10)} | ${f(m('settleMax'), 1).padStart(10)} | ${f(m('dropped')).padStart(14)} | ${f(m('taskMs')).padStart(7)} | ${f(m('scriptMs')).padStart(9)} | ${f(m('styleLayoutMs')).padStart(15)} | ${f(m('layouts')).padStart(7)}`);
}
