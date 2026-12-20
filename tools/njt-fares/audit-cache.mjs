// Read-only network audit and trimmed semantic examples, all from cached bytes.
// Writes reviewable evidence; never calls fetch or the public client.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { plannerQuotes } from './collect-quotes.mjs';
const dir = 'data/njt-fares';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const responses = [], frontendEvidence = [];
for (const file of await readdir(dir)) {
  if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
  const metadata = await json(`${dir}/${file}`);
  if (!metadata.url || !metadata.requestedAt || !metadata.status) continue;
  responses.push({ key: file.slice(0, 64), ...metadata });
  if (!/_nuxt.*\.js$/.test(metadata.url)) continue;
  const bytes = await readFile(`${dir}/${file.replace('.json', '.bin')}`);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
  const text = bytes.toString('utf8');
  // Capture the published presentation, not a guessed API-product contract.
  for (const token of ['One Way', 'regular:e.legregularfare', 'legregularfarexfer', 'SEPTA']) {
    const at = text.indexOf(token);
    if (at >= 0 && /regularFare|legregularfare/.test(text)) frontendEvidence.push({
      url: metadata.url, responseKey: file.slice(0, 64), sha256: metadata.sha256,
      token, snippet: text.slice(Math.max(0, at - 100), at + 220) });
  }
}
const amendment2 = responses.filter(r => r.requestedAt >= '2026-10-12T06:03:00.000Z');
function requestsStats(rows) {
  const byHost = {}, byStatus = {};
  const times = rows.map(r => Date.parse(r.requestedAt)).sort((a, b) => a - b);
  const intervals = times.slice(1).map((t, i) => (t - times[i]) / 1000).sort((a, b) => a - b);
  for (const r of rows) {
    const host = new URL(r.url).hostname;
    byHost[host] = (byHost[host] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  }
  return { responseRecords: rows.length, byHost, byStatus,
    firstRequestedAt: new Date(times[0]).toISOString(), lastRequestedAt: new Date(times.at(-1)).toISOString(),
    startSpanSeconds: (times.at(-1) - times[0]) / 1000,
    minimumStartIntervalSeconds: intervals[0], medianStartIntervalSeconds: intervals[Math.floor(intervals.length / 2)],
    p90StartIntervalSeconds: intervals[Math.floor(intervals.length * 0.9)] };
}
const collection = await json(`${dir}/collected-planner-quotes.json`);
const cache = new Map();
const metrics = { eligibleRailItineraries: 0, multiLegRailItineraries: 0, multiLegWithOnePositiveComponent: 0,
  multiLegWithMultiplePositiveComponents: 0, componentTotalsAgree: 0, componentTotalsDisagree: 0 };
const examples = [];
for (const q of collection.results) {
  if (!cache.has(q.responseKey)) {
    const bytes = await readFile(`${dir}/${q.responseKey}.bin`);
    const metadata = await json(`${dir}/${q.responseKey}.json`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
    cache.set(q.responseKey, JSON.parse(bytes));
  }
  const trips = cache.get(q.responseKey).data[q.alias];
  for (const option of plannerQuotes(trips)) {
    const raw = trips[option.index];
    metrics.eligibleRailItineraries++;
    const components = raw.fare.fareDetails;
    // Diagnostic arithmetic only: no sum is ever used to create a fare.
    const componentCents = components.map(c => /^\d+\.\d{2}$/.test(c.legregularfare) ?
      Number(c.legregularfare.split('.')[0]) * 100 + Number(c.legregularfare.split('.')[1]) : NaN);
    const positive = componentCents.filter(c => c > 0).length;
    const total = componentCents.reduce((n, c) => n + c, 0);
    metrics[total === option.cents ? 'componentTotalsAgree' : 'componentTotalsDisagree']++;
    if (option.route.length > 1) {
      metrics.multiLegRailItineraries++;
      if (positive === 1) metrics.multiLegWithOnePositiveComponent++;
      if (positive > 1) metrics.multiLegWithMultiplePositiveComponents++;
    }
    const label = q.fromTitle === 'Newark Penn Station' && q.toTitle === 'Secaucus Junction Station' ? 'direct Secaucus quote' :
      q.fromTitle === 'Aberdeen Matawan Station' && q.toTitle === 'Newark Broad Street Station' ? 'three rail legs, one positive component' :
      q.fromTitle === 'New Brunswick Station' && q.toTitle === 'Newark Penn Station' && option.route.length > 1 && option.cents === 605 ? 'New Brunswick to Newark Penn: missing first-leg fare' :
      q.fromTitle === 'Princeton Junction Station' && q.toTitle === 'Jersey Avenue Station (Northeast Corridor)' ? 'two rail legs, two positive components' : null;
    if (label && !examples.some(e => e.label === label)) examples.push({ label,
      origin: q.fromTitle, destination: q.toTitle, responseKey: q.responseKey, alias: q.alias,
      itineraryIndex: option.index, requestedAt: q.requestedAt, sha256: q.sha256,
      raw: { fare: raw.fare, legs: raw.legs.filter(l => l.offStopDescription) } });
  }
}
assert.equal(examples.length, 4);
const schedule = await json(`${dir}/collected-schedule-quotes.json`);
const audit = {
  allCachedRequests: requestsStats(responses), amendment2Requests: requestsStats(amendment2),
  newRequestsThisReview: 0,
  countDefinition: 'One cached HTTP response metadata record per request identity, including discovery/probes/errors; aliases are station-pair lookups, not extra HTTP requests. Start intervals do not prove response-finish pacing. No-response failures cannot be counted from response records.',
  interruption: 'The earlier run was interrupted once and resumed using cached responses.',
  planner: { lookups: collection.results.length, expected: collection.expected,
    uniqueCodePairs: new Set(collection.results.map(q => q.fromCode + '/' + q.toCode)).size,
    responseKeys: new Set(collection.results.map(q => q.responseKey)).size, ...metrics },
  schedule: { lookups: schedule.results.length, expected: schedule.expected,
    uniqueCodePairs: new Set(schedule.results.map(q => q.fromCode + '/' + q.toCode)).size,
    responseKeys: new Set(schedule.results.map(q => q.responseKey)).size,
    positiveScalarQuotes: schedule.results.filter(q => q.cents !== null).length },
  frontendEvidence, examples,
  interpretation: {
    product: 'Schedule frontend displays regularFare as One Way / Regular alongside Reduced and pass products. Planner frontend displays the aggregate regularFare and per-route legregularfare. Adult/regular display intent is supported; a ticket SKU and ticket count are not returned in the cached selection.',
    total: 'regularFare is the itinerary-wide displayed amount, not each leg price. fareDetails contains per-route accounting components; a zero component is not proof of a free separately issued ticket. Both collapsed and additive rail components occur.',
    routing: 'Planner prices belong to returned boarding/alighting routes. Schedule scalar selections contain no legs or via restrictions, so route cannot be established from those bytes.',
    conditions: 'Search date 10/12/2026 and departure 10:00 AM select trips. No peak/off-peak flag, effective fare date, onboard surcharge flag or ticket-count field was requested/returned. Do not infer any of these from amounts or zero components.',
    decision: 'Direct single-train planner options with one consistent positive price are assessed as a separate source against unconditional official PDF/guide fares. Multi-leg totals and schedule scalars remain rejected evidence; official fares win.'
  }
};
await writeFile('tools/njt-fares/cache-audit.json', JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ all: audit.allCachedRequests, amendment2: audit.amendment2Requests, planner: audit.planner, schedule: audit.schedule }, null, 2));
