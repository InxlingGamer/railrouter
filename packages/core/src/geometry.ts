/**
 * Route geometry for the map (lazily fetched, never used for routing).
 *
 * One file per id namespace (`<generation>/geo/<ns>.json.gz`, listed in manifest.geometry). It
 * holds one polyline per pair of consecutive *served* stops (the stop sequences the timetable
 * compiler emits), sliced from the agency's shapes.txt and simplified. A leg is drawn by joining
 * the segments board → intermediate… → alight. Each pair is stored once under its canonical key
 * (lexically smaller stop id first); the reverse direction is the same track reversed.
 */

export interface GeometryFile {
  version: 1;
  /** Id namespace, e.g. "path", "njt-hblr". */
  ns: string;
  generation: string;
  /** canonical segmentKey(a, b) → encodePolyline(points from min(a,b) to max(a,b)). */
  segments: Record<string, string>;
}

export type LatLon = [lat: number, lon: number];

/** Canonical key for the track between two namespaced stop ids (order-independent). */
export function segmentKey(a: string, b: string): string {
  return a < b ? `${a}>${b}` : `${b}>${a}`;
}

/** Points from stop `from` to stop `to`, or undefined when the file has no shape for the pair. */
export function lookupSegment(file: GeometryFile, from: string, to: string): LatLon[] | undefined {
  const enc = file.segments[segmentKey(from, to)];
  if (enc === undefined) return undefined;
  const pts = decodePolyline(enc);
  return from < to ? pts : pts.reverse();
}

/**
 * Google encoded-polyline algorithm (precision 5 ≈ 1.1 m), compact and gzip-friendly.
 * https://developers.google.com/maps/documentation/utilities/polylinealgorithm
 */
export function encodePolyline(points: readonly LatLon[], precision = 5): string {
  const f = 10 ** precision;
  let out = "";
  let pLat = 0;
  let pLon = 0;
  for (const [lat, lon] of points) {
    const iLat = Math.round(lat * f);
    const iLon = Math.round(lon * f);
    out += encodeSigned(iLat - pLat) + encodeSigned(iLon - pLon);
    pLat = iLat;
    pLon = iLon;
  }
  return out;
}

export function decodePolyline(s: string, precision = 5): LatLon[] {
  const f = 10 ** precision;
  const out: LatLon[] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      if (i >= s.length) throw new Error("truncated polyline");
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    out.push([lat / f, lon / f]);
  }
  return out;
}

function encodeSigned(v: number): string {
  let n = v < 0 ? ~(v << 1) : v << 1;
  let out = "";
  while (n >= 0x20) {
    out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
    n >>>= 5;
  }
  return out + String.fromCharCode(n + 63);
}
