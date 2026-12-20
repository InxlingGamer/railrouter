import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AGENCY_IDS, NO_PICKUP, NO_DROP_OFF, CONDITIONAL_PICKUP, CONDITIONAL_DROP_OFF } from '../../../packages/core/src/index.ts';
import { loadFeed, tripsOn, type FeedRules, type FeedData } from '../../../packages/pipeline/src/load-feed.ts';
import { rebaseFeed } from '../../../packages/pipeline/src/rebase-feed.ts';
import { GtfsZip } from '../../../packages/pipeline/src/gtfs-zip.ts';
import { root, work, graphDir, json, sha256, save, type Bundle, type Prepared } from './common.ts';
import { zipFiles, csv } from './zip.ts';

const gtfsTime = (s: number) => `${Math.floor(s / 3600).toString().padStart(2, '0')}:${Math.floor(s % 3600 / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
export async function prepare(bundle: Bundle) {
  await mkdir(graphDir, { recursive: true });
  const config = await json<{ feeds: Record<string, FeedRules> }>(join(root, 'config/agencies.json'));
  const prepared: Prepared = { generation: bundle.manifest.generation, date: bundle.date, dates: bundle.dates, feeds: [], inputs: [], trips: {} };
  // Only the sources actually selected by the current manifest; never accidentally union competing schedules.
  const cache = new Map<string, FeedData>();
  async function source(id: string, ns: string): Promise<FeedData> {
    if (cache.has(id)) return cache.get(id)!;
    const path = join(root, 'data/raw', `${id}.zip`);
    const bytes = await readFile(path);
    const expected = bundle.network.feeds.find((f) => f.id === id);
    if (!expected || sha256(bytes) !== expected.sha256) throw new Error(`Raw feed ${id} differs from compiled bundle; rebuild the bundle before preparing OTP.`);
    const rule = config.feeds[id === 'njt-hblr-api' ? id : ns];
    if (!rule) throw new Error(`No allow-list for ${id}/${ns}`);
    let feed = await loadFeed(id, path, { ...rule, routeTypes: rule.routeTypes.filter((t) => [0, 1, 2, 113].includes(t)) }, bundle.dates);
    if (id === 'njt-hblr-api') feed = rebaseFeed(feed, await source('njt-rail', 'njt-hblr'), { HBLR: '4' });
    prepared.inputs.push({ id, sha256: expected.sha256, fetchedAt: expected.fetchedAt });
    cache.set(id, feed);
    console.log(`${id}: ${feed.trips.length} filtered trips; ${feed.busTripsExcluded} bus substitutions excluded; ${feed.midnightWrapsRepaired} midnight repairs`);
    return feed;
  }
  for (const ns of AGENCY_IDS) {
    const routes = new Map<string, Record<string, unknown>>(), stops = new Map<string, Record<string, unknown>>();
    const trips: Record<string, unknown>[] = [], times: Record<string, unknown>[] = [], calendar: Record<string, unknown>[] = [];
    const stats: Record<string, unknown>[] = [];
    for (const date of bundle.dates) {
      const id = bundle.manifest.days[date]![ns]!.feedId;
      const feed = await source(id, ns);
      const active = new Map(tripsOn(feed, date).map((t) => [`${ns}:${t.tripId}`, t]));
      const day = bundle.days.get(date)!;
      let count = 0;
      for (const pattern of day.patterns) {
        const route = bundle.network.routes[pattern.route]!;
        if (route.agency !== ns) continue;
        const rid = route.id.slice(ns.length + 1), rawRoute = feed.routes.get(rid);
        if (!rawRoute || ![0, 1, 2, 113].includes(rawRoute.routeType)) throw new Error(`Bundle route missing from strict rail filter: ${route.id}`);
        routes.set(rid, { route_id: rid, agency_id: ns, route_short_name: rawRoute.shortName,
          route_long_name: rawRoute.longName, route_type: rawRoute.routeType === 113 ? 2 : rawRoute.routeType,
          route_color: rawRoute.color, route_text_color: rawRoute.textColor });
        for (let row = 0; row < pattern.trips.length; row++) {
          const meta = day.trips[pattern.trips[row]!]!, raw = active.get(meta.id);
          if (!raw) throw new Error(`Bundle trip ${meta.id}@${date} missing in selected raw source ${id}`);
          const tid = `${raw.tripId}~${date}`;
          if (prepared.trips[`${ns}:${tid}`]) throw new Error(`Duplicate trip ${ns}:${tid}`);
          prepared.trips[`${ns}:${tid}`] = { id: meta.id, date };
          trips.push({ route_id: rid, service_id: date, trip_id: tid, trip_headsign: raw.headsign,
            trip_short_name: raw.trainNumber, direction_id: raw.directionId });
          count++;
          for (let x = 0; x < pattern.stops.length; x++) {
            const stop = bundle.network.stops[pattern.stops[x]!]!, sid = stop.id.slice(ns.length + 1);
            const seq = pattern.sequences[x]!, rawPos = [...raw.sequences].indexOf(seq), slot = row * pattern.stops.length + x;
            if (rawPos < 0 || feed.stopIds[raw.stops[rawPos]!] !== sid || raw.arr[rawPos] !== pattern.arrivals[slot] || raw.dep[rawPos] !== pattern.departures[slot]) {
              throw new Error(`Raw timetable differs from bundle: ${meta.id}@${date} stop_sequence ${seq}`);
            }
            const flags = pattern.flags[x]!;
            const pickup = raw.access[rawPos]! & 3, dropoff = raw.access[rawPos]! >> 2;
            if (!!(flags & NO_PICKUP) !== (pickup === 1) || !!(flags & NO_DROP_OFF) !== (dropoff === 1) ||
              !!(flags & CONDITIONAL_PICKUP) !== (pickup >= 2) || !!(flags & CONDITIONAL_DROP_OFF) !== (dropoff >= 2)) throw new Error(`Access flags differ: ${meta.id}/${seq}`);
            const original = feed.stops.get(sid);
            if (!original) throw new Error(`Missing raw stop ${stop.id}`);
            // Keep parent stations/entrances for station navigation; no timing point that the pipeline removed.
            let next: string | undefined = sid;
            while (next && !stops.has(next)) {
              const s = feed.stops.get(next);
              if (!s) throw new Error(`Missing parent ${next}`);
              stops.set(next, { ...s }); next = s.parent_station;
            }
            times.push({ trip_id: tid, stop_id: sid, stop_sequence: seq, arrival_time: gtfsTime(raw.arr[rawPos]!), departure_time: gtfsTime(raw.dep[rawPos]!), pickup_type: pickup, drop_off_type: dropoff });
          }
        }
      }
      calendar.push({ service_id: date, date, exception_type: 1 });
      stats.push({ date, source: id, trips: count });
    }
    const sourceId = bundle.manifest.days[bundle.date]![ns]!.feedId;
    const zip = await GtfsZip.open(join(root, 'data/raw', `${sourceId}.zip`));
    let agency;
    try { agency = (await zip.readAll('agency.txt'))[0]; } finally { zip.close(); }
    if (!agency) throw new Error(`Missing agency.txt in ${sourceId}`);
    const files = {
      'agency.txt': csv([{ ...agency, agency_id: ns, agency_timezone: 'America/New_York' }], ['agency_id', 'agency_name', 'agency_url', 'agency_timezone', 'agency_lang']),
      'routes.txt': csv([...routes.values()], ['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color']),
      'stops.txt': csv([...stops.values()], ['stop_id', 'stop_code', 'stop_name', 'stop_lat', 'stop_lon', 'location_type', 'parent_station', 'wheelchair_boarding']),
      'trips.txt': csv(trips, ['route_id', 'service_id', 'trip_id', 'trip_headsign', 'trip_short_name', 'direction_id']),
      'stop_times.txt': csv(times, ['trip_id', 'stop_id', 'stop_sequence', 'arrival_time', 'departure_time', 'pickup_type', 'drop_off_type']),
      'calendar_dates.txt': csv(calendar, ['service_id', 'date', 'exception_type']),
    };
    const bytes = zipFiles(files), file = `${ns}.gtfs.zip`;
    await writeFile(join(graphDir, file), bytes);
    prepared.feeds.push({ ns, file, sha256: sha256(bytes), trips: trips.length });
    await save(`${ns}-filter-audit.json`, { stats, routes: routes.size, stops: stops.size, stopTimes: times.length,
      excluded: 'Non-rail/non-allow-listed routes, bus headsigns, inactive trips and occurrences omitted by the bundle. No feed transfer shortcuts or block_id interlining.' });
    console.log(`${ns}: wrote ${trips.length} trip instances (${(bytes.length / 1048576).toFixed(1)} MiB)`);
  }
  await save('prepared.json', prepared);
  await writeFile(join(work, 'feed-report.md'), `# OTP feed preparation\n\nGeneration ${prepared.generation}; weekday ${prepared.date}; service dates ${prepared.dates.join(', ')}.\n\nEvery exported trip, stop occurrence, arrival, departure and pickup/dropoff flag was checked against the selected raw feed and bundle. Times are scheduled; fetch times and source hashes are in prepared.json. Route type 113 is represented as OTP rail type 2. Station parent rows retained; shapes, frequencies, pathways, feed transfer shortcuts and block interlining omitted. The pipeline has no block interlining; keeping raw block_id could incorrectly treat NJT train numbers as shared vehicles. OSM supplies independent transfers.\n\n| Namespace | Trip instances | ZIP SHA-256 |\n|---|---:|---|\n${prepared.feeds.map((f) => `| ${f.ns} | ${f.trips} | ${f.sha256} |`).join('\n')}\n`);
  return prepared;
}
