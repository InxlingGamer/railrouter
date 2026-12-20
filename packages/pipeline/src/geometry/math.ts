import type { LatLon } from "@railrouter/core";

const METRES_PER_DEGREE = Math.PI * 6_371_000 / 180;
export const validPoint = (p: LatLon): boolean => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

/** Local equirectangular metres; fixed latitude throughout a simplification. */
export function localPoint(p: LatLon, origin: LatLon): LatLon {
  return [(p[0] - origin[0]) * METRES_PER_DEGREE, (p[1] - origin[1]) * METRES_PER_DEGREE * Math.cos(origin[0] * Math.PI / 180)];
}
export function distance(a: LatLon, b: LatLon): number {
  const dy = (b[0] - a[0]) * METRES_PER_DEGREE;
  const dx = (b[1] - a[1]) * METRES_PER_DEGREE * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180);
  return Math.hypot(dx, dy);
}

export function projectFraction(p: LatLon, a: LatLon, b: LatLon): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const n = dx * dx + dy * dy;
  return n === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n));
}
export function interpolate(a: LatLon, b: LatLon, t: number): LatLon {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
export function pointSegmentDistance(p: LatLon, a: LatLon, b: LatLon): number {
  const q = interpolate(a, b, projectFraction(p, a, b));
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

/** Iterative Douglas-Peucker: bounded stack even on very long shapes. */
export function simplify(points: readonly LatLon[], tolerance = 4): LatLon[] {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error("Invalid geometry tolerance");
  if (points.length <= 2) return points.map((p) => [...p]);
  const origin: LatLon = [points.reduce((s, p) => s + p[0], 0) / points.length, points[0]![1]];
  const local = points.map((p) => localPoint(p, origin));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let farthest = -1, max = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = pointSegmentDistance(local[i]!, local[a]!, local[b]!);
      if (d > max) { max = d; farthest = i; }
    }
    if (farthest >= 0) {
      keep[farthest] = 1;
      stack.push([a, farthest], [farthest, b]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => [...p]);
}
