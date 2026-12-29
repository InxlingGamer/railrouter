// Node 22+ strips these pure TypeScript helpers without launching esbuild or a browser.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JourneyReporter from '../reporter.ts';
import { searches, skipReason } from '../plan.ts';
import { checkCard, checkTimeline, minimumConnection } from '../ui.ts';
import { addDays, clocks, durationMinutes, nextDate, wallCandidates } from '../time.ts';

const base = JSON.parse(readFileSync(new URL('./fixtures/ui.json', import.meta.url), 'utf8'));
const now = Date.parse('2026-10-12T16:00:00Z');
const search = searches(now)[0];
const findings = (patch, request = search) => checkCard({ ...structuredClone(base), ...patch }, request, 0, now);
const has = (items, invariant) => items.some((item) => item.invariant === invariant);
let checks = 0;
function check(name, run) {
  run();
  checks++;
  console.log(`OK ${name}`);
}

check('120 unique searches and two late-night no-service controls', () => {
  const plan = searches(now);
  assert.equal(plan.length, 120);
  assert.equal(new Set(plan.map((s) => s.id)).size, 120);
  assert.equal(plan.filter((s) => s.expectNoService).length, 2);
  assert.equal(new Set(plan.map((s) => s.slot)).size, 6);
  assert.ok(plan.filter((s) => s.slot.startsWith('dst')).some((s) => s.fold === 2));
});
check('fall-back slot is the next first Sunday of November, today included', () => {
  const slot = (at) => searches(Date.parse(at)).find((s) => s.slot.startsWith('dst'));
  assert.equal(slot('2026-10-12T16:00:00Z').slot, 'dst-2026-11-01');
  assert.equal(slot('2026-11-01T16:00:00Z').date, '2026-11-01');
  const later = slot('2026-12-29T17:00:00Z');
  assert.equal(later.slot, 'dst-2027-11-07');
  assert.ok(later.url.includes('at=2027-11-07T01%3A30'));
  assert.equal(slot('2027-11-07T16:00:00Z').date, '2027-11-07');
});
check('calendar date addition through DST and weekend selection', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(nextDate('2026-10-16', false), '2026-10-19');
  assert.equal(nextDate('2026-10-16', true), '2026-10-17');
});
check('both fall-back folds and missing spring-forward hour', () => {
  assert.deepEqual(wallCandidates('2026-11-01', 90), [Date.parse('2026-11-01T05:30:00Z'), Date.parse('2026-11-01T06:30:00Z')]);
  assert.deepEqual(wallCandidates('2026-03-08', 150), []);
  assert.equal(clocks('1:30 AMEST')[0].zone, 'EST');
});
check('minute/hour durations', () => {
  assert.equal(durationMinutes('1 h 5 min'), 65);
  assert.equal(durationMinutes('2 h'), 120);
  assert.equal(durationMinutes('unknown'), null);
});
check('valid displayed card', () => assert.deepEqual(findings({}), []));
check('departure bound rejects an early card', () => assert.ok(has(findings({ clockText: '7:59 AM → 8:29 AM' }), 'depart-bound')));
check('arrival bound rejects a late card', () => assert.ok(has(findings({}, { ...search, mode: 'arrive', atMs: search.atMs + 29 * 60_000 }), 'arrive-bound')));
check('provenance, bus and transfer-count failures', () => {
  assert.ok(has(findings({ provenance: null }), 'provenance'));
  assert.ok(has(findings({ text: 'Synthetic Bus service' }), 'rail-only'));
  assert.ok(has(findings({ transfers: 1 }), 'transfer-count'));
});
check('clock rounding tolerance and inconsistent duration', () => {
  assert.deepEqual(findings({ clockText: '8:00 AM → 8:31 AM' }), []);
  assert.ok(has(findings({ durationMin: 90 }), 'duration-consistency'));
});
check('midnight rollover', () => {
  assert.deepEqual(findings({ clockText: '11:50 PM → 12:20 AM' }), []);
});
check('arrival prior to requested date is not disguised as next-day arrival', () => {
  assert.ok(has(findings({ clockText: '11:50 PM → 12:20 AM' }, { ...search, mode: 'arrive', atMs: search.atMs }), 'arrive-bound'));
});
check('DST elapsed time uses EDT/EST, not clock subtraction', () => {
  const request = { ...search, date: '2026-11-01', atMs: Date.parse('2026-11-01T05:00:00Z') };
  assert.deepEqual(findings({ dayText: 'Sun, Nov 1', clockText: '1:30 AM EDT → 1:15 AM EST', duration: '45 min', durationMin: 45 }, request), []);
});
const card = { ...structuredClone(base) };
checkCard(card, search, 0, now);
const timeline = { text: '', times: ['8:00 AM', '8:30 AM'], connectionsMin: [], connections: [], agencies: [], fare: null };
const changes = (label, minutes) => checkTimeline({ ...timeline, connectionsMin: [minutes], connections: [{ label, minutes }] }, card, search);
check('timeline chronology and missing connections', () => {
  assert.deepEqual(checkTimeline(timeline, card, search), []);
  assert.ok(has(checkTimeline({ ...timeline, times: ['8:30 AM', '8:00 AM'] }, card, search), 'timeline-order'));
  assert.ok(has(checkTimeline(timeline, { ...card, transfers: 1 }, search), 'transfer-floor'));
});
check('same-stop, walking and zero-walk connection minimums', () => {
  assert.deepEqual(changes('Change trains here', 5), []);
  assert.ok(has(changes('Change trains here', 4), 'transfer-floor'));
  // A walk has no five-minute floor: the walk + 2 extra minutes, less 1 for rounding.
  assert.deepEqual(changes('Walk ~1 min to another platform', 3), []);
  assert.deepEqual(changes('Walk ~1 min to another platform', 2), []);
  assert.ok(has(changes('Walk ~1 min to another platform', 1), 'transfer-floor'));
  assert.deepEqual(changes('Walk ~5 min to Penn Station (LIRR)', 6), []);
  assert.ok(has(changes('Walk ~5 min to Penn Station (LIRR)', 5), 'transfer-floor'));
  assert.deepEqual(changes('Change to another platform', 2), []);
  assert.ok(has(changes('Change to Newark (PATH)', 1), 'transfer-floor'));
  for (const label of ['', 'Walk to Newark', 'Stay on board']) {
    assert.equal(minimumConnection(label), undefined);
    assert.ok(has(changes(label, 30), 'transfer-label'));
  }
});
check('coverage skip planning', () => {
  const request = searches(now)[0]; // njt-ez (NJ Transit only) to ny-penn (several agencies).
  const stations = [{ id: request.journey.from, agencies: ['njt-rail'] }, { id: request.journey.to, agencies: ['njt-rail', 'lirr'] }];
  const manifest = {
    coverage: { 'njt-rail-api': { first: '20261012', last: '20261031' } },
    days: { 20261013: { 'njt-rail': { feedId: 'njt-rail-api', coverage: 'full' } } },
  };
  assert.equal(skipReason(request, manifest, stations), undefined);
  assert.equal(skipReason({ ...request, date: '2026-11-01' }, manifest, stations), 'Outside published coverage for njt-rail (njt-rail-api)');
  assert.equal(skipReason(request, { ...manifest, days: {} }, stations), 'No built timetable for njt-rail on 2026-10-13');
});
// The repository root. data/build is gitignored and rebuilt daily, so it may be absent.
const root = new URL('../../../../', import.meta.url);
const manifestUrl = new URL('data/build/manifest.json', root);
if (existsSync(manifestUrl)) {
  check('journey station ids exist in the local data/build', () => {
    const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
    const { stations } = JSON.parse(readFileSync(new URL(`data/build/${manifest.stations}`, root), 'utf8'));
    const ids = searches(now).flatMap((s) => [s.journey.from, s.journey.to]);
    assert.deepEqual([...new Set(ids)].filter((id) => !stations.some((station) => station.id === id)), []);
  });
} else {
  console.log('SKIP journey station ids: no local data/build');
}
check('incremental reporter reads file attachments and preserves failed/skipped links', () => {
  const output = fileURLToPath(new URL('../out/helper-report-check/', import.meta.url));
  mkdirSync(output, { recursive: true });
  const plan = searches(now);
  const test = { id: 'synthetic-failure', title: `${plan[0].id}: synthetic reporter check` };
  const skip = { id: 'synthetic-skip', title: `${plan[1].id}: synthetic reporter skip` };
  const attachment = fileURLToPath(new URL('./fixtures/reporter-record.json', import.meta.url));
  const record = JSON.parse(readFileSync(attachment, 'utf8'));
  const reporter = new JourneyReporter();
  reporter.onBegin({ projects: [{ outputDir: output }] }, { allTests: () => [test, skip] });
  reporter.onTestEnd(test, { status: 'failed', attachments: [{ name: 'journey-record', path: attachment }], errors: [] });
  const skipRecord = { ...record, search: plan[1], status: 'skipped', findings: [], skippedReason: 'Synthetic coverage skip' };
  reporter.onTestEnd(skip, { status: 'skipped', attachments: [{ name: 'journey-record', body: Buffer.from(JSON.stringify(skipRecord)) }], errors: [] });
  reporter.onEnd({ status: 'failed' });
  const files = readdirSync(output).filter((file) => file.endsWith('.json')).sort();
  const json = JSON.parse(readFileSync(`${output}/${files.at(-1)}`, 'utf8'));
  assert.equal(json.counts.failed, 1);
  assert.equal(json.counts.skipped, 1);
  assert.equal(json.entries[0].record.generation, 'synthetic-report-check');
  const md = readFileSync(`${output}/${files.at(-1).replace('.json', '.md')}`, 'utf8');
  assert.ok(md.includes(plan[0].url));
  assert.ok(md.includes('synthetic-invariant'));
  assert.ok(md.includes('Synthetic coverage skip'));
});
console.log(`${checks} helper checks passed; no browser or network requests made.`);
