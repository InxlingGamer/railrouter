import type { AgencyId, Mode } from "./model.ts";

/**
 * Public, self-describing itinerary format produced by the engine and consumed by the UI and the
 * independent validator. Uses namespaced string ids and absolute epoch milliseconds so it can be
 * checked against raw timetables without trusting any engine-internal index.
 */

export type TimeSource = "scheduled" | "live" | "live-estimate";

export interface TimeValue {
  scheduledMs: number;
  /** Present only when a realtime source supplied a prediction for this exact event. */
  predictedMs?: number;
  source: TimeSource;
  /** Upstream observation time of the realtime data, if any. */
  observedAtMs?: number;
}

export interface StopEvent {
  /** Namespaced stop id, e.g. "path:781740". */
  stopId: string;
  stopName: string;
  /** Original GTFS stop_sequence of this occurrence within the trip. */
  stopSequence: number;
  time: TimeValue;
}

export interface TransitLeg {
  kind: "transit";
  agency: AgencyId;
  mode: Mode;
  /** Namespaced route id, e.g. "lirr:1". */
  routeId: string;
  routeName: string;
  routeColor: string;
  /** Namespaced GTFS trip id. */
  tripId: string;
  /** GTFS service date (YYYYMMDD) the trip instance belongs to. */
  serviceDate: string;
  headsign: string;
  trainNumber: string;
  board: StopEvent;
  alight: StopEvent;
  /** Stops passed between board and alight (exclusive), for display. */
  intermediate: StopEvent[];
  track?: string;
  /** GTFS direction_id of the trip (for direction-specific service alerts). */
  directionId?: number;
  /** Agency service alerts that apply to this ride (display only; attached after validation). */
  alerts?: ServiceAlert[];
}

export interface TransferLeg {
  kind: "transfer";
  fromStopId: string;
  toStopId: string;
  fromStopName: string;
  toStopName: string;
  walkSec: number;
  /** Hard minimum for this change, including floor, pair rules, feed minimum and user buffer. */
  requiredSec: number;
  /** Scheduled time between the previous arrival and the next departure. */
  availableSec: number;
  /** Id of the rule that set requiredSec (e.g. "floor", "path-33st-ny-penn", "walk"). */
  rule: string;
}

export type Leg = TransitLeg | TransferLeg;

export interface Itinerary {
  /** Stable key: the exact trip instances and boarding/alighting occurrences. */
  key: string;
  legs: Leg[];
  departureMs: number;
  arrivalMs: number;
  transfers: number;
  walkSec: number;
  /** Smallest (availableSec − requiredSec) over all transfers; Infinity when there are none. */
  minSpareSec: number;
  labels: ("fastest" | "fewest-transfers" | "most-comfortable")[];
}

export interface PlanQuery {
  /** Namespaced stop ids the journey may start from (a station complex's stops). */
  originStops: string[];
  destinationStops: string[];
  /** Exactly one of departAfterMs / arriveByMs. */
  departAfterMs?: number;
  arriveByMs?: number;
  /** Extra transfer time requested by the user; can only raise requirements (≥ 0). */
  bufferSec: number;
  /**
   * Time added to every walk between different stops (≥ 0): a transfer needs at least
   * walkSec + walkExtraSec, besides the floor and station rules. Omitted → network.walkSlackSec.
   */
  walkExtraSec?: number;
  maxTransfers: number;
  /** Optional cap on any single transfer walk (seconds); same-stop changes are always allowed. */
  maxWalkSec?: number;
  /** Departure window for range searches. */
  windowSec: number;
}

export type PlanStatus =
  | { kind: "ok" }
  | { kind: "no-service" }
  | { kind: "timetable-unavailable"; agencies: AgencyId[]; dates: string[] };

export interface PlanResult {
  status: PlanStatus;
  /** Agencies/dates whose timetable was not available for this search (results may be incomplete). */
  missingTimetables: { agency: AgencyId; date: string }[];
  itineraries: Itinerary[];
  /** Itineraries the validator rejected (engine bugs); never shown to users. */
  rejected: { itinerary: Itinerary; violations: string[] }[];
}

/** An agency service alert, as text from the agency (never generated). */
export interface ServiceAlert {
  id: string;
  header: string;
  description?: string;
  url?: string;
}
