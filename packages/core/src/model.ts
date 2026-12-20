/** Agencies RailRouter can route on. Buses are not representable by design. */
export type AgencyId = "njt-rail" | "njt-hblr" | "path" | "lirr" | "subway";
export const AGENCY_IDS: readonly AgencyId[] = ["njt-rail", "njt-hblr", "path", "lirr", "subway"];

export type Mode = "rail" | "lightrail" | "subway";

/** GTFS route_type → Mode. Anything else (3 = bus, etc.) is rejected. */
export function modeForRouteType(routeType: number): Mode {
  // Extended GTFS types: 100–117 railway, 400–405 urban rail/metro, 900–906 tram. Buses (3, 200–209, 700–716) stay excluded.
  if (routeType >= 100 && routeType <= 117) return "rail";
  if (routeType >= 400 && routeType <= 405) return "subway";
  if (routeType >= 900 && routeType <= 906) return "lightrail";
  switch (routeType) {
    case 0:
      return "lightrail";
    case 1:
      return "subway";
    case 2:
      return "rail";
    default:
      throw new Error(`route_type ${routeType} is not routable (buses and other modes are excluded)`);
  }
}

export interface AgencyInfo {
  id: AgencyId;
  name: string;
  shortName: string;
  /** Hex without '#'. */
  color: string;
}

/** A boardable platform/stop of one agency. Index in `Network.stops` is the engine's stop id. */
export interface StopInfo {
  /** Namespaced id, e.g. "path:781740". */
  id: string;
  agency: AgencyId;
  name: string;
  lat: number;
  lon: number;
  /** Index into Network.complexes. */
  complex: number;
  /** Agency board code: NJT rail 2-letter station code, or HBLR departure-board code. */
  code?: string;
}

/** What a person picks in the UI: one or more stops that form a station. */
export interface StationComplex {
  id: string;
  name: string;
  /** e.g. "Hoboken, NJ" */
  locality: string;
  aliases: string[];
  /** Ids this complex had before stations were merged (C7 M7), so saved trips keep resolving. */
  formerIds?: string[];
  agencies: AgencyId[];
  lat: number;
  lon: number;
  /** Indices into Network.stops. */
  stops: number[];
}

export interface RouteInfo {
  /** Namespaced id, e.g. "lirr:1". */
  id: string;
  agency: AgencyId;
  mode: Mode;
  shortName: string;
  longName: string;
  color: string;
  textColor: string;
}

export type TransferKind = "same-stop" | "in-station" | "street";

/**
 * A permitted change between two stops. `requiredSec` is the fixed part of the minimum time between
 * arriving at `from` and departing from `to`: the floor (same stop only) or the bare walk, station
 * rules and agency minimums. The rider's extra walking time is added per search (ADR-008).
 */
export interface Transfer {
  from: number;
  to: number;
  walkSec: number;
  requiredSec: number;
  kind: TransferKind;
  /** Where walkSec came from: "curated", "feed", "estimate". */
  source: string;
  /** Which rule set requiredSec, for explanations in the UI. */
  rule?: string;
}

/** Static network shared by all service days of one build. */
export interface Network {
  version: string;
  builtAt: string;
  agencies: AgencyInfo[];
  stops: StopInfo[];
  complexes: StationComplex[];
  routes: RouteInfo[];
  transfers: Transfer[];
  /** Minimum for a change at the same stop (seconds; walks use walk + the rider's extra time instead). */
  floorSec: number;
  /** Default time added to every walk between different stops when a query sets none (seconds). */
  walkSlackSec?: number;
  /** Per-feed validity, for freshness warnings. */
  feeds: { id: string; fetchedAt: string; sha256: string; firstDate: string; lastDate: string }[];
}

/** One trip's identity and display metadata. */
export interface TripMeta {
  /** Namespaced GTFS trip_id, used for realtime matching. */
  id: string;
  route: number;
  headsign: string;
  trainNumber: string;
  directionId: number;
}

/**
 * A pattern = a sequence of stops served identically (same route, same stops, same
 * pickup/drop-off flags). Trips are sorted by departure from the first stop and never
 * overtake each other within a pattern (the compiler splits patterns if they would).
 */
export interface Pattern {
  route: number;
  stops: Int32Array;
  /** Original GTFS stop_sequence per position (identical for all trips of the pattern). */
  sequences: Int32Array;
  /** Bit flags per stop position: NO_PICKUP, NO_DROP_OFF, CONDITIONAL_PICKUP, CONDITIONAL_DROP_OFF. */
  flags: Uint8Array;
  /** Trip indices into ServiceDayTimetable.trips, in order. */
  trips: Int32Array;
  /** arrivals[t * stops.length + i], seconds since service-day midnight (may exceed 86400). */
  arrivals: Int32Array;
  departures: Int32Array;
}

export const NO_PICKUP = 1;
export const NO_DROP_OFF = 2;
export const CONDITIONAL_PICKUP = 4;
export const CONDITIONAL_DROP_OFF = 8;

/** All trips of all agencies that run on one GTFS service date. */
export interface ServiceDayTimetable {
  /** YYYYMMDD */
  date: string;
  networkVersion: string;
  patterns: Pattern[];
  trips: TripMeta[];
}

export function canBoard(flags: number): boolean {
  return (flags & NO_PICKUP) === 0;
}

export function canAlight(flags: number): boolean {
  return (flags & NO_DROP_OFF) === 0;
}
