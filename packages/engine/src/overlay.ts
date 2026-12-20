import type { TimeSource } from "@railrouter/core";
import type { SearchPattern, SearchTimetable } from "./search-timetable.ts";
import { indexSearchTimetable } from "./search-timetable.ts";

/**
 * Agency-independent realtime input for one trip instance. Built by the realtime layer from
 * GTFS-RT (LIRR, subway, NJT) or board observations (PATH, HBLR).
 */
export interface TripOverride {
  /** Namespaced static trip id and its service date (trip instance key, ADR-003 #9). */
  tripId: string;
  serviceDate: string;
  canceled?: boolean;
  stops: { stopSequence?: number; stopId: string; arrivalMs?: number; departureMs?: number; skipped?: boolean; track?: string }[];
  observedAtMs: number;
  source: Exclude<TimeSource, "scheduled">;
  /**
   * GTFS-RT semantics: a delay carries forward to later stops without their own update.
   * Must be false for inferred sources (PATH countdowns) — ADR-003 #5.
   */
  propagate: boolean;
}

export interface LiveInfo {
  /** Per event (t * n + i): predicted seconds differ from schedule / were supplied. */
  live: Uint8Array;
  scheduledArrivals: Int32Array;
  scheduledDepartures: Int32Array;
  source: Exclude<TimeSource, "scheduled">;
  observedAtMs: number;
  tracks?: Map<number, string>;
}

export interface OverlayReport {
  applied: number;
  canceled: number;
  unmatched: string[];
  /** Estimate-only trips dropped because the estimate contradicts their own downstream schedule. */
  conflicts: string[];
}

/**
 * Return a new SearchTimetable with realtime applied: routing then runs on predicted times.
 * Scheduled times stay available for display/validation. Canceled trips are removed, trips with
 * skipped stops get their own pattern, and patterns are re-split wherever delays make trips
 * overtake (ADR-003 #6), so the earliest-trip scan stays correct.
 */
export function applyOverrides(tt: SearchTimetable, overrides: TripOverride[]): { tt: SearchTimetable; report: OverlayReport } {
  const report: OverlayReport = { applied: 0, canceled: 0, unmatched: [], conflicts: [] };
  // trip instance key → (pattern index, trip position)
  const where = new Map<string, { pi: number; t: number }>();
  tt.patterns.forEach((p, pi) => {
    const day = tt.days[p.day]!;
    for (let t = 0; t < p.source.trips.length; t++) where.set(`${day.trips[p.source.trips[t]!]!.id}@${p.serviceDate}`, { pi, t });
  });

  interface TripRow {
    pi: number;
    t: number;
    stops: number[];
    flags: number[];
    seqPos: number[];
    arr: number[];
    dep: number[];
    schedArr: number[];
    schedDep: number[];
    live: number[];
    tracks?: Map<number, string>;
    source?: LiveInfo["source"];
    observedAtMs?: number;
  }
  const changed = new Map<number, Map<number, TripRow | null>>(); // pattern → trip → row (null = canceled)
  const sec = (ms: number) => Math.round((ms - tt.anchorOriginMs) / 1000);

  for (const o of overrides) {
    const loc = where.get(`${o.tripId}@${o.serviceDate}`);
    if (!loc) {
      report.unmatched.push(`${o.tripId}@${o.serviceDate}`);
      continue;
    }
    let byTrip = changed.get(loc.pi);
    if (!byTrip) changed.set(loc.pi, (byTrip = new Map()));
    if (o.canceled) {
      byTrip.set(loc.t, null);
      report.canceled++;
      continue;
    }
    const p = tt.patterns[loc.pi]!;
    const n = p.stops.length;
    const base = loc.t * n;
    const row: TripRow = {
      pi: loc.pi,
      t: loc.t,
      stops: [],
      flags: [],
      seqPos: [],
      arr: [],
      dep: [],
      schedArr: [],
      schedDep: [],
      live: [],
      source: o.source,
      observedAtMs: o.observedAtMs,
    };
    let delay = 0;
    let lastDep = -Infinity;
    let conflict = false;
    for (let i = 0; i < n; i++) {
      const seq = p.source.sequences[i]!;
      const u = o.stops.find((s) => (s.stopSequence !== undefined ? s.stopSequence === seq : s.stopId === tt.stopIds[p.stops[i]!]));
      if (u?.track) (row.tracks ??= new Map()).set(i, u.track);
      if (u?.skipped) continue;
      const sa = p.arrivals[base + i]!;
      const sd = p.departures[base + i]!;
      let a = sa + (o.propagate ? delay : 0);
      let d = sd + (o.propagate ? delay : 0);
      let isLive = false;
      if (u?.arrivalMs !== undefined) {
        a = sec(u.arrivalMs);
        isLive = true;
      }
      if (u?.departureMs !== undefined) {
        d = sec(u.departureMs);
        isLive = true;
      } else if (u?.arrivalMs !== undefined) d = Math.max(a, d + (a - sa));
      if (u?.arrivalMs !== undefined || u?.departureMs !== undefined) delay = d - sd;
      // An estimate that is not propagated (ADR-004 #3) says nothing about later stops: if it runs past
      // their scheduled times the trip contradicts itself, so it is not routed at all (C7 H1).
      if (!o.propagate && !isLive && a < lastDep) conflict = true;
      // Keep the trip physically consistent: never earlier than the previous departure.
      a = Math.max(a, lastDep);
      d = Math.max(d, a);
      lastDep = d;
      row.stops.push(p.stops[i]!);
      row.flags.push(p.flags[i]!);
      row.seqPos.push(i);
      row.arr.push(a);
      row.dep.push(d);
      row.schedArr.push(sa);
      row.schedDep.push(sd);
      row.live.push(isLive || (o.propagate && delay !== 0) ? 1 : 0);
    }
    if (conflict) report.conflicts.push(`${o.tripId}@${o.serviceDate}`);
    byTrip.set(loc.t, row.stops.length >= 2 && !conflict ? row : null);
    report.applied++;
  }

  if (changed.size === 0) return { tt, report };

  const patterns: SearchPattern[] = [];
  tt.patterns.forEach((p, pi) => {
    const byTrip = changed.get(pi);
    if (!byTrip) {
      patterns.push(p);
      return;
    }
    const n = p.stops.length;
    // Rebuild every trip of the pattern as a row, then regroup by stop list and non-overtaking lanes.
    const rows: TripRow[] = [];
    for (let t = 0; t < p.source.trips.length; t++) {
      if (byTrip.has(t)) {
        const r = byTrip.get(t);
        if (r) rows.push(r);
        continue;
      }
      const base = t * n;
      const all = Array.from({ length: n }, (_, i) => i);
      rows.push({
        pi,
        t,
        stops: [...p.stops],
        flags: [...p.flags],
        seqPos: all,
        arr: all.map((i) => p.arrivals[base + i]!),
        dep: all.map((i) => p.departures[base + i]!),
        schedArr: all.map((i) => (p.live ? p.live.scheduledArrivals[base + i]! : p.arrivals[base + i]!)),
        schedDep: all.map((i) => (p.live ? p.live.scheduledDepartures[base + i]! : p.departures[base + i]!)),
        live: all.map((i) => (p.live ? p.live.live[base + i]! : 0)),
      });
    }
    const groups = new Map<string, TripRow[]>();
    for (const r of rows) {
      const k = r.seqPos.join(",");
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      g.push(r);
    }
    for (const g of groups.values()) {
      g.sort((a, b) => a.dep[0]! - b.dep[0]!);
      const lanes: TripRow[][] = [];
      for (const r of g) {
        const lane = lanes.find((l) => {
          const last = l.at(-1)!;
          return r.arr.every((v, i) => v >= last.arr[i]!) && r.dep.every((v, i) => v >= last.dep[i]!);
        });
        if (lane) lane.push(r);
        else lanes.push([r]);
      }
      for (const lane of lanes) patterns.push(buildPattern(p, lane));
    }
  });

  function buildPattern(src: SearchPattern, lane: TripRow[]): SearchPattern {
    const first = lane[0]!;
    const m = first.stops.length;
    const k = lane.length;
    const arrivals = new Int32Array(m * k);
    const departures = new Int32Array(m * k);
    const live = new Uint8Array(m * k);
    const scheduledArrivals = new Int32Array(m * k);
    const scheduledDepartures = new Int32Array(m * k);
    const trips = new Int32Array(k);
    lane.forEach((r, t) => {
      trips[t] = src.source.trips[r.t]!;
      arrivals.set(r.arr, t * m);
      departures.set(r.dep, t * m);
      live.set(r.live, t * m);
      scheduledArrivals.set(r.schedArr.map((v) => v), t * m);
      scheduledDepartures.set(r.schedDep, t * m);
    });
    const liveRow = lane.find((r) => r.source);
    const tracks = new Map<number, string>();
    lane.forEach((r, t) => r.tracks?.forEach((track, origPos) => {
      const at = r.seqPos.indexOf(origPos);
      if (at >= 0) tracks.set(t * m + at, track);
    }));
    return {
      source: {
        ...src.source,
        stops: Int32Array.from(first.stops),
        sequences: Int32Array.from(first.seqPos.map((i) => src.source.sequences[i]!)),
        flags: Uint8Array.from(first.flags),
        trips,
      },
      serviceDate: src.serviceDate,
      shiftSec: src.shiftSec,
      stops: Int32Array.from(first.stops),
      flags: Uint8Array.from(first.flags),
      arrivals,
      departures,
      day: src.day,
      live: { live, scheduledArrivals, scheduledDepartures, source: liveRow?.source ?? "live", observedAtMs: liveRow?.observedAtMs ?? 0, ...(tracks.size ? { tracks } : {}) },
    };
  }

  return { tt: indexSearchTimetable({ ...tt, patterns }), report };
}
