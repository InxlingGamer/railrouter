import type { LatLon } from "@railrouter/core";
import { GtfsZip, type CsvRow } from "../gtfs-zip.ts";
import { distance, interpolate, localPoint, projectFraction, validPoint } from "./math.ts";

export interface Shape { points: LatLon[]; distances?: number[] | undefined }

/** Only referenced shapes are retained; CSV parsing stays streaming. */
export async function readShapes(rows: AsyncIterable<CsvRow>, wanted: ReadonlySet<string>): Promise<Map<string, Shape>> {
  const groups = new Map<string, { sequence: number; point: LatLon; distance: number }[]>();
  const invalid = new Set<string>();
  for await (const r of rows) {
    const id = r.shape_id!;
    if (!wanted.has(id) || invalid.has(id)) continue;
    const point: LatLon = [r.shape_pt_lat ? Number(r.shape_pt_lat) : NaN, r.shape_pt_lon ? Number(r.shape_pt_lon) : NaN];
    const sequence = r.shape_pt_sequence ? Number(r.shape_pt_sequence) : NaN;
    if (!validPoint(point) || !Number.isFinite(sequence)) { invalid.add(id); groups.delete(id); continue; }
    let group = groups.get(id);
    if (!group) groups.set(id, group = []);
    group.push({ sequence, point, distance: r.shape_dist_traveled ? Number(r.shape_dist_traveled) : NaN });
  }
  const out = new Map<string, Shape>();
  for (const [id, group] of groups) {
    group.sort((a, b) => a.sequence - b.sequence);
    if (group.length < 2 || group.some((r, i) => i > 0 && r.sequence === group[i - 1]!.sequence)) continue;
    const distances = group.map((r) => r.distance);
    const consistent = distances.every((d, i) => Number.isFinite(d) && d >= 0 && (i === 0 || d >= distances[i - 1]!)) && distances.at(-1)! > distances[0]!;
    out.set(id, { points: group.map((r) => r.point), distances: consistent ? distances : undefined });
  }
  return out;
}
export async function loadShapes(path: string, wanted: ReadonlySet<string>): Promise<Map<string, Shape>> {
  if (wanted.size === 0) return new Map();
  const zip = await GtfsZip.open(path);
  try { return await readShapes(zip.rows("shapes.txt"), wanted); }
  finally { zip.close(); }
}

/**
 * Committed shapes for a feed that publishes none (config/path-shapes.json): route_id → [lat, lon]
 * points. Anything malformed throws, so a bad edit stops the build instead of dropping map lines.
 */
export function parseCuratedShapes(file: string, text: string): Map<string, Shape> {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  let lines: unknown;
  try { lines = (JSON.parse(text) as { lines?: unknown } | null)?.lines; }
  catch (error) { fail(`not valid JSON (${(error as Error).message})`); }
  if (!lines || typeof lines !== "object" || Array.isArray(lines) || !Object.keys(lines).length) fail('needs a non-empty "lines" object');
  return new Map(Object.entries(lines as Record<string, unknown>).map(([route, points]) => {
    if (!Array.isArray(points) || points.length < 2) fail(`line ${route} needs at least two points`);
    const bad = (points as unknown[]).findIndex((p) => !Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === "number") || !validPoint(p as LatLon));
    if (bad >= 0) fail(`line ${route} point ${bad + 1} is not [latitude, longitude]`);
    return [route, { points: points as LatLon[] }];
  }));
}

/** Furthest a stop may sit from the feed's own track, in metres. */
export const MAX_OFFSET_M = 100;
/**
 * The same for a curated shape, which was drawn for an earlier file's station points: PATH's file on
 * panynj.gov puts Journal Square 109 m from the track that the shapes follow.
 */
export const CURATED_MAX_OFFSET_M = 150;

export interface Projection { position: number; point: LatLon; offset: number }
function at(shape: Shape, position: number, stop: LatLon): Projection {
  const i = Math.min(Math.floor(position), shape.points.length - 2);
  const point = interpolate(shape.points[i]!, shape.points[i + 1]!, position - i);
  return { position, point, offset: distance(stop, point) };
}

/** Use agency distance units only when both arrays are complete and consistent. */
export function projectStops(shape: Shape, stops: readonly LatLon[], stopDistances?: ArrayLike<number>, maxOffset = MAX_OFFSET_M): Projection[] {
  const ds = shape.distances;
  if (ds && stopDistances?.length === stops.length) {
    const values = Array.from(stopDistances);
    if (values.every((d, i) => Number.isFinite(d) && d >= ds[0]! && d <= ds.at(-1)! && (i === 0 || d >= values[i - 1]!))) {
      let edge = 0;
      const hinted = values.map((d, i) => {
        while (edge < ds.length - 2 && ds[edge + 1]! <= d) edge++;
        const span = ds[edge + 1]! - ds[edge]!;
        return at(shape, edge + (span > 0 ? (d - ds[edge]!) / span : 0), stops[i]!);
      });
      // Geographically inconsistent hints fall back to forward nearest projection.
      if (hinted.every((p) => p.offset <= maxOffset)) return hinted;
    }
  }
  let previous = 0;
  return stops.map((stop) => {
    if (previous === shape.points.length - 1) return at(shape, previous, stop);
    let best: Projection | undefined;
    for (let i = Math.floor(previous); i < shape.points.length - 1; i++) {
      const a = localPoint(shape.points[i]!, stop), b = localPoint(shape.points[i + 1]!, stop);
      const fraction = Math.max(i === Math.floor(previous) ? previous - i : 0, projectFraction([0, 0], a, b));
      const p = at(shape, i + fraction, stop);
      if (!best || p.offset < best.offset - 1e-7) best = p;
    }
    previous = best!.position;
    return best!;
  });
}

export function sliceShape(shape: Shape, a: Projection, b: Projection): LatLon[] {
  const points: LatLon[] = [a.point];
  for (let i = Math.floor(a.position) + 1; i < b.position; i++) points.push(shape.points[i]!);
  points.push(b.point);
  return points;
}

/** Some feeds reuse a shape in both directions. Reorient only when the entire
 * reversed trip projects within the hard offset limit and forward projection fails.
 * Each projection still searches monotonically forward along the oriented track.
 */
export function projectTrip(shape: Shape, stops: readonly LatLon[], stopDistances?: ArrayLike<number>, maxOffset = MAX_OFFSET_M): { shape: Shape; projections: Projection[] } {
  const projections = projectStops(shape, stops, stopDistances, maxOffset);
  if (projections.some((p) => p.offset > maxOffset)) {
    const reversed: Shape = { points: [...shape.points].reverse() };
    const reverseProjections = projectStops(reversed, stops, undefined, maxOffset);
    if (reverseProjections.every((p) => p.offset <= maxOffset)) return { shape: reversed, projections: reverseProjections };
  }
  return { shape, projections };
}
