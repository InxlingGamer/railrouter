import { addDays, fromServiceSeconds, type Network, type Pattern, type ServiceDayTimetable, type TripMeta } from "@railrouter/core";
import type { FeedMessage, MatchResult, RealtimeTripUpdate, TripDescriptor } from "./model.ts";
interface Candidate { date: string; trip: TripMeta; pattern: Pattern; row: number }
/** 24 h in NYCT trip-id units (hundredths of a minute). */
const DAY_HUNDREDTHS = 144000;
const namespace = (feed: string, id: string): string => id.startsWith(`${feed}:`) ? id : `${feed}:${id}`;
/** NYCT suffix: departure in hundredths of a minute, then route/direction/path. */
/**
 * NYCT trip ids: "<origin departure in 1/100 min>_<route>..<path>", e.g. "006000_A..N99R" or "078800_L..S".
 * The direction letter is a dot followed by N/S and then a digit or the end. NYCT's v2 feeds (2026-10)
 * also send ids whose path is a destination name ("027750_7..MAIN ST34"); those carry no direction, which
 * then comes from the NYCT extension (a name like "..SHEA" is never read as a direction).
 */
export function nyctIdentity(id: string): { hundredths: number; direction?: number } | undefined {
  const m = /(?:^|_)(\d{6})_([^_]*)$/.exec(id);
  if (!m) return undefined;
  // Every id in the static timetable and the v1 feeds (8,898, recorded 2026-10-09) has N/S then a digit or the end.
  const letter = /\.([NS])(?=\d|$)/.exec(m[2]!)?.[1];
  return letter ? { hundredths: Number(m[1]), direction: letter === "N" ? 0 : 1 } : { hundredths: Number(m[1]) };
}
/**
 * The trip id's N/S and the NYCT extension must agree. They outrank the generic `direction_id`, which the
 * L feed sets to 0 on southbound trains (observed 2026-10-12: "000200_L..S", NYCT direction SOUTH).
 */
function direction(d: TripDescriptor): number | undefined {
  const encoded = d.tripId ? nyctIdentity(d.tripId)?.direction : undefined;
  const extension = d.nyct?.direction === 1 ? 0 : d.nyct?.direction === 3 ? 1 : undefined;
  const nyct = [encoded, extension].filter((v): v is number => v !== undefined);
  if (new Set(nyct).size > 1) return undefined;
  return nyct[0] ?? d.directionId;
}
function match(feedId: "lirr" | "subway" | "njt-rail", feed: FeedMessage, timetables: readonly ServiceDayTimetable[], network: Network): MatchResult {
  const result: MatchResult = { matched: [], unmatched: [], ambiguous: [] };
  const candidates: Candidate[] = [];
  for (const tt of timetables) {
    if (tt.networkVersion !== network.version) throw new Error("Realtime/static network version mismatch");
    for (const pattern of tt.patterns) for (let row = 0; row < pattern.trips.length; row++) {
      const trip = tt.trips[pattern.trips[row]!]!;
      if (trip.id.startsWith(`${feedId}:`)) candidates.push({ date: tt.date, trip, pattern, row });
    }
  }
  const exact = new Map<string, Candidate[]>(), subway = new Map<string, Candidate[]>();
  const add = (map: Map<string, Candidate[]>, key: string, value: Candidate) => { const list = map.get(key) ?? []; list.push(value); map.set(key, list); };
  for (const c of candidates) {
    add(exact, `${c.date}|${c.trip.id}`, c);
    const id = nyctIdentity(c.trip.id);
    if (id && id.direction !== undefined && id.direction === c.trip.directionId) add(subway, `${c.date}|${c.trip.route}|${id.hundredths}|${id.direction}`, c);
  }
  const knownStops = new Set(network.stops.filter(s => s.agency === feedId).map(s => s.id));
  for (const e of feed.entity) {
    if (!e.tripUpdate || e.isDeleted) continue;
    const u = e.tripUpdate, d = u.trip;
    const reject = (reason: string) => result.unmatched.push({ entityId: e.id, reason });
    if (feed.header.timestamp === undefined || !Number.isSafeInteger(feed.header.timestamp * 1000)) { reject("missing/invalid upstream timestamp"); continue; }
    if (!d.tripId || !d.startDate || !/^\d{8}$/.test(d.startDate)) { reject("missing trip id or service date"); continue; }
    const relationship = d.scheduleRelationship ?? 0;
    if (![0, 1, 3].includes(relationship)) { reject("unsupported trip relationship"); continue; }
    const routes = network.routes.map((route, index) => ({ route, index })).filter(({ route }) => route.agency === feedId && ["rail", "subway", "lightrail"].includes(route.mode) && d.routeId !== undefined && route.id === namespace(feedId, d.routeId));
    const added = relationship === 1;
    let matches: Candidate[] = [];
    if (!added) {
      if (feedId !== "subway") matches = exact.get(`${d.startDate}|${namespace(feedId, d.tripId)}`) ?? [];
      else {
        const id = nyctIdentity(d.tripId), dir = direction(d);
        if (!id || dir === undefined) { reject("invalid/conflicting NYCT departure or direction"); continue; }
        const lookup = (date: string, hundredths: number) => routes.flatMap(({ index }) => subway.get(`${date}|${index}|${hundredths}|${dir}`) ?? []);
        // NYCT dates a train leaving after midnight by the calendar day (start 20261012, "000800" or, for some
        // lines, "144000"), while the static timetable keeps it on the previous service day as 24:08 (144800)
        // or 24:00 (144000). When both days have a candidate (e.g. a 24:00 train every night), the one
        // scheduled nearer the feed's own timestamp is the train running now.
        const sameDay = lookup(d.startDate, id.hundredths);
        const prevDay = lookup(addDays(d.startDate, -1), id.hundredths < DAY_HUNDREDTHS ? id.hundredths + DAY_HUNDREDTHS : id.hundredths);
        const distance = (cs: Candidate[]) => Math.min(...cs.map(c => Math.abs(fromServiceSeconds(c.date, c.pattern.departures[c.row * c.pattern.stops.length]!) - feed.header.timestamp! * 1000)));
        matches = !prevDay.length ? sameDay : !sameDay.length || distance(prevDay) < distance(sameDay) ? prevDay : sameDay;
      }
      if (d.routeId !== undefined) matches = matches.filter(c => routes.some(r => r.index === c.trip.route));
      // Subway direction is already part of the lookup key (see direction()).
      if (feedId !== "subway" && d.directionId !== undefined) matches = matches.filter(c => c.trip.directionId === d.directionId);
      if (matches.length > 1) { result.ambiguous.push({ entityId: e.id, candidates: matches.map(c => c.trip.id) }); continue; }
      if (!matches.length) { reject("no static trip instance"); continue; }
    } else if (routes.length !== 1) { reject("added trip route is not known/allow-listed"); continue; }
    else if (exact.has(`${d.startDate}|${namespace(feedId, d.tripId)}`)) { reject("added trip collides with static instance"); continue; }
    const c = matches[0];
    const stops: RealtimeTripUpdate["stops"] = [];
    let invalid: string | undefined;
    for (const s of u.stopTimeUpdate) {
      const atStop = (i: number) => s.stopId === undefined || network.stops[c!.pattern.stops[i]!]!.id === namespace(feedId, s.stopId);
      let positions = c ? Array.from(c.pattern.stops.keys()).filter(i => atStop(i) && (s.stopSequence === undefined || c.pattern.sequences[i] === s.stopSequence)) : [];
      // NYCT's v2 feeds (2026-10) number stop_sequence along the path the train actually runs, so on a
      // rerouted train it no longer equals the static timetable's. The trip is already identified by its
      // NYCT departure and direction, so place the update by stop id alone when that is unambiguous.
      if (c && feedId === "subway" && s.stopId !== undefined && s.stopSequence !== undefined && positions.length === 0) positions = Array.from(c.pattern.stops.keys()).filter(atStop);
      const pos = positions.length === 1 ? positions[0] : undefined;
      // For a matched scheduled trip, an update for a stop our network omits (pass-through occurrences,
      // e.g. LIRR express skips) carries no passenger information: skip that stop, keep the rest.
      if (c && !added && positions.length !== 1) continue;
      if (c && s.stopSequence !== undefined && positions.length !== 1) { invalid = "stop sequence does not identify static occurrence"; break; }
      const stopId = s.stopId ? namespace(feedId, s.stopId) : c && pos !== undefined ? network.stops[c.pattern.stops[pos]!]!.id : undefined;
      if (!stopId || !knownStops.has(stopId)) { invalid = "unknown stop"; break; }
      if (![0, 1, 2, 3].includes(s.scheduleRelationship ?? 0)) { invalid = "unsupported stop relationship"; break; }
      const out: RealtimeTripUpdate["stops"][number] = { stopId, skipped: s.scheduleRelationship === 1 };
      // Downstream (overlay, journey tracking) identifies the occurrence by the static stop_sequence.
      const sequence = c && pos !== undefined ? c.pattern.sequences[pos] : s.stopSequence;
      if (sequence !== undefined) out.stopSequence = sequence;
      const noData = s.scheduleRelationship === 2;
      const at = c && pos !== undefined ? c.row * c.pattern.stops.length + pos : undefined;
      const arrival = noData ? undefined : s.arrival?.time !== undefined ? s.arrival.time * 1000 : c && at !== undefined && s.arrival?.delay !== undefined ? fromServiceSeconds(c.date, c.pattern.arrivals[at]! + s.arrival.delay) : undefined;
      const departure = noData ? undefined : s.departure?.time !== undefined ? s.departure.time * 1000 : c && at !== undefined && s.departure?.delay !== undefined ? fromServiceSeconds(c.date, c.pattern.departures[at]! + s.departure.delay) : undefined;
      if ([arrival, departure].some(t => t !== undefined && !Number.isSafeInteger(t))) { invalid = "invalid event time"; break; }
      if (arrival !== undefined) out.arrivalMs = arrival;
      if (departure !== undefined) out.departureMs = departure;
      const track = s.nyct?.actualTrack || s.nyct?.scheduledTrack || s.railroad?.track;
      if (track) out.track = track;
      stops.push(out);
    }
    if (added) {
      if (stops.length < 2 || stops.some(s => s.skipped || (s.arrivalMs === undefined && s.departureMs === undefined))) invalid = "added trip requires ordered timed passenger stops";
      let previousTime = -Infinity, previousSequence = -Infinity;
      for (const s of stops) {
        const arrival = s.arrivalMs ?? s.departureMs!, departure = s.departureMs ?? s.arrivalMs!;
        if (!Number.isSafeInteger(arrival) || !Number.isSafeInteger(departure) || arrival < previousTime || departure < arrival || (s.stopSequence !== undefined && s.stopSequence <= previousSequence)) invalid = "added trip has unordered stops/times";
        previousTime = departure; if (s.stopSequence !== undefined) previousSequence = s.stopSequence;
      }
    }
    if (invalid) { reject(invalid); continue; }
    const update: RealtimeTripUpdate = { feed: feedId, tripId: c?.trip.id ?? namespace(feedId, d.tripId), serviceDate: c?.date ?? d.startDate, status: added ? "added" : relationship === 3 ? "canceled" : "scheduled", stops, observedAtMs: feed.header.timestamp * 1000 };
    const train = c?.trip.trainNumber || d.nyct?.trainId;
    if (train) update.trainNumber = train;
    result.matched.push(update);
  }
  return result;
}
export function matchLirr(feed: FeedMessage, timetables: readonly ServiceDayTimetable[], network: Network): MatchResult { return match("lirr", feed, timetables, network); }
/** NJ TRANSIT rail GTFS-RT: trip ids match the developer-API static GTFS exactly (verified 2026-10-11). */
export function matchNjtRail(feed: FeedMessage, timetables: readonly ServiceDayTimetable[], network: Network): MatchResult { return match("njt-rail", feed, timetables, network); }
export function matchSubway(feed: FeedMessage, timetables: readonly ServiceDayTimetable[], network: Network): MatchResult { return match("subway", feed, timetables, network); }
