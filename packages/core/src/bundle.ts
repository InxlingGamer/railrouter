import type { Pattern, ServiceDayTimetable, TripMeta } from "./model.ts";
import { VarintReader, VarintWriter } from "./varint.ts";

const MAGIC = "RRTT";
const FORMAT_VERSION = 1;

/** Optional data-generation asset; consumers can still open generations predating fares. */
export interface FareManifestFields {
  fares?: string;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * Binary encoding of a service-day timetable. Times are delta-encoded per trip in a per-pattern
 * time unit (usually 60 s), which brotli then compresses very well (~60 KB for a weekday of all
 * five systems; see ADR-001).
 */
export function encodeTimetable(tt: ServiceDayTimetable): Uint8Array {
  const w = new VarintWriter();
  w.string(MAGIC);
  w.uint(FORMAT_VERSION);
  w.string(tt.date);
  w.string(tt.networkVersion);

  const headsigns = [...new Set(tt.trips.map((t) => t.headsign))];
  const headsignIdx = new Map(headsigns.map((h, i) => [h, i]));
  w.uint(headsigns.length);
  for (const h of headsigns) w.string(h);

  w.uint(tt.trips.length);
  for (const t of tt.trips) {
    w.string(t.id);
    w.uint(t.route);
    w.uint(headsignIdx.get(t.headsign)!);
    w.string(t.trainNumber);
    w.uint(t.directionId);
  }

  w.uint(tt.patterns.length);
  for (const p of tt.patterns) {
    const n = p.stops.length;
    w.uint(p.route);
    w.uint(n);
    let prev = 0;
    for (const s of p.stops) {
      w.int(s - prev);
      prev = s;
    }
    prev = 0;
    for (const q of p.sequences) {
      w.int(q - prev);
      prev = q;
    }
    for (const f of p.flags) w.uint(f);
    w.uint(p.trips.length);
    prev = 0;
    for (const t of p.trips) {
      w.int(t - prev);
      prev = t;
    }
    let unit = 0;
    for (let i = 0; i < p.arrivals.length; i++) unit = gcd(gcd(unit, p.arrivals[i]!), p.departures[i]!);
    unit = Math.max(1, unit);
    w.uint(unit);
    let prevStart = 0;
    for (let t = 0; t < p.trips.length; t++) {
      const base = t * n;
      const start = p.arrivals[base]!;
      w.int((start - prevStart) / unit);
      prevStart = start;
      w.uint((p.departures[base]! - start) / unit);
      let prevDep = p.departures[base]!;
      for (let i = 1; i < n; i++) {
        const a = p.arrivals[base + i]!;
        const d = p.departures[base + i]!;
        if (a < prevDep || d < a) throw new Error(`Pattern trip ${p.trips[t]} has non-monotonic times at position ${i}`);
        w.uint((a - prevDep) / unit);
        w.uint((d - a) / unit);
        prevDep = d;
      }
    }
  }
  return w.bytes();
}

export function decodeTimetable(bytes: Uint8Array): ServiceDayTimetable {
  const r = new VarintReader(bytes);
  if (r.string() !== MAGIC) throw new Error("Not a RailRouter timetable");
  const version = r.uint();
  if (version !== FORMAT_VERSION) throw new Error(`Unsupported timetable format ${version}`);
  const date = r.string();
  const networkVersion = r.string();

  const headsigns: string[] = [];
  for (let i = r.uint(); i > 0; i--) headsigns.push(r.string());

  const trips: TripMeta[] = [];
  for (let i = r.uint(); i > 0; i--) {
    const id = r.string();
    const route = r.uint();
    const headsign = headsigns[r.uint()]!;
    const trainNumber = r.string();
    const directionId = r.uint();
    trips.push({ id, route, headsign, trainNumber, directionId });
  }

  const patterns: Pattern[] = [];
  for (let k = r.uint(); k > 0; k--) {
    const route = r.uint();
    const n = r.uint();
    const stops = new Int32Array(n);
    let prev = 0;
    for (let i = 0; i < n; i++) stops[i] = prev += r.int();
    const sequences = new Int32Array(n);
    prev = 0;
    for (let i = 0; i < n; i++) sequences[i] = prev += r.int();
    const flags = new Uint8Array(n);
    for (let i = 0; i < n; i++) flags[i] = r.uint();
    const nTrips = r.uint();
    const tripIdx = new Int32Array(nTrips);
    prev = 0;
    for (let t = 0; t < nTrips; t++) tripIdx[t] = prev += r.int();
    const unit = r.uint();
    const arrivals = new Int32Array(n * nTrips);
    const departures = new Int32Array(n * nTrips);
    let start = 0;
    for (let t = 0; t < nTrips; t++) {
      const base = t * n;
      start += r.int() * unit;
      arrivals[base] = start;
      let dep = start + r.uint() * unit;
      departures[base] = dep;
      for (let i = 1; i < n; i++) {
        const a = dep + r.uint() * unit;
        dep = a + r.uint() * unit;
        arrivals[base + i] = a;
        departures[base + i] = dep;
      }
    }
    patterns.push({ route, stops, sequences, flags, trips: tripIdx, arrivals, departures });
  }
  if (!r.done) throw new Error("Trailing bytes in timetable");
  return { date, networkVersion, patterns, trips };
}

/** Concatenate per-agency timetables of the same date and network into one. */
export function mergeTimetables(parts: ServiceDayTimetable[]): ServiceDayTimetable {
  if (parts.length === 0) throw new Error("Nothing to merge");
  const { date, networkVersion } = parts[0]!;
  const trips: TripMeta[] = [];
  const patterns: Pattern[] = [];
  for (const part of parts) {
    if (part.date !== date || part.networkVersion !== networkVersion) throw new Error("Cannot merge timetables of different dates or networks");
    const offset = trips.length;
    trips.push(...part.trips);
    for (const p of part.patterns) patterns.push({ ...p, trips: p.trips.map((t) => t + offset) });
  }
  return { date, networkVersion, patterns, trips };
}
