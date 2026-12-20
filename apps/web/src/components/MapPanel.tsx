"use client";
import type { GeometryFile, Itinerary } from "@railrouter/core";
import type * as MapLibre from "maplibre-gl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LinePill } from "./LinePill";
import { ChevronIcon, CloseIcon } from "./icons";
import { arrClock, depClock } from "@/lib/format";
import { loadGeometry } from "@/lib/geometry";
import { buildMapFeatures, namespacesOf, stopIdsOf, type MapFeatures, type MapLabel } from "@/lib/map-features";
import { BASEMAP, loadMapLibre, type MapLibreModule } from "@/lib/maplibre";
import { planner } from "@/lib/planner";

interface Props {
  it: Itinerary;
  title: string;
  theme: "light" | "dark";
  focusLeg?: number | undefined;
  onFocusLeg: (leg: number | undefined) => void;
  onClose: () => void;
}

const LINES = "rr-lines";
const POINTS = "rr-points";
const HIT = "rr-hit";
const DIMMABLE = ["rr-ride-casing", "rr-ride", "rr-ride-approx", "rr-walk", "rr-arrows"] as const;
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Route map for one itinerary: a side panel on wide screens, a collapsible bottom sheet on phones.
 * MapLibre and the track geometry load only when this panel is first opened.
 */
/** Tiles and MapLibre come from the network; offline, say so instead of a generic failure (ADR-006). */
const failMessage = () => (navigator.onLine ? "Couldn't load the map" : "The map needs an internet connection");

export function MapPanel({ it, title, theme, focusLeg, onFocusLeg, onClose }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre.Map | undefined>(undefined);
  const mlRef = useRef<MapLibreModule | undefined>(undefined);
  const onFocusRef = useRef(onFocusLeg);
  onFocusRef.current = onFocusLeg;
  const [features, setFeatures] = useState<MapFeatures>();
  const [styleTick, setStyleTick] = useState(0);
  const [failed, setFailed] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const phone = usePhone();
  const dragY = useRef<number | undefined>(undefined);
  const sheet = useRef<HTMLElement>(null);
  const theme0 = useRef(theme);
  /** What the camera should show, re-applied after a resize until the user pans or zooms. */
  const target = useRef<MapLibre.LngLatBoundsLike | undefined>(undefined);
  const userMoved = useRef(false);
  /** False between setStyle() and the style.load that follows (sources/layers can't be added). */
  const styleReady = useRef(false);

  // Map data: stop coordinates from the planner worker + per-agency track geometry.
  useEffect(() => {
    let cancelled = false;
    setFeatures(undefined);
    (async () => {
      try {
        const { api, ready } = planner();
        await ready;
        const namespaces = namespacesOf(it);
        const [coords, files] = await Promise.all([
          api.stopCoords(stopIdsOf(it)),
          Promise.all(namespaces.map((ns) => loadGeometry(ns))),
        ]);
        const geo = new Map<string, GeometryFile>();
        namespaces.forEach((ns, i) => files[i] && geo.set(ns, files[i]));
        if (!cancelled) setFeatures(buildMapFeatures(it, coords, geo));
      } catch (e) {
        if (!cancelled) {
          console.warn("[RailRouter] map data:", e);
          setFailed(failMessage());
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [it, attempt]);

  // The map itself, recreated on Retry so a failed basemap style is downloaded again. On phones it
  // starts once the sheet has slid in: creating the WebGL map blocks the main thread for a few
  // hundred milliseconds, which would stall the slide.
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    styleReady.current = false;
    target.current = undefined;
    setStyleTick(0);
    Promise.all([loadMapLibre(), sheetSettled(sheet.current)])
      .then(([ml]) => {
        const el = container.current;
        if (disposed || !el) return;
        mlRef.current = ml;
        const map = new ml.Map({
          container: el,
          style: BASEMAP[theme0.current],
          center: [-74.03, 40.73],
          zoom: 11,
          attributionControl: { compact: true },
          // 3× phone screens draw at 2×: 2.25× fewer pixels per camera frame, barely softer lines.
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          dragRotate: false,
          pitchWithRotate: false,
        });
        mapRef.current = map;
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.on("style.load", () => {
          styleReady.current = true;
          tuneBasemap(map);
          addArrowImage(map);
          setStyleTick((t) => t + 1);
        });
        map.on("click", (e) => {
          const hit = map.getLayer(HIT) ? map.queryRenderedFeatures(e.point, { layers: [HIT] })[0] : undefined;
          onFocusRef.current(hit ? Number(hit.properties.leg) : undefined);
        });
        map.on("mouseenter", HIT, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", HIT, () => (map.getCanvas().style.cursor = ""));
        map.on("movestart", (e) => {
          if ((e as { originalEvent?: Event }).originalEvent) userMoved.current = true;
        });
        map.on("error", (e) => {
          console.warn("[RailRouter] map:", e.error?.message ?? e);
          // Only a style that never loaded is fatal; a single failed tile later is not.
          if (!disposed && !styleReady.current) setFailed(failMessage());
        });
        observer = new ResizeObserver(() => {
          map.resize();
          if (target.current && !userMoved.current) map.fitBounds(target.current, { padding: fitPadding(map), maxZoom: 15, duration: 0 });
        });
        observer.observe(el);
      })
      .catch((e: unknown) => {
        console.warn("[RailRouter] map:", e);
        if (!disposed) setFailed(failMessage());
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = undefined;
      mlRef.current = undefined;
    };
  }, [attempt]);

  // Basemap follows the app theme; our layers are re-added on the next style.load.
  useEffect(() => {
    const map = mapRef.current;
    if (map && theme0.current !== theme) {
      styleReady.current = false;
      map.setStyle(BASEMAP[theme], { diff: false });
    }
    theme0.current = theme;
  }, [theme]);

  // Route overlay (after every style load and whenever the itinerary changes). A theme switch
  // replaces the style; the overlay is redrawn by the style.load that follows, never before it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !features || !styleReady.current) return;
    drawOverlay(map, features);
  }, [features, styleTick]);

  // Camera: whole trip, or the focused leg.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !features || styleTick === 0) return;
    const b = (focusLeg !== undefined ? features.legBounds.get(focusLeg) : undefined) ?? features.bounds;
    target.current = b;
    userMoved.current = false;
    if (b) map.fitBounds(b, { padding: fitPadding(map), maxZoom: 15, duration: reducedMotion() ? 0 : 600 });
    for (const id of DIMMABLE) {
      if (!map.getLayer(id)) continue;
      const prop = id === "rr-arrows" ? "icon-opacity" : "line-opacity";
      const full = id === "rr-ride-approx" ? 0.7 : 1;
      map.setPaintProperty(id, prop, focusLeg === undefined ? full : ["case", ["==", ["get", "leg"], focusLeg], full, 0.22]);
    }
  }, [features, focusLeg, styleTick]);

  // Station callouts as HTML (Geist, app tokens), hidden where they would collide.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml || !features || styleTick === 0) return;
    const markers = features.labels.map((l) => {
      const el = labelElement(l, focusLeg, () => onFocusRef.current(l.leg));
      return { el, marker: new ml.Marker({ element: el, anchor: "top", offset: [0, 9] }).setLngLat(l.at).addTo(map) };
    });
    // Callout sizes don't change while the camera moves: measure once, then place them from the
    // projected coordinates, so a camera frame never forces a layout.
    let frame = 0;
    let boxes: Callout[] | undefined;
    const layout = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        boxes ??= markers.map(({ el }, i) => ({ el, at: features.labels[i]!.at, w: el.offsetWidth, h: el.offsetHeight, rank: rank(el), hidden: false }));
        declutter(map, boxes);
      });
    };
    const resized = new ResizeObserver(() => { boxes = undefined; layout(); });
    markers.forEach(({ el }) => resized.observe(el));
    layout();
    map.on("move", layout);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      map.off("move", layout);
      markers.forEach((m) => m.marker.remove());
    };
  }, [features, focusLeg, styleTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const focused = focusLeg !== undefined ? it.legs[focusLeg] : undefined;
  const rides = it.legs.flatMap((l) => (l.kind === "transit" ? [l] : []));
  const subtitle = focused
    ? focused.kind === "transit"
      ? `${focused.routeName} · ${focused.board.stopName} → ${focused.alight.stopName}`
      : `Walk / change: ${focused.fromStopName} → ${focused.toStopName}`
    : "Tap a line to focus it";

  return (
    // Phones draw edge to edge (viewport-fit=cover): keep the sheet clear of the home indicator and,
    // in landscape, the notch side. Collapsing slides the sheet down (transform) instead of
    // shrinking it, so the map never resizes mid-animation.
    <aside
      ref={sheet}
      aria-label="Route map"
      className={`rr-rim rr-map-panel rr-sheet-in fixed inset-x-0 bottom-0 z-40 flex h-[56dvh] flex-col rounded-b-none lg:inset-x-auto lg:bottom-4 lg:right-4 lg:top-4 lg:h-auto lg:w-[min(44vw,640px)] lg:rounded-b-[22px] ${collapsed ? "is-collapsed" : ""}`}
    >
      <div className="rr-rim-inner flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-none pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:rounded-b-[19px] lg:p-0">
      <header
        className="flex touch-none items-center gap-1 border-b border-line py-1.5 pl-1.5 pr-1.5 lg:touch-auto lg:pl-4"
        onPointerDown={(e) => (dragY.current = e.clientY)}
        onPointerUp={(e) => {
          if (dragY.current === undefined) return;
          const dy = e.clientY - dragY.current;
          dragY.current = undefined;
          if (dy < -30) setCollapsed(false);
          else if (dy > 30) setCollapsed(true);
        }}
      >
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-expanded={!collapsed} aria-label={collapsed ? "Expand map" : "Collapse map"} className="rounded-lg p-2.5 text-ink-2 hover:bg-surface-2 lg:hidden">
          <ChevronIcon className={`rr-card-chevron ${collapsed ? "rotate-180" : ""}`} />
        </button>
        <div className="min-w-0 flex-1" aria-label={title}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="tabular shrink-0 whitespace-nowrap text-[15px] font-semibold tracking-tight">
              {depClock(it.departureMs)} <span className="text-ink-3">→</span> {arrClock(it.arrivalMs)}
            </span>
            <PillLane rides={rides} />
          </div>
          <div className="truncate text-[12px] text-ink-3">{subtitle}</div>
        </div>
        {focused && (
          <button type="button" onClick={() => onFocusLeg(undefined)} className="rr-sfrost min-h-8 rounded-[10px] px-2 text-[12px] font-medium text-accent">
            Whole trip
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close map" className="rounded-lg p-2.5 text-ink-2 hover:bg-surface-2 hover:text-ink">
          <CloseIcon />
        </button>
      </header>
      {/* Collapsed on a phone: the map is out of view, so out of the tab order and the accessibility tree too. */}
      <div className="rr-map-body relative min-h-0 flex-1" inert={(collapsed && phone) || undefined}>
        {/* MapLibre makes its container position:relative, so size it rather than inset it. */}
        <div ref={container} className="rr-map h-full w-full" />
        {!failed && (!features || styleTick === 0) && <div className="absolute inset-0 bg-surface-2" aria-label="Loading map" />}
        {failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-[13px] text-ink-2" role="alert">
            <span>{failed}</span>
            <button type="button" onClick={() => { setFailed(undefined); setAttempt((a) => a + 1); }} className="rr-sfrost min-h-8 rounded-[10px] px-4 py-2 font-medium text-accent">Retry</button>
          </div>
        )}
      </div>
      {!failed && features && features.approxSections > 0 && (
        <p className="border-t border-line px-4 py-2 text-[11px] text-ink-3">Thin dashed sections: no published track shape, drawn as a straight line between stations.</p>
      )}
      </div>
    </aside>
  );
}

function drawOverlay(map: MapLibre.Map, f: MapFeatures) {
  const lines = { type: "FeatureCollection" as const, features: f.lines };
  const points = { type: "FeatureCollection" as const, features: f.points };
  const lineSrc = map.getSource(LINES) as MapLibre.GeoJSONSource | undefined;
  const pointSrc = map.getSource(POINTS) as MapLibre.GeoJSONSource | undefined;
  if (lineSrc && pointSrc) {
    lineSrc.setData(lines);
    pointSrc.setData(points);
    return;
  }
  const surface = token("--surface");
  const ink = token("--text");
  const muted = token("--text-3");
  const color: MapLibre.ExpressionSpecification = ["concat", "#", ["get", "color"]];
  map.addSource(LINES, { type: "geojson", data: lines });
  map.addSource(POINTS, { type: "geojson", data: points });
  const ride: MapLibre.FilterSpecification = ["all", ["==", ["get", "kind"], "ride"], ["!", ["get", "approx"]]];
  const approx: MapLibre.FilterSpecification = ["all", ["==", ["get", "kind"], "ride"], ["get", "approx"]];
  const round = { "line-cap": "round", "line-join": "round" } as const;
  map.addLayer({ id: "rr-ride-casing", type: "line", source: LINES, filter: ride, layout: round, paint: { "line-color": surface, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 6.5, 12, 8.5, 15, 11] } });
  map.addLayer({ id: "rr-ride", type: "line", source: LINES, filter: ride, layout: round, paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.5, 12, 5, 15, 7] } });
  map.addLayer({ id: "rr-ride-approx", type: "line", source: LINES, filter: approx, layout: round, paint: { "line-color": color, "line-width": 2.5, "line-dasharray": [2, 2], "line-opacity": 0.7 } });
  map.addLayer({ id: "rr-walk", type: "line", source: LINES, filter: ["==", ["get", "kind"], "walk"], layout: round, paint: { "line-color": muted, "line-width": 3.5, "line-dasharray": [0.1, 1.8], "line-opacity": 1 } });
  map.addLayer({
    id: "rr-arrows",
    type: "symbol",
    source: LINES,
    filter: ride,
    layout: { "symbol-placement": "line", "symbol-spacing": 120, "icon-image": "rr-arrow", "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 0.45, 15, 0.8], "icon-allow-overlap": true, "icon-ignore-placement": true },
  });
  // Wide invisible line so rides and walks are easy to tap.
  map.addLayer({ id: HIT, type: "line", source: LINES, layout: round, paint: { "line-color": "#000", "line-opacity": 0, "line-width": 18 } });
  // Same language as the timeline: surface-filled dots ringed in the line colour.
  map.addLayer({ id: "rr-stops", type: "circle", source: POINTS, filter: ["==", ["get", "kind"], "stop"], minzoom: 10.5, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10.5, 2, 15, 4.5], "circle-color": surface, "circle-stroke-color": color, "circle-stroke-width": 1.5 } });
  map.addLayer({
    id: "rr-key-stops",
    type: "circle",
    source: POINTS,
    filter: ["!=", ["get", "kind"], "stop"],
    paint: { "circle-radius": ["match", ["get", "kind"], "transfer", 5, 6.5], "circle-color": ["match", ["get", "kind"], "transfer", surface, ink], "circle-stroke-color": ["match", ["get", "kind"], "transfer", color, surface], "circle-stroke-width": 3 },
  });
}

/** White chevron pointing along the line (drawn once per style; styles reset images). */
function addArrowImage(map: MapLibre.Map) {
  if (map.hasImage("rr-arrow")) return;
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(11, 8);
  ctx.lineTo(21, 16);
  ctx.lineTo(11, 24);
  ctx.stroke();
  map.addImage("rr-arrow", ctx.getImageData(0, 0, size, size), { pixelRatio: 2 });
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Quiet the OpenFreeMap basemap so it reads like the app: app background, soft water, no parks,
 * buildings, basemap railways, road names or minor places; remaining place names in muted ink.
 */
const HIDE = /^(park|landuse_park|landcover_wood|landuse_residential|building|aeroway|road_area_pier|road_pier|highway_path|railway|tunnel_|boundary|highway-name|highway_name|highway-shield|road_shield|road_oneway|airport|label_other|place_other|label_village|place_village|place_suburb|waterway_line_label|water_name|label_country|place_country|label_state|place_state)|casing/;
function tuneBasemap(map: MapLibre.Map) {
  const dark = document.documentElement.dataset.theme === "dark";
  const bg = token("--bg");
  const water = dark ? "#111826" : "#dbe2ec";
  const road = dark ? "#1b2029" : "#ffffff";
  const majorRoad = dark ? "#222833" : "#ffffff";
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id;
    try {
      if (HIDE.test(id)) map.setLayoutProperty(id, "visibility", "none");
      else if (layer.type === "background") map.setPaintProperty(id, "background-color", bg);
      else if (id === "water") map.setPaintProperty(id, "fill-color", water);
      else if (id === "waterway") map.setPaintProperty(id, "line-color", water);
      else if (layer.type === "fill") map.setPaintProperty(id, "fill-opacity", 0);
      else if (layer.type === "line" && id.startsWith("highway")) map.setPaintProperty(id, "line-color", /motorway|major/.test(id) ? majorRoad : road);
      else if (layer.type === "symbol") {
        map.setPaintProperty(id, "text-color", token("--text-3"));
        map.setPaintProperty(id, "text-halo-color", bg);
        map.setPaintProperty(id, "text-halo-width", 1.2);
      }
    } catch {
      /* a style revision without this property: leave the layer as published */
    }
  }
}

function labelElement(l: MapLabel, focusLeg: number | undefined, onClick: () => void): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  const active = focusLeg === l.leg;
  // The changes at either end of a focused ride stay readable; everything further away dims.
  const near = focusLeg !== undefined && Math.abs(l.leg - focusLeg) <= 1;
  el.className = `rr-map-label${active ? " is-active" : focusLeg !== undefined && !near ? " is-dim" : ""}`;
  if (l.kind !== "transfer") {
    const k = document.createElement("span");
    k.className = "rr-map-label-kicker";
    k.textContent = l.kind === "origin" ? "From" : "To";
    el.append(k);
  }
  const t = document.createElement("span");
  t.textContent = l.title;
  el.append(t);
  if (l.detail) {
    const d = document.createElement("span");
    d.className = "rr-map-label-detail";
    d.textContent = l.detail;
    el.append(d);
  }
  el.setAttribute("aria-label", `${l.kind === "origin" ? "From " : l.kind === "destination" ? "To " : ""}${l.title}${l.detail ? `, ${l.detail}` : ""}`);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

/** Below the lg breakpoint, where the map is a collapsible bottom sheet. */
function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = matchMedia("(max-width: 1023px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

interface Callout { el: HTMLElement; at: MapLabel["at"]; w: number; h: number; rank: number; hidden: boolean }
interface Box { left: number; right: number; top: number; bottom: number }

/**
 * Hide callouts that overlap one placed earlier (priority: focused, then trip ends, then changes).
 * Boxes come from the map projection (marker anchor "top", offset 9 px), not from the DOM.
 */
function declutter(map: MapLibre.Map, callouts: Callout[]) {
  const order = [...callouts].sort((a, b) => a.rank - b.rank);
  const placed: Box[] = [];
  for (const c of order) {
    const p = map.project(c.at as MapLibre.LngLatLike);
    const r = { left: p.x - c.w / 2, right: p.x + c.w / 2, top: p.y + 9, bottom: p.y + 9 + c.h };
    const hit = placed.some((q) => r.left < q.right + 4 && r.right > q.left - 4 && r.top < q.bottom + 4 && r.bottom > q.top - 4);
    if (!hit) placed.push(r);
    if (hit !== c.hidden) {
      c.hidden = hit;
      c.el.style.visibility = hit ? "hidden" : "";
    }
  }
}
const rank = (el: HTMLElement) => (el.classList.contains("is-active") ? 0 : el.querySelector(".rr-map-label-kicker") ? 1 : 2);

/**
 * Resolves when the phone sheet's slide-in has ended: at once on wide screens, without motion, or
 * when it already ended (Retry); never later than 1 s.
 */
function sheetSettled(el: HTMLElement | null): Promise<void> {
  const slide = el?.getAnimations().find((a) => a.playState !== "finished");
  if (!slide) return Promise.resolve();
  return Promise.race([slide.finished.then(() => {}, () => {}), new Promise<void>((resolve) => setTimeout(resolve, 1000))]);
}

/**
 * The ride pills in the sheet header: one line that fades out at its end when the rides don't fit,
 * instead of a hard cut against the buttons. A lane too narrow for a single pill stays empty.
 */
function PillLane({ rides }: { rides: Extract<Itinerary["legs"][number], { kind: "transit" }>[] }) {
  const lane = useRef<HTMLSpanElement>(null);
  const row = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<"all" | "fade" | "none">("all");
  // Before paint, so a long row never shows one frame of hard cut.
  useLayoutEffect(() => {
    const a = lane.current;
    const b = row.current;
    if (!a || !b) return;
    const measure = () => setFit(a.clientWidth < 28 ? "none" : b.scrollWidth > a.clientWidth + 1 ? "fade" : "all");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(a);
    observer.observe(b);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={lane} className="rr-pill-lane flex min-w-0 flex-1 overflow-hidden" data-fit={fit}>
      <span ref={row} className="flex w-max shrink-0 items-center gap-1">
        {rides.map((l, i) => (
          <LinePill key={i} name={l.routeName} color={l.routeColor} agency={l.agency} />
        ))}
      </span>
    </span>
  );
}

/** Room around the route for the station callouts (they hang below and either side of a stop). */
function fitPadding(map: MapLibre.Map): MapLibre.PaddingOptions {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const side = Math.round(Math.min(110, w * 0.22));
  return { top: Math.round(Math.min(48, h * 0.12)), bottom: Math.round(Math.min(84, h * 0.2)), left: side, right: side };
}
