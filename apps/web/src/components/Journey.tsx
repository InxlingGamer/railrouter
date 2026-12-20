"use client";
/**
 * Active Journey Tracking UI (ADR-009): the compact bar on home/results, the in-page journey view and
 * the background tracker. Lazy-loaded with the result details; only App's state glue is in the first load.
 */
import type { AgencyId, Itinerary, TimeValue, TransferLeg, TransitLeg } from "@railrouter/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { journeyProgress } from "@/lib/journey-progress";
import { markBoarded, markMissed, undo } from "@/lib/journey";
import type { JourneyProgress, SavedJourneyV1, StepProgress, TrackResponse, TrackResult } from "@/lib/journey-types";
import { arrClock, countdown, depClock } from "@/lib/format";
import { laterDayLabel, zoneIfChanging } from "@/lib/day";
import { transferLabel } from "@/lib/transfer-label";
import type { Station, StationIndex } from "@/lib/stations";
import type { FeedStatus, PlanResponse } from "../worker/planner.worker";
import { FareBreakdown } from "./Fare";
import { AgencyTag, LinePill } from "./LinePill";
import { AlertIcon, ChevronIcon, MapIcon, RefreshIcon, StopIcon, UndoIcon } from "./icons";
import { ItineraryList, LiveClock, RideStep, TransferStep, ZoneMark, riskOf, shownMs } from "./ItineraryCard";

/** The latest answer of the worker's `track()`, with when the page received it. */
export interface JourneyTrack {
  atMs: number;
  res: TrackResponse;
}

/** What to show: a fresh tracking result, the saved last live copy (offline / relay down), or the saved itinerary. */
interface Shown {
  it: Itinerary;
  result?: TrackResult | undefined;
  live: FeedStatus[];
  liveAttempted: boolean;
}

const LIVE_FRESH_MS = 90_000;
const REFRESH_MS = 30_000;

/** Statuses the worker keeps through relay failures and offline (controls, ADR-003): never hidden by older data. */
const CONTROLS = new Set(["canceled", "skipped-stop", "not-in-timetable"]);

export function shownJourney(journey: SavedJourneyV1, track: JourneyTrack | undefined, online: boolean): Shown {
  // Online: the latest tracking answer. A failed relay call keeps cancellations and says "live data
  // unavailable"; older predictions are not dressed up as current (C32 J2).
  if (track && online) return { it: track.res.result.itinerary, result: track.res.result, live: track.res.live, liveAttempted: track.res.live.length > 0 };
  const snap = journey.lastLive;
  if (!snap) return track ? { it: track.res.result.itinerary, result: track.res.result, live: [], liveAttempted: false } : { it: journey.itinerary, live: [], liveAttempted: false };
  if (!track) return { it: snap.result.itinerary, result: snap.result, live: [], liveAttempted: false };
  // Offline: the last live times with their age (ADR-009 #14), with any control the worker still holds on top.
  const fresh = track.res.result;
  const control = (i: number) => !!fresh.legs[i] && CONTROLS.has(fresh.legs[i]!.status);
  const legs = snap.result.itinerary.legs.map((leg, i) => (control(i) ? fresh.itinerary.legs[i]! : leg));
  const it = { ...snap.result.itinerary, legs };
  return { it, result: { ...snap.result, itinerary: it, legs: snap.result.legs.map((s, i) => (control(i) ? fresh.legs[i]! : s)) }, live: [], liveAttempted: false };
}

/**
 * Re-times the saved journey through the worker every 30 s while the page is visible, and at once
 * when it becomes visible or comes back online. Nothing runs in the background (ADR-009).
 */
export function JourneyTracker({ journey, online, onTrack }: { journey: SavedJourneyV1; online: boolean; onTrack: (t: JourneyTrack) => void }) {
  const saved = useRef(journey.itinerary);
  saved.current = journey.itinerary;
  const report = useRef(onTrack);
  report.current = onTrack;
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      inFlight = true;
      try {
        const { planner } = await import("@/lib/planner");
        const { api, ready } = planner();
        await ready;
        const res = await api.track(saved.current, { live: true });
        if (!cancelled) report.current({ atMs: Date.now(), res });
      } catch (e) {
        console.warn("[RailRouter] journey tracking failed", e);
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [journey.id, online]);
  return null;
}

type Tone = "normal" | "warn" | "danger";

function toneOf(step: StepProgress): Tone {
  if (step.missed || step.status === "canceled" || step.connection?.state === "likely-missed") return "danger";
  if (step.status === "skipped-stop" || step.status === "not-in-timetable" || step.connection?.state === "at-risk") return "warn";
  return "normal";
}

/** The ride the next action is about: the current ride, or the one after the current change. */
function targetRide(it: Itinerary, p: JourneyProgress): number {
  return it.legs[p.current]?.kind === "transit" ? p.current : Math.min(p.current + 1, it.legs.length - 1);
}

const ride = (it: Itinerary, i: number) => it.legs[i] as TransitLeg;

/** Agency feeds that carry live data for a ride (planner.worker feedsFor). */
function feedMatches(feed: string, agency: AgencyId): boolean {
  if (agency === "lirr") return feed === "lirr";
  if (agency === "path") return feed === "path";
  if (agency === "subway") return feed.startsWith("subway-");
  if (agency === "njt-rail") return feed === "njt-rail" || feed.startsWith("njt-board-");
  return feed.startsWith("hblr-board-");
}

/** One honest line about where a time comes from and how old it is (AGENTS rule 4). */
function provenance(t: TimeValue, agency: AgencyId, shown: Shown, nowMs: number, online: boolean): { text: string; live: boolean } {
  if (t.source === "scheduled") {
    if (!online) return { text: "Offline · timetable time", live: false };
    const failed = shown.liveAttempted && shown.live.some((f) => feedMatches(f.feed, agency) && !f.ok);
    return { text: failed ? "Timetable time · live data unavailable right now" : "Timetable time", live: false };
  }
  const label = t.source === "live-estimate" ? "Live estimate (station countdown)" : "Live";
  const age = t.observedAtMs !== undefined ? Math.max(0, nowMs - t.observedAtMs) : undefined;
  // Offline, any live time is the saved copy: say how old it is, never "live" (ADR-009 #14).
  if (!online) return { text: `Last live update${age !== undefined ? ` ${age < 60_000 ? "under a minute" : `${Math.round(age / 60000)} min`} ago` : ""} · offline`, live: false };
  if (age === undefined) return { text: label, live: true };
  if (age > LIVE_FRESH_MS) return { text: `${label} · last update ${Math.max(1, Math.round(age / 60000))} min ago`, live: false };
  return { text: `${label} · ${age < 60_000 ? `${Math.round(age / 1000)}s` : `${Math.round(age / 60000)}m`} ago`, live: true };
}

/** A live ride's tag in the step list, with its age and offline state; scheduled rides keep the plain tag. */
function rideSource(leg: TransitLeg, shown: Shown, nowMs: number, online: boolean) {
  const t = leg.board.time.source !== "scheduled" ? leg.board.time : leg.alight.time;
  return t.source === "scheduled" ? undefined : provenance(t, leg.agency, shown, nowMs, online);
}

function Provenance({ p }: { p: { text: string; live: boolean } }) {
  return (
    <div className="mt-1 flex items-center gap-1.5 text-[12px] font-medium" style={{ color: p.live ? "var(--live)" : "var(--text-3)" }}>
      {p.live && <span className="live-dot h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}
      {p.text}
    </div>
  );
}

function Banner({ tone, children }: { tone: Exclude<Tone, "normal">; children: ReactNode }) {
  return (
    <div className={`mt-3 flex items-start gap-2 rounded-xl p-3 text-[13px] font-medium ${tone === "danger" ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}>
      <AlertIcon width={16} height={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** The big next action: "Board [pill] to 33rd St", "Ride to Hoboken", "Walk ~6 min to Penn Station (LIRR)". */
function Instruction({ it, p, nowMs }: { it: Itinerary; p: JourneyProgress; nowMs: number }) {
  const leg = it.legs[p.current]!;
  const step = p.steps[p.current]!;
  if (p.arriving) return <>Arriving {ride(it, it.legs.length - 1).alight.stopName}</>;
  if (leg.kind === "transfer") return <>{transferLabel(leg, ride(it, p.current - 1).agency, ride(it, p.current + 1).agency)}</>;
  const onBoard = step.boarded || (!step.missed && nowMs >= shownMs(leg.board.time));
  const stops = leg.intermediate.length;
  if (onBoard) return <>Ride to {leg.alight.stopName}{stops > 0 && <span className="font-normal text-ink-2"> · {stops} stop{stops > 1 ? "s" : ""}</span>}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      Board <LinePill name={leg.routeName} color={leg.routeColor} agency={leg.agency} size="md" /> to {leg.headsign}
    </span>
  );
}

function RideMeta({ leg, next }: { leg: TransitLeg; next: boolean }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-2">
      {next ? (
        <>
          <span className="font-medium text-ink">Next:</span>
          <LinePill name={leg.routeName} color={leg.routeColor} agency={leg.agency} />
          <span>to {leg.headsign}</span>
        </>
      ) : <AgencyTag agency={leg.agency} />}
      {leg.trainNumber && <span className="tabular">Train {leg.trainNumber}</span>}
      {leg.track && <span className="rounded bg-surface-2 px-1.5">Track {leg.track}</span>}
      <span>Get off at {leg.alight.stopName}</span>
    </div>
  );
}

const primaryBtn = "rr-journey-primary inline-flex min-h-[46px] flex-1 items-center justify-center rounded-[14px] bg-accent px-4 text-[15px] font-semibold text-accent-ink";
const btnBase = "rr-sfrost rr-journey-action inline-flex min-h-[46px] items-center justify-center gap-[7px] rounded-[14px] px-3 text-[14px] font-medium disabled:cursor-not-allowed disabled:text-ink-3";
const secondaryBtn = `${btnBase} text-ink`;

interface NowCardProps {
  journey: SavedJourneyV1;
  shown: Shown;
  p: JourneyProgress;
  nowMs: number;
  online: boolean;
  onBoarded: (leg: number) => void;
  onMissed: (leg: number) => void;
  onDone: () => void;
  onFindAnother: () => void;
}

function NowCard({ journey, shown, p, nowMs, online, onBoarded, onMissed, onDone, onFindAnother }: NowCardProps) {
  const it = shown.it;
  const t = targetRide(it, p);
  const leg = ride(it, t);
  const step = p.steps[p.current]!;
  const target = p.steps[t]!;
  const boarded = target.boarded;
  const onBoard = boarded || (!target.missed && nowMs >= shownMs(leg.board.time));
  // The time the rider needs now: the departure until it has passed, then the arrival.
  const event = onBoard ? leg.alight : leg.board;
  const eventMs = shownMs(event.time);
  const prov = provenance(event.time, leg.agency, shown, nowMs, online);
  const left = eventMs - nowMs;
  const next = it.legs[t + 1]?.kind === "transfer" ? (t + 1) : undefined;
  const nextStep = next !== undefined ? p.steps[next] : undefined;
  const nextLeg = next !== undefined ? (it.legs[next] as TransferLeg) : undefined;
  // Disruptions on this step, its ride and the coming change (ADR-009 #9), most severe first.
  // Disruptions on this step, its ride and the coming change, plus any cancellation or likely-missed
  // change further on (ADR-009 #9): most severe first; later ones say so.
  const near = [...new Set([step, target, ...(nextStep ? [nextStep] : [])])];
  const ahead = p.steps.filter((s, i) => i > (next ?? t) && s.state === "upcoming" && toneOf(s) === "danger");
  const issues = [...near.filter((s) => toneOf(s) !== "normal"), ...ahead].sort((a, b) => (toneOf(a) === "danger" ? -1 : 0) - (toneOf(b) === "danger" ? -1 : 0));
  const plain = p.arriving || step.statusText.startsWith("Leaves ") || step.statusText.startsWith("Next train leaves ");
  const later = p.phase === "before" ? laterDayLabel(p.departureMs, nowMs) : "";

  return (
    <div className="rr-rim is-accent mt-4"><div className="rr-rim-inner p-4">
      <div className="flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
        <span>{p.phase === "before" ? (later ? `Starts ${later === "Tomorrow" ? "tomorrow" : later}, ${depClock(p.departureMs)}${zoneIfChanging(p.departureMs) ? ` ${zoneIfChanging(p.departureMs)}` : ""}` : "First step") : p.arriving ? "Last step" : "Now"}</span>
        <span className="tabular">Step {p.current + 1} of {it.legs.length}</span>
      </div>
      <h2 className="mt-2 text-[20px] font-semibold leading-snug tracking-tight">
        <Instruction it={it} p={p} nowMs={nowMs} />
      </h2>
      {!p.arriving && <RideMeta leg={leg} next={p.current !== t} />}

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <div className="text-[12px] font-medium text-ink-2">{onBoard ? `Due at ${leg.alight.stopName}` : p.current !== t ? "Next train leaves" : "Leaves"}</div>
          <div className="tabular whitespace-nowrap text-[28px] font-semibold leading-tight tracking-tight">
            <LiveClock t={event.time} kind={onBoard ? "arr" : "dep"} ink />
          </div>
        </div>
        {left > -60_000 && (
          <div className="tabular shrink-0 pb-1 text-right text-[15px] font-semibold text-accent">{countdown(eventMs, nowMs)}</div>
        )}
      </div>
      <Provenance p={prov} />
      {!plain && toneOf(step) === "normal" && <p className="mt-2 text-[13px] text-ink-2">{step.statusText}</p>}

      {issues.map((s, i) => (
        <Banner key={i} tone={toneOf(s) as Exclude<Tone, "normal">}>
          <div>{ahead.includes(s) ? `Later: ${s.statusText}` : s.statusText}</div>
          {i === 0 && (
            <button type="button" onClick={onFindAnother} disabled={!online} className="rr-sfrost mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60">
              <RefreshIcon width={14} height={14} /> Find another way
            </button>
          )}
        </Banner>
      ))}

      {nextLeg && nextStep && toneOf(nextStep) === "normal" && !p.arriving && (
        <p className="tabular mt-3 border-t border-line pt-3 text-[13px] text-ink-2">
          Then change at {nextLeg.fromStopName}: {Math.floor(nextLeg.availableSec / 60)} min to connect ·{" "}
          <span className={`font-medium ${riskOf(nextLeg.availableSec - nextLeg.requiredSec).cls}`}>{riskOf(nextLeg.availableSec - nextLeg.requiredSec).label}</span>
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {p.arriving ? (
          <button type="button" onClick={onDone} className={primaryBtn}>Done</button>
        ) : target.missed ? (
          <button type="button" onClick={onFindAnother} disabled={!online} className={`${primaryBtn} disabled:opacity-60`}>Find another way</button>
        ) : !boarded ? (
          <>
            <button type="button" onClick={() => onBoarded(t)} className={primaryBtn}>I&apos;m on this train</button>
            <button type="button" onClick={() => onMissed(t)} className={secondaryBtn}>I missed it</button>
          </>
        ) : null}
      </div>
      {!online && !p.arriving && target.missed && <p className="mt-2 text-[12px] text-ink-3">Finding another way needs a connection.</p>}
    </div></div>
  );
}

interface ViewProps {
  journey: SavedJourneyV1;
  track: JourneyTrack | undefined;
  nowMs: number;
  online: boolean;
  index: StationIndex | undefined;
  storageOk: boolean;
  onBack: () => void;
  onUpdate: (journey: SavedJourneyV1) => void;
  onEnd: () => void;
  onShowMap: (it: Itinerary, focusLeg: number) => void;
  /** `onBoard`: the new journey starts with the train the rider is on (kept as boarded). */
  onSwitch: (it: Itinerary, res: PlanResponse, onBoard: boolean) => void;
}

type Alternatives = { state: "loading"; label: string } | { state: "ready"; label: string; res: PlanResponse; onBoard: boolean } | { state: "error"; label: string };

export function JourneyView({ journey, track, nowMs, online, index, storageOk, onBack, onUpdate, onEnd, onShowMap, onSwitch }: ViewProps) {
  const shown = shownJourney(journey, track, online);
  const it = shown.it;
  const p = useMemo(() => journeyProgress(journey, shown.result, nowMs), [journey, shown.result, nowMs]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [alts, setAlts] = useState<Alternatives>();
  const heading = useRef<HTMLHeadingElement>(null);
  const altsRef = useRef<HTMLElement>(null);
  const altSeq = useRef(0);
  // Focus the heading on open, and again after switching to another way (a new journey, clean slate).
  useEffect(() => {
    altSeq.current++;
    setAlts(undefined);
    setConfirmEnd(false);
    heading.current?.focus();
  }, [journey.id]);

  /** Station complex of a stop, for "Find another way" (ADR-009 #10). */
  const stationOf = (stopId: string) => index && [...index.byId.values()].find((s) => s.stops.includes(stopId));

  const findAnother = async () => {
    if (!index) return;
    const t = targetRide(it, p);
    const target = p.steps[t]!;
    const to = index.byId.get(journey.to.id);
    if (!to) return;
    // Where the rider is (ADR-009 #10). On a ride, or just off one during a change: search from that
    // ride's boarding stop at its departure and keep answers on that same train (worker), so staying on
    // is an option and every change is routed and validated (rule 2). Otherwise: from the station
    // where the next ride is boarded, leaving now.
    const onRide = target.missed ? undefined
      : target.boarded ? { ride: ride(it, t) }
      : it.legs[p.current]?.kind === "transfer" ? { ride: ride(it, p.current - 1), alightedAt: ride(it, p.current - 1).alight.stopId } : undefined;
    const station = onRide ? undefined : stationOf(ride(it, t).board.stopId);
    if (!onRide && !station) return;
    const label = !onRide ? `Other ways from ${station!.name}` : onRide.alightedAt ? `Other ways from ${onRide.ride.alight.stopName}` : "Other ways from the train you’re on";
    const seq = ++altSeq.current;
    setAlts({ state: "loading", label });
    requestAnimationFrame(() => altsRef.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    try {
      const { planner } = await import("@/lib/planner");
      const { api, ready } = planner();
      await ready;
      const s = journey.settings;
      const board = onRide?.ride.board.time;
      // Either clock may be the one routed (live or timetable), so the window covers both.
      const departAfterMs = board ? Math.min(board.scheduledMs, board.predictedMs ?? board.scheduledMs) : Date.now();
      const res = await api.plan({
        originStops: onRide ? [onRide.ride.board.stopId] : station!.stops,
        destinationStops: to.stops,
        departAfterMs,
        bufferSec: 0,
        walkExtraSec: s.walkExtraMin * 60,
        maxTransfers: s.maxTransfers,
        maxWalkSec: s.maxWalkMin * 60,
        windowSec: board ? 60 + Math.abs((board.predictedMs ?? board.scheduledMs) - board.scheduledMs) / 1000 : 2 * 3600,
      }, { live: true, ...(onRide ? { continuing: onRide } : {}) });
      // A newer request, or a replaced journey, makes this answer obsolete.
      if (seq === altSeq.current) setAlts({ state: "ready", label, res, onBoard: !!onRide && !onRide.alightedAt });
    } catch {
      if (seq === altSeq.current) setAlts({ state: "error", label });
    }
  };

  const canUndo = journey.progress.history.length > 0;

  return (
    <section aria-labelledby="journey-heading" className="rr-enter-fwd rr-journey mt-1">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[14px] font-medium text-ink-2 transition hover:text-ink">
          <ChevronIcon className="rotate-90" /> Back
        </button>
        <span className="tabular text-[13px] text-ink-2">
          arr {arrClock(p.arrivalMs)}<ZoneMark ms={p.arrivalMs} />
        </span>
      </div>
      <h1 id="journey-heading" ref={heading} tabIndex={-1} className="mt-1 text-balance text-[26px] font-semibold leading-tight tracking-tight outline-none sm:text-[30px]">
        Journey to <span className="text-accent">{journey.to.name}</span>
      </h1>
      <p className="mt-1 text-[13px] text-ink-2">
        From {journey.from.name} · {depClock(p.departureMs)}<ZoneMark ms={p.departureMs} />–{arrClock(p.arrivalMs)}<ZoneMark ms={p.arrivalMs} />
        {laterDayLabel(p.departureMs, nowMs) ? `, ${laterDayLabel(p.departureMs, nowMs) === "Tomorrow" ? "tomorrow" : laterDayLabel(p.departureMs, nowMs)}` : ""}
      </p>
      {!storageOk && (
        <p role="status" className="mt-3 rounded-xl bg-warn-soft p-3 text-[13px] text-warn">
          This browser isn&apos;t saving data for this site, so the journey lasts only while this page is open.
        </p>
      )}

      {/* Announced on change only: the step status plus any disruption ahead, never the countdown. */}
      <div role="status" aria-live="polite" className="sr-only">{[...new Set([p.steps[p.current]!.statusText, ...p.steps.filter((s) => s.state !== "done" && toneOf(s) !== "normal").map((s) => s.statusText)])].join(". ")}</div>
      <NowCard
        journey={journey}
        shown={shown}
        p={p}
        nowMs={nowMs}
        online={online}
        onBoarded={(leg) => onUpdate(markBoarded(journey, leg, Date.now()))}
        onMissed={(leg) => onUpdate(markMissed(journey, leg, Date.now()))}
        onDone={onEnd}
        onFindAnother={() => void findAnother()}
      />

      <div className="rr-rim mt-4"><div className="rr-rim-inner px-2.5 py-3">
        <h2 className="mb-2 mx-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">All steps</h2>
        <ol>
          {it.legs.map((leg, i) => {
            const step = p.steps[i]!;
            const tone = toneOf(step);
            const note = tone !== "normal" ? (
              <div className={`mt-1.5 rounded-lg px-2 py-1 text-[12px] font-medium ${tone === "danger" ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}>{step.statusText}</div>
            ) : undefined;
            return leg.kind === "transit"
              ? <RideStep key={i} leg={leg} state={step.state} note={note} source={rideSource(leg, shown, nowMs, online)} />
              : <TransferStep key={i} leg={leg} prev={it.legs[i - 1] as TransitLeg} next={it.legs[i + 1] as TransitLeg} state={step.state} note={note} />;
          })}
        </ol>
        {journey.fare && <FareBreakdown fare={journey.fare} it={journey.itinerary} label="Fare estimate for this journey" />}
      </div></div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onUpdate(undo(journey))} disabled={!canUndo} className={secondaryBtn}><UndoIcon width={16} height={16} className="shrink-0 text-ink-3" /> Undo</button>
        <button type="button" onClick={() => void findAnother()} disabled={!online || !index} className={secondaryBtn}><RefreshIcon width={16} height={16} className="shrink-0 text-ink-3" /> Find another way</button>
        <button type="button" onClick={() => onShowMap(it, p.current)} className={secondaryBtn}>
          <MapIcon width={16} height={16} className="shrink-0 text-ink-3" /> Show on map
        </button>
        {confirmEnd ? (
          <div role="group" aria-label="End journey" className="col-span-2 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[14px]">
            <span className="mr-auto font-medium">End this journey?</span>
            <button type="button" onClick={() => setConfirmEnd(false)} className="rr-sfrost min-h-[46px] rounded-[14px] px-3 font-medium text-ink-2 hover:text-ink">Keep it</button>
            <button type="button" autoFocus onClick={onEnd} className="rr-sfrost min-h-[46px] rounded-[14px] bg-danger-soft px-3 font-semibold text-danger">End journey</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmEnd(true)} className={`${btnBase} text-danger`}><StopIcon width={16} height={16} className="shrink-0 text-danger" /> End journey</button>
        )}
      </div>
      {!online && <p className="mt-2 text-[12px] text-ink-3">Finding another way needs a connection.</p>}

      {alts && (
        <section ref={altsRef} aria-labelledby="alts-heading" aria-busy={alts.state === "loading"} className="mt-8 scroll-mt-4">
          <h2 id="alts-heading" className="mb-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-3">{alts.label}</h2>
          <p className="mb-3 text-[13px] text-ink-2">
            Same trip settings as this journey. Your journey changes only if you switch.
          </p>
          {alts.state === "loading" && <p className="text-[13px] text-ink-2">Searching…</p>}
          {alts.state === "error" && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-[13px] text-danger">Couldn&apos;t search right now. Try again.</p>}
          {alts.state === "ready" && (alts.res.result.itineraries.length === 0 ? (
            <div className="rr-rim"><p className="rr-rim-inner p-4 text-[13px] text-ink-2">No rail connection found from {alts.label.replace(/^Other ways from /, "")}.</p></div>
          ) : (
            <ItineraryList
              itineraries={alts.res.result.itineraries}
              nowMs={nowMs}
              fares={alts.res.fares}
              journeyFor={(alt) => ({ active: false, startLabel: "Switch to this", replaceName: journey.to.name, onStart: () => onSwitch(alt, alts.res, alts.onBoard), onOpen: () => {} })}
            />
          ))}
        </section>
      )}
    </section>
  );
}

/** Compact card at the top of home and results while a journey is active (tap → journey view). */
export function JourneyBar({ journey, track, nowMs, online, onOpen }: { journey: SavedJourneyV1; track: JourneyTrack | undefined; nowMs: number; online: boolean; onOpen: () => void }) {
  const shown = shownJourney(journey, track, online);
  const it = shown.it;
  const p = journeyProgress(journey, shown.result, nowMs);
  const t = targetRide(it, p);
  const leg = ride(it, t);
  const target = p.steps[t]!;
  const onBoard = target.boarded || (!target.missed && nowMs >= shownMs(leg.board.time));
  const ms = p.arriving ? p.arrivalMs : shownMs(onBoard ? leg.alight.time : leg.board.time);
  const tone = toneOf(p.steps[p.current]!) !== "normal" ? toneOf(p.steps[p.current]!) : toneOf(target);
  const action = p.arriving
    ? `Arriving ${journey.to.name}`
    : onBoard ? `Ride to ${leg.alight.stopName}` : `Board to ${leg.headsign}`;
  return (
    <button type="button" id="journey-bar" onClick={onOpen} className="rr-rim is-accent mb-3 block min-h-11 w-full text-left">
      <div className="rr-rim-inner p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">Active journey · to {journey.to.name}</span>
        <ChevronIcon width={14} height={14} className="-rotate-90 shrink-0 text-ink-3" />
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        {!p.arriving && !onBoard && <LinePill name={leg.routeName} color={leg.routeColor} agency={leg.agency} />}
        <span className="min-w-0 flex-1 text-[14px] font-semibold leading-snug">{action}</span>
        <span className="tabular shrink-0 text-[14px] font-semibold">{(onBoard || p.arriving ? arrClock : depClock)(ms)}<ZoneMark ms={ms} /></span>
      </div>
      <div className={`mt-0.5 text-[12px] ${tone === "danger" ? "font-medium text-danger" : tone === "warn" ? "font-medium text-warn" : "text-ink-2"}`}>
        {tone !== "normal" ? (toneOf(p.steps[p.current]!) !== "normal" ? p.steps[p.current]!.statusText : target.statusText) : `${countdown(ms, nowMs) === "departed" ? p.steps[p.current]!.statusText : countdown(ms, nowMs)} · ${provenance((onBoard ? leg.alight : leg.board).time, leg.agency, shown, nowMs, online).text}`}
      </div>
      </div>
    </button>
  );
}

/** "Your journey to X has ended." and friends: one line, dismissible. */
export function JourneyNotice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div role="status" className="rr-sfrost mb-3 flex items-center gap-2 rounded-xl p-3 text-[13px] text-ink-2">
      <span className="flex-1">{text}</span>
      <button type="button" onClick={onDismiss} className="min-h-8 shrink-0 rounded-lg px-2 text-[12px] font-medium text-ink-2 hover:text-ink">OK</button>
    </div>
  );
}

