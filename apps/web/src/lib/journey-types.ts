/**
 * Shared contract for Active Journey Tracking (ADR-009).
 * Persistence (lib/journey.ts), progress (lib/journey-progress.ts), the worker's `track()` and the
 * journey UI all build on these types. Types only: no runtime code here.
 */
import type { AgencyId, Itinerary } from "@railrouter/core";
import type { TrackConnection, TrackLeg, TrackLegStatus, TrackResult } from "@railrouter/engine";
import type { FareEstimate } from "@railrouter/fares";
import type { FeedStatus } from "../worker/planner.worker";

export type { ConnectionState, TrackConnection, TrackLeg, TrackLegStatus, TrackResult } from "@railrouter/engine";

/** localStorage key holding the one active journey. */
export const JOURNEY_KEY = "rr-journey";
export const JOURNEY_VERSION = 1;
/** Saved journeys larger than this (UTF-16 length of the JSON) are rejected. */
export const JOURNEY_MAX_CHARS = 200_000;
/** Undo history is bounded. */
export const JOURNEY_HISTORY_MAX = 20;
/** A journey ends by itself this long after its final (live, else scheduled) arrival. */
export const JOURNEY_END_AFTER_MS = 3 * 3600_000;
/** Opening the app from this long before the first departure until the end goes straight to the journey view. */
export const JOURNEY_AUTO_OPEN_BEFORE_MS = 30 * 60_000;

/** The rider's own corrections (ADR-009 #1–2). Leg numbers are indexes into `itinerary.legs` (rides only). */
export interface JourneyCorrections {
  /** Rides the rider said they are on ("I'm on this train"), ascending. */
  boarded: number[];
  /** The ride the rider said they missed ("I missed it"), if any. */
  missed?: number;
}

/** One correction, with the state before it, so Undo restores it exactly. */
export interface ProgressAction {
  kind: "boarded" | "missed";
  leg: number;
  atMs: number;
  prev: JourneyCorrections;
}

/** The latest live re-timing, kept for offline display with its age. */
export interface JourneyLiveSnapshot {
  /** When the app received this result (Date.now()). */
  atMs: number;
  result: TrackResult;
  live: FeedStatus[];
}

export interface SavedJourneyV1 {
  v: 1;
  /** Random id: cross-tab identity, and tells a replaced journey from the old one. */
  id: string;
  startedAtMs: number;
  /** Data generation the itinerary came from. */
  generation: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  /** Trip settings at start; "Find another way" searches with them. */
  settings: { walkExtraMin: number; maxTransfers: number; maxWalkMin: number };
  /** Exact copy of the itinerary as shown when started (scheduled + any live times then). */
  itinerary: Itinerary;
  /** Display only, as computed at start. */
  fare?: FareEstimate;
  progress: JourneyCorrections & { history: ProgressAction[] };
  lastLive?: JourneyLiveSnapshot;
  /** Set when the rider pressed Done / End journey (the key is then removed; kept for cross-tab events). */
  endedAtMs?: number;
}

/** Worker `track()` answer (planner.worker.ts). */
export interface TrackResponse {
  result: TrackResult;
  /** Feed statuses as for a search (empty when live data wasn't requested or possible). */
  live: FeedStatus[];
  /** Timetables needed for the saved rides that aren't available. */
  missingTimetables: { agency: AgencyId; date: string }[];
  /** Dates not saved on the device and not downloadable while offline. */
  unsaved: string[];
  generation: string;
  /** True when a relay fetch was attempted for this call (online, within the 3 h horizon, opts.live). */
  liveAttempted: boolean;
}

export type JourneyPhase = "before" | "under-way" | "arrived";
export type StepState = "done" | "current" | "upcoming";

/** Progress of one `itinerary.legs` entry (ride or transfer). */
export interface StepProgress {
  state: StepState;
  /** Rider said they are on this ride. */
  boarded: boolean;
  /** Rider said they missed this ride. */
  missed: boolean;
  /** Effective (live where present, else scheduled) start: ride = board, transfer = previous alight. Epoch ms. */
  startMs: number;
  /** Effective end: ride = alight, transfer = next board. Epoch ms. */
  endMs: number;
  /** Rides: tracking status (scheduled when no tracking result). Transfers: undefined. */
  status?: TrackLegStatus;
  /** Transfers: the tracked connection, when a tracking result was given. */
  connection?: TrackConnection;
  /** Rides: tracking details (match, skipped stops). */
  track?: TrackLeg;
  /**
   * One line of timetable wording for this step, never claiming the rider boarded or arrived
   * unless they said so (ADR-009 #3), e.g. "Leaves 8:42 AM", "Should have left 8:42 AM",
   * "On board · due at Hoboken 8:51 AM", "Next train leaves 9:18 AM".
   */
  statusText: string;
}

export interface JourneyProgress {
  phase: JourneyPhase;
  /** Index into `itinerary.legs` of the current step: first ride while "before", last ride when "arrived". */
  current: number;
  steps: StepProgress[];
  /** Effective final arrival (epoch ms). */
  arrivalMs: number;
  /** Effective first departure (epoch ms). */
  departureMs: number;
  /** The last ride is within 5 min of arrival or past it: the view offers "Done". */
  arriving: boolean;
}
