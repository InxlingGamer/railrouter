// Offline rebuild: exact cached PDFs have already been downloaded and parsed.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { buildDatabase, HUBS } from './database.ts';
import type { MappedChart } from './database.ts';
import type { StationMapping, Station } from './mapping.ts';
import { checkFareTrends } from './fare-trends.ts';

const started = performance.now();
const inventory = JSON.parse(await readFile('tools/njt-fares/station-mapping.json', 'utf8')) as {
  generation: string; network: string; publicRailStations: number; publicStationsAbsentFromBuild: Station[]; stations: StationMapping[];
};
const { charts } = JSON.parse(await readFile('tools/njt-fares/parsed-fares.json', 'utf8')) as { charts: MappedChart[] };
assert.equal(charts.length, 4);
const manifest = JSON.parse(await readFile('data/build/manifest.json', 'utf8')) as { generation: string; network: string };
assert.equal(manifest.generation, inventory.generation); assert.equal(manifest.network, inventory.network);
const network = JSON.parse(gunzipSync(await readFile('data/build/' + manifest.network)).toString('utf8')) as { stops: { id: string; agency: string; name: string }[] };
assert.deepEqual(network.stops.filter(s => s.agency === 'njt-rail').map(s => [s.id, s.name]).sort(), inventory.stations.map(s => [s.id, s.name]).sort());
const key = createHash('sha256').update(JSON.stringify({ url: 'https://www.njtransit.com/adjustedfares' })).digest('hex');
const page = await readFile(`data/njt-fares/${key}.bin`, 'utf8');
const pageMetadata = JSON.parse(await readFile(`data/njt-fares/${key}.json`, 'utf8')) as { status: number; sha256: string };
assert.equal(pageMetadata.status, 200); assert.equal(createHash('sha256').update(Buffer.from(page)).digest('hex'), pageMetadata.sha256);
assert.ok(page.includes('Adjusted Fares (Effective July 1, 2026)'));
const { database, evidence, overrides, mismatches, selectedByChart } = buildDatabase(charts, inventory.stations);
const byId = new Map(inventory.stations.map(s => [s.id, s]));
const name = (id: string) => `${byId.get(id)?.name ?? id} (${id})`;
let primaryChecks = 0;
for (const rows of selectedByChart.values()) for (const row of rows) {
  for (const [origin, destination] of [[row.origin, row.destination], [row.destination, row.origin]]) {
    assert.ok(origin && destination);
    assert.equal(Math.round((database.fares[origin]?.[destination] ?? NaN) * 100), row.cents);
    primaryChecks++;
  }
}
for (const [origin, rows] of Object.entries(database.fares)) for (const [destination, price] of Object.entries(rows)) {
  assert.ok(byId.has(origin) && byId.has(destination) && origin !== destination);
  assert.ok(price > 0 && Math.abs(price * 100 - Math.round(price * 100)) < 1e-8);
  assert.equal(database.fares[destination]?.[origin], price);
  assert.ok(evidence.some(e => e.origin === origin && e.destination === destination && e.cents === Math.round(price * 100)));
}
const hubs = HUBS.map(id => ({ id, name: byId.get(id)?.name, priced: Object.keys(database.fares[id] ?? {}).length,
  missing: inventory.stations.filter(s => s.id !== id && database.fares[id]?.[s.id] === undefined).map(s => ({ id: s.id, name: s.name,
    reason: charts.some(c => c.rows.some(r => r.stationIds.includes(s.id) && r.cents === null)) ? 'Metro-North fare referred to external Tables 8-10' :
      s.id === 'njt-rail:110' ? 'Newark Airport and its access fee are not listed in any authorized PDF' :
        ['njt-rail:9', 'njt-rail:2', 'njt-rail:38', 'njt-rail:56', 'njt-rail:8', 'njt-rail:71', 'njt-rail:28', 'njt-rail:124', 'njt-rail:126'].includes(s.id) ? 'ACRL only; no fare between this station and this hub is printed' : 'No printed fare for this hub pair in the four PDFs' })) }));
const unmatched = charts.flatMap(c => c.rows.filter(r => r.mappingReason).map(r => ({ chart: c.title, label: r.station, cents: r.cents, reason: r.mappingReason })));
const acrl = charts.find(c => c.title === 'Atlantic City Rail Line');
assert.equal(acrl?.rows.length, 36);
const trends = await checkFareTrends(inventory.stations, database.fares);
const orderedPairs = Object.values(database.fares).reduce((n, rows) => n + Object.keys(rows).length, 0);
const hubOrdered = evidence.filter(e => HUBS.some(h => h === e.origin || h === e.destination)).length;
const expected = inventory.stations.length * (inventory.stations.length - 1);
const summary = { stations: inventory.stations.length, orderedPairs, expected, hubOrdered,
  expectedHubOrdered: HUBS.length * (inventory.stations.length - 1) * 2 - HUBS.length * (HUBS.length - 1),
  hubs, acrlUnorderedPairs: acrl?.rows.length, primaryChecks, primaryMismatches: 0, unmatched, conditionalConflicts: mismatches,
  printedExceptions: overrides, trends, conditionalOrderedPairs: evidence.filter(e => e.condition).length,
  buildRuntimeSeconds: Number(((performance.now() - started) / 1000).toFixed(3)) };
// Only write the PDF-floor audit; the gated survey builder owns final deliverables.
await writeFile('tools/njt-fares/result-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ orderedPairs, primaryChecks, conditionalConflicts: mismatches.length, trends }, null, 2));
