import { serviceDayOriginMs, type Network, type ServiceDayTimetable } from "@railrouter/core";
import type { RealtimeTripUpdate } from "./model.ts";

/**
 * PATH realtime (ridepath.json, the Port Authority's own station countdowns). There are no trip
 * ids, so each countdown is matched to a scheduled trip at that station by line colour, final
 * destination and time. Matches are station-board estimates (ADR-003 #5, ADR-004): they adjust
 * only the observed departure, never propagate, and ambiguous countdowns are dropped.
 */

export const PATH_STATIONS: Record<string, string> = {
  NWK: "Newark",
  HAR: "Harrison",
  JSQ: "Journal Square",
  GRV: "Grove Street",
  NEW: "Newport",
  EXP: "Exchange Place",
  HOB: "Hoboken",
  WTC: "World Trade Center",
  CHR: "Christopher Street",
  "09S": "9th Street",
  "14S": "14th Street",
  "23S": "23rd Street",
  "33S": "33rd Street",
};

export interface PathCountdown {
  station: string;
  target: string;
  lineColor: string;
  predictedMs: number;
  observedAtMs: number;
}

interface RidePathJson {
  results?: { consideredStation?: string; destinations?: { messages?: { target?: string; secondsToArrival?: string; lineColor?: string; lastUpdated?: string }[] }[] }[];
}

/** Parse ridepath.json defensively; malformed entries are skipped, never guessed. */
export function parseRidePath(json: unknown): PathCountdown[] {
  const out: PathCountdown[] = [];
  for (const r of (json as RidePathJson)?.results ?? []) {
    const station = r.consideredStation;
    if (!station || !PATH_STATIONS[station]) continue;
    for (const d of r.destinations ?? []) {
      for (const m of d.messages ?? []) {
        const secs = Number(m.secondsToArrival);
        // Trim sub-millisecond digits ("13:46:54.46111-04:00") before parsing.
        const observed = Date.parse((m.lastUpdated ?? "").replace(/(\.\d{3})\d+/, "$1"));
        if (!m.target || !PATH_STATIONS[m.target] || !Number.isFinite(secs) || secs < 0 || !Number.isFinite(observed) || !m.lineColor) continue;
        out.push({ station, target: m.target, lineColor: m.lineColor.toUpperCase().slice(0, 6), predictedMs: observed + secs * 1000, observedAtMs: observed });
      }
    }
  }
  return out;
}

export interface PathMatchResult {
  updates: RealtimeTripUpdate[];
  ambiguous: number;
  unmatched: number;
}

/** Window around the scheduled departure in which a countdown may belong to that trip. */
const EARLY_MS = 2 * 60_000;
const LATE_MS = 8 * 60_000;

export function matchPath(countdowns: PathCountdown[], timetables: readonly ServiceDayTimetable[], network: Network): PathMatchResult {
  const result: PathMatchResult = { updates: [], ambiguous: 0, unmatched: 0 };
  const stationOf = (stopIdx: number) => {
    const s = network.stops[stopIdx]!;
    return s.agency === "path" ? Object.keys(PATH_STATIONS).find((code) => PATH_STATIONS[code] === s.name) : undefined;
  };

  interface Candidate { tripId: string; date: string; stopId: string; seq: number; depMs: number; color: string; terminal: string }
  const byStation = new Map<string, Candidate[]>();
  for (const tt of timetables) {
    const origin = serviceDayOriginMs(tt.date);
    for (const p of tt.patterns) {
      const route = network.routes[p.route]!;
      if (route.agency !== "path") continue;
      const n = p.stops.length;
      const terminal = stationOf(p.stops[n - 1]!);
      if (!terminal) continue;
      for (let i = 0; i < n - 1; i++) {
        const code = stationOf(p.stops[i]!);
        if (!code) continue;
        let list = byStation.get(code);
        if (!list) byStation.set(code, (list = []));
        for (let t = 0; t < p.trips.length; t++) {
          list.push({ tripId: tt.trips[p.trips[t]!]!.id, date: tt.date, stopId: network.stops[p.stops[i]!]!.id, seq: p.sequences[i]!, depMs: origin + p.departures[t * n + i]! * 1000, color: route.color.toUpperCase(), terminal });
        }
      }
    }
  }

  // A train appears on several stations' boards: each (trip instance, station) is matched at most once.
  const used = new Set<string>();
  const byTrip = new Map<string, RealtimeTripUpdate>();
  for (const c of [...countdowns].sort((a, b) => a.predictedMs - b.predictedMs)) {
    const options = (byStation.get(c.station) ?? []).filter(
      (k: Candidate) => k.color === c.lineColor && k.terminal === c.target && !used.has(`${k.tripId}@${k.date}@${c.station}`) && c.predictedMs - k.depMs >= -EARLY_MS && c.predictedMs - k.depMs <= LATE_MS,
    );
    if (options.length === 0) {
      result.unmatched++;
      continue;
    }
    // ADR-003 #5: only a unique candidate in the window. Two trains a few minutes apart can't be
    // told apart from a countdown (on time vs. the earlier one running late), so fail closed.
    const [best, second] = options;
    if (second) {
      result.ambiguous++;
      continue;
    }
    used.add(`${best!.tripId}@${best!.date}@${c.station}`);
    const key = `${best!.tripId}@${best!.date}`;
    let u = byTrip.get(key);
    if (!u) byTrip.set(key, (u = { feed: "path", tripId: best!.tripId, serviceDate: best!.date, status: "scheduled", stops: [], observedAtMs: c.observedAtMs }));
    u.stops.push({ stopId: best!.stopId, stopSequence: best!.seq, departureMs: c.predictedMs, skipped: false });
    u.observedAtMs = Math.max(u.observedAtMs, c.observedAtMs);
  }
  result.updates = [...byTrip.values()].map((u) => ({ ...u, stops: u.stops.sort((a, b) => (a.stopSequence ?? 0) - (b.stopSequence ?? 0)) }));
  return result;
}

/** One live departure on a PATH station board (ADR-014 #5): PATH's own countdown, nothing derived. */
export interface PathDeparture {
  /** Destination station code (PATH_STATIONS key). */
  target: string;
  lineColor: string;
  predictedMs: number;
  observedAtMs: number;
}

/**
 * The next departures PATH lists at a station, soonest first, for showing as a board when PATH has
 * no timetable for the date. Countdowns are station-board predictions only: they never become an
 * itinerary, because PATH publishes no arrival time at a line's last stop (rule 4). Departures more
 * than a minute in the past are dropped; duplicates (one train listed twice) collapse.
 */
export function pathDeparturesAt(countdowns: readonly PathCountdown[], station: string, nowMs: number, limit = 8): PathDeparture[] {
  const seen = new Set<string>();
  const out: PathDeparture[] = [];
  for (const c of [...countdowns].sort((a, b) => a.predictedMs - b.predictedMs)) {
    if (c.station !== station || c.predictedMs < nowMs - 60_000) continue;
    const key = `${c.target}|${c.lineColor}|${Math.round(c.predictedMs / 30_000)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ target: c.target, lineColor: c.lineColor, predictedMs: c.predictedMs, observedAtMs: c.observedAtMs });
    if (out.length >= limit) break;
  }
  return out;
}

/** PATH station code for a stop name ("Journal Square" → "JSQ"), if it is a PATH station. */
export function pathStationCode(name: string): string | undefined {
  return Object.keys(PATH_STATIONS).find((code) => PATH_STATIONS[code] === name);
}
