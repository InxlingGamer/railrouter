import { encodePolyline, segmentKey, type GeometryFile, type LatLon, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { gzipSync } from "node:zlib";
import type { FeedData, FeedTrip } from "../load-feed.ts";
import { distance, simplify, validPoint } from "./math.ts";
import { CURATED_MAX_OFFSET_M, loadShapes, MAX_OFFSET_M, projectTrip, sliceShape, type Projection, type Shape } from "./shapes.ts";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export type MissingReason = "no-shape" | "missing-or-invalid-shape" | "invalid-stop" | "off-shape" | "too-long";
interface Candidate { trip: FeedTrip; stops: number[]; sequences: number[]; count: number }

/** Retains compact representatives, never complete timetables across dates. */
export class GeometryCollector {
  readonly pairs = new Set<string>();
  readonly candidates = new Map<string, Candidate>();
  private readonly trips: Map<string, FeedTrip>;
  /** `curated`: shapes by the feed's route_id, for trips the feed gives no shape of their own. */
  constructor(readonly ns: string, readonly feed: FeedData, private readonly network: Pick<Network, "stops">, readonly curated: ReadonlyMap<string, Shape> = new Map()) {
    this.trips = new Map(feed.trips.map((t) => [`${ns}:${t.tripId}`, t]));
  }
  add(timetable: ServiceDayTimetable): void {
    for (const pattern of timetable.patterns) {
      const stops = Array.from(pattern.stops), sequences = Array.from(pattern.sequences);
      for (let i = 1; i < stops.length; i++) this.pairs.add(segmentKey(this.network.stops[stops[i - 1]!]!.id, this.network.stops[stops[i]!]!.id));
      const representatives = new Map<string, FeedTrip>();
      for (const idx of pattern.trips) {
        const trip = this.trips.get(timetable.trips[idx]!.id);
        if (!trip || (!trip.shapeId && !this.curated.has(trip.routeId))) continue;
        const shapeId = trip.shapeId ?? "";
        const prev = representatives.get(shapeId);
        if (!prev || compare(trip.tripId, prev.tripId) < 0) representatives.set(shapeId, trip);
      }
      for (const [shapeId, trip] of representatives) {
        const key = JSON.stringify([pattern.route, stops, sequences, Array.from(pattern.flags), shapeId]);
        const prev = this.candidates.get(key);
        // Compare actual emitted pattern sizes; repeated dates must not multiply popularity.
        const count = pattern.trips.length;
        if (!prev || count > prev.count || (count === prev.count && compare(trip.tripId, prev.trip.tripId) < 0)) this.candidates.set(key, { trip, stops, sequences, count });
      }
    }
  }
}

export interface GeometrySource { collector: GeometryCollector; zipPath: string }
export interface GeometryResult {
  file: GeometryFile;
  json: string;
  gzip: Buffer;
  missing: { key: string; reason: MissingReason }[];
  reasons: Partial<Record<MissingReason, number>>;
}
interface Choice { curated: boolean; count: number; shapeId: string; feedId: string; tripId: string; encoded?: string; reason?: MissingReason }
/** A rejected candidate never hides a drawable one, and a curated shape never hides a feed's own. */
function replaces(next: Choice, previous: Choice | undefined): boolean {
  if (!previous) return true;
  const drawn = next.encoded !== undefined;
  if (drawn !== (previous.encoded !== undefined)) return drawn;
  if (next.curated !== previous.curated) return !next.curated;
  return next.count > previous.count || (next.count === previous.count && (compare(next.shapeId, previous.shapeId) || compare(next.feedId, previous.feedId) || compare(next.tripId, previous.tripId)) < 0);
}

/** Separated from I/O for fixture tests. The supplied Map belongs to one source feed. */
export function evaluateSource(collector: GeometryCollector, shapes: ReadonlyMap<string, Shape>, network: Pick<Network, "stops">, tolerance = 4): Map<string, Choice> {
  const selected = new Map<string, Choice>();
  const cache = new Map<FeedTrip, { shape: Shape | undefined; projections: Projection[] | undefined; occurrences: Map<number, number> }>();
  for (const c of collector.candidates.values()) {
    const own = c.trip.shapeId ? shapes.get(c.trip.shapeId) : undefined;
    const originalShape = own ?? collector.curated.get(c.trip.routeId);
    const curated = !own && !!originalShape;
    const maxOffset = curated ? CURATED_MAX_OFFSET_M : MAX_OFFSET_M;
    let view = cache.get(c.trip);
    if (!view) {
      const stops: LatLon[] = Array.from(c.trip.stops, (idx) => {
        const row = collector.feed.stops.get(collector.feed.stopIds[idx]!)!;
        return [row?.stop_lat ? Number(row.stop_lat) : NaN, row?.stop_lon ? Number(row.stop_lon) : NaN];
      });
      const projected = originalShape && stops.every(validPoint) ? projectTrip(originalShape, stops, c.trip.shapeDistances, maxOffset) : undefined;
      view = {
        shape: projected?.shape ?? originalShape,
        projections: projected?.projections,
        occurrences: new Map(Array.from(c.trip.sequences, (seq, i) => [seq, i])),
      };
      cache.set(c.trip, view);
    }
    const shape = view.shape;
    for (let i = 1; i < c.stops.length; i++) {
      const a = network.stops[c.stops[i - 1]!]!, b = network.stops[c.stops[i]!]!;
      const key = segmentKey(a.id, b.id);
      const choice: Choice = { curated, count: c.count, shapeId: c.trip.shapeId ?? "", feedId: collector.feed.feedId, tripId: c.trip.tripId };
      const ai = view.occurrences.get(c.sequences[i - 1]!), bi = view.occurrences.get(c.sequences[i]!);
      const pa = ai === undefined ? undefined : view.projections?.[ai], pb = bi === undefined ? undefined : view.projections?.[bi];
      if (!shape) choice.reason = "missing-or-invalid-shape";
      else if (!pa || !pb || !validPoint([a.lat, a.lon]) || !validPoint([b.lat, b.lon])) choice.reason = "invalid-stop";
      else if (distance([a.lat, a.lon], pa.point) > maxOffset || distance([b.lat, b.lon], pb.point) > maxOffset) choice.reason = "off-shape";
      else {
        const points = sliceShape(shape, pa, pb);
        let length = 0;
        for (let j = 1; j < points.length; j++) length += distance(points[j - 1]!, points[j]!);
        if (length > 3 * distance([a.lat, a.lon], [b.lat, b.lon]) + 500) choice.reason = "too-long";
        else {
          const simplified = simplify(points, tolerance);
          choice.encoded = encodePolyline(a.id < b.id ? simplified : simplified.reverse());
        }
      }
      if (replaces(choice, selected.get(key))) selected.set(key, choice);
    }
  }
  return selected;
}

export function finishGeometry(ns: string, generation: string, pairs: ReadonlySet<string>, choices: ReadonlyMap<string, Choice>): GeometryResult {
  const segments: Record<string, string> = {};
  const missing: GeometryResult["missing"] = [];
  const reasons: GeometryResult["reasons"] = {};
  for (const key of [...pairs].sort(compare)) {
    const c = choices.get(key);
    if (c?.encoded !== undefined) segments[key] = c.encoded;
    else {
      const reason = c?.reason ?? "no-shape";
      missing.push({ key, reason });
      reasons[reason] = (reasons[reason] ?? 0) + 1;
    }
  }
  const file: GeometryFile = { version: 1, ns, generation, segments };
  const json = JSON.stringify(file);
  return { file, json, gzip: gzipSync(json, { level: 9 }), missing, reasons };
}

/** Load and release one feed's shapes at a time, including overlapping source snapshots. */
export async function buildGeometry(ns: string, generation: string, sources: readonly GeometrySource[], network: Pick<Network, "stops">): Promise<GeometryResult> {
  const pairs = new Set<string>();
  const choices = new Map<string, Choice>();
  for (const { collector, zipPath } of sources) {
    for (const key of collector.pairs) pairs.add(key);
    if (collector.pairs.size === 0) continue;
    const wanted = new Set(collector.feed.trips.flatMap((t) => t.shapeId ? [t.shapeId] : []));
    const shapes = await loadShapes(zipPath, wanted);
    for (const [key, choice] of evaluateSource(collector, shapes, network)) {
      if (replaces(choice, choices.get(key))) choices.set(key, choice);
    }
  }
  return finishGeometry(ns, generation, pairs, choices);
}
