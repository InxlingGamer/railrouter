import { GtfsZip, type CsvRow } from "./gtfs-zip.ts";
import { parseGtfsTime } from "./gtfs-time.ts";
import { addDays } from "@railrouter/core";
import { activeServices, serviceDateRange } from "./service-calendar.ts";

export interface FeedRules {
  defaultAgency: string;
  agencyByRoute?: Record<string, string>;
  routeTypes: number[];
  /**
   * Which routes.txt column the route-keyed settings below (allowRoutes, knownExcluded, routeNames,
   * agencyByRoute, expectRouteNames) are keyed by. Default route_id. NJT numbers its rail routes by
   * position in the file, so every id after a seasonal line shifts when that line comes or goes
   * (2026-11-05: Meadowlands dropped out and Pascack Valley moved from 14 to 13); its line codes
   * (route_short_name: NEC, PASC, MRL…) stay put. The loaded route keeps the feed's route_id either
   * way, because GTFS-RT trip updates and alerts name routes by route_id.
   */
  routeKey?: "route_id" | "route_short_name";
  /** Positive allow-list (ADR-003 #10). */
  allowRoutes: string[];
  knownExcluded?: Record<string, string>;
  nonPassengerStops?: string[];
  trainNumberField?: "block_id" | "trip_short_name";
  trainNumberRoutes?: "all" | "routeType2Only";
  /** Curated display names by route_id (e.g. PATH "YEL" → "JSQ–33"). */
  routeNames?: Record<string, string>;
  /**
   * route_id → case-insensitive pattern its route_long_name must match. Agencies renumber route ids
   * (NJT, 2026-11-03: id 10 became the Northeast Corridor while our label still said NJCL).
   */
  expectRouteNames?: Record<string, string>;
}

/** GTFS pickup/drop-off semantics: 0 regular, 1 none, 2 phone agency, 3 coordinate with driver. */
export type Access = "regular" | "none" | "conditional";

export function parseAccess(v: string | undefined): Access {
  if (v === "1") return "none";
  if (v === "2" || v === "3") return "conditional";
  return "regular";
}

const ACCESS_CODE: Record<Access, number> = { regular: 0, none: 1, conditional: 2 };
export const accessFromCode = (c: number): Access => (c === 1 ? "none" : c === 2 ? "conditional" : "regular");

export interface FeedRoute {
  routeId: string;
  /** The config key this route was allowed under (see FeedRules.routeKey); defaults to routeId. */
  key?: string;
  agency: string;
  routeType: number;
  shortName: string;
  longName: string;
  color: string;
  textColor: string;
}

/** Compact trip storage: parallel typed arrays, one entry per stop occurrence. */
export interface FeedTrip {
  tripId: string;
  routeId: string;
  serviceId: string;
  headsign: string;
  directionId: number;
  trainNumber: string;
  /** GTFS shape identity; optional for feeds without geometry. */
  shapeId?: string | undefined;
  /** Per stop occurrence, in agency units; NaN means absent. */
  shapeDistances?: Float64Array | undefined;
  /** Index into FeedData.stopIds. */
  stops: Int32Array;
  sequences: Int32Array;
  arr: Int32Array;
  dep: Int32Array;
  /** pickup code in low 2 bits, drop-off code in next 2 bits (see ACCESS_CODE). */
  access: Uint8Array;
}

export interface FeedData {
  feedId: string;
  routes: Map<string, FeedRoute>;
  stopIds: string[];
  stops: Map<string, CsvRow>;
  trips: FeedTrip[];
  calendar: CsvRow[];
  calendarDates: CsvRow[];
  transfers: CsvRow[];
  coverage: { first?: string; last?: string };
  quarantinedRoutes: string[];
  /** Allowed routes whose name no longer matches expectRouteNames (a renumbering): fails the build. */
  routeNameMismatches?: string[];
  midnightWrapsRepaired: number;
  /** Trips on rail routes whose headsign says they are buses (e.g. LIRR "Valley Stream (Bus)"). */
  busTripsExcluded: number;
}

const DAY = 86_400;

/**
 * Rule 1 (no buses, ever): agencies list bus substitutions as trips on rail routes, marked only in
 * the headsign — LIRR writes "West Hempstead (Bus)" (60 trips on 2026-10-11). Such trips are never
 * loaded. Deliberately narrow so station names like "Port Authority Bus Terminal" are not hit.
 */
export const BUS_HEADSIGN = /\(bus\)|\bshuttle bus|\bbus (replacement|service|substitution)|\breplacement bus|\bbuses\b/i;

/**
 * Some feeds (PATH, verified 2026-10-09) write times after midnight as "00:07:00" instead of
 * "24:07:00" within a trip that started before midnight. A drop of more than 12 h between
 * consecutive times can only be such a wrap, so add 24 h from that point on. Any other backwards
 * step is a data error and rejects the feed rather than silently producing impossible times.
 */
export function repairMidnightWrap(feedId: string, trip: { tripId: string; stopTimes: { arr: number; dep: number }[] }): boolean {
  let offset = 0;
  let prev = -Infinity;
  let repaired = false;
  for (const st of trip.stopTimes) {
    for (const key of ["arr", "dep"] as const) {
      let v = st[key] + offset;
      if (v < prev && prev - v > DAY / 2) {
        offset += DAY;
        v += DAY;
        repaired = true;
      }
      if (v < prev) throw new Error(`${feedId}: trip ${trip.tripId} goes backwards in time (${prev} → ${v})`);
      st[key] = v;
      prev = v;
    }
  }
  return repaired;
}

export interface LoadOptions {
  /**
   * When the feed's published service ends before `dates` do, also load its last published week.
   * Those trips only keep the agency's stations, lines and transfers in the network after its
   * timetable runs out (PATH 2026-11-14: otherwise every curated PATH complex fails to resolve and
   * nothing deploys). Day timetables still come only from dates inside `coverage`, so riders get
   * "timetable unavailable" for the rest; no times are extended (AGENTS rule 4).
   */
  keepLastWeek?: boolean;
}

/** `dates`, plus the feed's last 7 published days when its coverage ends before `dates` do. */
export function datesToLoad(dates: readonly string[], coverage: { first?: string; last?: string }): string[] {
  const end = [...dates].sort().at(-1);
  const { first, last } = coverage;
  if (!end || !last || last >= end) return [...dates];
  const tail = Array.from({ length: 7 }, (_, i) => addDays(last, -i)).filter((d) => !first || d >= first);
  return [...new Set([...dates, ...tail])];
}

/**
 * Load all allow-listed trips of a feed (optionally only services active on `dates`).
 * Non-passenger timing points are removed; times stay relative to each trip's own service day.
 */
export async function loadFeed(feedId: string, zipPath: string, rules: FeedRules, dates?: string[], options: LoadOptions = {}): Promise<FeedData> {
  const zip = await GtfsZip.open(zipPath, { feed: true });
  try {
    const allowedTypes = new Set(rules.routeTypes);
    const allowed = new Set(rules.allowRoutes);
    const quarantinedRoutes: string[] = [];
    const routeNameMismatches: string[] = [];
    const nonPassenger = new Set(rules.nonPassengerStops ?? []);

    const routes = new Map<string, FeedRoute>();
    for (const r of await zip.readAll("routes.txt")) {
      const type = Number(r.route_type);
      if (!allowedTypes.has(type)) continue;
      const key = (rules.routeKey === "route_short_name" ? r.route_short_name : r.route_id)?.trim() ?? "";
      const label = key === r.route_id ? key : `${key || "(no short name)"} [route_id ${r.route_id}]`;
      if (!allowed.has(key)) {
        if (!rules.knownExcluded?.[key]) quarantinedRoutes.push(`${label} (${r.route_long_name || r.route_short_name || ""})`);
        continue;
      }
      const expected = rules.expectRouteNames?.[key];
      if (expected !== undefined && !new RegExp(expected, "i").test(r.route_long_name ?? "")) {
        routeNameMismatches.push(`${label} is now "${r.route_long_name ?? ""}" (expected /${expected}/i)`);
      }
      routes.set(r.route_id!, {
        routeId: r.route_id!,
        ...(key !== r.route_id ? { key } : {}),
        agency: rules.agencyByRoute?.[key] ?? rules.defaultAgency,
        routeType: type,
        shortName: rules.routeNames?.[key] ?? r.route_short_name ?? "",
        longName: r.route_long_name ?? "",
        color: (r.route_color || "777777").toUpperCase(),
        textColor: (r.route_text_color || "FFFFFF").toUpperCase(),
      });
    }

    const calendar = await zip.readAll("calendar.txt");
    const calendarDates = await zip.readAll("calendar_dates.txt");
    let wanted: Set<string> | undefined;
    if (dates) {
      wanted = new Set();
      const loadOn = options.keepLastWeek ? datesToLoad(dates, serviceDateRange(calendar, calendarDates)) : dates;
      for (const d of loadOn) for (const s of activeServices(d, calendar, calendarDates)) wanted.add(s);
    }

    interface Building {
      meta: Omit<FeedTrip, "stops" | "sequences" | "arr" | "dep" | "access" | "shapeDistances">;
      rows: { stop: number; seq: number; arr: number; dep: number; access: number; shapeDistance: number }[];
    }
    const building = new Map<string, Building>();
    let busTripsExcluded = 0;
    for await (const t of zip.rows("trips.txt")) {
      const route = routes.get(t.route_id!);
      if (!route || (wanted && !wanted.has(t.service_id!))) continue;
      if (BUS_HEADSIGN.test(t.trip_headsign ?? "")) {
        busTripsExcluded++;
        continue;
      }
      const numberAllowed = rules.trainNumberRoutes !== "routeType2Only" || route.routeType === 2;
      building.set(t.trip_id!, {
        meta: {
          tripId: t.trip_id!,
          shapeId: t.shape_id || undefined,
          routeId: t.route_id!,
          serviceId: t.service_id!,
          headsign: t.trip_headsign ?? "",
          directionId: Number(t.direction_id || 0),
          trainNumber: rules.trainNumberField && numberAllowed ? (t[rules.trainNumberField] ?? "") : "",
        },
        rows: [],
      });
    }

    const stopIndex = new Map<string, number>();
    const stopIds: string[] = [];
    for await (const st of zip.rows("stop_times.txt")) {
      const b = building.get(st.trip_id!);
      if (!b || nonPassenger.has(st.stop_id!)) continue;
      const arrRaw = st.arrival_time || st.departure_time;
      const depRaw = st.departure_time || st.arrival_time;
      if (!arrRaw || !depRaw) throw new Error(`${feedId}: trip ${b.meta.tripId} has an untimed stop (${st.stop_id}); interpolation not supported`);
      let idx = stopIndex.get(st.stop_id!);
      if (idx === undefined) {
        idx = stopIds.length;
        stopIndex.set(st.stop_id!, idx);
        stopIds.push(st.stop_id!);
      }
      b.rows.push({
        stop: idx,
        seq: Number(st.stop_sequence),
        shapeDistance: st.shape_dist_traveled ? Number(st.shape_dist_traveled) : NaN,
        arr: parseGtfsTime(arrRaw),
        dep: parseGtfsTime(depRaw),
        access: ACCESS_CODE[parseAccess(st.pickup_type)] | (ACCESS_CODE[parseAccess(st.drop_off_type)] << 2),
      });
    }

    let midnightWrapsRepaired = 0;
    const trips: FeedTrip[] = [];
    for (const b of building.values()) {
      if (b.rows.length < 2) continue;
      b.rows.sort((x, y) => x.seq - y.seq);
      const view = { tripId: b.meta.tripId, stopTimes: b.rows };
      if (repairMidnightWrap(feedId, view)) midnightWrapsRepaired++;
      trips.push({
        ...b.meta,
        stops: Int32Array.from(b.rows, (r) => r.stop),
        sequences: Int32Array.from(b.rows, (r) => r.seq),
        arr: Int32Array.from(b.rows, (r) => r.arr),
        dep: Int32Array.from(b.rows, (r) => r.dep),
        access: Uint8Array.from(b.rows, (r) => r.access),
        shapeDistances: b.rows.some((r) => Number.isFinite(r.shapeDistance)) ? Float64Array.from(b.rows, (r) => r.shapeDistance) : undefined,
      });
    }

    const stops = new Map<string, CsvRow>();
    for (const s of await zip.readAll("stops.txt")) stops.set(s.stop_id!, s);
    const transfers = await zip.readAll("transfers.txt");

    return {
      feedId,
      routes,
      stopIds,
      stops,
      trips,
      calendar,
      calendarDates,
      transfers,
      coverage: serviceDateRange(calendar, calendarDates),
      quarantinedRoutes,
      routeNameMismatches,
      midnightWrapsRepaired,
      busTripsExcluded,
    };
  } finally {
    zip.close();
  }
}

/** Trips of a loaded feed that run on a service date. */
export function tripsOn(feed: FeedData, date: string): FeedTrip[] {
  const services = activeServices(date, feed.calendar, feed.calendarDates);
  return feed.trips.filter((t) => services.has(t.serviceId));
}
