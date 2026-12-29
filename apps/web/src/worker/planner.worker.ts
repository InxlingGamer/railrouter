/// <reference lib="webworker" />
import * as Comlink from "comlink";
import { addDays, decodeTimetable, fromServiceSeconds, localDateOf, mergeTimetables, type AgencyId, type Itinerary, type TransitLeg, type Network, type PlanQuery, type PlanResult, type ServiceDayTimetable } from "@railrouter/core";
import { continuesRide, plan, trackItinerary, type TripOverride } from "@railrouter/engine";
import { alertsForLeg, decodeFeedMessage, matchHblrBoard, parseAlerts, type AlertNamespace, type ParsedAlert, matchLirr, matchNjtRail, matchNjtRailBoard, matchPath, matchSubway, parseRidePath, pathDeparturesAt, pathStationCode, PATH_STATIONS, type RealtimeTripUpdate } from "@railrouter/realtime";
import { validateItinerary, type TransferRules } from "@railrouter/verify";
import { estimateFare, loadFareTables, type FareEstimate, type FareTables } from "@railrouter/fares";

import { RecoveryState } from "./recovery-state";
import { parseFrame, type RelayPart } from "./relay-frame";
import type { TrackResponse } from "../lib/journey-types";

const MANIFEST_TIMEOUT_MS = 10_000;
const DATA_TIMEOUT_MS = 30_000;

interface Manifest {
  generation: string;
  builtAt: string;
  network: string;
  stations: string;
  /** Rules of this generation (older builds: the unversioned /data/rules.json). */
  rules?: string;
  /** Fare tables of this generation (absent in builds before fares). */
  fares?: string;
  coverage: Record<string, { first?: string; last?: string }>;
  days: Record<string, Record<string, { file: string; coverage: string; feedId?: string }>>;
}

/** Timetable files per namespace and the agencies they contain. */
const FILES: Record<string, AgencyId[]> = { "njt-rail": ["njt-rail"], "njt-hblr": ["njt-hblr"], path: ["path"], lirr: ["lirr"], subway: ["subway"] };

/** Which relay feed carries each subway line (MTA groups its GTFS-RT by trunk line). */
const SUBWAY_GROUP: Record<string, string> = Object.fromEntries([
  ...["1", "2", "3", "4", "5", "6", "6X", "7", "7X", "GS"].map((r) => [r, "subway-1234567"]),
  ...["A", "C", "E", "H", "FS"].map((r) => [r, "subway-ace"]),
  ...["B", "D", "F", "FX", "M"].map((r) => [r, "subway-bdfm"]),
  ...["N", "Q", "R", "W"].map((r) => [r, "subway-nqrw"]),
  ["G", "subway-g"],
  ["J", "subway-jz"],
  ["Z", "subway-jz"],
  ["L", "subway-l"],
  ["SI", "subway-si"],
]);
const PATH_TTL_MS = 2 * 60_000;
const STALE_MS = 90_000;
/** Live data only matters near "now"; further out we show the schedule. */
const LIVE_HORIZON_MS = 3 * 3600_000;
/** Service alerts change slowly and the subway feed is ~0.5 MB: refresh at most every 5 min, keep 30 min. */
const ALERTS_REFRESH_MS = 5 * 60_000;
const ALERTS_TTL_MS = 30 * 60_000;
const ALERT_FEEDS: Record<string, AlertNamespace> = { "subway-alerts": "subway", "lirr-alerts": "lirr", "njt-alerts": "njt-rail" };
const alertStore = new Map<AlertNamespace, { alerts: ParsedAlert[]; at: number }>();
/**
 * Feeds whose latest refresh failed. Their retained predictions are not used (the UI then truthfully
 * says "using schedule"); cancellations and skipped stops are kept (controls, ADR-003). C7 M1.
 */
const failedFeeds = new Set<string>();
function markFailed(feed: string) {
  failedFeeds.add(feed);
  recentParts.delete(feed);
  if (feed === "path") pathUpdates = undefined;
  boardUpdates.delete(feed);
}

let base = "/data/";
let rtBase = "";
let manifest: Manifest | undefined;
let network: Network | undefined;
let rules: TransferRules | undefined;
let fares: FareTables | undefined;
/** Subway stop pairs whose change stays behind the fare gates ("from>to"), built on first use. */
let inSystem: Set<string> | undefined;
const dayCache = new Map<string, Promise<{ tt?: ServiceDayTimetable; missing: { agency: AgencyId; date: string }[]; regularOnly: AgencyId[]; unsaved: boolean }>>();

/** One lifecycle state per GTFS-RT feed group (ADR-003 #8); PATH board estimates are short-lived. */
const states = new Map<string, RecoveryState>();
let statesKey: string | undefined;
let pathUpdates: { updates: RealtimeTripUpdate[]; at: number } | undefined;
/** Station-board observations (NJT tracks/cancellations, HBLR countdowns), keyed by board feed. */
const boardUpdates = new Map<string, { updates: RealtimeTripUpdate[]; at: number }>();
/**
 * Cancellations seen on NJT station boards. Unlike board predictions they are controls (ADR-003):
 * kept until the trip's scheduled end + 30 min, through relay outages and after the train drops
 * off the board, and lifted only by a newer board row showing the same train running (C7 H3).
 */
const boardCancellations = new Map<string, { update: RealtimeTripUpdate; untilMs: number }>();
const CONTROL_GRACE_MS = 30 * 60_000;

export interface FeedStatus {
  feed: string;
  ok: boolean;
  observedAtMs?: number;
  stale: boolean;
  matched: number;
  note?: string;
}

export interface PlanResponse {
  result: PlanResult;
  live: FeedStatus[];
  regularScheduleOnly: AgencyId[];
  /** Dates (YYYYMMDD) whose timetables are neither saved on the device nor downloadable while offline (ADR-006). */
  unsaved: string[];
  /** loadMs: day files; planMs: routing + validation only; liveMs: waiting for the relay. */
  timings: { loadMs: number; planMs: number; liveMs: number };
  generation: string;
  builtAt: string;
  /** Estimated adult one-way fare per itinerary key (display only; absent without fare tables). */
  fares: Record<string, FareEstimate>;
  /** PATH's live departures when PATH has no timetable for this date, near now (ADR-014 #5). Never itineraries. */
  pathBoard?: PathBoard;
}

export interface PathBoard {
  /** PATH stop name, e.g. "Journal Square". */
  station: string;
  departures: { to: string; color: string; atMs: number }[];
  /** Newest PATH update among the departures. */
  observedAtMs?: number;
  /** The relay or PATH's feed couldn't be reached. */
  unavailable?: boolean;
}

/** A timetable file that is not saved on the device (service worker) and can't be downloaded while offline. */
class Unsaved extends Error {}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const res = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

async function fetchGunzip(url: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(DATA_TIMEOUT_MS) });
  } catch (e) {
    if (!navigator.onLine) throw new Unsaved(url);
    throw e;
  }
  // A missing file of this tab's generation means a newer deploy replaced it (C7 M5): ask to reload.
  if (res.status === 404) throw new Error(`DATA_UPDATED: ${url} is no longer published`);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const stream = res.body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function loadDay(date: string) {
  let p = dayCache.get(date);
  if (!p) {
    p = (async () => {
      const entry = manifest!.days[date];
      const missing: { agency: AgencyId; date: string }[] = [];
      const regularOnly: AgencyId[] = [];
      const parts: ServiceDayTimetable[] = [];
      let unsaved = false;
      await Promise.all(
        Object.entries(FILES).map(async ([ns, agencies]) => {
          const e = entry?.[ns];
          if (!e) {
            for (const a of agencies) missing.push({ agency: a, date });
            return;
          }
          if (e.coverage !== "full") regularOnly.push(...agencies);
          try {
            parts.push(decodeTimetable(await fetchGunzip(base + e.file)));
          } catch (err) {
            // Offline and not saved: plan without it and say so, rather than failing the whole search.
            if (!(err instanceof Unsaved)) throw err;
            unsaved = true;
            for (const a of agencies) missing.push({ agency: a, date });
          }
        }),
      );
      return { ...(parts.length ? { tt: mergeTimetables(parts) } : {}), missing, regularOnly, unsaved };
    })();
    dayCache.set(date, p);
    // Retry next time: on failure, and once online again for files that weren't saved.
    p.then((d) => d.unsaved && dayCache.delete(date), () => dayCache.delete(date));
  }
  return p;
}

/** Feeds worth fetching for the agencies/lines used by these itineraries. */
function feedsFor(itineraries: Itinerary[]): string[] {
  const feeds = new Set<string>();
  const codeOf = new Map(network!.stops.filter((s) => s.code).map((s) => [s.id, s.code!]));
  for (const it of itineraries.slice(0, 6)) {
    for (const leg of it.legs) {
      if (leg.kind !== "transit") continue;
      if (leg.agency === "lirr") feeds.add("lirr");
      else if (leg.agency === "path") feeds.add("path");
      else if (leg.agency === "subway") {
        const g = SUBWAY_GROUP[leg.routeId.slice("subway:".length)];
        if (g) feeds.add(g);
      }
      else if (leg.agency === "njt-rail") {
        feeds.add("njt-rail");
        const code = codeOf.get(leg.board.stopId);
        if (code) feeds.add(`njt-board-${code}`);
      } else if (leg.agency === "njt-hblr") {
        const code = codeOf.get(leg.board.stopId);
        if (code) feeds.add(`hblr-board-${code}`);
      }
    }
  }
  // Alert feeds for the agencies involved, unless fetched recently (see ALERTS_REFRESH_MS).
  for (const [feed, ns] of Object.entries(ALERT_FEEDS)) {
    const used = [...feeds].some((x) => (ns === "subway" ? x.startsWith("subway-") : x === ns));
    const at = alertStore.get(ns)?.at ?? -Infinity;
    if (used && Date.now() - at > ALERTS_REFRESH_MS) feeds.add(feed);
  }
  return [...feeds].sort();
}

/** Live data younger than this is reused instead of refetched (the relay caches 20 s anyway). */
const REUSE_MS = 20_000;
const lastGood = new Map<string, { at: number; status: FeedStatus }>();
/** Raw successful responses can be re-matched when tracking and planning load different dates. */
const recentParts = new Map<string, { at: number; part: RelayPart }>();
let relayFetches = 0;
let relayFailures = 0;
/** Whether the last relay call failed in transport (network, HTTP error, bad frame). Alert-only calls show
 * no status chips, so backoff must not depend on the returned statuses alone (C28 finding 6). */
let relayTransportFailed = false;
let relayRetryAt = 0;

/**
 * Fetch the feeds a search needs, sharing recent results: six pin previews refreshing together make
 * one relay call, not six; after a relay failure, retry with backoff (15 s doubling to 5 min). C7 M2.
 */
async function refreshLive(feeds: string[], timetables: ServiceDayTimetable[], key: string, nowMs: number): Promise<FeedStatus[]> {
  if (!rtBase || feeds.length === 0 || !network) return [];
  if (statesKey !== key) {
    // Controls belong to trip instances, not this search's loaded-date key.
    lastGood.clear();
    statesKey = key;
    // An overnight saved ride and a leave-now search have different date windows. Re-match
    // the same payload against the new days, without fetching twice or renewing its age.
    for (const feed of feeds) {
      const cached = recentParts.get(feed);
      if (!cached || nowMs - cached.at >= REUSE_MS) continue;
      for (const status of readLive([feed], [cached.part], timetables, cached.at)) {
        if (status.ok) lastGood.set(feed, { at: cached.at, status });
      }
    }
  }
  for (const st of states.values()) st.addTimetables(timetables, nowMs);
  const reused = feeds.flatMap((f) => {
    const g = lastGood.get(f);
    return g && nowMs - g.at < REUSE_MS ? [g] : [];
  });
  const toFetch = feeds.filter((f) => !reused.some((g) => g.status.feed === f) && !(ALERT_FEEDS[f] && lastGood.has(f) && nowMs - lastGood.get(f)!.at < REUSE_MS));
  const kept = reused.map((g) => g.status).filter((s) => !ALERT_FEEDS[s.feed]);
  if (toFetch.length === 0) return kept;
  if (nowMs < relayRetryAt) {
    for (const feed of toFetch) markFailed(feed);
    const wait = Math.ceil((relayRetryAt - nowMs) / 1000);
    return [...kept, ...toFetch.filter((f) => !ALERT_FEEDS[f]).map((feed) => ({ feed, ok: false, stale: true, matched: 0, note: `relay unreachable, retrying in ${wait}s` }))];
  }
  const fetched = await fetchLive(toFetch, timetables, nowMs);
  const relayDown = relayTransportFailed || (fetched.length > 0 && fetched.every((s) => s.note?.startsWith("relay unreachable")));
  if (relayDown) {
    relayFailures++;
    relayRetryAt = nowMs + Math.min(300_000, 15_000 * 2 ** (relayFailures - 1));
  } else relayFailures = 0;
  for (const s of fetched) if (s.ok) lastGood.set(s.feed, { at: nowMs, status: s });
  return [...kept, ...fetched];
}

async function fetchLive(feeds: string[], timetables: ServiceDayTimetable[], nowMs: number): Promise<FeedStatus[]> {
  if (!network) return [];
  let parts: RelayPart[];
  try {
    relayFetches++;
    const res = await fetch(`${rtBase}/rt?feeds=${feeds.map(encodeURIComponent).join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`relay HTTP ${res.status}`);
    parts = parseFrame(new Uint8Array(await res.arrayBuffer()));
    if (parts.some((p) => !feeds.includes(p.name))) throw new Error("Unexpected relay feed");
    relayTransportFailed = false;
  } catch (e) {
    relayTransportFailed = true;
    for (const feed of feeds) markFailed(feed);
    return feeds.filter((feed) => !ALERT_FEEDS[feed]).map((feed) => ({ feed, ok: false, stale: true, matched: 0, note: `relay unreachable (${String(e)})` }));
  }
  return readLive(feeds, parts, timetables, nowMs);
}

/** Decode/match a relay frame; also used to reuse it across loaded-date windows. */
function readLive(feeds: string[], parts: RelayPart[], timetables: ServiceDayTimetable[], nowMs: number): FeedStatus[] {
  if (!network) return [];
  const status: FeedStatus[] = [];
  for (const feed of feeds) {
    if (parts.some((p) => p.name === feed)) continue;
    markFailed(feed);
    if (!ALERT_FEEDS[feed]) status.push({ feed, ok: false, stale: true, matched: 0, note: "relay unreachable (requested feed omitted)" });
  }
  for (const part of parts) {
    failedFeeds.delete(part.name);
    // Alert feeds are optional extras: a failure just keeps the last good alerts (no status chip).
    if (part.status !== 200 && ALERT_FEEDS[part.name]) continue;
    if (part.status !== 200) {
      markFailed(part.name);
      status.push({ feed: part.name, ok: false, stale: true, matched: 0, note: `agency feed returned ${part.status}` });
      continue;
    }
    recentParts.set(part.name, { part, at: nowMs });
    try {
      const alertNs = ALERT_FEEDS[part.name];
      if (alertNs) {
        alertStore.set(alertNs, { alerts: parseAlerts(decodeFeedMessage(part.body), alertNs), at: nowMs });
        continue;
      }
      if (part.name === "path") {
        const m = matchPath(parseRidePath(JSON.parse(new TextDecoder().decode(part.body))), timetables, network);
        pathUpdates = { updates: m.updates, at: nowMs };
        const observed = m.updates.length ? Math.max(...m.updates.map((u) => u.observedAtMs)) : undefined;
        status.push({ feed: "path", ok: true, ...(observed ? { observedAtMs: observed } : {}), stale: !observed || nowMs - observed > STALE_MS, matched: m.updates.length, ...(m.ambiguous ? { note: `${m.ambiguous} ambiguous countdowns ignored` } : {}) });
        continue;
      }
      if (part.name.startsWith("njt-board-") || part.name.startsWith("hblr-board-")) {
        const json = JSON.parse(new TextDecoder().decode(part.body));
        const m = part.name.startsWith("njt-board-") ? matchNjtRailBoard(json, timetables, network) : matchHblrBoard(json, part.name.slice("hblr-board-".length), timetables, network, nowMs);
        const boardAt = part.fetchedAt || nowMs; // when the relay fetched it (edge-cached up to 20 s)
        boardUpdates.set(part.name, { updates: m.updates.filter((u) => u.status !== "canceled"), at: boardAt });
        for (const u of m.updates) {
          const id = `${u.tripId}@${u.serviceDate}`;
          const held = boardCancellations.get(id);
          if (u.status === "canceled") {
            const end = tripEndMs(timetables, u.tripId, u.serviceDate);
            if (end !== undefined && (!held || u.observedAtMs >= held.update.observedAtMs)) boardCancellations.set(id, { update: u, untilMs: end + CONTROL_GRACE_MS });
          } else if (held && u.observedAtMs > held.update.observedAtMs) boardCancellations.delete(id);
        }
        status.push({ feed: part.name, ok: true, observedAtMs: boardAt, stale: nowMs - boardAt > STALE_MS, matched: m.matched, ...(m.ambiguous ? { note: `${m.ambiguous} ambiguous` } : {}) });
        continue;
      }
      const msg = decodeFeedMessage(part.body);
      const kind = part.name === "lirr" ? "lirr" : part.name === "njt-rail" ? "njt-rail" : "subway";
      const m = kind === "lirr" ? matchLirr(msg, timetables, network) : kind === "njt-rail" ? matchNjtRail(msg, timetables, network) : matchSubway(msg, timetables, network);
      let st = states.get(part.name);
      if (!st) states.set(part.name, (st = new RecoveryState()));
      st.addTimetables(timetables, nowMs);
      const observedAtMs = (msg.header.timestamp ?? 0) * 1000;
      st.apply({ feed: kind, observedAtMs, updates: m.matched }, nowMs);
      status.push({ feed: part.name, ok: true, observedAtMs, stale: st.isStale(kind, nowMs), matched: m.matched.length });
    } catch (e) {
      recentParts.delete(part.name);
      if (!ALERT_FEEDS[part.name]) markFailed(part.name);
      if (!ALERT_FEEDS[part.name]) status.push({ feed: part.name, ok: false, stale: true, matched: 0, note: String(e) });
    }
  }
  return status;
}

/** Scheduled end (last event) of a trip instance, epoch ms. */
function tripEndMs(timetables: ServiceDayTimetable[], tripId: string, serviceDate: string): number | undefined {
  for (const tt of timetables) {
    if (tt.date !== serviceDate) continue;
    for (const p of tt.patterns) {
      const row = p.trips.findIndex((t) => tt.trips[t]!.id === tripId);
      if (row < 0) continue;
      const end = (row + 1) * p.stops.length - 1;
      return fromServiceSeconds(serviceDate, Math.max(p.arrivals[end]!, p.departures[end]!));
    }
  }
  return undefined;
}

function currentOverrides(nowMs: number): TripOverride[] {
  const out: TripOverride[] = [];
  for (const [feed, st] of states) {
    for (const u of st.getUpdates(nowMs)) {
      // A feed that just failed contributes only controls, not predictions it can no longer confirm.
      if (failedFeeds.has(feed) && u.status !== "canceled") {
        const skips = u.stops.filter((s) => s.skipped);
        if (skips.length) out.push({ tripId: u.tripId, serviceDate: u.serviceDate, stops: skips.map((s) => ({ stopId: s.stopId, skipped: true, ...(s.stopSequence !== undefined ? { stopSequence: s.stopSequence } : {}) })), observedAtMs: u.observedAtMs, source: "live", propagate: false });
        continue;
      }
      out.push({ tripId: u.tripId, serviceDate: u.serviceDate, canceled: u.status === "canceled", stops: u.stops, observedAtMs: u.observedAtMs, source: "live", propagate: true });
    }
  }
  if (pathUpdates && nowMs - pathUpdates.at < PATH_TTL_MS) {
    for (const u of pathUpdates.updates) out.push({ tripId: u.tripId, serviceDate: u.serviceDate, stops: u.stops, observedAtMs: u.observedAtMs, source: "live-estimate", propagate: false });
  }
  for (const b of boardUpdates.values()) {
    if (nowMs - b.at > PATH_TTL_MS) continue;
    for (const u of b.updates) {
      // NJT rail boards carry agency tracks (cancellations are held separately); HBLR boards are countdown estimates.
      const estimate = u.feed === "njt-hblr";
      out.push({ tripId: u.tripId, serviceDate: u.serviceDate, canceled: u.status === "canceled", stops: u.stops, observedAtMs: u.observedAtMs, source: estimate ? "live-estimate" : "live", propagate: !estimate });
    }
  }
  for (const [id, c] of boardCancellations) {
    if (nowMs > c.untilMs) boardCancellations.delete(id);
    else out.push({ tripId: c.update.tripId, serviceDate: c.update.serviceDate, canceled: true, stops: [], observedAtMs: c.update.observedAtMs, source: "live", propagate: false });
  }
  return mergeByTrip(out.filter((o) => o.canceled || o.stops.length > 0));
}

/**
 * The overlay takes one override per trip instance, but a train can be described by several
 * sources (NJT GTFS-RT timing + RailData track). Merge them: cancellation wins; stop fields are
 * combined, with predictions from the GTFS-RT ("live", propagating) source taking precedence.
 */
function mergeByTrip(list: TripOverride[]): TripOverride[] {
  const by = new Map<string, TripOverride>();
  for (const o of list) {
    const key = `${o.tripId}@${o.serviceDate}`;
    const cur = by.get(key);
    if (!cur) {
      by.set(key, { ...o, stops: o.stops.map((s) => ({ ...s })) });
      continue;
    }
    const primary = cur.propagate || !o.propagate ? cur : o;
    const merged: TripOverride = { ...primary, canceled: !!(cur.canceled || o.canceled), observedAtMs: Math.max(cur.observedAtMs, o.observedAtMs), stops: primary.stops.map((s) => ({ ...s })) };
    const other = primary === cur ? o : cur;
    for (const s of other.stops) {
      const same = merged.stops.find((x) => (x.stopSequence !== undefined && x.stopSequence === s.stopSequence) || x.stopId === s.stopId);
      if (!same) merged.stops.push({ ...s });
      else {
        if (s.track && !same.track) same.track = s.track;
        if (same.arrivalMs === undefined && s.arrivalMs !== undefined) same.arrivalMs = s.arrivalMs;
        if (same.departureMs === undefined && s.departureMs !== undefined) same.departureMs = s.departureMs;
      }
    }
    by.set(key, merged);
  }
  return [...by.values()];
}

const api = {
  /** `pinned`: the manifest the page already loaded, so the whole tab uses one data generation (C7 M5). */
  async init(dataBase = "/data/", relayBase = "", pinned?: Manifest) {
    base = dataBase;
    rtBase = relayBase.replace(/\/$/, "");
    const t0 = performance.now();
    manifest = pinned ?? await fetchJson<Manifest>(base + "manifest.json", MANIFEST_TIMEOUT_MS);
    const initializing = manifest;
    fares = undefined;
    // Fares are an optional extra: a missing or broken file must not stop route planning.
    if (manifest.fares) void fetchJson<unknown>(base + manifest.fares, DATA_TIMEOUT_MS)
      .then(loadFareTables).then((tables) => { if (manifest === initializing) fares = tables; })
      .catch((e: unknown) => console.warn("[RailRouter] fare tables unavailable", e));
    const [net, r] = await Promise.all([fetchGunzip(base + manifest.network), fetchJson<TransferRules>(base + (manifest.rules ?? "rules.json"), DATA_TIMEOUT_MS)]);
    network = JSON.parse(new TextDecoder().decode(net)) as Network;
    stopById = undefined;
    rules = r as TransferRules;
    inSystem = undefined;
    // Only feeds that supply a day: a standby's fetch time (e.g. path-web) isn't the timetable's.
    const supplying = new Set(Object.values(manifest.days).flatMap((day) => Object.values(day).map((e) => e.feedId)));
    return { generation: manifest.generation, builtAt: manifest.builtAt, coverage: manifest.coverage, dates: Object.keys(manifest.days).sort(), feeds: network.feeds.filter((f) => supplying.has(f.id)).map((f) => ({ id: f.id, fetchedAt: f.fetchedAt })), live: !!rtBase, ms: performance.now() - t0 };
  },

  /** Warm the cache for the days around an instant (called while the user types). */
  async prefetch(ms: number) {
    if (!manifest) return;
    const d = localDateOf(ms);
    await Promise.all([addDays(d, -1), d, addDays(d, 1)].map(loadDay));
  },

  /** The connection came back: try the relay on the next search instead of waiting out the backoff. */
  connectionRestored() {
    relayFailures = 0;
    relayRetryAt = 0;
  },

  /** [lat, lon] of namespaced stop ids, for the map; unknown ids are left out. */
  stopCoords(ids: string[]): Record<string, [number, number]> {
    if (!network) return {};
    if (!stopById) stopById = new Map(network.stops.map((s) => [s.id, s]));
    const out: Record<string, [number, number]> = {};
    for (const id of ids) {
      const s = stopById.get(id);
      if (s) out[id] = [s.lat, s.lon];
    }
    return out;
  },

  /**
   * Plans run one at a time: a search awaits the relay mid-way and mutates the shared realtime
   * state, so a background pin preview must not interleave with the user's own search.
   */
  plan(query: PlanQuery, opts: PlanOptions = {}): Promise<PlanResponse> {
    const run = planQueue.then(() => planOnce(query, opts));
    planQueue = run.catch(() => undefined);
    return run;
  },

  /** Tracking and searches share the relay state and must not interleave. */
  track(saved: Itinerary, opts: { live?: boolean } = {}): Promise<TrackResponse> {
    const run = planQueue.then(() => trackOnce(saved, opts));
    planQueue = run.catch(() => undefined);
    return run;
  },
};

/** `continuing`: "Find another way" from a ride the rider is on (or got off at `alightedAt`); see continuesRide. */
export interface PlanOptions {
  live?: boolean;
  continuing?: { ride: TransitLeg; alightedAt?: string };
}

let planQueue: Promise<unknown> = Promise.resolve();
let stopById: Map<string, Network["stops"][number]> | undefined;

async function trackOnce(saved: Itinerary, opts: { live?: boolean }): Promise<TrackResponse> {
  if (!manifest || !network || !rules) throw new Error("Planner not initialised");
  const rides = saved.legs.filter((leg) => leg.kind === "transit");
  if (!rides.length) throw new Error("Cannot track a journey without rides");
  const dates = [...new Set([
    addDays(rides[0]!.serviceDate, -1),
    ...rides.flatMap((ride) => [ride.serviceDate, addDays(ride.serviceDate, 1)]),
  ])].sort();
  const loaded = await Promise.all(dates.map(loadDay));
  const days = new Map<string, ServiceDayTimetable>();
  const missingTimetables: TrackResponse["missingTimetables"] = [];
  const unsaved: string[] = [];
  loaded.forEach((day, i) => {
    if (day.tt) days.set(dates[i]!, day.tt);
    missingTimetables.push(...day.missing);
    if (day.unsaved) unsaved.push(dates[i]!);
  });
  const nowMs = Date.now();
  const inHorizon = rides.some((ride) => [ride.board, ride.alight].some((event) => Math.abs((event.time.predictedMs ?? event.time.scheduledMs) - nowMs) < LIVE_HORIZON_MS));
  let live: FeedStatus[] = [];
  let overrides: TripOverride[] = [];
  let liveAttempted = false;
  if (opts.live && rtBase && navigator.onLine) {
    const feeds = feedsFor([saved]);
    if (inHorizon) {
      const before = relayFetches;
      live = await refreshLive(feeds, [...days.values()], [...days.keys()].join(","), nowMs);
      liveAttempted = relayFetches > before;
      overrides = currentOverrides(nowMs);
    } else {
      const alerts = feeds.filter((feed) => ALERT_FEEDS[feed]);
      if (alerts.length) await refreshLive(alerts, [...days.values()], [...days.keys()].join(","), nowMs);
    }
  }
  const result = trackItinerary(saved, { network, days, overrides });
  if (opts.live) result.itinerary = withAlerts(result.itinerary, nowMs);
  // The public Itinerary carries no generation. Validate every scheduled copy instead of
  // guessing whether generations differ; diagnostics never discard the rider's journey.
  const scheduled = structuredClone(result.itinerary);
  for (const leg of scheduled.legs) if (leg.kind === "transit") {
    for (const event of [leg.board, ...leg.intermediate, leg.alight]) event.time = { scheduledMs: event.time.scheduledMs, source: "scheduled" };
  }
  scheduled.legs.forEach((leg, i) => {
    if (leg.kind !== "transfer") return;
    const prev = scheduled.legs[i - 1], next = scheduled.legs[i + 1];
    if (prev?.kind === "transit" && next?.kind === "transit") leg.availableSec = (next.board.time.scheduledMs - prev.alight.time.scheduledMs) / 1000;
  });
  const first = scheduled.legs[0], last = scheduled.legs.at(-1);
  if (first?.kind === "transit") scheduled.departureMs = first.board.time.scheduledMs;
  if (last?.kind === "transit") scheduled.arrivalMs = last.alight.time.scheduledMs;
  scheduled.minSpareSec = Math.min(...scheduled.legs.flatMap((leg) => leg.kind === "transfer" ? [leg.availableSec - leg.requiredSec] : []));
  const failures = validateItinerary(scheduled, {
    network, days: [...days.values()], rules,
    query: { originStops: [rides[0]!.board.stopId], destinationStops: [rides.at(-1)!.alight.stopId], departAfterMs: scheduled.departureMs, bufferSec: 0, walkExtraSec: 0, maxTransfers: saved.transfers, windowSec: Math.max(0, (scheduled.arrivalMs - scheduled.departureMs) / 1000) },
  });
  if (failures.length) console.error("[RailRouter] saved journey differs from timetable:", failures);
  return { result, live, missingTimetables, unsaved, generation: manifest.generation, liveAttempted };
}

/** PATH's countdowns reach about an hour ahead; beyond that a board would only ever be empty. */
const PATH_BOARD_HORIZON_MS = 60 * 60_000;

/**
 * Live departures at the search's PATH station (origin first, else destination), for a date PATH has
 * no timetable for (e.g. a holiday it hasn't posted a timetable for, ADR-014). PATH's feed has no
 * arrival times at a line's last stop, so these stay a board and never become itineraries (rule 4).
 */
async function pathBoardFor(query: PlanQuery, nowMs: number): Promise<PathBoard | undefined> {
  if (!network || !rtBase) return undefined;
  if (!stopById) stopById = new Map(network.stops.map((s) => [s.id, s]));
  const pathStop = (ids: readonly string[]) => ids.map((id) => stopById!.get(id)).find((s) => s?.agency === "path" && pathStationCode(s.name));
  const stop = pathStop(query.originStops) ?? pathStop(query.destinationStops);
  if (!stop) return undefined;
  let cached = recentParts.get("path");
  if (!cached || nowMs - cached.at >= REUSE_MS) {
    if (nowMs < relayRetryAt) return { station: stop.name, departures: [], unavailable: true };
    try {
      relayFetches++;
      const res = await fetch(`${rtBase}/rt?feeds=path`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(`relay HTTP ${res.status}`);
      const part = parseFrame(new Uint8Array(await res.arrayBuffer())).find((p) => p.name === "path");
      if (!part || part.status !== 200) throw new Error("PATH feed unavailable");
      recentParts.set("path", (cached = { part, at: nowMs }));
    } catch {
      return { station: stop.name, departures: [], unavailable: true };
    }
  }
  let countdowns;
  try {
    countdowns = parseRidePath(JSON.parse(new TextDecoder().decode(cached.part.body)));
  } catch {
    return { station: stop.name, departures: [], unavailable: true };
  }
  const deps = pathDeparturesAt(countdowns, pathStationCode(stop.name)!, nowMs);
  const observed = deps.length ? Math.max(...deps.map((d) => d.observedAtMs)) : undefined;
  return { station: stop.name, departures: deps.map((d) => ({ to: PATH_STATIONS[d.target]!, color: d.lineColor, atMs: d.predictedMs })), ...(observed ? { observedAtMs: observed } : {}) };
}

async function planOnce(query: PlanQuery, opts: PlanOptions): Promise<PlanResponse> {
  if (!manifest || !network || !rules) throw new Error("Planner not initialised");
  const t0 = performance.now();
  const pivot = query.departAfterMs ?? query.arriveByMs!;
  const anchor = localDateOf(pivot);
  const dates = [addDays(anchor, -2), addDays(anchor, -1), anchor, addDays(anchor, 1)];
  const loaded = await Promise.all(dates.map(loadDay));
  const days = new Map<string, ServiceDayTimetable>();
  const missing: { agency: AgencyId; date: string }[] = [];
  const unsaved: string[] = [];
  loaded.forEach((l, i) => {
    if (l.tt) days.set(dates[i]!, l.tt);
    missing.push(...l.missing);
    if (l.unsaved) unsaved.push(dates[i]!);
  });
  const t1 = performance.now();
  const net = network;
  const r = rules;
  const validate = (it: Itinerary, used: ServiceDayTimetable[]) => validateItinerary(it, { network: net, days: used, rules: r, query });
  let planMs = 0, liveMs = 0;
  const timed = <T,>(f: () => T): T => { const s0 = performance.now(); try { return f(); } finally { planMs += performance.now() - s0; } };
  const waited = async <T,>(f: () => Promise<T>): Promise<T> => { const s0 = performance.now(); try { return await f(); } finally { liveMs += performance.now() - s0; } };
  let result = timed(() => plan({ network: net, days, missing, validate }, query));
  let live: FeedStatus[] = [];
  const nowMs = Date.now();
  const key = [...days.keys()].join(",");
  // Offline: scheduled times only, and no relay attempt (it would only grow the backoff).
  if (opts.live && rtBase && navigator.onLine && Math.abs(pivot - nowMs) < LIVE_HORIZON_MS) {
    const asked = feedsFor(result.itineraries);
    live = await waited(() => refreshLive(asked, [...days.values()], key, nowMs));
    let overrides = currentOverrides(nowMs);
    if (overrides.length) result = timed(() => plan({ network: net, days, missing, validate, overrides }, query));
    // Rerouting (a cancellation, a missed connection) can bring in lines whose live feed was not
    // fetched; fetch those once and plan again, so the new result is not silently schedule-only (C7 M15).
    const extra = feedsFor(result.itineraries).filter((f) => !asked.includes(f) && !ALERT_FEEDS[f]);
    if (extra.length) {
      live = [...live, ...(await waited(() => refreshLive(extra, [...days.values()], key, nowMs)))];
      overrides = currentOverrides(nowMs);
      if (overrides.length) result = timed(() => plan({ network: net, days, missing, validate, overrides }, query));
    }
  } else if (opts.live && rtBase && navigator.onLine) {
    // Beyond the live horizon there are no predictions, but agency alerts whose active period covers
    // the trip still apply. Fetch them for every such search, not only after a recent "now" one (F31).
    const alerts = feedsFor(result.itineraries).filter((f) => ALERT_FEEDS[f]);
    if (alerts.length) await waited(() => refreshLive(alerts, [...days.values()], key, nowMs));
  }
  if (opts.live) result = { ...result, itineraries: result.itineraries.map((it) => withAlerts(it, nowMs)) };
  // "Find another way" from a ride: the search ran from its boarding stop at its departure, so every
  // answer is routed and validated whole (rule 2); keep those that start with the rider's own train.
  if (opts.continuing) {
    const { ride, alightedAt } = opts.continuing;
    const kept = result.itineraries.filter((it) => continuesRide(it, ride, { nowMs, ...(alightedAt ? { alightedAt } : {}) }));
    if (kept.length !== result.itineraries.length) result = { ...result, itineraries: kept, ...(kept.length ? {} : { status: { kind: "no-service" as const } }) };
  }
  if (result.rejected.length) console.error("[RailRouter] validator rejected itineraries (engine bug):", result.rejected);
  let pathBoard: PathBoard | undefined;
  if (opts.live && rtBase && navigator.onLine && Math.abs(pivot - nowMs) < PATH_BOARD_HORIZON_MS && missing.some((m) => m.agency === "path" && m.date === anchor)) {
    pathBoard = await waited(() => pathBoardFor(query, nowMs));
  }
  // "Regular schedule only": the searched date's, plus that of any shown ride's own service day
  // (an overnight train from the day before, or one on the next day).
  const regular = new Set(loaded[dates.indexOf(anchor)]!.regularOnly);
  for (const leg of result.itineraries.flatMap((it) => it.legs)) {
    if (leg.kind === "transit" && loaded[dates.indexOf(leg.serviceDate)]?.regularOnly.includes(leg.agency)) regular.add(leg.agency);
  }
  return { result, live, regularScheduleOnly: [...regular], unsaved, timings: { loadMs: t1 - t0, planMs, liveMs }, generation: manifest.generation, builtAt: manifest.builtAt, fares: faresFor(result.itineraries), ...(pathBoard ? { pathBoard } : {}) };
}

export type PlannerApi = typeof api;
Comlink.expose(api);

function faresFor(itineraries: Itinerary[]): Record<string, FareEstimate> {
  const tables = fares;
  if (!tables || !network) return {};
  if (!inSystem) {
    const net = network;
    inSystem = new Set(net.transfers.filter((t) => t.kind !== "street" && net.stops[t.from]!.agency === "subway" && net.stops[t.to]!.agency === "subway").map((t) => `${net.stops[t.from]!.id}>${net.stops[t.to]!.id}`));
  }
  const gates = inSystem;
  const options = { inSystem: (a: string, b: string) => gates.has(`${a}>${b}`) };
  return Object.fromEntries(itineraries.map((it) => [it.key, estimateFare(it, tables, options)]));
}

/** Attach matching agency alerts to each ride (display only; the itinerary is already validated). */
function withAlerts(it: Itinerary, nowMs: number): Itinerary {
  let changed = false;
  const legs = it.legs.map((leg) => {
    if (leg.kind !== "transit") return leg;
    const ns = leg.agency === "subway" || leg.agency === "lirr" || leg.agency === "njt-rail" ? leg.agency : undefined;
    const stored = ns && alertStore.get(ns);
    if (!stored || nowMs - stored.at > ALERTS_TTL_MS) return leg;
    const alerts = alertsForLeg(leg, stored.alerts);
    if (!alerts.length) return leg;
    changed = true;
    return { ...leg, alerts };
  });
  return changed ? { ...it, legs } : it;
}
