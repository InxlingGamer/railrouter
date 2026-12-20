// Independent delivered-artifact checks. No network and no generator imports.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const db = await json('config/fares/njt-rail.json');
const evidence = await json('tools/njt-fares/quote-evidence.json');
const gaps = await json('docs/reports/njt-fares-gaps-2026-10.json');
const reasons = await json('tools/njt-fares/gap-reasons.json');
const { stations } = await json('tools/njt-fares/station-mapping.json');
const acceptance = await json('tools/njt-fares/source-validation.json');
const directKind = 'NJT trip planner — direct single-train itineraries';
const byId = new Map(stations.map(s => [s.id, s.name]));
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log('PASS ' + name); };
check('every primary fare has selected accepted official or direct evidence with exact cents', () => {
  for (const [from, rows] of Object.entries(db.fares)) for (const [to, price] of Object.entries(rows)) {
    assert.ok(byId.has(from) && byId.has(to) && from !== to);
    const r = evidence.records[db.pairSources[from]?.[to]];
    assert.ok(r && r.accepted && ['hub/ACRL PDFs', 'July 2026 rider guides', directKind].includes(r.kind));
    assert.equal(r.from, from); assert.equal(r.to, to); assert.equal(r.cents, Math.round(price * 100));
  }
});
check('multi-leg planner and schedule diagnostics stay rejected; only direct API source enters fares', () => {
  assert.ok(evidence.records.filter(r => /public .*API|public .*planner/.test(r.kind)).every(r => r.accepted === false));
  assert.ok(evidence.records.filter(r => r.kind === directKind).every(r => r.route.length === 1 && r.cents > 0));
  const misleading = evidence.records.find(r => r.kind === 'public rail-only trip planner' &&
    r.from === 'njt-rail:106' && r.to === 'njt-rail:112' && r.cents === 605 && r.route.length > 1);
  assert.ok(misleading && !misleading.accepted);
  assert.ok(misleading.fareDetails.some(l => l.route === 'NEC' && l.legregularfare === '0.00'));
  assert.ok(misleading.fareDetails.some(l => l.route === 'NJCL' && l.legregularfare === '6.05'));
  assert.equal(db.fares['njt-rail:106']['njt-rail:112'], 11.8);
  assert.ok(db.source.every(url => /\.pdf$/.test(url) || url === 'https://www.njtransit.com/api/graphql/graphql'));
  for (const row of Object.values(db.fareAlternatives)) for (const ids of Object.values(row))
    for (const id of ids) assert.ok(!evidence.records[id].kind.startsWith('public'));
});
check('all official primary fares retain priority over direct planner quotes', () => {
  const firstOfficial = new Map();
  for (const [index, r] of evidence.records.entries()) {
    if (!['hub/ACRL PDFs', 'July 2026 rider guides'].includes(r.kind)) continue;
    const key = r.from + '/' + r.to;
    if (!firstOfficial.has(key)) firstOfficial.set(key, index);
  }
  for (const index of firstOfficial.values()) {
    const r = evidence.records[index];
    assert.equal(db.pairSources[r.from][r.to], index);
  }
});
// Independently read/hash every selected direct response and inspect the raw
// itinerary. Do not rely on the builder's accepted flag or collected options.
const directCache = new Map();
const { mappings } = await json('tools/njt-fares/catalog-mapping.json');
const codeById = new Map(mappings.map(m => [m.id, m.stationCode]));
const collected = await json('data/njt-fares/collected-planner-quotes.json');
const requests = new Map(collected.results.map(q => [q.responseKey + '/' + q.alias, q]));
let selectedDirect = 0;
for (const row of Object.values(db.pairSources)) for (const index of Object.values(row)) {
  const r = evidence.records[index];
  if (r.kind !== directKind) continue;
  selectedDirect++;
  if (!directCache.has(r.source)) {
    const metadata = await json(`data/njt-fares/${r.source}.json`);
    const bytes = await readFile(`data/njt-fares/${r.source}.bin`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
    directCache.set(r.source, { metadata, body: JSON.parse(bytes) });
  }
  const { metadata, body } = directCache.get(r.source);
  assert.equal(r.sha256, metadata.sha256); assert.equal(r.requestedAt, metadata.requestedAt);
  assert.equal(r.sourceId, 'njt-planner-direct');
  assert.equal(evidence.sourceDocuments[r.source].sha256, r.sha256);
  const q = requests.get(r.source + '/' + r.alias);
  assert.equal(codeById.get(r.from), q.fromCode); assert.equal(codeById.get(r.to), q.toCode);
  assert.equal(r.fromCode, q.fromCode); assert.equal(r.toCode, q.toCode);
  const trips = body.data[r.alias];
  const selected = trips[r.itineraryIndex];
  assert.equal(selected.legs.filter(l => l.offStopDescription).length, 1);
  assert.equal(Math.round(Number(selected.fare.regularFare.slice(1)) * 100), r.cents);
  assert.deepEqual(selected.fare.fareDetails, r.fareDetails);
  // Compare every positive direct option, including those after options[0].
  const railRoutes = new Set(['ATLC','BNTN','BNTNM','MNBN','MNBNP','MNE','MNEG','MRL','NEC','NJCL','NJCLL','PASC','PRIN','RARV']);
  const allowed = l => l.routeType === 'C' && railRoutes.has(l.route) && !/\bbus\b/i.test(l.sign ?? '');
  const direct = trips.filter(t => /^\$\d+\.\d{2}$/.test(t.fare?.regularFare) && Number(t.fare.regularFare.slice(1)) > 0 &&
    t.legs?.length && t.fare.fareDetails?.length && t.legs.every(allowed) && t.fare.fareDetails.every(allowed) &&
    t.legs.filter(l => l.offStopDescription).length === 1);
  assert.equal(new Set(direct.map(t => t.fare.regularFare)).size, 1);
  assert.ok(r.itineraryIndexes.every(i => direct.includes(trips[i])));
  assert.match(db.fareConditions[r.from][r.to], /direct single-train/);
}
check('selected direct quotes reproduce raw one-train prices and ordered provenance', () => {
  assert.equal(selectedDirect, 2528);
});
check('the missing JSON is sorted, unique, named and the exact price-map complement', () => {
  const expected = [];
  for (const from of [...stations].sort((a, b) => a.id.localeCompare(b.id)))
    for (const to of [...stations].sort((a, b) => a.id.localeCompare(b.id))) {
      if (from.id !== to.id && db.fares[from.id]?.[to.id] === undefined) expected.push([from.id, to.id, from.name, to.name]);
    }
  assert.deepEqual(gaps, expected); assert.equal(new Set(gaps.map(r => r[0] + '/' + r[1])).size, gaps.length);
  assert.ok(gaps.every(r => reasons[r[0] + '/' + r[1]]));
  assert.equal(Object.keys(reasons).length, gaps.length);
});
check('accepted coverage counts match the final data, never the API quote count', () => {
  const found = Object.values(db.fares).reduce((n, rows) => n + Object.keys(rows).length, 0);
  assert.equal(db.pairCoverage.found, found); assert.equal(db.pairCoverage.missing, gaps.length);
  assert.equal(found + gaps.length, stations.length * (stations.length - 1));
});
check('primary conditions and all printed route alternatives point to existing exact evidence', () => {
  for (const [from, row] of Object.entries(db.fareConditions)) for (const [to, condition] of Object.entries(row)) {
    assert.ok(db.fares[from]?.[to] !== undefined); assert.ok(typeof condition === 'string' && condition.length > 20);
  }
  for (const [from, row] of Object.entries(db.conditionalFareAlternatives)) for (const [to, variants] of Object.entries(row)) {
    for (const variant of variants) {
      const r = evidence.records[variant.pairSource];
      assert.equal(r.kind, 'hub/ACRL PDF alternatives'); assert.equal(r.cents, Math.round(variant.fare * 100));
      assert.equal(r.from, from); assert.equal(r.to, to); assert.match(variant.condition, /Hoboken.*Waterfront Connection/);
      const newarkPair = [from, to].includes('njt-rail:112');
      assert.match(db.fareConditions[from][to], newarkPair ? /Primary \$5\.05.*Newark Penn.*Upper Level/ : /Primary \$3\.65.*Hoboken.*Lower Level/);
      assert.match(variant.condition, newarkPair ? /Lower Level via Hoboken/ : /via Newark Penn/);
      assert.equal(variant.fare, newarkPair ? 3.65 : 5.05);
    }
  }
});
check('direct-source gate passes and rejected diagnostics preserve every PDF mismatch', () => {
  const d = acceptance.sources[directKind];
  assert.equal(d.accepted, true); assert.equal(d.comparedPairs, 343); assert.equal(d.agreeingPairs, 343);
  assert.equal(d.allOfficialOverlap.comparedPairs, 371); assert.equal(d.allOfficialOverlap.agreeingPairs, 369);
  assert.ok(d.allOfficialOverlap.agreementPercent >= 99);
  assert.equal(d.conditionedOverlap.disagreements.length, 2);
  assert.equal(acceptance.sources['July 2026 rider guides'].accepted, true);
  assert.equal(acceptance.sources['July 2026 rider guides'].disagreements.length, 0);
  for (const kind of ['public schedule API', 'public rail-only trip planner']) {
    const s = acceptance.sources[kind]; assert.equal(s.accepted, false); assert.ok(s.agreementPercent < 99);
    for (const d of s.disagreements) {
      const r = evidence.records[d.evidence]; assert.equal(r.kind, kind); assert.equal(r.cents, d.candidateCents);
      assert.ok(!d.expectedCents.includes(d.candidateCents));
    }
  }
});
check('guide route conditions do not mirror the Hoboken-bound Secaucus permission', () => {
  assert.match(db.fareConditions['njt-rail:1']['njt-rail:63'], /Alternatively.*Secaucus/);
  assert.doesNotMatch(db.fareConditions['njt-rail:63']['njt-rail:1'], /Alternatively/);
  assert.equal(db.symmetric, false);
});
check('Secaucus variants remain distinct and airport fee is already included', () => {
  assert.equal(db.fares['njt-rail:112']['njt-rail:144'], 5.05);
  assert.equal(db.conditionalFareAlternatives['njt-rail:112']['njt-rail:144'][0].fare, 3.65);
  assert.equal(db.fares['njt-rail:144']?.['njt-rail:145'], undefined);
  assert.equal(db.fares['njt-rail:145']?.['njt-rail:144'], undefined);
  assert.equal(db.fares['njt-rail:109']['njt-rail:110'], 17.5);
  assert.match(db.fareConditions['njt-rail:109']['njt-rail:110'], /includes.*8\.50/);
  for (const [from, row] of Object.entries(db.fares)) for (const to of Object.keys(row)) {
    if (from === 'njt-rail:110' || to === 'njt-rail:110') {
      const r = evidence.records[db.pairSources[from][to]];
      assert.match(db.fareConditions[from][to], r.kind === directKind ? /quoted total.*airport fees/ : /includes.*8\.50/);
    }
  }
});
console.log(`${checks} final-artifact Node checks passed (not Vitest)`);
