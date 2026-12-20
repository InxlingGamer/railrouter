import { test, expect } from '@playwright/test';
import { ORIGIN, searches, skipReason, type Manifest, type Search, type Station } from './plan';
import { checkCard, checkTimeline, readCard, readTimeline, terminalState, withoutAlerts, type Card, type Finding, type Timeline } from './ui';

export interface Record {
  search: Search;
  startedAt: string;
  status: 'pending' | 'passed' | 'failed' | 'skipped';
  skippedReason?: string;
  generation: string | null;
  observedGenerations: string[];
  coverage: Manifest['coverage'] | null;
  cards: Card[];
  timeline?: Timeline;
  outcome?: string;
  pageText?: string;
  findings: Finding[];
  health: { consoleErrors: string[]; pageErrors: string[]; csp: string[]; validatorRejected: string[] };
}

let manifest: Manifest | undefined;
let stations: Station[] = [];
let setupError: string | undefined;

test.beforeAll(async ({ request }) => {
  try {
    const response = await request.get(`${ORIGIN}/data/manifest.json`, { timeout: 15_000 });
    if (!response.ok()) throw new Error(`Production manifest HTTP ${response.status()}`);
    const value = await response.json() as Manifest;
    if (!value.generation || !value.coverage || !value.days || !value.stations) throw new Error('Unexpected production manifest schema');
    manifest = value;
    const stationUrl = new URL(value.stations, `${ORIGIN}/data/`);
    if (stationUrl.origin !== ORIGIN) throw new Error('Station index points outside production');
    const stationResponse = await request.get(stationUrl.href, { timeout: 15_000 });
    if (!stationResponse.ok()) throw new Error(`Production station index HTTP ${stationResponse.status()}`);
    const index = await stationResponse.json() as { generation: string; stations: Station[] };
    if (index.generation !== manifest.generation || !Array.isArray(index.stations)) throw new Error('Station index generation/schema mismatch');
    stations = index.stations;
  } catch (error) {
    setupError = error instanceof Error ? error.message : String(error);
  }
});

for (const search of searches(Date.parse(process.env.C27_RUN_AT ?? new Date().toISOString()))) {
  test(`${search.id}: ${search.journey.from} → ${search.journey.to} ${search.mode} ${search.date} ${search.time} fold=${search.fold}`, async ({ page }, testInfo) => {
    const record: Record = {
      search, startedAt: new Date().toISOString(), status: 'pending',
      generation: manifest?.generation ?? null, observedGenerations: [], coverage: manifest?.coverage ?? null,
      cards: [], findings: [], health: { consoleErrors: [], pageErrors: [], csp: [], validatorRejected: [] },
    };
    try {
      if (setupError || !manifest) throw new Error(setupError ?? 'Production manifest unavailable');
      for (const id of [search.journey.from, search.journey.to]) {
        if (!stations.some((station) => station.id === id)) throw new Error(`Station id ${id} is missing from production generation ${manifest.generation}`);
      }
      const reason = skipReason(search, manifest, stations);
      if (reason) {
        record.status = 'skipped';
        record.skippedReason = reason;
        testInfo.annotations.push({ type: 'coverage-skip', description: reason });
        // Persist before test.skip throws its control-flow exception.
        await testInfo.attach('journey-record', { body: JSON.stringify(record), contentType: 'application/json' });
        test.skip(true, reason);
      }

      // Unconditional even after a failed test replaces the worker: no module-level rate clock.
      // Contexts/pages are fresh per test, with no pins or other app writes by this suite.
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      page.on('console', (message) => {
        const text = message.text();
        if (message.type() === 'error') record.health.consoleErrors.push(text);
        if (/Content.Security.Policy|violates.*directive/i.test(text)) record.health.csp.push(text);
        if (text.includes('[RailRouter] validator rejected')) record.health.validatorRejected.push(text);
      });
      page.on('pageerror', (error) => record.health.pageErrors.push(error.message));
      await page.exposeFunction('__c27Csp', (text: string) => record.health.csp.push(text));
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const emit = (window as unknown as { __c27Csp: (text: string) => Promise<void> }).__c27Csp;
          void emit(`${event.effectiveDirective}: ${event.blockedURI} (${event.disposition})`);
        });
      });
      const manifestReads: Promise<void>[] = [];
      page.on('response', (response) => {
        if (response.url().split('?')[0] !== `${ORIGIN}/data/manifest.json`) return;
        manifestReads.push(response.json().then((value: { generation?: string }) => {
          if (value.generation && !record.observedGenerations.includes(value.generation)) record.observedGenerations.push(value.generation);
        }).catch(() => { record.findings.push({ invariant: 'production-generation', detail: 'Could not read the page manifest response' }); }));
      });

      await page.goto(search.url, { waitUntil: 'domcontentloaded' });
      record.outcome = await terminalState(page);
      // Check restored controls too: silently ignored share parameters must not yield false passes.
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue(search.date);
      await expect(page.getByLabel('Time', { exact: true })).toHaveValue(search.time);
      await expect(page.getByRole('radio', { name: search.mode === 'depart' ? 'Depart at' : 'Arrive by', exact: true })).toHaveAttribute('aria-checked', 'true');
      if (search.slot.startsWith('dst')) {
        await expect(page.getByRole('combobox', { name: 'Repeated 1 AM hour', exact: true })).toHaveValue(search.fold === 2 ? 'second' : 'first');
      }
      for (const [label, id] of [['From', search.journey.from], ['To', search.journey.to]] as const) {
        await expect(page.getByRole('combobox', { name: label, exact: true })).toHaveValue(stations.find((s) => s.id === id)!.name);
      }
      if (record.outcome === 'cards') {
        const articles = page.getByRole('article');
        for (let index = 0; index < await articles.count(); index++) {
          const card = await readCard(articles.nth(index));
          record.cards.push(card);
          record.findings.push(...checkCard(card, search, index, Date.parse(record.startedAt)));
        }
        record.timeline = await readTimeline(articles.first());
        record.findings.push(...checkTimeline(record.timeline, record.cards[0]!, search));
        if (search.expectNoService) record.findings.push({ invariant: 'expected-no-service', detail: 'Disconnected rail pair returned itinerary cards' });
      } else if (record.outcome === 'error' || record.outcome === 'unavailable') {
        record.findings.push({ invariant: 'page-state', detail: `Terminal state: ${record.outcome}` });
      } else if (!search.expectNoService) {
        // Service changes are investigated; no train times or availability are hard-coded.
        testInfo.annotations.push({ type: 'no-service', description: search.url });
      }
      await page.waitForTimeout(500); // Let immediately queued health events reach the listeners.
      await Promise.all(manifestReads);
      record.pageText = await page.locator('body').innerText();
      // Agency alert notes quote the agency verbatim (they can mention buses or "couldn't"); judge the app's own text.
      const appText = await page.locator('body').evaluate(withoutAlerts);
      if (/Couldn't|Something went wrong|Search failed:|timetables were just updated/i.test(appText)) record.findings.push({ invariant: 'page-state', detail: 'Rendered error text; see pageText' });
      if (/\bbus\b/i.test(appText)) record.findings.push({ invariant: 'rail-only', detail: 'Rendered page contains bus outside agency alerts; see pageText' });
      if (record.observedGenerations.some((generation) => generation !== record.generation)) {
        record.findings.push({ invariant: 'production-generation', detail: `Generation changed: ${record.generation} → ${record.observedGenerations.join(', ')}` });
      }
    } catch (error) {
      if (record.status === 'skipped') throw error;
      record.findings.push({ invariant: /Timeout/i.test(String(error)) ? 'timeout' : 'search-or-extraction', detail: error instanceof Error ? error.message : String(error) });
      record.pageText ??= await page.locator('body').innerText({ timeout: 1_000 }).catch(() => 'Page text unavailable');
    } finally {
      if (record.status !== 'skipped') {
        for (const [invariant, values] of Object.entries(record.health)) {
          for (const detail of new Set(values)) record.findings.push({ invariant, detail });
        }
        record.status = record.findings.length ? 'failed' : 'passed';
        await testInfo.attach('journey-record', { body: JSON.stringify(record), contentType: 'application/json' });
      }
    }
    expect(record.findings, search.url).toEqual([]);
  });
}
