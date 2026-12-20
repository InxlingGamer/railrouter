"use client";
import type { Itinerary, PlanQuery } from "@railrouter/core";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PinnedCommutes, pinKey } from "./PinnedCommutes";
import { SearchCard, type TimeMode } from "./SearchCard";
import { AlertIcon, Logo, MoonIcon, OfflineIcon, SunIcon } from "./icons";
import { dayLabel, depClock, localInputs } from "@/lib/format";
import { zoneIfChanging } from "@/lib/day";
import type { PinPreview } from "@/lib/planner";
import { dataManifest, isDataUpdated } from "@/lib/data";
import { registerServiceWorker, savedRangeLabel, useOfflineDates, useOnline } from "@/lib/offline";
import { outsideTimetableRange, searchTimeMs, type TimeOccurrence } from "@/lib/search-input";
import { decodeSearch, encodeSearch } from "@/lib/share-search";
import { StationIndex, type Station } from "@/lib/stations";
import { DEFAULT_SETTINGS, MAX_PINS, samePin, storage, type PinnedTrip, type RecentTrip, type Settings } from "@/lib/storage";
import type { FeedStatus, PlanResponse } from "../worker/planner.worker";
import type { SavedJourneyV1 } from "@/lib/journey-types";
import type { JourneyTrack } from "./Journey";

interface Search {
  from: Station;
  to: Station;
  mode: TimeMode;
  atMs: number;
  inputs?: { date: string; time: string; occurrence: TimeOccurrence };
}

function toQuery(search: Search, settings: Settings): PlanQuery {
  return {
    originStops: search.from.stops,
    destinationStops: search.to.stops,
    ...(search.mode === "arrive" ? { arriveByMs: search.atMs } : { departAfterMs: search.atMs }),
    bufferSec: 0,
    walkExtraSec: settings.walkExtraMin * 60,
    maxTransfers: settings.maxTransfers,
    maxWalkSec: settings.maxWalkMin * 60,
    windowSec: 2 * 3600,
  };
}

/** The map (and MapLibre behind it) is fetched only when a map is first opened. */
const MapPanel = lazy(() => import("./MapPanel").then((m) => ({ default: m.MapPanel })));
/** Results (cards, timeline, live status): loaded with the first search, warmed after first paint. */
const loadResults = () => import("./Results");
const loadPlanner = () => import("@/lib/planner");
/** Active journey (ADR-009): storage logic and UI load only when a journey exists or starts. */
const loadJourney = () => import("@/lib/journey");
const loadJourneyUi = () => import("./Journey");
const JourneyBar = lazy(() => loadJourneyUi().then((m) => ({ default: m.JourneyBar })));
const JourneyView = lazy(() => loadJourneyUi().then((m) => ({ default: m.JourneyView })));
const JourneyTracker = lazy(() => loadJourneyUi().then((m) => ({ default: m.JourneyTracker })));
const JOURNEY_HASH = "#journey";

/** Pin previews are re-planned this often while the home screen is visible. */
const PREVIEW_REFRESH_MS = 60_000;

export function App() {
  const [index, setIndex] = useState<StationIndex>();
  const [loadError, setLoadError] = useState<string>();
  const [from, setFrom] = useState<Station>();
  const [to, setTo] = useState<Station>();
  const [mode, setMode] = useState<TimeMode>("now");
  const initial = localInputs(Date.now());
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [occurrence, setOccurrence] = useState<TimeOccurrence>("first");
  const [dates, setDates] = useState<string[]>();
  /** When each agency's timetable was fetched from the agency (C7 M16: provenance of scheduled times). */
  const [feedTimes, setFeedTimes] = useState<{ id: string; fetchedAt: string }[]>([]);
  const [sharedSearchPending, setSharedSearchPending] = useState(false);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recents, setRecents] = useState<RecentTrip[]>([]);
  const [pins, setPins] = useState<PinnedTrip[]>([]);
  const [previews, setPreviews] = useState<Map<string, PinPreview>>(new Map());
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<PlanResponse & { search: Search; settings: Settings; refreshKey: number | undefined; Results: typeof import("./Results")["Results"] }>();
  const [nowMs, setNowMs] = useState(Date.now());
  const [theme, setTheme] = useState<"light" | "dark">("light");
  /** Itinerary shown on the map, only while it remains in the current results. */
  const [mapView, setMapView] = useState<{ it: Itinerary; trip: string; focusLeg?: number | undefined }>();
  const online = useOnline();
  const offlineDates = useOfflineDates();
  // The one journey being followed: separate from search state, saved on the device (ADR-009).
  const [journey, setJourneyState] = useState<SavedJourneyV1>();
  const journeyRef = useRef<SavedJourneyV1 | undefined>(undefined);
  const [journeyTrack, setJourneyTrack] = useState<JourneyTrack>();
  const [journeyOpen, setJourneyOpen] = useState(false);
  const [journeyNotice, setJourneyNotice] = useState<string>();
  const [journeyStorage, setJourneyStorage] = useState(true);
  const journeyPushed = useRef(false);
  const returning = useRef(false);

  // Boot: device settings once; station index (small JSON) and routing worker in parallel, retried
  // (button or reconnect) until both have loaded (C20 R4).
  const [bootAttempt, setBootAttempt] = useState(0);
  useEffect(() => {
    setSettingsState(storage.settings());
    setFavorites(storage.favorites());
    setRecents(storage.recents());
    setPins(storage.pins());
    setTheme((document.documentElement.dataset.theme as "light" | "dark") ?? "light");
    registerServiceWorker();
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!dates) loadPlanner().then(({ planner }) => planner().ready).then((info) => {
      if (cancelled) return;
      setDates(info.dates);
      setFeedTimes(info.feeds);
      setLoadError((e) => (e === BOOT_ERROR ? undefined : e));
    }).catch((e: unknown) => {
      console.warn("[RailRouter] timetables failed to load", e);
      if (!cancelled) setLoadError(BOOT_ERROR);
    });
    if (!index) (async () => {
      try {
        const manifest = await dataManifest();
        const { stations } = (await (await fetch(`/data/${manifest.stations}`)).json()) as { stations: Station[] };
        const idx = new StationIndex(stations);
        if (cancelled) return;
        setIndex(idx);
        const shared = decodeSearch(new URLSearchParams(location.search), (id) => idx.byId.has(id), localInputs(Date.now()));
        const settingsNow = storage.settings();
        setFrom(idx.byId.get(shared.fromId ?? "") ?? idx.byId.get(settingsNow.defaultOriginId));
        const toParam = idx.byId.get(shared.toId ?? "");
        if (toParam) setTo(toParam);
        if (shared.fromId || shared.toId) {
          setMode(shared.mode);
          setDate(shared.date);
          setTime(shared.time);
          setOccurrence(shared.occurrence);
          setSettingsState({ ...shared.settings, defaultOriginId: settingsNow.defaultOriginId });
        }
        setSharedSearchPending(!!shared.fromId && !!shared.toId && shared.fromId !== shared.toId);
        setLoadError((e) => (e === BOOT_ERROR ? undefined : e));
      } catch (e) {
        console.warn("[RailRouter] stations failed to load", e);
        if (!cancelled) setLoadError(BOOT_ERROR);
      }
    })();
    return () => { cancelled = true; };
    // Re-run only on an explicit retry; `dates`/`index` just skip the parts that already loaded.
  }, [bootAttempt]);

  // Back online after a failed start: try again without making the rider reload.
  useEffect(() => {
    if (online && loadError === BOOT_ERROR) setBootAttempt((n) => n + 1);
  }, [online, loadError]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // Warm result details after first paint; a search also loads them alongside the worker call.
  useEffect(() => {
    const warm = () => { void loadResults().catch(() => {}); };
    if ("requestIdleCallback" in window) {
      const idle = requestIdleCallback(warm);
      return () => cancelIdleCallback(idle);
    }
    const timer = setTimeout(warm, 500);
    return () => clearTimeout(timer);
  }, []);

  const setSettings = (s: Settings) => {
    setSettingsState(s);
    storage.saveSettings(s);
  };
  const toggleFavorite = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [id, ...favorites];
    setFavorites(next);
    storage.saveFavorites(next);
  };
  const togglePin = (pin: PinnedTrip) => {
    const next = pins.some((p) => samePin(p, pin)) ? pins.filter((p) => !samePin(p, pin)) : [...pins, pin].slice(-MAX_PINS);
    setPins(next);
    storage.savePins(next);
  };

  /** Keep the journey in state and on the device (or clear both). Searches never call this. */
  const saveJourney = useCallback((next: SavedJourneyV1 | undefined) => {
    journeyRef.current = next;
    setJourneyState(next);
    void loadJourney().then((m) => (next ? setJourneyStorage(m.saveJourney(next)) : m.clearJourney()));
  }, []);

  // The view is an in-page "screen" behind #journey, so the browser/Android back button closes it.
  const openJourney = useCallback((replace = false) => {
    returning.current = false;
    setJourneyOpen(true);
    if (location.hash !== JOURNEY_HASH) {
      history[replace ? "replaceState" : "pushState"](null, "", JOURNEY_HASH);
      journeyPushed.current = !replace;
    }
    window.scrollTo(0, 0);
  }, []);
  const closeJourney = useCallback(() => {
    returning.current = true;
    setJourneyOpen(false);
    if (location.hash === JOURNEY_HASH) {
      if (journeyPushed.current) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
    journeyPushed.current = false;
  }, []);
  // However the view closed (its Back button, the browser's, End journey): close its map and
  // return focus to the bar.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !journeyOpen) {
      setMapView((m) => (m?.trip === "journey" ? undefined : m));
      // Only when focus was lost with the view (on <body>): never pull it from a field the rider is using.
      // The bar is lazy and may mount a few frames later on a busy device: retry until it exists (≤ ~1 s).
      let frame = 0;
      let tries = 0;
      const toBar = () => {
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const bar = document.getElementById("journey-bar");
        if (bar) bar.focus();
        else if (++tries < 60) frame = requestAnimationFrame(toBar);
      };
      toBar();
      wasOpen.current = journeyOpen;
      return () => cancelAnimationFrame(frame);
    }
    wasOpen.current = journeyOpen;
  }, [journeyOpen]);

  useEffect(() => {
    const onPop = () => {
      const open = location.hash === JOURNEY_HASH && !!journeyRef.current;
      if (wasOpen.current && !open) returning.current = true;
      if (!open) journeyPushed.current = false;
      setJourneyOpen(open);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Boot: restore a saved journey (validated, expired ones cleared with a notice). While it is under
  // way the app opens straight on it, unless the visit is a shared search link (ADR-009 #5).
  useEffect(() => {
    let unsubscribe = () => {};
    void loadJourney().then((m) => {
      const now = Date.now();
      const loaded = m.loadJourney(now);
      setJourneyStorage(loaded.storageAvailable);
      if (loaded.notice) setJourneyNotice(loaded.notice);
      if (loaded.journey) {
        journeyRef.current = loaded.journey;
        setJourneyState(loaded.journey);
        const shared = new URLSearchParams(location.search).has("from");
        if (location.hash === JOURNEY_HASH || (!shared && m.shouldAutoOpen(loaded.journey, now))) openJourney(true);
      } else if (location.hash === JOURNEY_HASH) history.replaceState(null, "", location.pathname + location.search);
      // Another tab started, changed or ended the journey: last write wins.
      unsubscribe = m.subscribeJourney((raw) => {
        const parsed = m.parseJourney(raw, Date.now());
        // The other tab saving its live copy of the same journey keeps this tab's tracking result.
        if (parsed.journey?.id !== journeyRef.current?.id) setJourneyTrack(undefined);
        journeyRef.current = parsed.journey;
        setJourneyState(parsed.journey);
        if (!parsed.journey) setJourneyOpen(false);
      });
    });
    return () => unsubscribe();
  }, [openJourney]);

  // Auto-end 3 h after the final arrival (ADR-009 #11).
  useEffect(() => {
    if (!journey) return;
    void loadJourney().then((m) => {
      if (journeyRef.current !== journey || !m.isExpired(journey, nowMs)) return;
      saveJourney(undefined);
      setJourneyTrack(undefined);
      setJourneyNotice(`Your journey to ${journey.to.name} has ended.`);
      if (journeyOpen) closeJourney();
    });
  }, [journey, nowMs, journeyOpen, saveJourney, closeJourney]);

  const onJourneyTrack = useCallback((t: JourneyTrack) => {
    const current = journeyRef.current;
    if (!current || t.res.result.itinerary.key !== current.itinerary.key) return;
    setJourneyTrack(t);
    setMapView((m) => (m?.trip === "journey" ? { ...m, it: t.res.result.itinerary } : m));
    // Keep the last live copy (with its age) for offline display; a failed relay call keeps the older one.
    if (t.res.live.some((f) => f.ok)) void loadJourney().then((m) => {
      if (journeyRef.current?.id === current.id) saveJourney(m.withLiveSnapshot(journeyRef.current, { atMs: t.atMs, result: t.res.result, live: t.res.live }));
    });
  }, [saveJourney]);

  const startJourney = async (it: Itinerary, from: { id: string; name: string }, to: { id: string; name: string }, settings: Pick<Settings, "walkExtraMin" | "maxTransfers" | "maxWalkMin">, res: Pick<PlanResponse, "generation" | "fares">, onBoard = false) => {
    const m = await loadJourney();
    const fare = res.fares?.[it.key];
    const created = m.createJourney({
      generation: res.generation, from, to, itinerary: it, ...(fare ? { fare } : {}),
      settings: { walkExtraMin: settings.walkExtraMin, maxTransfers: settings.maxTransfers, maxWalkMin: settings.maxWalkMin },
    }, Date.now());
    // Switching from the train the rider is on keeps them on it (they can Undo).
    const next = onBoard ? m.markBoarded(created, 0, Date.now()) : created;
    setJourneyTrack(undefined);
    setJourneyNotice(undefined);
    saveJourney(next);
    openJourney();
  };
  const endJourney = () => {
    saveJourney(undefined);
    setJourneyTrack(undefined);
    closeJourney();
  };

  // Each search gets a number; only the latest one may update the screen (C7 M9: a slow earlier
  // search, a pin tap or a background refresh must never overwrite a newer intent).
  const runSeq = useRef(0);
  const run = useCallback(
    async (search: Search, previousFeeds?: FeedStatus[]) => {
      const seq = ++runSeq.current;
      returning.current = false;
      setBusy(true);
      try {
        // Keep the existing results/Searching state until both data and its exact markup are ready.
        const [res, cards] = await Promise.all([
          loadPlanner().then(async ({ planner }) => {
            const { api, ready } = planner();
            await ready;
            // Live data is fetched only for searches near "now" (the worker enforces a 3 h horizon).
            return api.plan(toQuery(search, settings), { live: true });
          }),
          loadResults(),
        ]);
        if (seq !== runSeq.current) return;
        setLoadError(undefined);
        const refreshKey = previousFeeds && res.live.some((f) => f.ok && f.observedAtMs && f.observedAtMs !== previousFeeds.find((p) => p.feed === f.feed)?.observedAtMs) ? seq : undefined;
        setResponse({ ...res, search, settings, refreshKey, Results: cards.Results });
        storage.pushRecent({ fromId: search.from.id, toId: search.to.id, at: Date.now() });
        setRecents(storage.recents());
        const url = new URL(location.href);
        const inputs = search.inputs ?? {
          ...localInputs(search.atMs),
          occurrence: "first" as const,
        };
        url.search = encodeSearch({
          fromId: search.from.id, toId: search.to.id, mode: search.mode, ...inputs, settings,
        }).toString();
        history.replaceState(null, "", url);
      } catch (e) {
        if (seq === runSeq.current) setLoadError(isDataUpdated(e) ? DATA_UPDATED_MESSAGE : `Search failed: ${e instanceof Error ? e.message : String(e)} — try again.`);
      } finally {
        if (seq === runSeq.current) setBusy(false);
      }
    },
    [settings],
  );

  // Restore the full shared search before running it, once both stations and coverage are ready.
  useEffect(() => {
    if (!sharedSearchPending || !dates || !from || !to) return;
    setSharedSearchPending(false);
    const atMs = mode === "now" ? Date.now() : searchTimeMs(date, time, occurrence);
    if (atMs === undefined || !dates.length || outsideTimetableRange(localInputs(atMs).date, dates)) return;
    void run({ from, to, mode, atMs, inputs: { date, time, occurrence } });
  }, [sharedSearchPending, dates, from, to, mode, date, time, occurrence, run]);

  // While a result that uses live feeds is on screen, refresh every 30 s: "leave now" moves to the
  // current time; a timed search keeps its time, so its predictions are renewed or expire and the
  // journeys are re-validated against schedule rather than left showing an old "live" state (C20 R6).
  useEffect(() => {
    // Hidden behind the journey view: no refresh (the journey has its own).
    if (!response || response.live.length === 0 || journeyOpen) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !busy) void run({ ...response.search, atMs: response.search.mode === "now" ? Date.now() : response.search.atMs });
    }, 30_000);
    return () => clearInterval(t);
  }, [response, busy, run, journeyOpen]);

  // Back online: let the relay be tried at once and bring a "leave now" result back to live times.
  const wasOnline = useRef(true);
  useEffect(() => {
    if (online && !wasOnline.current) {
      void loadPlanner().then(({ planner }) => planner().api.connectionRestored());
      if (response?.search.mode === "now" && !busy) void run({ ...response.search, atMs: Date.now() });
    }
    wasOnline.current = online;
  }, [online, response, busy, run]);

  // Home screen: plan each pinned commute "leave now" in the background (one at a time) and refresh
  // every minute while visible, so the next departure is on screen before the user taps.
  const onHome = !response;
  useEffect(() => {
    if (!onHome || journeyOpen || !index || pins.length === 0) return;
    let cancelled = false;
    let inFlight = false;
    const refreshPreviews = async () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      inFlight = true;
      try {
        await planPreviews();
      } finally {
        inFlight = false;
      }
    };
    const planPreviews = async () => {
      let api: ReturnType<typeof import("@/lib/planner")["planner"]>["api"];
      let previewOf: typeof import("@/lib/planner")["pinPreview"];
      try {
        const { planner, pinPreview } = await loadPlanner();
        previewOf = pinPreview;
        const client = planner();
        api = client.api;
        const { ready } = client;
        await ready;
      } catch {
        if (!cancelled) setPreviews((prev) => {
          const next = new Map(prev);
          for (const pin of pins) next.set(pinKey(pin), { state: "error" });
          return next;
        });
        return;
      }
      for (const pin of pins) {
        const f = index.byId.get(pin.fromId);
        const t = index.byId.get(pin.toId);
        if (cancelled) return;
        if (!f || !t) continue;
        let preview: PinPreview;
        try {
          const res = await api.plan(toQuery({ from: f, to: t, mode: "now", atMs: Date.now() }, settings), { live: true });
          preview = previewOf(res.result);
        } catch {
          preview = { state: "error" };
        }
        if (cancelled) return;
        setPreviews((prev) => new Map(prev).set(pinKey(pin), preview));
      }
    };
    void refreshPreviews();
    const timer = setInterval(() => void refreshPreviews(), PREVIEW_REFRESH_MS);
    // The page may start hidden (restored tab, installed app resumed): refresh as soon as it shows.
    const onVisible = () => document.visibilityState === "visible" && void refreshPreviews();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [onHome, journeyOpen, index, pins, settings]);

  const openPin = (pin: PinnedTrip) => {
    const f = index?.byId.get(pin.fromId);
    const t = index?.byId.get(pin.toId);
    if (!f || !t) return;
    setFrom(f);
    setTo(t);
    setMode("now");
    void run({ from: f, to: t, mode: "now", atMs: Date.now() });
  };

  // Keep the map in step with refreshed results: same itinerary → fresh copy (live times); a new
  // origin/destination or a removed itinerary closes it.
  useEffect(() => {
    if (!response) return;
    const trip = `${response.search.from.id}>${response.search.to.id}`;
    setMapView((m) => {
      if (!m || m.trip === "journey") return m;
      if (m.trip !== trip) return undefined;
      const fresh = response.result.itineraries.find((x) => x.key === m.it.key);
      return fresh ? { ...m, it: fresh } : undefined;
    });
  }, [response]);
  const closeMap = useCallback(() => setMapView(undefined), []);

  const onSearch = () => {
    if (!from || !to || from.id === to.id) return;
    const atMs = mode === "now" ? Date.now() : searchTimeMs(date, time, occurrence);
    if (atMs === undefined || !dates?.length || outsideTimetableRange(localInputs(atMs).date, dates)) return;
    void run({ from, to, mode, atMs, inputs: { date, time, occurrence } });
  };

  const refresh = () => {
    if (!response) return;
    const s = response.search;
    void run({ ...s, atMs: s.mode === "now" ? Date.now() : s.atMs }, response.live);
  };

  const recentIds = useMemo(() => recents.flatMap((r) => [r.fromId, r.toId]), [recents]);
  const unpinnedRecents = recents.filter((r) => !pins.some((p) => samePin(p, r)));
  const shownPin = response ? { fromId: response.search.from.id, toId: response.search.to.id } : undefined;
  const isPinned = !!shownPin && pins.some((p) => samePin(p, shownPin));
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("rr-theme", next);
    } catch {}
  };

  const Results = response?.Results;

  return (
    <div className={`rr-app rr-gutter mx-auto flex min-h-dvh max-w-3xl flex-col ${mapView ? "pb-[60dvh] lg:mr-[calc(min(44vw,640px)+2rem)] lg:pb-16 lg:[--page-max:100vw]" : "pb-16"}`}>
      <header className="rr-appbar flex items-center justify-between">
        <a href="/" className="flex min-h-9 items-center gap-2.5 rounded-lg">
          <Logo />
          <span className="text-[17px] font-semibold tracking-tight">RailRouter</span>
        </a>
        <button type="button" onClick={toggleTheme} className="grid min-h-9 min-w-9 place-items-center rounded-[10px] p-2 text-ink-2 hover:bg-surface hover:text-ink" aria-label="Toggle dark mode">
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
      </header>

      {/* Flex column like the wrapper, so children keep their spacing (no margin collapsing). */}
      <main className="flex flex-1 flex-col">
        {!online && (
          <div role="status" className="mb-3 flex items-start gap-2 rounded-xl bg-warn-soft p-3 text-[13px] text-warn">
            <OfflineIcon width={16} height={16} className="mt-0.5 shrink-0" />
            <span>
              <span className="font-semibold">Offline · scheduled times only.</span>{" "}
              {offlineDates.length ? `Timetables saved on this device: ${savedRangeLabel(offlineDates)}.` : "No timetables are saved on this device yet."}
            </span>
          </div>
        )}

        {journeyNotice && (
          <div role="status" className="rr-sfrost mb-3 flex items-center gap-2 rounded-xl p-3 text-[13px] text-ink-2">
            <span className="flex-1">{journeyNotice}</span>
            <button type="button" onClick={() => setJourneyNotice(undefined)} className="rr-c33-action min-h-8 shrink-0 rounded-lg px-2 text-[12px] font-medium hover:text-ink">OK</button>
          </div>
        )}

        {journey && journeyOpen ? (
          <Suspense fallback={null}>
            <JourneyView
              journey={journey}
              track={journeyTrack}
              nowMs={nowMs}
              online={online}
              index={index}
              storageOk={journeyStorage}
              onBack={closeJourney}
              onUpdate={saveJourney}
              onEnd={endJourney}
              onShowMap={(it, focusLeg) => setMapView({ it, trip: "journey", focusLeg })}
              onSwitch={(it, res, onBoard) => {
                // The new way keeps the original origin as the journey's label (plan §3.4).
                void startJourney(it, journey.from, journey.to, journey.settings, res, onBoard);
              }}
            />
          </Suspense>
        ) : (<div className={`flex flex-col ${returning.current ? "rr-enter-back" : ""}`} onAnimationEnd={(e) => { if (e.target === e.currentTarget) returning.current = false; }}>
        {journey && (
          <Suspense fallback={null}>
            <JourneyBar journey={journey} track={journeyTrack} nowMs={nowMs} online={online} onOpen={() => openJourney()} />
          </Suspense>
        )}

        <section className="mt-2">
          <h1 className={`${response ? "sr-only sm:not-sr-only" : ""} mb-4 text-balance text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]`}>
            Every connection, <span className="text-accent">exact to the minute.</span>
          </h1>
          {onHome && pins.length === 0 && (
            <p className="-mt-2 mb-4 text-[14px] leading-snug text-ink-2">NJ Transit · PATH · LIRR · Subway · Light Rail</p>
          )}
          <SearchCard
            index={index}
            from={from}
            to={to}
            setFrom={setFrom}
            setTo={setTo}
            mode={mode}
            setMode={setMode}
            date={date}
            time={time}
            setDate={setDate}
            setTime={setTime}
            occurrence={occurrence}
            setOccurrence={setOccurrence}
            dates={dates}
            today={localInputs(nowMs).date}
            settings={settings}
            setSettings={setSettings}
            favorites={favorites}
            recentIds={recentIds}
            onToggleFavorite={toggleFavorite}
            onSearch={onSearch}
            busy={busy}
            summary={response ? {
              route: `${response.search.from.name} → ${response.search.to.name}`,
              when: `${response.search.mode === "now" ? "Leave now" : response.search.mode === "depart" ? "Depart at" : "Arrive by"} · ${dayLabel(response.search.atMs)}, ${depClock(response.search.atMs)}${zoneIfChanging(response.search.atMs) ? ` ${zoneIfChanging(response.search.atMs)}` : ""}`,
            } : undefined}
          />
          {onHome && index && <PinnedCommutes pins={pins} index={index} previews={previews} nowMs={nowMs} onOpen={openPin} onUnpin={togglePin} />}
          {onHome && unpinnedRecents.length > 0 && index && (
            <div className="mt-4 flex flex-wrap gap-2">
              {unpinnedRecents.slice(0, 4).map((r) => {
                const f = index.byId.get(r.fromId);
                const t = index.byId.get(r.toId);
                if (!f || !t) return null;
                return (
                  <button
                    key={`${r.fromId}-${r.toId}`}
                    type="button"
                    onClick={() => {
                      setFrom(f);
                      setTo(t);
                      setMode("now");
                      void run({ from: f, to: t, mode: "now", atMs: Date.now() });
                    }}
                    className="rr-sfrost rr-c33-action min-h-8 rounded-full px-3 py-1.5 text-[13px] text-ink-2 hover:text-ink"
                  >
                    {f.name} → {t.name}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {loadError && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-[13px] text-danger">
            <AlertIcon className="mt-0.5 shrink-0" /> <span className="flex-1">{loadError}</span>
            {loadError === DATA_UPDATED_MESSAGE && (
              <button type="button" onClick={() => location.reload()} className="shrink-0 rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-accent-ink">
                Reload
              </button>
            )}
            {loadError === BOOT_ERROR && (
              <button type="button" onClick={() => { setLoadError(undefined); setBootAttempt((n) => n + 1); }} className="shrink-0 rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-accent-ink">
                Try again
              </button>
            )}
          </div>
        )}

        {response && Results && (
          <Results
            response={response}
            nowMs={nowMs}
            dates={dates}
            offlineDates={offlineDates}
            feedTimes={feedTimes}
            busy={busy}
            isPinned={isPinned}
            togglePin={() => shownPin && togglePin(shownPin)}
            refresh={refresh}
            journeyFor={(it) => ({
            active: journey?.itinerary.key === it.key,
            replaceName: journey && journey.itinerary.key !== it.key ? journey.to.name : undefined,
            onStart: () => void startJourney(it, { id: response.search.from.id, name: response.search.from.name }, { id: response.search.to.id, name: response.search.to.name }, response.settings, response),
            onOpen: () => openJourney(),
          })}
            mapFor={(it) => ({
            onMap: mapView?.it.key === it.key,
            focusLeg: mapView?.it.key === it.key ? mapView.focusLeg : undefined,
            onShowMap: () => setMapView({ it, trip: `${response.search.from.id}>${response.search.to.id}` }),
            onFocusLeg: (leg) => setMapView((m) => (m ? { ...m, focusLeg: m.focusLeg === leg ? undefined : leg } : m)),
          })}
          />
        )}
        </div>)}
      </main>

      {journey && (
        <Suspense fallback={null}>
          <JourneyTracker journey={journey} online={online} onTrack={onJourneyTrack} />
        </Suspense>
      )}

      <footer className="mt-10 text-center text-[12px] text-ink-3">
        <a href="/about" className="inline-flex min-h-6 items-center rounded px-1 underline-offset-2 hover:text-ink-2 hover:underline">
          About &amp; privacy
        </a>
      </footer>

      {mapView && (mapView.trip === "journey" ? journey : response) && (
        <Suspense fallback={null}>
          <MapPanel
            it={mapView.it}
            title={`${mapView.trip === "journey" ? `${journey!.from.name} → ${journey!.to.name}` : `${response!.search.from.name} → ${response!.search.to.name}`} · ${depClock(mapView.it.departureMs)}`}
            theme={theme}
            focusLeg={mapView.focusLeg}
            onFocusLeg={(leg) => setMapView((m) => (m ? { ...m, focusLeg: leg } : m))}
            onClose={closeMap}
          />
        </Suspense>
      )}
    </div>
  );
}

const BOOT_ERROR = "Couldn't load the timetables. Check your connection, then try again.";
const DATA_UPDATED_MESSAGE = "RailRouter's timetables were just updated. Reload to search with the new ones.";
