import { GtfsZip } from '../../../packages/pipeline/src/gtfs-zip.ts';
import type { StationMapping } from './mapping.ts';
import { decreasingFares, HUBS } from './database.ts';

/** Fare trends in observed public-GTFS stop order, away from hubs; no invented distances. */
export async function checkFareTrends(stations: readonly StationMapping[], fares: Record<string, Record<string, number>>) {
  const zip = await GtfsZip.open('data/raw/njt-rail.zip');
  try {
    const stationIds = new Map(stations.filter(s => s.publicStopId).map(s => [s.publicStopId ?? '', s.id]));
    const allowed = new Set(['ATLC', 'BNTN', 'BNTNM', 'MNBN', 'MNBNP', 'MNE', 'MNEG', 'MRL', 'NEC', 'NJCL', 'NJCLL', 'PASC', 'PRIN', 'RARV']);
    const routes = new Map((await zip.readAll('routes.txt')).filter(r => allowed.has(r['route_short_name'] ?? '') && ['2', '113'].includes(r['route_type'] ?? '')).map(r => [r['route_id'] ?? '', r['route_short_name'] ?? '']));
    const trips = new Map((await zip.readAll('trips.txt')).filter(t => routes.has(t['route_id'] ?? '') && !/\bbus\b/i.test(t['trip_headsign'] ?? '')).map(t => [t['trip_id'] ?? '', t['route_id'] ?? '']));
    const stops = new Map<string, { id: string; sequence: number }[]>();
    for await (const s of zip.rows('stop_times.txt')) {
      const tripId = s['trip_id'];
      if (!tripId || !trips.has(tripId)) continue;
      const id = stationIds.get(s['stop_id'] ?? '');
      if (!id) continue;
      const row = stops.get(tripId) ?? [];
      row.push({ id, sequence: Number(s['stop_sequence']) }); stops.set(tripId, row);
    }
    const checked = new Set<string>();
    const flags = new Map<string, { route: string; hub: string; closer: string; farther: string; closerFare: number; fartherFare: number }>();
    const counts: Record<string, number> = {};
    for (const [tripId, sequence] of stops) {
      const routeId = trips.get(tripId);
      const route = routeId === undefined ? undefined : routes.get(routeId);
      if (!route) continue;
      const ids = sequence.sort((a, b) => a.sequence - b.sequence).map(s => s.id);
      for (const hub of [...HUBS, 'njt-rail:9', 'njt-rail:2', 'njt-rail:38', 'njt-rail:56', 'njt-rail:8', 'njt-rail:71', 'njt-rail:28', 'njt-rail:124']) {
        const at = ids.indexOf(hub);
        if (at < 0) continue;
        for (const outward of [ids.slice(at + 1), ids.slice(0, at).reverse()]) {
          const priced = outward.filter(id => fares[hub]?.[id] !== undefined);
          if (priced.length < 2) continue;
          const key = route + '/' + hub + '/' + priced.join(',');
          if (checked.has(key)) continue;
          checked.add(key); counts[route] = (counts[route] ?? 0) + 1;
          for (const flag of decreasingFares(priced, fares[hub] ?? {})) flags.set(route + '/' + hub + '/' + flag.closer + '/' + flag.farther, { route, hub, ...flag });
        }
      }
    }
    return { patternChecks: checked.size, byRoute: counts, outliers: [...flags.values()] };
  } finally { zip.close(); }
}
