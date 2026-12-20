// Offline merge and exhaustive gap complement. Run with the existing TS loader.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { buildDatabase, HUBS } from './src/database.ts';
import { quoteQuery, plannerQuery, plannerQuotes, exactCents } from './collect-quotes.mjs';
import { endpointResolver, matchesRequestedEndpoints } from './station-endpoints.mjs';
import { assessSource, directPlannerOptions, DIRECT_PLANNER_SOURCE } from './source-acceptance.mjs';
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const buildStarted = performance.now();
const inventory = await readJson('tools/njt-fares/station-mapping.json');
const manifest = await readJson('data/build/manifest.json');
assert.equal(manifest.generation, inventory.generation); assert.equal(manifest.network, inventory.network);
const network = JSON.parse(gunzipSync(await readFile('data/build/' + manifest.network)));
assert.deepEqual(network.stops.filter(s => s.agency === 'njt-rail').map(s => [s.id, s.name]).sort(), inventory.stations.map(s => [s.id, s.name]).sort());
const mapping = await readJson('tools/njt-fares/catalog-mapping.json');
const resolveEndpoint = endpointResolver(inventory.stations, mapping.mappings);
const { charts } = await readJson('tools/njt-fares/parsed-fares.json');
const guides = await readJson('tools/njt-fares/guide-fares.json');
const baseline = buildDatabase(charts, inventory.stations);
const database = baseline.database;
const stations = [...inventory.stations].sort((a, b) => a.id.localeCompare(b.id));
const byId = new Map(stations.map(s => [s.id, s]));
const groups = new Map();
for (const m of mapping.mappings) {
  assert.ok(byId.has(m.id) && m.title && m.stationCode);
  const group = groups.get(m.stationCode) ?? []; group.push(m); groups.set(m.stationCode, group);
}
const acrlIds = new Set(['njt-rail:9','njt-rail:2','njt-rail:38','njt-rail:56','njt-rail:8','njt-rail:71','njt-rail:28','njt-rail:124','njt-rail:126']);
const sourceDocuments = {};
const records = [];
const pairSources = {};
const alternatives = {};
const comparisons = [];
const sourceCounts = {};
const addedCounts = {};
const shadowPrices = structuredClone(database.fares);
const shadowSources = {};
function record(item) {
  assert.ok(byId.has(item.from) && byId.has(item.to) && item.from !== item.to);
  assert.ok(Number.isSafeInteger(item.cents) && item.cents > 0);
  const id = records.length;
  records.push(item);
  sourceCounts[item.kind] = (sourceCounts[item.kind] ?? 0) + 1;
  const old = shadowPrices[item.from]?.[item.to];
  if (old !== undefined) {
    comparisons.push({ from: item.from, to: item.to, selected: Math.round(old * 100), candidate: item.cents,
      selectedEvidence: shadowSources[item.from]?.[item.to], candidateEvidence: id, same: Math.round(old * 100) === item.cents,
      comparisonBasis: 'Ungated evidence selection; not an accepted database fare' });
    if (Math.round(old * 100) !== item.cents) ((alternatives[item.from] ??= {})[item.to] ??= []).push(id);
    return;
  }
  (shadowPrices[item.from] ??= {})[item.to] = item.cents / 100;
  (shadowSources[item.from] ??= {})[item.to] = id;
}
// Baseline is already priced; seed selected provenance without altering a cent.
for (const chart of charts) sourceDocuments['pdf:' + chart.title] = { url: chart.url, title: chart.titleText,
  retrievedAt: chart.metadata.requestedAt, sha256: chart.metadata.sha256, direction: 'explicit to/from', effectiveFrom: '2026-07-01' };
for (const e of baseline.evidence) {
  const id = records.length;
  records.push({ from: e.origin, to: e.destination, cents: e.cents, source: 'pdf:' + e.chart,
    kind: 'hub/ACRL PDFs', label: e.label, section: e.section, condition: e.condition });
  (pairSources[e.origin] ??= {})[e.destination] = id;
  (shadowSources[e.origin] ??= {})[e.destination] = id;
}
sourceCounts['hub/ACRL PDFs'] = baseline.evidence.length;
addedCounts['hub/ACRL PDFs'] = baseline.evidence.length;
for (const conflict of baseline.mismatches) for (const [from, to] of [[conflict.conditional.origin, conflict.conditional.destination], [conflict.conditional.destination, conflict.conditional.origin]]) {
  record({ from, to, cents: conflict.conditional.cents, source: 'pdf:' + conflict.conditional.chart, kind: 'hub/ACRL PDF alternatives',
    label: conflict.conditional.label, condition: conflict.conditional.condition });
}
for (const doc of guides.documents) sourceDocuments[doc.id] = doc;
for (const q of guides.quotes) record({ ...q, kind: 'July 2026 rider guides' });
const checkedResponses = new Map();
let lookupCount = 0, noQuoteCount = 0, processed = 0;
const rejectedQuotes = [];
const directRecords = [];
const directStats = { responsesWithDirect: 0, inconsistentResponses: 0, mappedCodePairs: 0, endpointRejectedOptions: 0 };
const requestManifest = { date: '10/12/2026', modes: {} };
for (const mode of ['schedule', 'planner']) {
  let collection;
  try { collection = await readJson(`data/njt-fares/collected-${mode}-quotes.json`); }
  catch (e) { if (e.code !== 'ENOENT') throw e; continue; }
  assert.equal(collection.date, '10/12/2026');
  if (mode === 'planner') processed = collection.results.length;
  const byResponse = new Map();
  for (const q of collection.results) {
    const list = byResponse.get(q.responseKey) ?? []; list.push(q); byResponse.set(q.responseKey, list);
  }
  requestManifest.modes[mode] = [...byResponse].map(([key, rows]) => ({ key,
    pairs: [...rows].sort((a, b) => Number(a.alias.slice(1)) - Number(b.alias.slice(1))).map(q => [q.fromCode, q.toCode]) }));
  for (const q of collection.results) {
    const fromGroup = groups.get(q.fromCode), toGroup = groups.get(q.toCode);
    assert.ok(fromGroup && toGroup && q.fromCode !== q.toCode);
    if (!checkedResponses.has(q.responseKey)) {
      const requestRows = byResponse.get(q.responseKey).sort((a, b) => Number(a.alias.slice(1)) - Number(b.alias.slice(1)));
      requestRows.forEach((r, i) => assert.equal(r.alias, `p${i}`));
      const query = (mode === 'planner' ? plannerQuery : quoteQuery)(requestRows.map(r => [{ title: r.fromTitle }, { title: r.toTitle }]), collection.date);
      assert.equal(createHash('sha256').update(JSON.stringify({ url: 'https://www.njtransit.com/api/graphql/graphql', body: JSON.stringify({ query }) })).digest('hex'), q.responseKey);
      const metadata = await readJson(`data/njt-fares/${q.responseKey}.json`);
      const body = await readFile(`data/njt-fares/${q.responseKey}.bin`);
      assert.equal(metadata.status, 200); assert.equal(metadata.blocked, false);
      assert.equal(createHash('sha256').update(body).digest('hex'), metadata.sha256);
      checkedResponses.set(q.responseKey, JSON.parse(body));
      sourceDocuments[q.responseKey] = { url: metadata.url, method: metadata.method, retrievedAt: metadata.requestedAt,
        requestedAt: metadata.requestedAt,
        sha256: metadata.sha256, query: mode === 'planner' ? 'getTripPlannerSchedule; Rail Only CTR; 10:00 AM; 10/12/2026' : 'getSchedule; 10/12/2026',
        direction: 'direct ordered query; reverse collected separately', collector: 'tools/njt-fares/collect-quotes.mjs' };
    }
    const response = checkedResponses.get(q.responseKey).data[q.alias];
    assert.equal(q.sha256, sourceDocuments[q.responseKey].sha256);
    assert.equal(q.requestedAt, sourceDocuments[q.responseKey].requestedAt);
    const rawOptions = mode === 'planner' ? plannerQuotes(response) : [];
    const sourceCents = mode === 'planner' ? rawOptions[0]?.cents ?? null : response?.fare?.showMessage === false ? exactCents(response.fare.regularFare) : null;
    assert.equal(q.cents, sourceCents); lookupCount++;
    const options = rawOptions.filter(o => matchesRequestedEndpoints(o, q.fromCode, q.toCode, resolveEndpoint));
    const direct = directPlannerOptions(rawOptions);
    if (direct.hasDirect) directStats.responsesWithDirect++;
    if (!direct.consistent) {
      directStats.inconsistentResponses++;
      rejectedQuotes.push({ fromCode: q.fromCode, toCode: q.toCode, source: q.responseKey, alias: q.alias,
        cents: direct.prices, reason: 'Direct single-train options disagree within this response; none accepted.' });
    }
    const mappedDirect = direct.options.filter(o => matchesRequestedEndpoints(o, q.fromCode, q.toCode, resolveEndpoint));
    directStats.endpointRejectedOptions += direct.options.length - mappedDirect.length;
    if (mappedDirect.length) directStats.mappedCodePairs++;
    for (const candidate of rawOptions.filter(o => !matchesRequestedEndpoints(o, q.fromCode, q.toCode, resolveEndpoint))) {
      rejectedQuotes.push({ fromCode: q.fromCode, toCode: q.toCode, source: q.responseKey, alias: q.alias,
        itineraryIndex: candidate.index, cents: candidate.cents, route: candidate.route,
        reason: 'Returned boarding/alighting endpoints differ from or do not unambiguously map to the requested station pair; not accepted as that ticket fare.' });
    }
    // Philadelphia schedule scalars can omit SEPTA, per the site's own UI.
    const crossSystem = acrlIds.has(fromGroup[0].id) !== acrlIds.has(toGroup[0].id);
    const cents = mode === 'planner' ? options[0]?.cents ?? null : sourceCents;
    if (cents === null) noQuoteCount++;
    for (const from of fromGroup) for (const to of toGroup) {
      if (cents === null) continue;
      // Keep each different published amount. Duplicate same-response same-price
      // itineraries remain in the hashed raw response; do not bloat provenance.
      // Reproduce the earlier ungated selection only for the disagreement audit.
      // No API quote is accepted here; the source-wide gate below controls fares.
      const candidates = mode === 'planner' ? [...new Map([...options].reverse().map(o => [o.cents, o])).values()].sort((a, b) => a.cents - b.cents || a.index - b.index) : [{ cents, index: null, route: null }];
      for (const candidate of candidates) {
        record({ from: from.id, to: to.id, cents: candidate.cents, source: q.responseKey, kind: mode === 'planner' ? 'public rail-only trip planner' : 'public schedule API',
          alias: q.alias, itineraryIndex: candidate.index, route: candidate.route,
          fareDetails: mode === 'planner' ? response[candidate.index].fare.fareDetails : null,
          scalarFare: mode === 'schedule' ? response.fare : null,
          rejectionReason: mode === 'planner' ? (candidate.route.length > 1 ?
            'Multi-leg planner totals are per-leg accounting, not the station-to-station ticket price.' :
            'Full-planner diagnostic only; direct-source acceptance is assessed separately.') :
            'Schedule scalar source fails agreement and does not establish routing.',
          exclusion: crossSystem && mode === 'schedule' ? 'Cross-system scalar can omit SEPTA' : null,
          condition: candidate.route ? 'Unverified planner amount for the recorded route, 10:00 AM on 2026-10-12; ticket product/count not established' : null });
      }
      if (mappedDirect.length) {
        const candidate = mappedDirect[0];
        directRecords.push({ from: from.id, to: to.id, cents: candidate.cents, source: q.responseKey,
          sourceId: 'njt-planner-direct', kind: DIRECT_PLANNER_SOURCE,
          fromCode: q.fromCode, toCode: q.toCode,
          sha256: q.sha256, requestedAt: q.requestedAt, alias: q.alias,
          itineraryIndex: candidate.index, itineraryIndexes: mappedDirect.map(o => o.index), route: candidate.route,
          fareDetails: response[candidate.index].fare.fareDetails,
          condition: `Quoted for a direct single-train journey: ${candidate.route[0].from} to ${candidate.route[0].to} (${candidate.route[0].line}). Use the quoted total without adding per-leg fares or airport fees.` });
      }
    }
  }
}
// Append the new subset after existing evidence to preserve historical indexes.
for (const item of directRecords) record(item);
// Gate full source categories against the original PDF floor, using unique
// ordered pairs and every distinct price, without duplicate-trip weighting.
const pdfRecords = records.filter(r => r.kind === 'hub/ACRL PDFs');
const validation = {};
for (const kind of ['July 2026 rider guides', 'public schedule API', 'public rail-only trip planner']) {
  const candidates = records.flatMap((r, evidence) => r.kind === kind ? [{ ...r, evidence }] : []);
  const semantics = kind === 'July 2026 rider guides';
  validation[kind] = assessSource(candidates, pdfRecords, semantics);
  validation[kind].decisionReason = semantics ? 'Printed current adult one-way cells; direction, platform, route and airport fee retained.' :
    'Evidence only: fails the 99% source-wide PDF agreement gate; cached fields do not establish one adult origin-destination ticket and its applicable routing.';
}
// Official primary fares win in document order. Conditional printed fares are
// still compared/listed, but are not interchangeable reference prices for the
// direct-source gate (Waterfront, Secaucus and airport route/fee restrictions).
const officialPrimary = new Map();
for (const item of records) {
  if (!['hub/ACRL PDFs', 'July 2026 rider guides'].includes(item.kind)) continue;
  if (item.kind === 'July 2026 rider guides' && !validation[item.kind].accepted) continue;
  const key = item.from + '/' + item.to;
  if (!officialPrimary.has(key)) officialPrimary.set(key, item);
}
const directCandidates = records.flatMap((r, evidence) => r.kind === DIRECT_PLANNER_SOURCE ? [{ ...r, evidence }] : []);
const alternativePairs = new Set(records.filter(r => r.kind === 'hub/ACRL PDF alternatives').map(r => r.from + '/' + r.to));
const conditionedOfficial = r => Boolean(r.condition || database.fareConditions[r.from]?.[r.to] || alternativePairs.has(r.from + '/' + r.to));
validation[DIRECT_PLANNER_SOURCE] = assessSource(directCandidates, [...officialPrimary.values()].filter(r => !conditionedOfficial(r)), true);
validation[DIRECT_PLANNER_SOURCE].referenceBasis = 'Official PDF/guide primary fares without route/fee conditions; conditioned overlaps reported separately.';
validation[DIRECT_PLANNER_SOURCE].decisionReason = 'Exactly one rail route segment, positive literal price, all direct options in each response share that price; quoted direction only; official PDF/guide fares always win.';
validation[DIRECT_PLANNER_SOURCE].conditionedOverlap = assessSource(directCandidates, [...officialPrimary.values()].filter(conditionedOfficial), true);
validation[DIRECT_PLANNER_SOURCE].allOfficialOverlap = assessSource(directCandidates, [...officialPrimary.values()], true);
validation[DIRECT_PLANNER_SOURCE].accepted &&= validation[DIRECT_PLANNER_SOURCE].allOfficialOverlap.passesAgreement;
for (const [id, item] of records.entries()) {
  item.accepted = item.kind.startsWith('hub/ACRL PDF') || Boolean(validation[item.kind]?.accepted);
  if (!item.accepted || database.fares[item.from]?.[item.to] !== undefined) continue;
  (database.fares[item.from] ??= {})[item.to] = item.cents / 100;
  (pairSources[item.from] ??= {})[item.to] = id;
  if (item.condition) (database.fareConditions[item.from] ??= {})[item.to] = item.condition;
  addedCounts[item.kind] = (addedCounts[item.kind] ?? 0) + 1;
}
// Conflicting PDF routes are valid printed alternatives, never interchangeable
// prices. Keep them separate from the primary map and name both routes plainly.
database.conditionalFareAlternatives = {};
const printedAlternatives = {};
for (const [id, item] of records.entries()) {
  if (item.kind !== 'hub/ACRL PDF alternatives') continue;
  assert.ok([item.from, item.to].includes('njt-rail:144'));
  const newarkPair = [item.from, item.to].includes('njt-rail:112');
  assert.ok(newarkPair || [item.from, item.to].includes('njt-rail:63'));
  const route = newarkPair ?
    'Travel between Newark Penn and Secaucus Lower Level via Hoboken and the Waterfront Connection, rather than directly to Secaucus Upper Level.' :
    'Travel between Hoboken and Secaucus via Newark Penn and the Waterfront Connection, using Secaucus Upper Level for the Newark Penn train.';
  item.condition = route;
  ((database.conditionalFareAlternatives[item.from] ??= {})[item.to] ??= []).push({ fare: item.cents / 100, condition: route, pairSource: id });
  ((printedAlternatives[item.from] ??= {})[item.to] ??= []).push(id);
  const primaryRoute = newarkPair ? 'a direct train between Newark Penn and Secaucus Upper Level' :
    'a direct train between Hoboken and Secaucus Lower Level';
  (database.fareConditions[item.from] ??= {})[item.to] =
    `Primary $${database.fares[item.from][item.to].toFixed(2)} fare requires ${primaryRoute}. The separate $${(item.cents / 100).toFixed(2)} printed alternative requires: ${route}`;
}
for (const rows of Object.values(database.fareConditions)) for (const [to, value] of Object.entries(rows)) {
  if (value === 'via Waterfront Connection') rows[to] = 'Travel via the Waterfront Connection between Newark Penn and Hoboken, rather than transferring at Secaucus.';
}
// Dated guides explicitly permit the SAME Hoboken ticket price via Secaucus in
// the Hoboken-bound direction. Preserve that route permission without mirroring.
for (const [id, item] of records.entries()) {
  if (!item.accepted || item.kind !== 'July 2026 rider guides' || item.to !== 'njt-rail:63' || !item.condition) continue;
  const primary = database.fareConditions[item.from]?.[item.to];
  if (!primary?.startsWith('Travel via the Waterfront Connection') ||
      Math.round(database.fares[item.from][item.to] * 100) !== item.cents) continue;
  database.fareConditions[item.from][item.to] = primary + ' Alternatively, ' + item.condition;
  ((printedAlternatives[item.from] ??= {})[item.to] ??= []).push(id);
}
const selectedDocuments = new Set(Object.values(pairSources).flatMap(row => Object.values(row)).map(id => records[id].source));
database.source = [...new Set([...selectedDocuments].map(id => sourceDocuments[id].url))];
database.retrievedAt = [...selectedDocuments].map(id => sourceDocuments[id].retrievedAt).sort().at(-1);
// Keep Amendment 1's explicit coverage tag for the original floor; quantitative
// pairCoverage describes the broader Amendment 2 collection without changing it.
database.coverage = 'hubs';
database.$comment = 'NJ TRANSIT rail adult one-way fares bought before boarding, from official July 2026 PDFs/guides and validated direct single-train planner itineraries. Official fares win. Multi-leg planner totals and schedule scalars are rejected evidence only. Missing means unknown. Preserve fareConditions and conditionalFareAlternatives: route-dependent prices apply only to matching itineraries. pairSources indexes tools/njt-fares/quote-evidence.json. No reverse, zone, distance or percentage inference. Compiled API IDs. See docs/reports/njt-fares-2026-10.md.';
database.pairSources = pairSources;
database.evidenceFile = 'tools/njt-fares/quote-evidence.json';
database.fareAlternatives = printedAlternatives;
database.symmetric = false; // No NJT source establishes reciprocity for planner quotes or one-direction guides.
const missing = [], reasons = {}, found = [];
for (const from of stations) for (const to of stations) {
  if (from.id === to.id) continue;
  if (database.fares[from.id]?.[to.id] === undefined) {
    missing.push([from.id, to.id, from.name, to.name]);
    reasons[from.id + '/' + to.id] =
      (groups.get('10')?.some(s => s.id === from.id) && groups.get('10')?.some(s => s.id === to.id) ?
        'Both compiled Secaucus levels use one public station code; no distinct level-to-level quote or printed fare.' :
        'No official PDF/guide fare or consistent direct single-train planner quote for this direction in the cache. Trips that need a change of trains, with neither end a published hub, lack a through-ticket quote: the planner prices them per leg, not as one ticket. Point-to-point web ticketing blocks automated access (HTTP 403). No reverse fare inferred.');
  } else {
    const reference = pairSources[from.id]?.[to.id];
    assert.ok(Number.isInteger(reference));
    assert.equal(records[reference].cents, Math.round(database.fares[from.id][to.id] * 100));
    found.push([from.id, to.id]);
  }
}
assert.equal(found.length + missing.length, stations.length * (stations.length - 1));
assert.equal(new Set(missing.map(r => r[0] + '/' + r[1])).size, missing.length);
database.pairCoverage = { scope: 'official hub/ACRL and dated rider-guide PDFs plus consistent direct single-train planner quotes; multi-leg and schedule quotes excluded',
  found: found.length, missing: missing.length, expected: found.length + missing.length };
const bySource = {};
for (const [from, to] of found) {
  const item = records[pairSources[from][to]];
  bySource[item.kind] = (bySource[item.kind] ?? 0) + 1;
}
const discrepancies = comparisons.filter(c => !c.same);
await writeFile('tools/njt-fares/quote-evidence.json', '{\n  "sourceDocuments": ' + JSON.stringify(sourceDocuments, null, 2).replaceAll('\n', '\n  ') + ',\n  "records": [\n' + records.map(r => '    ' + JSON.stringify(r)).join(',\n') + '\n  ]\n}\n');
await writeFile('tools/njt-fares/source-disagreements.json', JSON.stringify(discrepancies, null, 2) + '\n');
await writeFile('tools/njt-fares/source-validation.json', JSON.stringify({ policy: 'At least 99% of unique overlapping ordered official reference pairs must agree to the cent. Direct planner subset is defined solely by single-train structure and within-response price consistency; both unconditional and all PDF/guide primary overlaps must pass 99%. Official fares always win; conditioned overlaps listed separately. Multi-leg quotes remain rejected.', sources: validation }, null, 2) + '\n');
await writeFile('tools/njt-fares/request-manifest.json', '{\n  "date": ' + JSON.stringify(requestManifest.date) + ',\n  "modes": {\n' +
  Object.entries(requestManifest.modes).map(([mode, requests]) => `    ${JSON.stringify(mode)}: [\n${requests.map(r => '      ' + JSON.stringify(r)).join(',\n')}\n    ]`).join(',\n') + '\n  }\n}\n');
await writeFile('tools/njt-fares/rejected-planner-quotes.json', '[\n' + rejectedQuotes.map(r => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n');
await writeFile('docs/reports/njt-fares-gaps-2026-10.json', '[\n' + missing.map(r => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n');
await writeFile('tools/njt-fares/gap-reasons.json', JSON.stringify(reasons, null, 2) + '\n');
// Compact large maps one origin per line; retain readable source metadata.
const compactMaps = new Set(['fares', 'fareConditions', 'pairSources', 'fareAlternatives', 'conditionalFareAlternatives']);
const blocks = Object.entries(database).map(([key, value]) => compactMaps.has(key) ?
  `  ${JSON.stringify(key)}: {\n${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([origin, rows]) => `    ${JSON.stringify(origin)}: ${JSON.stringify(Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b))))}`).join(',\n')}\n  }` :
  `  ${JSON.stringify(key)}: ${JSON.stringify(value, null, 2).replaceAll('\n', '\n  ')}`);
await writeFile('config/fares/njt-rail.json', '{\n' + blocks.join(',\n') + '\n}\n');
const summary = { stations: stations.length, stationCodes: groups.size, expected: found.length + missing.length,
  found: found.length, missing: missing.length, selectedBySource: bySource, sourceEvidenceCounts: sourceCounts, addedBySource: addedCounts,
  lookupCount, noQuoteCount, plannerProcessed: processed, plannerExpected: groups.size * (groups.size - 1),
  comparisons: comparisons.length, discrepancies: discrepancies.length, sourceAcceptance: Object.fromEntries(Object.entries(validation).map(([k, v]) => [k, { ...v, disagreements: v.disagreements.length }])),
  rejectedPlannerItineraries: rejectedQuotes.length, symmetric: database.symmetric,
  directPlanner: directStats,
  retrievedAt: database.retrievedAt, conditionalPairs: Object.values(database.fareConditions).reduce((n, r) => n + Object.keys(r).length, 0),
  hubs: HUBS.map(id => ({ id, name: byId.get(id).name, missingFromHub: missing.filter(r => r[0] === id), missingToHub: missing.filter(r => r[1] === id) })),
  buildRuntimeSeconds: Number(((performance.now() - buildStarted) / 1000).toFixed(3)) };
await writeFile('tools/njt-fares/survey-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ ...summary, hubs: summary.hubs.map(h => ({ name: h.name, missingFromHub: h.missingFromHub.length, missingToHub: h.missingToHub.length })) }, null, 2));
