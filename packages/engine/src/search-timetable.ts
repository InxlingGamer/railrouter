import { serviceDayOriginMs, type Network, type Pattern, type ServiceDayTimetable } from "@railrouter/core";
import type { LiveInfo } from "./overlay.ts";
import { transferRequiredSec } from "./walk-extra.ts";

/** A pattern placed on the search's time axis (seconds since the anchor day's GTFS origin). */
export interface SearchPattern {
  /** Source pattern (times relative to its own service day). */
  source: Pattern;
  /** Service date of all trips in this pattern. */
  serviceDate: string;
  /** Seconds added to source times to express them relative to the anchor origin. */
  shiftSec: number;
  stops: Int32Array;
  flags: Uint8Array;
  arrivals: Int32Array;
  departures: Int32Array;
  /** Index into SearchTimetable.days for trip metadata lookup. */
  day: number;
  /** Present when realtime changed this pattern: scheduled times and per-event live flags. */
  live?: LiveInfo;
}

export interface SearchTimetable {
  anchorDate: string;
  anchorOriginMs: number;
  network: Network;
  /** Namespaced stop id per stop index. */
  stopIds: string[];
  maxWalkSec: number;
  /** Rider walk allowance (s) folded into transferRequired; kept so re-indexing (live overrides) keeps it. */
  walkExtraSec: number;
  days: ServiceDayTimetable[];
  patterns: SearchPattern[];
  /** For each stop: flattened (pattern, position) pairs serving it. */
  stopPatternStart: Int32Array;
  stopPatternIdx: Int32Array;
  stopPatternPos: Int32Array;
  /** Transfers in CSR form, keyed by from-stop. requiredSec already includes the network floor and rules. */
  transferStart: Int32Array;
  transferTo: Int32Array;
  transferRequired: Int32Array;
  transferIndex: Int32Array;
}

/**
 * Merge several service days onto one time axis anchored at `anchorDate`'s GTFS origin.
 * The shift for each day is the true difference between the two days' "noon minus 12 h"
 * origins — 86 400 s normally, 90 000 s / 82 800 s across DST changes (ADR-003 #1).
 */
export function buildSearchTimetable(network: Network, days: ServiceDayTimetable[], anchorDate: string, maxWalkSec = Infinity, walkExtraSec = network.walkSlackSec ?? 0): SearchTimetable {
  const anchorOriginMs = serviceDayOriginMs(anchorDate);
  const patterns: SearchPattern[] = [];
  days.forEach((day, dayIdx) => {
    if (day.networkVersion !== network.version) throw new Error(`Timetable ${day.date} was built for network ${day.networkVersion}, not ${network.version}`);
    const shiftMs = serviceDayOriginMs(day.date) - anchorOriginMs;
    if (shiftMs % 1000 !== 0) throw new Error("Service-day origins must differ by whole seconds");
    const shiftSec = shiftMs / 1000;
    for (const p of day.patterns) {
      const arrivals = new Int32Array(p.arrivals.length);
      const departures = new Int32Array(p.departures.length);
      for (let i = 0; i < arrivals.length; i++) {
        arrivals[i] = p.arrivals[i]! + shiftSec;
        departures[i] = p.departures[i]! + shiftSec;
      }
      patterns.push({ source: p, serviceDate: day.date, shiftSec, stops: p.stops, flags: p.flags, arrivals, departures, day: dayIdx });
    }
  });

  return indexSearchTimetable({ anchorDate, anchorOriginMs, network, stopIds: network.stops.map((s) => s.id), maxWalkSec, walkExtraSec, days, patterns });
}

type Unindexed = Pick<SearchTimetable, "anchorDate" | "anchorOriginMs" | "network" | "stopIds" | "maxWalkSec" | "walkExtraSec" | "days" | "patterns">;

/** (Re)build the stop→pattern and transfer indexes; used after realtime overlays too. */
export function indexSearchTimetable(base: Unindexed): SearchTimetable {
  const { network, patterns, maxWalkSec, walkExtraSec } = base;
  const nStops = network.stops.length;
  const counts = new Int32Array(nStops + 1);
  for (const p of patterns) for (const s of p.stops) counts[s + 1]!++;
  for (let i = 0; i < nStops; i++) counts[i + 1]! += counts[i]!;
  const stopPatternStart = counts.slice();
  const fill = counts.slice();
  const stopPatternIdx = new Int32Array(counts[nStops]!);
  const stopPatternPos = new Int32Array(counts[nStops]!);
  patterns.forEach((p, pi) => {
    p.stops.forEach((s, pos) => {
      const at = fill[s]!++;
      stopPatternIdx[at] = pi;
      stopPatternPos[at] = pos;
    });
  });

  const allowed = network.transfers.map((t) => t.from === t.to || t.walkSec <= maxWalkSec);
  const tCounts = new Int32Array(nStops + 1);
  network.transfers.forEach((t, ti) => {
    if (allowed[ti]) tCounts[t.from + 1]!++;
  });
  for (let i = 0; i < nStops; i++) tCounts[i + 1]! += tCounts[i]!;
  const transferStart = tCounts.slice();
  const tFill = tCounts.slice();
  const kept = tCounts[nStops]!;
  const transferTo = new Int32Array(kept);
  const transferRequired = new Int32Array(kept);
  const transferIndex = new Int32Array(kept);
  network.transfers.forEach((t, ti) => {
    if (!allowed[ti]) return;
    const at = tFill[t.from]!++;
    transferTo[at] = t.to;
    // Floor and station rules are compiled in (enforced again here); the walk allowance is per search.
    transferRequired[at] = transferRequiredSec(t, network, walkExtraSec);
    transferIndex[at] = ti;
  });

  return {
    ...base,
    stopPatternStart,
    stopPatternIdx,
    stopPatternPos,
    transferStart,
    transferTo,
    transferRequired,
    transferIndex,
  };
}
