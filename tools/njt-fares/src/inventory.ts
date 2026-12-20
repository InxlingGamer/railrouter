import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { GtfsZip } from '../../../packages/pipeline/src/gtfs-zip.ts';
import type { Station } from './mapping.ts';
import { mapStation } from './mapping.ts';

const manifest = JSON.parse(await readFile('data/build/manifest.json', 'utf8')) as { network: string; generation: string };
const network = JSON.parse(gunzipSync(await readFile('data/build/' + manifest.network)).toString('utf8')) as {
  stops: (Station & { agency: string })[];
};
const zip = await GtfsZip.open('data/raw/njt-rail.zip');
try {
  // Explicit allow-list for the PUBLIC feed, whose route IDs differ from the API feed.
  const allowed = new Set(['ATLC', 'BNTN', 'BNTNM', 'MNBN', 'MNBNP', 'MNE', 'MNEG', 'MRL', 'NEC', 'NJCL', 'NJCLL', 'PASC', 'PRIN', 'RARV']);
  const railRoutes = new Set((await zip.readAll('routes.txt')).filter(r =>
    allowed.has(r['route_short_name'] ?? '') && ['2', '113'].includes(r['route_type'] ?? '')).map(r => r['route_id']));
  const railTrips = new Set((await zip.readAll('trips.txt')).filter(r =>
    railRoutes.has(r['route_id']) && !/\bbus\b/i.test(r['trip_headsign'] ?? '')).map(r => r['trip_id']));
  const railStopIds = new Set<string>();
  const acrlTrips = new Set((await zip.readAll('trips.txt')).filter(r => r['route_id'] === '1' && railTrips.has(r['trip_id'])).map(r => r['trip_id']));
  const acrlStopIds = new Set<string>();
  for await (const r of zip.rows('stop_times.txt')) {
    if (railTrips.has(r['trip_id']) && r['stop_id']) railStopIds.add(r['stop_id']);
    if (acrlTrips.has(r['trip_id']) && r['stop_id']) acrlStopIds.add(r['stop_id']);
  }
  const raw = (await zip.readAll('stops.txt')).filter(r => railStopIds.has(r['stop_id'] ?? ''));
  const stations: Station[] = raw.map(r => ({ id: r['stop_id'] ?? '', name: r['stop_name'] ?? '',
    code: r['stop_code'] ?? '', lat: Number(r['stop_lat']), lon: Number(r['stop_lon']) }));
  const mappings = network.stops.filter(s => s.agency === 'njt-rail').map(s => mapStation(s, stations));
  const mappedPublicIds = new Set(mappings.map(s => s.publicStopId));
  const result = { generation: manifest.generation, network: manifest.network, publicRailStations: stations.length,
    publicAcrlStopIds: [...acrlStopIds].sort(), publicStationsAbsentFromBuild: stations.filter(s => !mappedPublicIds.has(s.id)), stations: mappings };
  await writeFile('tools/njt-fares/station-mapping.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ compiledStations: mappings.length, publicRailStations: stations.length,
    matched: mappings.filter(s => !s.reason).length, unmatched: mappings.filter(s => s.reason) }, null, 2));
} finally { zip.close(); }
