import { AGENCY_IDS, type Itinerary, type StopEvent } from "@railrouter/core";
import {
  JOURNEY_AUTO_OPEN_BEFORE_MS, JOURNEY_END_AFTER_MS, JOURNEY_HISTORY_MAX, JOURNEY_KEY,
  JOURNEY_MAX_CHARS, JOURNEY_VERSION,
  type JourneyCorrections, type JourneyLiveSnapshot, type SavedJourneyV1,
} from "./journey-types";

export interface JourneyLoad { journey?: SavedJourneyV1; notice?: string; storageAvailable: boolean }

const INVALID = "Your saved journey couldn't be restored.";
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string";
const nonempty = (v: unknown): v is string => text(v) && v.trim().length > 0;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nonnegative = (v: unknown): v is number => finite(v) && v >= 0;
const integer = (v: unknown): v is number => nonnegative(v) && Number.isInteger(v);
const optional = (v: Record<string, unknown>, key: string, guard: (x: unknown) => boolean) => !(key in v) || guard(v[key]);
const agency = (v: unknown) => AGENCY_IDS.some((id) => id === v);
const effective = (event: StopEvent) => event.time.predictedMs ?? event.time.scheduledMs;

function serviceDate(v: unknown): boolean {
  if (!text(v) || !/^\d{8}$/.test(v)) return false;
  const iso = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  const ms = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso;
}

function stopEvent(v: unknown): v is StopEvent {
  return object(v) && nonempty(v.stopId) && nonempty(v.stopName) && integer(v.stopSequence)
    && object(v.time) && finite(v.time.scheduledMs)
    && ["scheduled", "live", "live-estimate"].includes(v.time.source as string)
    && optional(v.time, "predictedMs", finite) && optional(v.time, "observedAtMs", finite);
}

function itinerary(v: unknown): v is Itinerary {
  if (!object(v) || !nonempty(v.key) || !Array.isArray(v.legs) || !v.legs.length || v.legs.length % 2 !== 1
    || !finite(v.departureMs) || !finite(v.arrivalMs) || !integer(v.transfers) || !nonnegative(v.walkSec)
    || v.transfers !== (v.legs.length - 1) / 2
    || !Array.isArray(v.labels) || !v.labels.every((s) => ["fastest", "fewest-transfers", "most-comfortable"].includes(s))) return false;
  // A direct itinerary has Infinity spare time in core; JSON encodes that sentinel as null.
  if (!(finite(v.minSpareSec) || (v.transfers === 0 && (v.minSpareSec === null || v.minSpareSec === Infinity)))) return false;
  for (const [i, leg] of v.legs.entries()) {
    if (!object(leg)) return false;
    if (i % 2 === 1) {
      if (leg.kind !== "transfer" || ![leg.fromStopId, leg.toStopId, leg.fromStopName, leg.toStopName].every(nonempty)
        || !nonnegative(leg.walkSec) || !nonnegative(leg.requiredSec) || !finite(leg.availableSec) || !nonempty(leg.rule)) return false;
      const prev = v.legs[i - 1];
      const next = v.legs[i + 1];
      if (!object(prev) || !object(next) || !stopEvent(prev.alight) || !stopEvent(next.board)
        || leg.fromStopId !== prev.alight.stopId || leg.toStopId !== next.board.stopId) return false;
    } else {
      if (leg.kind !== "transit" || !agency(leg.agency) || !["rail", "lightrail", "subway"].includes(leg.mode as string)
        || ![leg.routeId, leg.tripId].every(nonempty) || ![leg.routeName, leg.routeColor, leg.headsign, leg.trainNumber].every(text)
        || !serviceDate(leg.serviceDate) || !stopEvent(leg.board) || !stopEvent(leg.alight) || !Array.isArray(leg.intermediate)
        || !leg.intermediate.every(stopEvent) || !optional(leg, "track", text) || !optional(leg, "directionId", integer)
        || !optional(leg, "alerts", (a) => Array.isArray(a) && a.every((s) => object(s) && nonempty(s.id) && text(s.header)
          && optional(s, "description", text) && optional(s, "url", text)))) return false;
      // Rail routes may carry replacement buses: apply the independent validator's headsign exclusion.
      if (/\(bus\)|\bshuttle bus|\bbus (replacement|service|substitution)|\breplacement bus|\bbuses\b/i.test(leg.headsign as string)) return false;
      const events = [leg.board, ...leg.intermediate, leg.alight] as StopEvent[];
      for (let j = 1; j < events.length; j++) {
        if (events[j]!.time.scheduledMs < events[j - 1]!.time.scheduledMs
          || events[j]!.stopSequence <= events[j - 1]!.stopSequence) return false;
      }
      // Predictions need not be monotonic stop by stop (a station-countdown estimate isn't carried
      // downstream, ADR-003 #5), but the rider's own ride can't end before it starts.
      if (effective(leg.alight as StopEvent) < effective(leg.board as StopEvent)) return false;
    }
  }
  return true;
}

function rideIndex(v: unknown, it: Itinerary): v is number {
  return integer(v) && it.legs[v]?.kind === "transit";
}

function corrections(v: unknown, it: Itinerary): v is JourneyCorrections & Record<string, unknown> {
  if (!object(v) || !Array.isArray(v.boarded)) return false;
  const boarded = v.boarded;
  return boarded.every((n, i) => rideIndex(n, it) && (i === 0 || n > boarded[i - 1]))
    && optional(v, "missed", (n) => rideIndex(n, it))
    && (v.missed === undefined || v.boarded.every((n) => n < (v.missed as number)));
}

function fare(v: unknown, it: Itinerary): boolean {
  const cents = (n: unknown) => n === null || integer(n);
  return object(v) && v.currency === "USD" && integer(v.knownCents) && cents(v.totalCents) && typeof v.complete === "boolean"
    && Array.isArray(v.excluded) && v.excluded.every(agency) && object(v.asOf) && Object.values(v.asOf).every(text)
    && Array.isArray(v.parts) && v.parts.every((p) => object(p) && agency(p.agency) && Array.isArray(p.legs) && p.legs.length > 0
      && p.legs.every((n) => rideIndex(n, it)) && nonempty(p.fromStopId) && nonempty(p.toStopId) && cents(p.cents)
      && optional(p, "peak", (b) => typeof b === "boolean")
      && optional(p, "reason", (s) => ["not-listed", "no-zone", "unknown-agency", "other-route"].includes(s as string)));
}

const same = (a: StopEvent, b: StopEvent) => a.stopId === b.stopId && a.stopName === b.stopName && a.stopSequence === b.stopSequence;
function subsequence(part: StopEvent[], whole: StopEvent[]): boolean {
  let j = 0;
  for (const e of part) {
    while (j < whole.length && !same(e, whole[j]!)) j++;
    if (j++ >= whole.length) return false;
  }
  return true;
}

/** Live updates can change times and tracks, never the saved journey's identity or requirements. */
function sameRoute(a: Itinerary, b: Itinerary): boolean {
  return a.key === b.key && a.legs.length === b.legs.length && a.legs.every((leg, i) => {
    const other = b.legs[i]!;
    if (leg.kind === "transit" && other.kind === "transit") {
      return leg.agency === other.agency && leg.mode === other.mode && leg.tripId === other.tripId
        && leg.routeId === other.routeId && leg.serviceDate === other.serviceDate
        && leg.trainNumber === other.trainNumber
        && same(leg.board, other.board) && same(leg.alight, other.alight)
        // Live data may drop skipped intermediate stops; what remains must be saved stops, in order.
        && subsequence(other.intermediate, leg.intermediate);
    }
    return leg.kind === "transfer" && other.kind === "transfer" && leg.fromStopId === other.fromStopId
      && leg.toStopId === other.toStopId && leg.walkSec === other.walkSec && leg.requiredSec === other.requiredSec && leg.rule === other.rule;
  });
}

function liveSnapshot(v: unknown, saved: Itinerary): v is JourneyLiveSnapshot {
  if (!object(v) || !finite(v.atMs) || !object(v.result) || !itinerary(v.result.itinerary)
    || !sameRoute(saved, v.result.itinerary) || !Array.isArray(v.result.legs) || v.result.legs.length !== saved.legs.length
    || !Array.isArray(v.result.connections) || v.result.connections.length !== saved.transfers
    || !Array.isArray(v.live) || !v.live.every((s) => object(s) && nonempty(s.feed) && typeof s.ok === "boolean"
      && typeof s.stale === "boolean" && integer(s.matched) && optional(s, "observedAtMs", finite) && optional(s, "note", text))) return false;
  const transfers = saved.legs.flatMap((leg, i) => leg.kind === "transfer" ? [i] : []);
  return v.result.legs.every((s, i) => saved.legs[i]!.kind === "transfer" ? s === null : object(s)
    && ["scheduled", "live", "live-estimate", "canceled", "skipped-stop", "not-in-timetable"].includes(s.status as string)
    && optional(s, "matchedBy", (m) => m === "trip" || m === "train-number")
    && optional(s, "skipped", (sk) => object(sk) && typeof sk.board === "boolean" && typeof sk.alight === "boolean")
    && (s.status !== "skipped-stop" || (object(s.skipped) && (s.skipped.board === true || s.skipped.alight === true))))
    && v.result.connections.every((c, i) => object(c) && c.leg === transfers[i] && finite(c.availableSec)
      && nonnegative(c.requiredSec) && c.requiredSec === (saved.legs[transfers[i]!] as { requiredSec: number }).requiredSec
      && ["ok", "at-risk", "likely-missed"].includes(c.state as string));
}

function restoreSentinel(it: Itinerary): void {
  if (it.transfers === 0 && it.minSpareSec === null) it.minSpareSec = Infinity;
}

export function createJourney(
  input: Omit<SavedJourneyV1, "v" | "id" | "startedAtMs" | "progress" | "lastLive" | "endedAtMs">,
  nowMs: number, randomId: () => string = () => globalThis.crypto.randomUUID(),
): SavedJourneyV1 {
  return { ...structuredClone(input), v: JOURNEY_VERSION, id: randomId(), startedAtMs: nowMs, progress: { boarded: [], history: [] } };
}

export function parseJourney(raw: string | null, nowMs: number): { journey?: SavedJourneyV1; notice?: string } {
  if (raw === null) return {};
  try {
    if (raw.length > JOURNEY_MAX_CHARS) return { notice: INVALID };
    const v: unknown = JSON.parse(raw);
    if (!object(v) || v.v !== JOURNEY_VERSION || !nonempty(v.id) || !finite(v.startedAtMs) || !nonempty(v.generation)
      || ![v.from, v.to].every((s) => object(s) && nonempty(s.id) && nonempty(s.name))
      || !object(v.settings) || !integer(v.settings.walkExtraMin) || v.settings.walkExtraMin > 15
      || !integer(v.settings.maxTransfers) || v.settings.maxTransfers > 4
      || !integer(v.settings.maxWalkMin) || v.settings.maxWalkMin < 3 || v.settings.maxWalkMin > 15
      || !itinerary(v.itinerary) || !corrections(v.progress, v.itinerary)
      || !Array.isArray(v.progress.history) || v.progress.history.length > JOURNEY_HISTORY_MAX
      || !v.progress.history.every((a) => object(a) && (a.kind === "boarded" || a.kind === "missed")
        && rideIndex(a.leg, v.itinerary as Itinerary) && finite(a.atMs) && corrections(a.prev, v.itinerary as Itinerary))
      || !optional(v, "fare", (f) => fare(f, v.itinerary as Itinerary)) || !optional(v, "endedAtMs", finite)) return { notice: INVALID };
    if ("lastLive" in v && !liveSnapshot(v.lastLive, v.itinerary)) delete v.lastLive;
    const journey = v as unknown as SavedJourneyV1;
    restoreSentinel(journey.itinerary);
    if (journey.lastLive) restoreSentinel(journey.lastLive.result.itinerary);
    if (journey.endedAtMs !== undefined || isExpired(journey, nowMs)) return { notice: `Your journey to ${journey.to.name} has ended.` };
    return { journey };
  } catch {
    return { notice: INVALID };
  }
}

export function loadJourney(nowMs: number, store?: Storage): JourneyLoad {
  try {
    const storage = store ?? globalThis.localStorage;
    if (!storage) return { storageAvailable: false };
    const result = parseJourney(storage.getItem(JOURNEY_KEY), nowMs);
    if (result.notice) {
      try { storage.removeItem(JOURNEY_KEY); } catch { return { ...result, storageAvailable: false }; }
    }
    return { ...result, storageAvailable: true };
  } catch {
    return { storageAvailable: false };
  }
}

export function saveJourney(journey: SavedJourneyV1, store?: Storage): boolean {
  try {
    const raw = JSON.stringify(journey);
    if (raw.length > JOURNEY_MAX_CHARS) return false;
    (store ?? globalThis.localStorage).setItem(JOURNEY_KEY, raw);
    return true;
  } catch { return false; }
}

export function clearJourney(store?: Storage): void {
  try { (store ?? globalThis.localStorage).removeItem(JOURNEY_KEY); } catch { /* Session-only journey. */ }
}

export function finalArrivalMs(journey: SavedJourneyV1): number {
  const legs = (journey.lastLive?.result.itinerary ?? journey.itinerary).legs;
  const last = legs[legs.length - 1]!;
  return last.kind === "transit" ? effective(last.alight) : journey.itinerary.arrivalMs;
}

export function isExpired(journey: SavedJourneyV1, nowMs: number): boolean {
  return nowMs > finalArrivalMs(journey) + JOURNEY_END_AFTER_MS;
}

export function shouldAutoOpen(journey: SavedJourneyV1, nowMs: number): boolean {
  const first = (journey.lastLive?.result.itinerary ?? journey.itinerary).legs[0]!;
  return journey.endedAtMs === undefined && first.kind === "transit"
    && nowMs >= effective(first.board) - JOURNEY_AUTO_OPEN_BEFORE_MS && nowMs <= finalArrivalMs(journey);
}

function correct(journey: SavedJourneyV1, leg: number, nowMs: number, kind: "boarded" | "missed"): SavedJourneyV1 {
  if (!rideIndex(leg, journey.itinerary) || !finite(nowMs)) return journey;
  const prev: JourneyCorrections = { boarded: [...journey.progress.boarded],
    ...(journey.progress.missed !== undefined ? { missed: journey.progress.missed } : {}) };
  const boarded = kind === "boarded" ? [...new Set([...prev.boarded, leg])].sort((a, b) => a - b) : prev.boarded.filter((n) => n < leg);
  const missed = kind === "missed" ? leg : prev.missed !== undefined && prev.missed > leg ? prev.missed : undefined;
  return { ...journey, progress: { boarded, ...(missed !== undefined ? { missed } : {}),
    history: [...journey.progress.history, { kind, leg, atMs: nowMs, prev }].slice(-JOURNEY_HISTORY_MAX) } };
}

export function markBoarded(journey: SavedJourneyV1, leg: number, nowMs: number): SavedJourneyV1 {
  return correct(journey, leg, nowMs, "boarded");
}

export function markMissed(journey: SavedJourneyV1, leg: number, nowMs: number): SavedJourneyV1 {
  return correct(journey, leg, nowMs, "missed");
}

export function undo(journey: SavedJourneyV1): SavedJourneyV1 {
  const action = journey.progress.history.at(-1);
  return action ? { ...journey, progress: { ...structuredClone(action.prev), history: journey.progress.history.slice(0, -1) } } : journey;
}

export function withLiveSnapshot(journey: SavedJourneyV1, snapshot: JourneyLiveSnapshot): SavedJourneyV1 {
  return liveSnapshot(snapshot, journey.itinerary) ? { ...journey, lastLive: structuredClone(snapshot) } : journey;
}

export function subscribeJourney(onChange: (raw: string | null) => void, target?: Window): () => void {
  const listener = (event: StorageEvent) => { if (event.key === JOURNEY_KEY) onChange(event.newValue); };
  try {
    const window = target ?? globalThis.window;
    window.addEventListener("storage", listener);
    return () => { try { window.removeEventListener("storage", listener); } catch { /* Window gone. */ } };
  } catch { return () => {}; }
}
