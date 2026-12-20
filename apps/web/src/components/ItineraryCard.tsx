"use client";
import type { Itinerary, TransferLeg, TransitLeg } from "@railrouter/core";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { FareEstimate } from "@railrouter/fares";
import { FareBreakdown, FareTotal } from "./Fare";
import { AgencyTag, LinePill } from "./LinePill";
import { AlertIcon, CheckIcon, ChevronIcon, MapIcon, PlayIcon, WalkIcon } from "./icons";
import { arrClock, depClock, duration } from "@/lib/format";
import { laterDayLabel, zoneIfChanging } from "@/lib/day";
import { transferLabel } from "@/lib/transfer-label";

const LABELS: Record<Itinerary["labels"][number], { text: string; cls: string }> = {
  fastest: { text: "Fastest", cls: "bg-accent-soft text-accent" },
  "fewest-transfers": { text: "Fewest transfers", cls: "bg-surface-2 text-ink-2 border border-line" },
  "most-comfortable": { text: "Most comfortable", cls: "bg-ok-soft text-ok" },
};

export function riskOf(spareSec: number): { label: string; cls: string } {
  if (!Number.isFinite(spareSec)) return { label: "No transfers", cls: "text-ok" };
  if (spareSec < 180) return { label: "Tight", cls: "text-warn" };
  if (spareSec < 600) return { label: "OK", cls: "text-ink-2" };
  return { label: "Comfortable", cls: "text-ok" };
}

const transitLegs = (it: Itinerary) => it.legs.filter((l): l is TransitLeg => l.kind === "transit");

/** Proportional strip of the journey: colored ride segments, hatched waits/walks. */
/** The time a rider is shown for an event: the live prediction where there is one, else the timetable. */
export const shownMs = (t:{ scheduledMs: number; predictedMs?: number }) => t.predictedMs ?? t.scheduledMs;

export function SegmentStrip({ it }: { it: Itinerary }) {
  const total = it.arrivalMs - it.departureMs || 1;
  const pieces: { w: number; color?: string; label?: string; kind: "ride" | "gap" }[] = [];
  let cursor = it.departureMs;
  for (const leg of transitLegs(it)) {
    // Effective (live where predicted) times, like the clocks shown above the strip (C7 M16).
    const board = shownMs(leg.board.time);
    const alight = shownMs(leg.alight.time);
    if (board > cursor) pieces.push({ w: board - cursor, kind: "gap" });
    pieces.push({ w: Math.max(0, alight - board), color: leg.routeColor, label: leg.routeName, kind: "ride" });
    cursor = alight;
  }
  return (
    <div className="flex h-2 w-full gap-[3px] overflow-hidden rounded-full" aria-hidden>
      {pieces.map((p, i) =>
        p.kind === "ride" ? (
          <div key={i} className="rounded-full" style={{ flexGrow: p.w / total, background: `#${p.color}`, minWidth: 6 }} title={p.label} />
        ) : (
          <div key={i} className="rounded-full bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_3px,transparent_3px_6px)]" style={{ flexGrow: p.w / total, minWidth: 4 }} />
        ),
      )}
    </div>
  );
}

/** Map wiring for a card: whether this itinerary is on the map, and the leg highlighted there. */
export interface MapLink {
  onMap: boolean;
  focusLeg?: number | undefined;
  onShowMap: () => void;
  /** `undefined` clears the highlight. */
  onFocusLeg: (leg: number | undefined) => void;
}

/** Active-journey wiring for a card (ADR-009): start following it, or open it when it is the one followed. */
export interface JourneyLink {
  active: boolean;
  onStart: () => void;
  onOpen: () => void;
  /** Destination of the journey being followed now: starting this one asks first (ADR-009 #8). */
  replaceName?: string | undefined;
  /** "Start journey" (results) or "Switch to this" (Find another way). */
  startLabel?: string;
}

export interface ItineraryListProps {
  itineraries: Itinerary[];
  nowMs: number;
  fares?: Record<string, FareEstimate> | undefined;
  /** The card open at first (ADR-010 #1: one open at a time); default: the first itinerary. */
  defaultOpenKey?: string | undefined;
  journeyFor?: (it: Itinerary) => JourneyLink | undefined;
  mapFor?: (it: Itinerary) => MapLink | undefined;
}

/** A list of result cards. Owns which card is open (Frosted Rim accordion, plan §3 C34-1). */
export function ItineraryList({ itineraries, nowMs, fares, defaultOpenKey, journeyFor, mapFor }: ItineraryListProps) {
  const [openKey, setOpenKey] = useState<string | undefined>(() => defaultOpenKey ?? itineraries[0]?.key);
  const cards = useRef(new Map<string, HTMLDivElement>());
  const anchorFrame = useRef(0);
  const cancelMapScroll = useRef(() => {});
  const openRef = useRef(openKey);
  openRef.current = openKey;
  const entries = itineraries.map((it) => ({ it, map: mapFor?.(it) }));
  const focused = entries.find(({ map }) => map?.onMap && map.focusLeg !== undefined);
  const focusKey = focused?.it.key;
  const focusLeg = focused?.map?.focusLeg;

  useEffect(() => {
    if (openKey !== undefined && !itineraries.some((it) => it.key === openKey)) setOpenKey(itineraries[0]?.key);
  }, [itineraries, openKey]);
  useEffect(() => {
    if (focusKey === undefined || focusLeg === undefined) return;
    cancelAnimationFrame(anchorFrame.current);
    cancelMapScroll.current();
    const opening = openRef.current !== focusKey;
    const body = cards.current.get(focusKey)?.querySelector<HTMLElement>(".rr-expand");
    let pending = true;
    let timer = 0;
    const cleanup = () => {
      pending = false;
      window.clearTimeout(timer);
      body?.removeEventListener("transitionend", onEnd);
    };
    const scroll = () => {
      if (!pending) return;
      cleanup();
      document.getElementById(stepId(focusKey, focusLeg))?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === body && event.propertyName === "grid-template-rows") scroll();
    };
    cancelMapScroll.current = cleanup;
    if (opening && !reducedMotion()) body?.addEventListener("transitionend", onEnd);
    // Wait for this grid (not a nested reveal), bounded by the current CSS spring + 100 ms.
    timer = window.setTimeout(scroll, opening && !reducedMotion() && body ? smoothDuration(body) + 100 : 0);
    setOpenKey(focusKey);
    return cleanup;
  }, [focusKey, focusLeg]);
  useEffect(() => () => cancelAnimationFrame(anchorFrame.current), []);

  const toggle = (key: string, index: number) => {
    cancelAnimationFrame(anchorFrame.current);
    cancelMapScroll.current();
    const previous = itineraries.findIndex((it) => it.key === openKey);
    const el = cards.current.get(key)?.firstElementChild;
    const next = key === openKey ? undefined : key;
    // Closing the card whose step is highlighted on the map clears that highlight, so tapping the
    // same leg on the map again reopens the card (C36 R5).
    if (focusKey !== undefined && next !== focusKey) focused?.map?.onFocusLeg(undefined);
    // Also under reduced motion: the instant collapse above still moves the tapped card (C36 R4);
    // the loop only corrects the scroll position, without introducing animated scrolling.
    if (key !== openKey && previous >= 0 && previous < index && el) {
      const started = performance.now();
      // Batch both geometry reads before the single scroll write. Hold the original viewport top;
      // finish after collapse plus a drift-free frame, allowing >= two CSS springs for a late start.
      const closing = cards.current.get(openKey!)?.querySelector(".rr-expand");
      const top = el.getBoundingClientRect().top;
      const cap = Math.max(900, 2 * smoothDuration(el) + 100);
      let wasCollapsed = false;
      const anchor = (now: number) => {
        if (!el.isConnected) return;
        const drift = el.getBoundingClientRect().top - top;
        const collapsed = !closing?.isConnected || closing.getBoundingClientRect().height <= 1;
        if (Math.abs(drift) > 0.5) window.scrollBy({ top: drift, behavior: "instant" });
        if ((collapsed && wasCollapsed && Math.abs(drift) <= 0.5) || now - started >= cap) return;
        wasCollapsed = collapsed;
        anchorFrame.current = requestAnimationFrame(anchor);
      };
      anchorFrame.current = requestAnimationFrame(anchor);
    }
    setOpenKey(next);
  };
  const toggleRef = useRef(toggle);
  useLayoutEffect(() => { toggleRef.current = toggle; });
  const onToggle = useCallback((key: string, index: number) => toggleRef.current(key, index), []);
  return (
    <div className="rr-card-list space-y-3">
      {entries.map(({ it, map }, i) => (
        <div key={it.key} ref={(el) => { if (el) cards.current.set(it.key, el); else cards.current.delete(it.key); }} className="rr-reveal" style={{ animationDelay: `${Math.min(i, 4) * 40}ms` }}>
          <LinkedCard it={it} nowMs={nowMs} index={i} open={it.key === openKey} onToggle={onToggle} fare={fares?.[it.key]} journey={journeyFor?.(it)} map={map} />
        </div>
      ))}
    </div>
  );
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const smoothDuration = (el: Element) => {
  const value = getComputedStyle(el).getPropertyValue("--dur-smooth").trim();
  return Number.parseFloat(value) * (value.endsWith("ms") ? 1 : 1000);
};
const revealStyle = (i: number): CSSProperties => ({ "--i": i } as CSSProperties);

interface ItineraryCardProps {
  it: Itinerary;
  nowMs: number;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (key: string, index: number) => void;
  index: number;
  map?: MapLink | undefined;
  fare?: FareEstimate | undefined;
  journey?: JourneyLink | undefined;
}

/** App recreates link objects and callbacks. Compare their displayed fields, forwarding actions to
 * the latest committed callbacks so a memoized card never starts a journey with stale settings. */
function LinkedCard({ map, journey, ...props }: ItineraryCardProps) {
  const latest = useRef({ map, journey });
  useLayoutEffect(() => { latest.current = { map, journey }; });
  const stableMap = useMemo<MapLink | undefined>(() => map ? {
    onMap: map.onMap,
    focusLeg: map.focusLeg,
    onShowMap: () => latest.current.map?.onShowMap(),
    onFocusLeg: (leg) => latest.current.map?.onFocusLeg(leg),
  } : undefined, [!!map, map?.onMap, map?.focusLeg]);
  const stableJourney = useMemo<JourneyLink | undefined>(() => journey ? {
    active: journey.active,
    replaceName: journey.replaceName,
    ...(journey.startLabel === undefined ? {} : { startLabel: journey.startLabel }),
    onStart: () => latest.current.journey?.onStart(),
    onOpen: () => latest.current.journey?.onOpen(),
  } : undefined, [!!journey, journey?.active, journey?.replaceName, journey?.startLabel]);
  return <ItineraryCard {...props} map={stableMap} journey={stableJourney} />;
}

export const ItineraryCard = memo(function ItineraryCard({ it, nowMs, defaultOpen = false, open: controlledOpen, onToggle, map, fare, journey, index }: ItineraryCardProps) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? localOpen;
  const [mounted, setMounted] = useState(open);
  const [ready, setReady] = useState(open);
  const bodyId = useId();
  useLayoutEffect(() => {
    if (open) setMounted(true);
    if (!open || ready) return;
    if (reducedMotion()) { setReady(true); return; }
    // First opening mounts the contents in a closed grid for one paint, then reveals them.
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setReady(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [open, ready]);
  const legs = transitLegs(it);
  const risk = riskOf(it.minSpareSec);
  const leaveIn = Math.floor((it.departureMs - nowMs) / 60000);
  const laterDay = laterDayLabel(it.departureMs, nowMs);
  const alertCount = new Set(legs.flatMap((l) => (l.alerts ?? []).map((a) => a.id))).size;
  return (
    <article className={`rr-rim rr-card ${open ? "is-open" : ""} ${open || map?.onMap ? "is-selected" : ""}`}>
      <span className="rr-card-shadow" aria-hidden="true" />
      <div className="rr-rim-inner overflow-hidden">
      <button type="button" onClick={() => onToggle ? onToggle(it.key, index) : setLocalOpen((o) => !o)} aria-expanded={open} aria-controls={bodyId} className="rr-card-head block w-full p-3.5 text-left">
        {it.labels.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {it.labels.map((l) => (
              <span key={l} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${LABELS[l].cls}`}>
                {LABELS[l].text}
              </span>
            ))}
          </div>
        )}
        {laterDay && <div className="mb-1 text-[12px] font-semibold text-ink-2">{laterDay}</div>}
        <div className="flex items-baseline justify-between gap-3">
          <div className="tabular text-[22px] font-semibold tracking-tight">
            {/* Each clock stays whole; a narrow screen breaks after the arrow, never inside "11:14 PM". */}
            <span className="whitespace-nowrap">{depClock(it.departureMs)}<ZoneMark ms={it.departureMs} /> <span className="text-ink-3">→</span></span>{" "}
            <span className="whitespace-nowrap">{arrClock(it.arrivalMs)}<ZoneMark ms={it.arrivalMs} /></span>
          </div>
          <div className="tabular shrink-0 text-right text-[13px] font-medium text-ink-2">{duration((it.arrivalMs - it.departureMs) / 1000)}</div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {legs.map((l, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-ink-3">›</span>}
              <LinePill name={l.routeName} color={l.routeColor} agency={l.agency} />
            </span>
          ))}
          {fare && <FareTotal fare={fare} />}
        </div>
        <div className="mt-3">
          <SegmentStrip it={it} />
        </div>
        <div className="mt-3 flex items-end gap-2 text-[12px] text-ink-2">
          {/* rr-meta: each item brings its own "·"; the one starting a wrapped line is clipped. */}
          <span className="rr-meta min-w-0 flex-1">
            <span>
              <span className="tabular">{leaveIn >= 0 && leaveIn < 180 ? (leaveIn === 0 ? "Leave now" : `Leave in ${leaveIn} min`) : `Leaves ${laterDay ? `${laterDay === "Tomorrow" ? "tomorrow" : laterDay}, ` : ""}${depClock(it.departureMs)}`}</span>
              <span>{it.transfers === 0 ? "Direct" : `${it.transfers} transfer${it.transfers > 1 ? "s" : ""}`}</span>
              {it.walkSec > 0 && <span className="tabular">{Math.round(it.walkSec / 60)} min walking</span>}
              {it.transfers > 0 && <span className={`font-medium ${risk.cls}`}>{risk.label} connection</span>}
              {/* Provenance on every option (AGENTS rule 4); the timeline tags each ride. */}
              {it.legs.some((l) => l.kind === "transit" && (l.board.time.source !== "scheduled" || l.alight.time.source !== "scheduled")) ? (
                <span className="font-medium text-live">Live times</span>
              ) : (
                <span>Scheduled times</span>
              )}
              {alertCount > 0 && (
                <span className="font-medium text-warn">
                  <span className="inline-flex items-center gap-1"><AlertIcon width={13} height={13} /> {alertCount === 1 ? "Service alert" : `${alertCount} service alerts`}</span>
                </span>
              )}
            </span>
          </span>
          <ChevronIcon className={`rr-card-chevron mb-0.5 shrink-0 text-ink-3 ${open ? "rotate-180" : ""}`} />
        </div>
      </button>
      <div id={bodyId} className={`rr-expand ${open && ready ? "is-open" : ""}`} inert={!open} aria-hidden={!open ? true : undefined}>
        <div>{(mounted || open) && <Timeline it={it} map={map} fare={fare} journey={journey} />}</div>
      </div>
      </div>
    </article>
  );
});

export const stepId = (key: string, leg: number) => `step-${key.replace(/[^\w-]/g, "_")}-${leg}`;

function Timeline({ it, map, fare, journey }: { it: Itinerary; map?: MapLink | undefined; fare?: FareEstimate | undefined; journey?: JourneyLink | undefined }) {
  const [asking, setAsking] = useState(false);
  const startLabel = journey?.startLabel ?? "Start journey";
  return (
    <div className="px-3.5 pb-3.5">
      <div className="rr-rv border-t border-line pt-3" style={revealStyle(0)}>
      {journey && asking && (
        <div role="group" aria-label={startLabel} className="mb-2 flex flex-wrap items-center justify-end gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
          <span className="mr-auto font-medium">Replace your journey to {journey.replaceName}?</span>
          <button type="button" onClick={() => setAsking(false)} className="min-h-8 rounded-lg px-2.5 text-[12px] font-medium text-ink-2 hover:text-ink">
            Cancel
          </button>
          <button type="button" autoFocus onClick={() => { setAsking(false); journey.onStart(); }} className="min-h-8 rounded-lg bg-accent px-3 text-[12px] font-semibold text-accent-ink">
            {startLabel}
          </button>
        </div>
      )}
      {(map || journey) && (
        <div className="mb-2 flex flex-wrap justify-end gap-1.5">
          {journey && !asking && (
            <button
              type="button"
              onClick={journey.active ? journey.onOpen : journey.replaceName ? () => setAsking(true) : journey.onStart}
              className="rr-sfrost flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium text-accent"
            >
              <PlayIcon width={14} height={14} /> {journey.active ? "Open journey" : startLabel}
            </button>
          )}
          {map && (
            <button
              type="button"
              onClick={map.onShowMap}
              disabled={map.onMap}
              className="rr-sfrost flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium text-ink-2 hover:text-ink disabled:bg-accent-soft disabled:text-accent"
            >
              <MapIcon width={14} height={14} /> {map.onMap ? "On the map" : "Show on map"}
            </button>
          )}
        </div>
      )}
      </div>
      <ol className="mt-2.5">
        {it.legs.map((leg, i) => {
          const focus = map?.onMap ? { id: stepId(it.key, i), active: map.focusLeg === i, onFocus: () => map.onFocusLeg(i) } : undefined;
          return leg.kind === "transit" ? <RideStep key={i} leg={leg} focus={focus} revealIndex={i + 1} /> : <TransferStep key={i} leg={leg} prev={it.legs[i - 1] as TransitLeg} next={it.legs[i + 1] as TransitLeg} focus={focus} revealIndex={i + 1} />;
        })}
      </ol>
      {fare && <div className="rr-rv" style={revealStyle(it.legs.length + 1)}><FareBreakdown fare={fare} it={it} label={`Fare estimate, ${depClock(it.departureMs)} departure`} /></div>}
    </div>
  );
}

/** Present while this itinerary is on the map: the step can be highlighted there. */
interface StepFocus {
  id: string;
  active: boolean;
  onFocus: () => void;
}

function FocusButton({ focus, label }: { focus?: StepFocus | undefined; label: string }) {
  if (!focus) return null;
  return (
    <button type="button" onClick={focus.onFocus} aria-pressed={focus.active} aria-label={label} title={label} className={`ml-1 inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium ${focus.active ? "bg-accent-soft text-accent" : "text-ink-3 hover:bg-surface-2 hover:text-ink-2"}`}>
      <MapIcon width={12} height={12} /> Map
    </button>
  );
}

/** A step's place in an active journey (ADR-009); absent in search results. */
export type StepState = "done" | "current" | "upcoming";

const STATE_LABEL: Record<StepState, string> = { done: "Done: ", current: "Current step: ", upcoming: "" };

/** Live time with the timetable time struck through when they differ by a minute or more. */
export function LiveClock({ t, kind, ink = false, dim = false }: { t: TransitLeg["board"]["time"]; kind: "dep" | "arr"; ink?: boolean; dim?: boolean }) {
  const fmt = kind === "dep" ? depClock : arrClock;
  if (t.predictedMs === undefined)
    return (
      <>
        {fmt(t.scheduledMs)}
        <ZoneMark ms={t.scheduledMs} />
      </>
    );
  const diffMin = Math.round((t.predictedMs - t.scheduledMs) / 60000);
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span style={{ color: diffMin > 0 ? "var(--warn)" : ink ? "var(--text)" : "var(--live)" }}>
        {fmt(t.predictedMs)}
        <ZoneMark ms={t.predictedMs} />
      </span>
      {diffMin !== 0 && <span className={`text-[11px] font-normal line-through ${dim ? "text-ink-2" : "text-ink-3"}`}>{fmt(t.scheduledMs)}</span>}
    </span>
  );
}

/** `source`: the journey view's provenance line (age, offline), replacing the plain Live/Scheduled tag. */
export function RideStep({ leg, focus, state, note, source, revealIndex }: { leg: TransitLeg; focus?: StepFocus | undefined; state?: StepState | undefined; note?: ReactNode; source?: { text: string; live: boolean } | undefined; revealIndex?: number }) {
  const [showStops, setShowStops] = useState(false);
  const color = `#${leg.routeColor}`;
  const live = leg.board.time.source !== "scheduled" || leg.alight.time.source !== "scheduled";
  const done = state === "done";
  const current = state === "current" || !!focus?.active;
  const dim = state !== undefined && state !== "current";
  return (
    <li id={focus?.id} aria-current={state === "current" ? "step" : undefined} className={`relative -mx-2 grid scroll-mb-[60dvh] grid-cols-[4.25rem_1.25rem_minmax(0,1fr)] gap-x-2 px-2 lg:scroll-mb-4 ${revealIndex !== undefined ? "rr-rv" : ""}`} style={revealStyle(revealIndex ?? 0)}>
      {/* times */}
      <div className={`tabular whitespace-nowrap pt-0.5 text-right text-[14px] font-semibold ${dim ? "text-ink-2" : ""}`}>
        <LiveClock t={leg.board.time} kind="dep" dim={dim} />
      </div>
      <div className="relative flex justify-center">
        <span className={`absolute z-10 rounded-full ${current ? "top-1 h-3.5 w-3.5 border-4" : "top-1.5 h-3 w-3 border-[3px]"}`} style={{ borderColor: color, background: done ? color : "var(--surface)", boxShadow: current ? `0 0 0 4px color-mix(in srgb, ${color} 22%, transparent)` : undefined }} />
        <span className={`rr-rail-draw absolute bottom-1.5 top-3 rounded-full ${current ? "w-1.5" : "w-1"}`} style={{ ...revealStyle(revealIndex ?? 0), background: color, boxShadow: current ? `0 0 0 3px color-mix(in srgb, ${color} 18%, transparent), 0 0 16px 2px color-mix(in srgb, ${color} 45%, transparent)` : undefined }} />
        <span className="absolute bottom-0 z-10 h-3 w-3 rounded-full border-[3px]" style={{ borderColor: color, background: done ? color : "var(--surface)" }} />
      </div>
      <div className="pb-1">
        <div className={`flex items-start gap-1 font-semibold leading-tight ${dim ? "text-ink-2" : ""}`}>
          {state && STATE_LABEL[state] && <span className="sr-only">{STATE_LABEL[state]}</span>}
          {!state && focus?.active && <span className="sr-only">Shown on the map: </span>}
          {done && <CheckIcon width={14} height={14} className="mt-px shrink-0 text-ok" aria-hidden />}
          <span>{leg.board.stopName}{current && <StepTag journey={state === "current"} />}</span>
        </div>
        {note}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
          <LinePill name={leg.routeName} color={leg.routeColor} agency={leg.agency} size="md" />
          <span className="font-medium">to {leg.headsign}</span>
          <AgencyTag agency={leg.agency} />
          {leg.trainNumber && <span className="tabular text-ink-2">Train {leg.trainNumber}</span>}
          {leg.track && <span className="rounded bg-surface-2 px-1.5 text-ink-2">Track {leg.track}</span>}
        </div>
        {leg.intermediate.length === 0 ? (
          <span className="mt-1 inline-flex min-h-6 items-center text-[12px] text-ink-3">{duration((shownMs(leg.alight.time) - shownMs(leg.board.time)) / 1000)} · non-stop</span>
        ) : (
          <button type="button" onClick={() => setShowStops((v) => !v)} aria-expanded={showStops} className="mt-1 inline-flex min-h-6 items-center text-[12px] text-ink-3 hover:text-ink-2">
            {duration((shownMs(leg.alight.time) - shownMs(leg.board.time)) / 1000)} · {`${leg.intermediate.length} stop${leg.intermediate.length > 1 ? "s" : ""}`}
            <ChevronIcon width={12} height={12} className={`ml-0.5 inline transition-transform ${showStops ? "rotate-180" : ""}`} />
          </button>
        )}
        <FocusButton focus={focus} label={`Show the ${leg.routeName} ride on the map`} />
        {showStops && (
          <ul className="mt-1 space-y-0.5 text-[12px] text-ink-2">
            {leg.intermediate.map((s) => (
              <li key={s.stopSequence} className="tabular flex gap-2">
                <span className={`w-14 shrink-0 whitespace-nowrap ${s.time.predictedMs !== undefined ? "text-live" : dim ? "text-ink-2" : "text-ink-3"}`}>
                  {depClock(shownMs(s.time))}
                  <ZoneMark ms={shownMs(s.time)} />
                </span>
                {s.stopName}
              </li>
            ))}
            {live && leg.intermediate.some((s) => s.time.predictedMs === undefined) && <li className="pt-0.5 text-[11px] text-ink-3">Stops without a live time show the timetable.</li>}
          </ul>
        )}
        <div className="mt-2 text-[11px] font-medium uppercase tracking-wider" style={{ color: (source ? source.live : live) ? "var(--live)" : "var(--text-3)" }}>
          {source ? `${source.live ? "● " : ""}${source.text}` : live ? (leg.board.time.source === "live-estimate" ? "● Live estimate (station countdown)" : "● Live") : "Scheduled"}
        </div>
        {leg.alerts?.map((a) => <AlertNote key={a.id} alert={a} />)}
      </div>
      {/* alight row */}
      <div className={`tabular whitespace-nowrap pt-3 text-right text-[14px] font-semibold ${dim ? "text-ink-2" : ""}`}>
        <LiveClock t={leg.alight.time} kind="arr" dim={dim} />
      </div>
      <div />
      <div className={`pb-3 pt-3 font-semibold leading-tight ${dim ? "text-ink-2" : ""}`}>{leg.alight.stopName}</div>
    </li>
  );
}

function StepTag({ journey }: { journey: boolean }) {
  return <span aria-hidden className="ml-1.5 inline-block rounded-full bg-accent-soft px-[7px] py-px align-[2px] text-[10px] font-bold uppercase tracking-[0.08em] text-accent">{journey ? "Now" : "On map"}</span>;
}

export function TransferStep({ leg, prev, next, focus, state, note, revealIndex }: { leg: TransferLeg; prev?: TransitLeg; next?: TransitLeg; focus?: StepFocus | undefined; state?: StepState | undefined; note?: ReactNode; revealIndex?: number }) {
  const spare = leg.availableSec - leg.requiredSec;
  const scheduledGap = prev && next ? (next.board.time.scheduledMs - prev.alight.time.scheduledMs) / 1000 : leg.availableSec;
  const reliesOnDelay = scheduledGap < leg.requiredSec && leg.availableSec >= leg.requiredSec;
  const risk = riskOf(spare);
  const current = state === "current" || !!focus?.active;
  return (
    <li id={focus?.id} aria-current={state === "current" ? "step" : undefined} className={`grid scroll-mb-[60dvh] grid-cols-[4.25rem_1.25rem_minmax(0,1fr)] gap-x-2 lg:scroll-mb-4 ${revealIndex !== undefined ? "rr-rv" : ""}`} style={revealStyle(revealIndex ?? 0)}>
      <div />
      <div className="flex justify-center">
        <span className="w-0 border-l-2 border-dashed border-line-strong" />
      </div>
      <div className="my-1 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px]" style={{ boxShadow: current ? "inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 45%, transparent)" : undefined }}>
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-medium ${state !== undefined && state !== "current" ? "text-ink-2" : ""}`}>
          {state && STATE_LABEL[state] && <span className="sr-only">{STATE_LABEL[state]}</span>}
          {!state && focus?.active && <span className="sr-only">Shown on the map: </span>}
          {state === "done" ? <CheckIcon className="shrink-0 text-ok" aria-hidden /> : <WalkIcon className="shrink-0 text-ink-2" />}
          <span className="min-w-0 flex-1">{transferLabel(leg, prev?.agency, next?.agency)}{current && <StepTag journey={state === "current"} />}</span>
          <FocusButton focus={focus} label={`Show this change at ${leg.toStopName} on the map`} />
        </div>
        <div className="tabular mt-1 text-ink-2">
          {Math.round(leg.availableSec / 60)} min to connect · <span className={`font-medium ${risk.cls}`}>{risk.label}</span>
        </div>
        {note}
        {reliesOnDelay && next && (
          <div className="mt-1.5 rounded-lg bg-warn-soft px-2 py-1 text-[12px] font-medium text-warn">
            Only works because the {next.routeName}
            {next.trainNumber ? ` #${next.trainNumber}` : ""} is running late. If it makes up time you will miss it.
          </div>
        )}
      </div>
    </li>
  );
}


/** An agency service alert on a ride: the agency's own headline, details on demand. */
function AlertNote({ alert }: { alert: NonNullable<TransitLeg["alerts"]>[number] }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const el = text.current;
    if (!el) return;
    const measure = () => {
      // Measure the collapsed layout even while expanded, so shrinking/resizing removes a stale toggle.
      el.classList.add("rr-alert-clamp");
      const overflow = el.scrollHeight > el.clientHeight + 1;
      if (expanded) el.classList.remove("rr-alert-clamp");
      setOverflows(overflow);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [alert.header, alert.description, expanded]);
  return (
    <div className="mt-2 grid grid-cols-[14px_minmax(0,1fr)] items-start gap-1.5 rounded-[10px] bg-warn-soft px-2.5 py-[7px] text-[12px] text-ink">
        <AlertIcon width={14} height={14} className="mt-px shrink-0 text-warn" />
        <div className="min-w-0">
          <div ref={text} id={id} className={`break-words ${expanded ? "" : "rr-alert-clamp"}`}>
            <span className="font-medium">{alert.header}</span>{alert.description && <> {alert.description}</>}
          </div>
          {overflows && <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded((v) => !v)} className="mt-0.5 inline-flex min-h-6 items-center rounded font-semibold text-warn">{expanded ? "Show less" : "Read more"}</button>}
          {(expanded || !overflows) && alert.url && (
            <a href={alert.url} target="_blank" rel="noreferrer" className="mt-1 flex min-h-6 items-center rounded font-medium text-accent underline">
              More from the agency
            </a>
          )}
        </div>
    </div>
  );
}

/** EDT/EST after a time, only on clock-change nights when a bare clock is ambiguous. */
export function ZoneMark({ ms }: { ms: number }) {
  const zone = zoneIfChanging(ms);
  if (!zone) return null;
  return <span className="ml-0.5 align-super text-[10px] font-semibold text-ink-3">{zone}</span>;
}
