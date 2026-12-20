import { lookupSegment, type GeometryFile, type Itinerary, type LatLon } from "@railrouter/core";
import { AGENCY_LABEL } from "./stations";

/** GeoJSON positions are [lon, lat]. */
type Position = [number, number];

export interface MapLine {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: Position[] };
  properties: { leg: number; kind: "ride" | "walk"; color: string; approx: boolean };
}

export interface MapPoint {
  type: "Feature";
  geometry: { type: "Point"; coordinates: Position };
  properties: { leg: number; kind: "origin" | "destination" | "transfer" | "stop"; name: string; color: string };
}

/** A station callout (HTML pill on the map): trip ends and one per change of vehicle. */
export interface MapLabel {
  leg: number;
  kind: "origin" | "destination" | "transfer";
  at: Position;
  title: string;
  detail?: string;
}

export interface MapFeatures {
  lines: MapLine[];
  points: MapPoint[];
  labels: MapLabel[];
  /** [[minLon, minLat], [maxLon, maxLat]] per leg index, for fitting the camera to one leg. */
  legBounds: Map<number, [Position, Position]>;
  bounds?: [Position, Position];
  /** Ride sections drawn as straight lines because no track shape was published for them. */
  approxSections: number;
  /** Stops we could not place at all (no coordinates); their sections are left out. */
  unplaced: string[];
}

/** Id namespace of a namespaced stop/trip id ("path:26734" → "path"). */
export const nsOf = (id: string) => id.slice(0, id.indexOf(":"));

const WALK_COLOR = "8a93a3";

/**
 * Turn an itinerary into map lines and markers. Rides follow the agency track geometry between
 * consecutive served stops; a pair without published geometry falls back to a straight line
 * flagged `approx`. Walks are straight dashed lines (we have walking times, not paths).
 */
export function buildMapFeatures(it: Itinerary, coords: Record<string, LatLon>, geo: Map<string, GeometryFile>): MapFeatures {
  const lines: MapLine[] = [];
  const points: MapPoint[] = [];
  const labels: MapLabel[] = [];
  const legBounds = new Map<number, [Position, Position]>();
  const unplaced = new Set<string>();
  let approxSections = 0;
  const pos = (id: string): Position | undefined => {
    const c = coords[id];
    if (!c) {
      unplaced.add(id);
      return undefined;
    }
    return [c[1], c[0]];
  };
  const extend = (leg: number, ps: Position[]) => {
    for (const p of ps) {
      const b = legBounds.get(leg);
      if (!b) legBounds.set(leg, [[p[0], p[1]], [p[0], p[1]]]);
      else {
        b[0][0] = Math.min(b[0][0], p[0]);
        b[0][1] = Math.min(b[0][1], p[1]);
        b[1][0] = Math.max(b[1][0], p[0]);
        b[1][1] = Math.max(b[1][1], p[1]);
      }
    }
  };

  const transitIdx = it.legs.flatMap((l, i) => (l.kind === "transit" ? [i] : []));
  const firstRide = transitIdx[0];
  const lastRide = transitIdx[transitIdx.length - 1];
  const marked = new Set<string>();
  const mark = (stopId: string, p: MapPoint["properties"]) => {
    const at = pos(stopId);
    if (!at || marked.has(stopId)) return;
    marked.add(stopId);
    points.push({ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: p });
  };

  it.legs.forEach((leg, i) => {
    if (leg.kind === "transit") {
      const stops = [leg.board, ...leg.intermediate, leg.alight];
      const file = geo.get(nsOf(leg.board.stopId));
      for (let k = 0; k + 1 < stops.length; k++) {
        const a = stops[k]!.stopId;
        const b = stops[k + 1]!.stopId;
        const shaped = file ? lookupSegment(file, a, b) : undefined;
        let coordinates: Position[];
        if (shaped && shaped.length >= 2) coordinates = shaped.map(([lat, lon]) => [lon, lat]);
        else {
          const pa = pos(a);
          const pb = pos(b);
          if (!pa || !pb) continue;
          coordinates = [pa, pb];
          approxSections++;
        }
        lines.push({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: { leg: i, kind: "ride", color: leg.routeColor, approx: !shaped } });
        extend(i, coordinates);
      }
      mark(leg.board.stopId, { leg: i, kind: i === firstRide ? "origin" : "transfer", name: leg.board.stopName, color: leg.routeColor });
      mark(leg.alight.stopId, { leg: i, kind: i === lastRide ? "destination" : "transfer", name: leg.alight.stopName, color: leg.routeColor });
      for (const s of leg.intermediate) mark(s.stopId, { leg: i, kind: "stop", name: s.stopName, color: leg.routeColor });
    } else {
      const pa = pos(leg.fromStopId);
      const pb = pos(leg.toStopId);
      if (!pa || !pb) return;
      extend(i, [pa, pb]);
      const walkMin = Math.max(1, Math.round(leg.walkSec / 60));
      const same = leg.fromStopName === leg.toStopName;
      const prev = it.legs.slice(0, i).findLast((l) => l.kind === "transit"), next = it.legs.slice(i + 1).find((l) => l.kind === "transit");
      const system = prev?.kind === "transit" && next?.kind === "transit" && prev.agency !== next.agency ? next.agency : undefined;
      labels.push({
        leg: i,
        kind: "transfer",
        at: [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2],
        // Like the timeline: "New York Penn Station → Penn Station (LIRR)", not Penn → Penn.
        title: same ? leg.toStopName : `${leg.fromStopName} → ${leg.toStopName}${system ? ` (${AGENCY_LABEL[system]})` : ""}`,
        detail: leg.walkSec > 0 && leg.fromStopId !== leg.toStopId ? `Change · ${walkMin} min walk` : "Change",
      });
      if (pa[0] === pb[0] && pa[1] === pb[1]) return;
      lines.push({ type: "Feature", geometry: { type: "LineString", coordinates: [pa, pb] }, properties: { leg: i, kind: "walk", color: WALK_COLOR, approx: false } });
    }
  });

  const first = firstRide !== undefined ? it.legs[firstRide] : undefined;
  const last = lastRide !== undefined ? it.legs[lastRide] : undefined;
  if (first?.kind === "transit") {
    const at = pos(first.board.stopId);
    if (at) labels.unshift({ leg: firstRide!, kind: "origin", at, title: first.board.stopName });
  }
  if (last?.kind === "transit") {
    const at = pos(last.alight.stopId);
    if (at) labels.push({ leg: lastRide!, kind: "destination", at, title: last.alight.stopName });
  }

  // Markers draw in order: plain stops under transfer/terminal markers.
  const rank = { stop: 0, transfer: 1, origin: 2, destination: 2 } as const;
  points.sort((x, y) => rank[x.properties.kind] - rank[y.properties.kind]);

  let bounds: [Position, Position] | undefined;
  for (const b of legBounds.values()) {
    if (!bounds) bounds = [[...b[0]], [...b[1]]];
    else {
      bounds[0][0] = Math.min(bounds[0][0], b[0][0]);
      bounds[0][1] = Math.min(bounds[0][1], b[0][1]);
      bounds[1][0] = Math.max(bounds[1][0], b[1][0]);
      bounds[1][1] = Math.max(bounds[1][1], b[1][1]);
    }
  }
  return { lines, points, labels, legBounds, ...(bounds ? { bounds } : {}), approxSections, unplaced: [...unplaced] };
}

/** Every stop id an itinerary touches (to ask the planner worker for coordinates). */
export function stopIdsOf(it: Itinerary): string[] {
  const ids = new Set<string>();
  for (const l of it.legs) {
    if (l.kind === "transit") [l.board, ...l.intermediate, l.alight].forEach((s) => ids.add(s.stopId));
    else {
      ids.add(l.fromStopId);
      ids.add(l.toStopId);
    }
  }
  return [...ids];
}

/** Namespaces whose geometry files the itinerary needs. */
export function namespacesOf(it: Itinerary): string[] {
  return [...new Set(it.legs.flatMap((l) => (l.kind === "transit" ? [nsOf(l.board.stopId)] : [])))];
}
