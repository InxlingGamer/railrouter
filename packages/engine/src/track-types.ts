import type { Itinerary } from "@railrouter/core";

/**
 * Contract for live re-timing of one saved itinerary (Active Journey Tracking, ADR-009 #5).
 * Implemented by `trackItinerary` in track.ts; consumed by the web app's journey view.
 */

/** What is known about one saved ride now. Precedence when several apply: canceled > not-in-timetable > skipped-stop > live > live-estimate > scheduled. */
export type TrackLegStatus = "scheduled" | "live" | "live-estimate" | "canceled" | "skipped-stop" | "not-in-timetable";

export interface TrackLeg {
  status: TrackLegStatus;
  /** How the saved ride was found in the current timetable (absent when not found). */
  matchedBy?: "trip" | "train-number";
  /** For "skipped-stop": which of the rider's own stops the train no longer serves. */
  skipped?: { board: boolean; alight: boolean };
}

/** "ok": available ≥ required; "at-risk": walk ≤ available < required; "likely-missed": available < walk. */
export type ConnectionState = "ok" | "at-risk" | "likely-missed";

export interface TrackConnection {
  /** Index of the transfer leg in `itinerary.legs`. */
  leg: number;
  /** Time between the previous ride's effective (live, else scheduled) arrival and the next ride's effective departure. */
  availableSec: number;
  /** The saved requirement, unchanged (already includes every transfer rule and the rider's walk extra, ADR-008). */
  requiredSec: number;
  state: ConnectionState;
}

export interface TrackResult {
  /**
   * The saved itinerary with the same legs, order, stops, trip ids, keys and requiredSec; only times
   * (and their source/observedAtMs), tracks and transfer availableSec/minSpareSec re-read from the
   * realtime-overlaid timetable. Never a different route; never a dropped leg.
   */
  itinerary: Itinerary;
  /** One entry per `itinerary.legs` index: a TrackLeg for rides, null for transfers. */
  legs: (TrackLeg | null)[];
  /** One entry per transfer leg, in order. */
  connections: TrackConnection[];
}
