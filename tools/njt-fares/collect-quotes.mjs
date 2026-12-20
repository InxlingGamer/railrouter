import assert from 'node:assert/strict';
import { readFile, writeFile, appendFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { request } from './survey.mjs';
export const quoteQuery = (pairs, date) => 'query RailRouterFareSurvey {\n' + pairs.map(([from, to], i) =>
  `p${i}: getSchedule(origin: ${JSON.stringify(from.title)}, destination: ${JSON.stringify(to.title)}, date: ${JSON.stringify(date)}) { fare { regularFare reducedFare showMessage } }`).join('\n') + '\n}';
export const plannerQuery = (pairs, date) => 'query RailRouterFareSurvey {\n' + pairs.map(([from, to], i) =>
  `p${i}: getTripPlannerSchedule(origin: ${JSON.stringify(from.title)}, destination: ${JSON.stringify(to.title)}, timeOption: "D", date: ${JSON.stringify(date)}, time: "10:00 AM", accessible: false, travelMode: "CTR", maxWalkingDistance: "0.25", minimizeTime: "T") { fare { regularFare fareDetails { route routeType sign legregularfare } } legs { routeType route onStopDescription offStopDescription sign } }`).join('\n') + '\n}';
export const railRoutes = new Set(['ATLC', 'BNTN', 'BNTNM', 'MNBN', 'MNBNP', 'MNE', 'MNEG', 'MRL', 'NEC', 'NJCL', 'NJCLL', 'PASC', 'PRIN', 'RARV']);
export function plannerQuotes(itineraries) {
  if (!Array.isArray(itineraries)) return [];
  return itineraries.flatMap((itinerary, index) => {
    const cents = exactCents(itinerary?.fare?.regularFare);
    const legs = itinerary?.legs;
    const details = itinerary?.fare?.fareDetails;
    if (cents === null || !Array.isArray(legs) || !legs.length || !Array.isArray(details) || !details.length) return [];
    const allowed = leg => leg.routeType === 'C' && railRoutes.has(leg.route) && !/\bbus\b/i.test(leg.sign ?? '');
    if (!legs.every(allowed) || !details.every(allowed)) return [];
    return [{ cents, index, regularFare: itinerary.fare.regularFare,
      route: legs.filter(l => l.offStopDescription).map(l => ({ line: l.route, from: l.onStopDescription, to: l.offStopDescription })) }];
  });
}
export const exactCents = value => {
  if (typeof value !== 'string' || !/^\$[0-9]+\.[0-9]{2}$/.test(value)) return null;
  const [dollars, cents] = value.slice(1).split('.');
  const n = Number(dollars) * 100 + Number(cents);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/collect-quotes.mjs')) {
  const limit = Number(process.argv[2] ?? Infinity);
  const mode = process.argv[3] ?? 'schedule';
  assert.ok(['schedule', 'planner'].includes(mode));
  const desiredBatchSize = Number(process.argv[4] ?? 16);
  assert.ok([16, 32].includes(desiredBatchSize));
  const { mappings } = JSON.parse(await readFile('tools/njt-fares/catalog-mapping.json', 'utf8'));
  assert.equal(mappings.length, 164); assert.ok(mappings.every(m => m.title && m.stationCode));
  const unique = [...new Map(mappings.map(m => [m.stationCode, m])).values()].sort((a, b) => a.id.localeCompare(b.id));
  const pairs = unique.flatMap(from => unique.filter(to => to.stationCode !== from.stationCode).map(to => [from, to]));
  const date = '10/12/2026';
  let batchSize = 16;
  const started = Date.now();
  let requested = 0, found = 0, missing = 0;
  const results = [];
  for (let offset = 0; offset < pairs.length && requested < limit; offset += batchSize) {
    batchSize = 16;
    if (desiredBatchSize === 32) {
      // Resume the completed 16-alias prefix from cache without refetching any
      // existing request. New remaining batches may contain up to 32 fields.
      const oldQuery = (mode === 'planner' ? plannerQuery : quoteQuery)(pairs.slice(offset, offset + 16), date);
      const oldKey = createHash('sha256').update(JSON.stringify({ url: 'https://www.njtransit.com/api/graphql/graphql', body: JSON.stringify({ query: oldQuery }) })).digest('hex');
      try { await access(`data/njt-fares/${oldKey}.json`); }
      catch (e) { if (e.code !== 'ENOENT') throw e; batchSize = 32; }
    }
    const batch = pairs.slice(offset, offset + batchSize);
    const query = (mode === 'planner' ? plannerQuery : quoteQuery)(batch, date);
    let r;
    try { r = await request('https://www.njtransit.com/api/graphql/graphql', query); }
    catch (error) {
      await appendFile('data/njt-fares/quote-progress.jsonl', JSON.stringify({ offset, error: error.message, at: new Date().toISOString() }) + '\n');
      console.log('Stopped:', error.message); break;
    }
    requested++;
    if (r.metadata.blocked) { console.log('STOP at access block; no subsequent requests'); break; }
    let response;
    try { response = JSON.parse(r.body); } catch { response = {}; }
    // A rejected operation is not retried with altered identity or larger batches.
    if (!response.data) { console.log('Stopped at rejected operation', r.metadata.status, r.key); break; }
    for (let i = 0; i < batch.length; i++) {
      const [from, to] = batch[i];
      const fare = response.data[`p${i}`]?.fare;
      const options = mode === 'planner' ? plannerQuotes(response.data[`p${i}`]) : [];
      const cents = mode === 'planner' ? options[0]?.cents ?? null : fare?.showMessage === false ? exactCents(fare.regularFare) : null;
      const errors = (response.errors ?? []).filter(e => e.path?.[0] === `p${i}`).map(e => e.message);
      const row = { fromCode: from.stationCode, toCode: to.stationCode, fromTitle: from.title, toTitle: to.title,
        cents, regularFare: mode === 'planner' ? options[0]?.regularFare ?? null : fare?.regularFare ?? null, showMessage: fare?.showMessage ?? null,
        mode, options,
        reason: cents === null ? errors.join('; ') || 'No positive, unqualified adult one-way fare in response' : null,
        responseKey: r.key, alias: `p${i}`, requestedAt: r.metadata.requestedAt, sha256: r.metadata.sha256 };
      results.push(row); cents === null ? missing++ : found++;
    }
    const progress = { offset, processed: results.length, expected: pairs.length, requests: requested, found, missing,
      cached: r.cached, elapsedSeconds: Number(((Date.now() - started) / 1000).toFixed(1)), at: new Date().toISOString() };
    await appendFile('data/njt-fares/quote-progress.jsonl', JSON.stringify(progress) + '\n');
    if (requested % 10 === 0 || requested === 1) console.log(JSON.stringify(progress));
    // Durable progress, rebuilt deterministically from cached responses on rerun.
    if (requested % 20 === 0) await writeFile(`data/njt-fares/collected-${mode}-quotes.json`, JSON.stringify({ date, batchSize: desiredBatchSize, expected: pairs.length, results }, null, 2) + '\n');
  }
  await writeFile(`data/njt-fares/collected-${mode}-quotes.json`, JSON.stringify({ date, batchSize: desiredBatchSize, expected: pairs.length, results }, null, 2) + '\n');
  console.log(JSON.stringify({ processed: results.length, expected: pairs.length, requests: requested, found, missing, elapsedSeconds: (Date.now() - started) / 1000 }));
}
