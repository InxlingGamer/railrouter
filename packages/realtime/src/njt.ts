import { serviceDayOriginMs, wallClockToMs, type Network, type ServiceDayTimetable } from "@railrouter/core";
import type { RealtimeTripUpdate } from "./model.ts";

/**
 * NJ TRANSIT departure boards (developer API).
 *  - RailData getTrainSchedule: per station, the next departures with train number, TRACK and
 *    status. Used for tracks and cancellations; timing comes from NJT's GTFS-RT feed.
 *  - BUSDV2 getBusDV (HBLR): per light-rail stop, scheduled + current departure. Treated as a
 *    station-board estimate (ADR-004): adjusts only that departure, never propagates.
 * Matching is exact (train number / scheduled minute) and fails closed.
 */

const MONTHS: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

/** "11-Oct-2026 12:21:00 AM" (NY local) → epoch ms. */
export function parseNjtRailTime(s: string): number | undefined {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))? ([AP]M)$/.exec(s.trim());
  if (!m) return undefined;
  const month = MONTHS[m[2]!.toUpperCase()];
  if (!month) return undefined;
  let h = Number(m[4]) % 12;
  if (m[7] === "PM") h += 12;
  return wallClockToMs(`${m[3]}${String(month).padStart(2, "0")}${m[1]!.padStart(2, "0")}`, h, Number(m[5])) + Number(m[6] ?? 0) * 1000;
}

/** "10/11/2026 12:06:00 AM" (NY local) → epoch ms. */
export function parseUsDateTime(s: string): number | undefined {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::\d{2})? ([AP]M)$/.exec(s.trim());
  if (!m) return undefined;
  let h = Number(m[4]) % 12;
  if (m[6] === "PM") h += 12;
  return wallClockToMs(`${m[3]}${m[1]!.padStart(2, "0")}${m[2]!.padStart(2, "0")}`, h, Number(m[5]));
}

const normTrain = (s: string) => s.trim().replace(/^0+(?=\d)/, "");

interface Occurrence {
  tripId: string;
  date: string;
  stopId: string;
  seq: number;
  depMs: number;
  trainNumber: string;
  headsign: string;
}

/** Departures of one agency's trips at stops carrying a board code, indexed by code. */
function occurrencesByCode(timetables: readonly ServiceDayTimetable[], network: Network, agency: string): Map<string, Occurrence[]> {
  const out = new Map<string, Occurrence[]>();
  for (const tt of timetables) {
    const origin = serviceDayOriginMs(tt.date);
    for (const p of tt.patterns) {
      if (network.routes[p.route]!.agency !== agency) continue;
      const n = p.stops.length;
      for (let i = 0; i < n; i++) {
        const stop = network.stops[p.stops[i]!]!;
        if (!stop.code) continue;
        let list = out.get(stop.code);
        if (!list) out.set(stop.code, (list = []));
        for (let t = 0; t < p.trips.length; t++) {
          const trip = tt.trips[p.trips[t]!]!;
          list.push({ tripId: trip.id, date: tt.date, stopId: stop.id, seq: p.sequences[i]!, depMs: origin + p.departures[t * n + i]! * 1000, trainNumber: normTrain(trip.trainNumber), headsign: trip.headsign });
        }
      }
    }
  }
  return out;
}

export interface BoardMatch {
  updates: RealtimeTripUpdate[];
  matched: number;
  unmatched: number;
  ambiguous: number;
}

interface RailBoardJson {
  STATION_2CHAR?: string;
  ITEMS?: { SCHED_DEP_DATE?: string; TRAIN_ID?: string; TRACK?: string; STATUS?: string; LAST_MODIFIED?: string }[];
}

/** RailData station board → track and cancellation updates for the exact scheduled trips. */
export function matchNjtRailBoard(json: unknown, timetables: readonly ServiceDayTimetable[], network: Network): BoardMatch {
  const board = json as RailBoardJson;
  const res: BoardMatch = { updates: [], matched: 0, unmatched: 0, ambiguous: 0 };
  const code = board.STATION_2CHAR?.trim();
  if (!code) return res;
  const occ = occurrencesByCode(timetables, network, "njt-rail").get(code) ?? [];
  for (const item of board.ITEMS ?? []) {
    const sched = item.SCHED_DEP_DATE ? parseNjtRailTime(item.SCHED_DEP_DATE) : undefined;
    const train = item.TRAIN_ID ? normTrain(item.TRAIN_ID) : "";
    if (sched === undefined || !train) {
      res.unmatched++;
      continue;
    }
    const cands = occ.filter((o) => o.trainNumber === train && Math.abs(o.depMs - sched) <= 60_000);
    if (cands.length !== 1) {
      if (cands.length > 1) res.ambiguous++;
      else res.unmatched++;
      continue;
    }
    const c = cands[0]!;
    const observed = item.LAST_MODIFIED ? parseNjtRailTime(item.LAST_MODIFIED) : undefined;
    const canceled = /CANCEL/i.test(item.STATUS ?? "");
    const track = item.TRACK?.trim();
    res.matched++;
    res.updates.push({
      feed: "njt-rail",
      tripId: c.tripId,
      serviceDate: c.date,
      status: canceled ? "canceled" : "scheduled",
      stops: canceled ? [] : [{ stopId: c.stopId, stopSequence: c.seq, skipped: false, ...(track ? { track } : {}) }],
      observedAtMs: observed ?? 0,
      trainNumber: item.TRAIN_ID!.trim(),
    });
  }
  return res;
}

interface HblrBoardJson {
  DVTrip?: { header?: string; sched_dep_time?: string; departuretime?: string; departurestatus?: string; vehicle_id?: string }[];
}

const normHeadsign = (s: string) =>
  s
    .toUpperCase()
    .replace(/^HBLR\s+/, "")
    .replace(/\s+LIGHT RAIL( STATION)?$/, "")
    .replace(/[^A-Z0-9]/g, "");

/**
 * HBLR stop board → departure estimates. A countdown is used only when a vehicle is assigned
 * (vehicle_id present) — otherwise the board is just echoing the schedule — and only for an
 * exact match on scheduled minute + destination.
 */
export function matchHblrBoard(json: unknown, stopCode: string, timetables: readonly ServiceDayTimetable[], network: Network, nowMs: number): BoardMatch {
  const board = json as HblrBoardJson;
  const res: BoardMatch = { updates: [], matched: 0, unmatched: 0, ambiguous: 0 };
  const occ = occurrencesByCode(timetables, network, "njt-hblr").get(stopCode) ?? [];
  for (const d of board.DVTrip ?? []) {
    const sched = d.sched_dep_time ? parseUsDateTime(d.sched_dep_time) : undefined;
    if (sched === undefined || !d.header) {
      res.unmatched++;
      continue;
    }
    const cands = occ.filter((o) => Math.abs(o.depMs - sched) < 60_000 && normHeadsign(o.headsign) === normHeadsign(d.header!));
    if (cands.length !== 1) {
      if (cands.length > 1) res.ambiguous++;
      else res.unmatched++;
      continue;
    }
    res.matched++;
    const vehicle = (d.vehicle_id ?? "").trim();
    if (!vehicle || vehicle === "EMPTY") continue;
    const predicted = parseStatusTime(d.departurestatus ?? "", sched, nowMs);
    if (predicted === undefined) continue;
    const c = cands[0]!;
    res.updates.push({ feed: "njt-hblr", tripId: c.tripId, serviceDate: c.date, status: "scheduled", stops: [{ stopId: c.stopId, stopSequence: c.seq, departureMs: predicted, skipped: false }], observedAtMs: nowMs });
  }
  return res;
}

/** "12:14 AM" (same service day as the scheduled time) or "in 5 min" → epoch ms. */
function parseStatusTime(status: string, schedMs: number, nowMs: number): number | undefined {
  const inMin = /^in (\d+) min/i.exec(status.trim());
  if (inMin) return nowMs + Number(inMin[1]) * 60_000;
  const m = /^(\d{1,2}):(\d{2}) ([AP]M)$/.exec(status.trim());
  if (!m) return undefined;
  let h = Number(m[1]) % 12;
  if (m[3] === "PM") h += 12;
  // Pick the instant with that wall-clock time nearest the scheduled departure (handles midnight).
  const day = 86_400_000;
  const base = new Date(schedMs);
  const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(base).replace(/-/g, "");
  const cand = wallClockToMs(ny, h, Number(m[2]));
  return [cand - day, cand, cand + day].reduce((best, x) => (Math.abs(x - schedMs) < Math.abs(best - schedMs) ? x : best));
}
