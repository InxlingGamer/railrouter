"use client";
import type { AgencyId, Itinerary } from "@railrouter/core";
import { useRef } from "react";
import { ItineraryList } from "./ItineraryCard";
import { AlertIcon, PinIcon, RefreshIcon } from "./icons";
import { countdown, dayLabel, depClock, localInputs } from "@/lib/format";
import { zoneIfChanging } from "@/lib/day";
import { savedRangeLabel } from "@/lib/offline";
import { timetableRangeHint, timetableUnavailableMessage } from "@/lib/search-input";
import { AGENCY_LABEL, type Station } from "@/lib/stations";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/storage";
import type { FeedStatus, PathBoard, PlanResponse } from "../worker/planner.worker";

type ListProps = Parameters<typeof ItineraryList>[0];

export interface ResultsProps {
  response: PlanResponse & { search: { from: Station; to: Station; mode: string; atMs: number }; settings: Settings; refreshKey: number | undefined };
  nowMs: number;
  dates: string[] | undefined;
  offlineDates: string[];
  feedTimes: { id: string; fetchedAt: string }[];
  busy: boolean;
  isPinned: boolean;
  togglePin: () => void;
  refresh: () => void;
  journeyFor: NonNullable<ListProps["journeyFor"]>;
  mapFor: NonNullable<ListProps["mapFor"]>;
}

/**
 * The results of one search: header (pin, refresh), coverage and live status, the cards or the
 * no-connection message, and the data footer. Loaded with the cards when a search runs, so none of
 * it is in the first-load JavaScript.
 */
export function Results({ response, nowMs, dates, offlineDates, feedTimes, busy, isPinned, togglePin, refresh, journeyFor, mapFor }: ResultsProps) {
  const result = response.result;
  if (!result) return null;
  const hasResults = result.itineraries.length > 0;
  // The searched day itself couldn't be loaded offline (its neighbours are reported by CoverageNotice).
  const notSaved = response.unsaved.includes(localInputs(response.search.atMs).date.replaceAll("-", ""));
  return (
    <section className="mt-[22px]" aria-live="polite">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
            <span className="sr-only">{response.search.from.name} → {response.search.to.name}: </span>
            {result.itineraries.length} option{result.itineraries.length === 1 ? "" : "s"}
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-2">
            {response.search.mode === "arrive" ? "Arrive by" : "Leaving"} {depClock(response.search.atMs)}, {dayLabel(response.search.atMs)}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={togglePin}
            aria-pressed={isPinned}
            className={`rr-sfrost rr-c33-action flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium ${isPinned ? "bg-accent-soft text-accent" : "text-ink-2 hover:text-ink"}`}
            title={isPinned ? "Remove from pinned commutes" : "Pin to the home screen"}
          >
            <PinIcon width={14} height={14} filled={isPinned} /> {isPinned ? "Pinned" : "Pin"}
          </button>
          <button type="button" onClick={refresh} disabled={busy} className="rr-sfrost rr-c33-action flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium text-ink-2 enabled:hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3">
            <span key={response.refreshKey} className={response.refreshKey ? "rr-refresh-ack" : ""}><RefreshIcon width={14} height={14} className={busy ? "animate-spin" : ""} /></span> Refresh
          </button>
        </div>
      </div>

      <CoverageNotice missing={result.missingTimetables} regular={response.regularScheduleOnly} unsaved={notSaved ? [] : response.unsaved} dates={dates ?? []} />
      <LiveStatus feeds={response.live} nowMs={nowMs} agencies={agenciesIn(result.itineraries)} />
      {response.pathBoard && <PathLiveBoard board={response.pathBoard} nowMs={nowMs} />}

      {hasResults ? (
        <>
          <ItineraryList
            itineraries={result.itineraries}
            nowMs={nowMs}
            fares={response.fares}
            journeyFor={journeyFor}
            mapFor={mapFor}
          />
        </>
      ) : (
        <div className="rr-rim"><div className="rr-rim-inner p-6 text-center">
          <div className="font-semibold">{notSaved ? "This day isn't saved for offline use" : result.status.kind === "timetable-unavailable" ? "Timetable not available for this date" : "No rail connection found"}</div>
          <p className="mt-1 text-[13px] text-ink-2">
            {notSaved
              ? `Connect to the internet to load it. Saved on this device: ${savedRangeLabel(offlineDates) || "nothing yet"}.`
              : result.status.kind === "timetable-unavailable"
              ? timetableUnavailableMessage(localInputs(response.search.atMs).date, dates ?? [], result.missingTimetables, response.regularScheduleOnly)
              : noServiceMessage(response.search, response.settings)}
          </p>
        </div></div>
      )}

      <p className="mt-6 text-center text-[11px] text-ink-3">
        Timetable data from NJ TRANSIT, PATH (Port Authority of NY & NJ), MTA LIRR and NYC Subway; not affiliated with any agency. Timetables fetched {feedFetchSummary(feedTimes)} · searched in {Math.round(response.timings.loadMs + response.timings.planMs)} ms{response.timings.liveMs >= 1 ? ` + live data ${Math.round(response.timings.liveMs)} ms` : ""}
      </p>
    </section>
  );
}

function agenciesIn(its: Itinerary[]): Set<AgencyId> {
  return new Set(its.flatMap((it) => it.legs.flatMap((l) => (l.kind === "transit" ? [l.agency] : []))));
}

/** Matches the worker's STALE_MS (planner.worker.ts): older observations are shown as "N min old". */
const LIVE_FRESH_MS = 90_000;
/**
 * Predictions expire at 5 min (RealtimeState.getUpdates), so older upstream data no longer changes
 * any time shown: say the schedule is in use rather than "729 min old" (MTA's LIRR feed, 2026-11-04).
 */
const LIVE_USED_MS = 300_000;

const FEED_LABEL: Record<string, string> = { lirr: "LIRR", path: "PATH", "njt-rail": "NJ Transit", "subway-1234567": "1–7", "subway-ace": "A C E", "subway-bdfm": "B D F M", "subway-g": "G", "subway-jz": "J Z", "subway-nqrw": "N Q R W", "subway-l": "L", "subway-si": "SIR" };

/** Per-feed freshness chips; station boards are summarised into one chip per agency. */
function LiveStatus({ feeds, nowMs }: { feeds: FeedStatus[]; nowMs: number; agencies: Set<AgencyId> }) {
  const boards = feeds.filter((f) => f.feed.startsWith("njt-board-") || f.feed.startsWith("hblr-board-"));
  const main = feeds.filter((f) => !boards.includes(f));
  const hblr = boards.filter((f) => f.feed.startsWith("hblr-board-"));
  const tracks = boards.filter((f) => f.feed.startsWith("njt-board-"));
  if (feeds.length === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-1.5 text-[11px] font-medium">
      {hblr.length > 0 && <BoardChip label="HBLR live estimate" feeds={hblr} nowMs={nowMs} />}
      {tracks.length > 0 && <BoardChip label="NJ Transit tracks" feeds={tracks} nowMs={nowMs} />}
      {main.map((f) => {
        const age = f.observedAtMs ? Math.max(0, Math.round((nowMs - f.observedAtMs) / 1000)) : undefined;
        // Age from the current clock too, so a result left open can't keep a fresh-looking chip (C20 R6).
        const old = age !== undefined && age * 1000 > LIVE_FRESH_MS;
        const ok = f.ok && !f.stale && !old;
        // Reachable but old upstream data: still used (up to 5 min), so say how old rather than "unavailable".
        const aged = f.ok && (f.stale || old) && age !== undefined && age * 1000 <= LIVE_USED_MS;
        const expired = f.ok && age !== undefined && age * 1000 > LIVE_USED_MS;
        return (
          <span key={f.feed} title={f.note ?? (expired ? `Last update ${Math.round(age! / 60)} min ago` : undefined)} className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 ${ok ? "rr-sfrost text-ink-2" : "bg-warn-soft text-warn"}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? "live-dot bg-live text-live" : "bg-warn"}`}>
              {ok && <Ping at={f.observedAtMs} />}
            </span>
            {FEED_LABEL[f.feed] ?? f.feed} {f.feed === "path" ? "live estimate" : "live"}
            {ok && age !== undefined ? ` · ${age < 60 ? `${age}s` : `${Math.round(age / 60)}m`} ago` : ok ? "" : aged ? ` · ${Math.max(1, Math.round(age / 60))} min old` : expired ? " · no recent update, using schedule" : " · unavailable, using schedule"}
          </span>
        );
      })}
    </div>
  );
}

/**
 * PATH's own live departures on a date it has no timetable for (holidays; ADR-014 #5). Countdowns
 * only: PATH publishes no arrival times at a line's last stop, so RailRouter can't plan trips from
 * them, and the board says so. Ages out like every live label (LIVE_USED_MS).
 */
function PathLiveBoard({ board, nowMs }: { board: PathBoard; nowMs: number }) {
  const age = board.observedAtMs !== undefined ? Math.max(0, Math.round((nowMs - board.observedAtMs) / 1000)) : undefined;
  const expired = age !== undefined && age * 1000 > LIVE_USED_MS;
  const deps = expired ? [] : board.departures.filter((d) => d.atMs >= nowMs - 60_000);
  return (
    <section aria-labelledby="rr-path-board" className="rr-rim mb-3"><div className="rr-rim-inner p-4">
      <h3 id="rr-path-board" className="text-[14px] font-semibold">PATH live departures · {board.station}</h3>
      <p className="mt-1 text-[12px] text-ink-2">PATH hasn’t published a timetable for this date, so trips using PATH can’t be planned. These are the next trains PATH lists at {board.station}.</p>
      {board.unavailable ? (
        <p className="mt-3 text-[13px] text-warn">PATH’s live departures can’t be reached right now.</p>
      ) : expired ? (
        <p className="mt-3 text-[13px] text-warn">No recent update from PATH.</p>
      ) : deps.length === 0 ? (
        <p className="mt-3 text-[13px] text-ink-2">PATH lists no departures here right now.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line text-[13px]">
          {deps.map((d) => (
            <li key={`${d.to}-${d.atMs}-${d.color}`} className="flex items-center gap-2 py-1.5">
              <span aria-hidden="true" className="h-3 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: `#${d.color}` }} />
              <span className="min-w-0 flex-1 truncate">to {d.to}</span>
              <span className="shrink-0 tabular-nums text-ink-2">{depClock(d.atMs)} · {countdown(d.atMs, nowMs)}</span>
            </li>
          ))}
        </ul>
      )}
      {!board.unavailable && age !== undefined && !expired && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-3">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-live" /> Live from PATH · updated {age < 60 ? `${age}s` : `${Math.round(age / 60)} min`} ago
        </p>
      )}
    </div></section>
  );
}

/** One ring when a newer observation arrives while shown; nothing on mount (e.g. back from a journey)
 *  or when data ages out (C36 R1). */
function Ping({ at }: { at: number | undefined }) {
  const seen = useRef(at);
  const ring = useRef<number>(undefined);
  if (at !== undefined && (seen.current === undefined || at > seen.current)) {
    if (seen.current !== undefined) ring.current = at;
    seen.current = at;
  }
  return ring.current === undefined ? null : <span key={ring.current} className="rr-ping" />;
}

function BoardChip({ label, feeds, nowMs }: { label: string; feeds: FeedStatus[]; nowMs: number }) {
  const ok = feeds.some((f) => f.ok);
  // Only fresh board observations ring: stale or old data must not look like a new update (C36 R1).
  const fresh = feeds.flatMap((f) => (f.ok && !f.stale && f.observedAtMs && nowMs - f.observedAtMs <= LIVE_FRESH_MS ? [f.observedAtMs] : []));
  return (
    <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 ${ok ? "rr-sfrost text-ink-2" : "bg-warn-soft text-warn"}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? "live-dot bg-live text-live" : "bg-warn"}`}>
        {ok && <Ping at={fresh.length ? Math.max(...fresh) : undefined} />}
      </span>
      {label}
      {ok ? "" : " · unavailable, using schedule"}
    </span>
  );
}

function CoverageNotice({ missing, regular, unsaved, dates }: { missing: { agency: AgencyId; date: string }[]; regular: AgencyId[]; unsaved: string[]; dates: string[] }) {
  const loaded = new Set(dates);
  const outside = missing.some((m) => !loaded.has(m.date));
  // Offline gaps are not unpublished schedules: report them separately.
  const agencies = [...new Set(missing.filter((m) => loaded.has(m.date) && !unsaved.includes(m.date)).map((m) => m.agency))];
  if (!agencies.length && !regular.length && !outside && !unsaved.length) return null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-xl bg-warn-soft p-3 text-[13px] text-warn">
      <AlertIcon className="mt-0.5 shrink-0" />
      <div>
        {unsaved.length > 0 && <div>Timetables for {savedRangeLabel(unsaved)} aren't saved on this device, so trips using that day may be missing. Connect to the internet to include them.</div>}
        {outside && <div>Timetables for some dates around this trip aren't loaded yet. {timetableRangeHint("", dates)}</div>}
        {agencies.length > 0 && <div>No published timetable yet for {agencies.map((a) => AGENCY_LABEL[a]).join(", ")} on part of this trip's dates — those services aren't included.</div>}
        {regular.length > 0 && <div>{regular.map((a) => AGENCY_LABEL[a]).join(", ")}: regular schedule only — planned service changes for this date aren't included.</div>}
      </div>
    </div>
  );
}

const FEED_AGENCY: Record<string, string> = { "njt-rail-api": "NJ Transit rail", "njt-hblr-api": "HBLR", "njt-rail": "HBLR", path: "PATH", "path-web": "PATH", lirr: "LIRR", subway: "Subway", "subway-base": "Subway" };

/** "NJ Transit rail Oct 11, 2:44 PM · HBLR Oct 11, 2:18 PM · …" — latest fetch per agency. */
function feedFetchSummary(feeds: { id: string; fetchedAt: string }[]): string {
  const latest = new Map<string, number>();
  for (const f of feeds) {
    const label = FEED_AGENCY[f.id];
    const t = Date.parse(f.fetchedAt);
    if (label && Number.isFinite(t)) latest.set(label, Math.max(latest.get(label) ?? 0, t));
  }
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return [...latest].map(([label, t]) => `${label} ${fmt.format(t)}`).join(" · ") || "—";
}


/**
 * Claim only what the search covered (C24): depart-at includes every later departure on the loaded
 * service days, but how far ahead that reaches depends on which days are loaded, so no horizon is
 * promised; arrive-by looks back exactly 8 h (engine plan.ts). Dates (and EDT/EST on changeover
 * nights) disambiguate both bounds. The settings are the ones this result was searched with.
 */
function noServiceMessage(search: { mode: string; atMs: number }, settings: Settings): string {
  const when = (ms: number) => `${depClock(ms)}${zoneIfChanging(ms) ? ` ${zoneIfChanging(ms)}` : ""}, ${dayLabel(ms)}`;
  const searched = search.mode === "arrive"
    ? `No connection arrives by ${when(search.atMs)} from a train leaving after ${when(search.atMs - 8 * 3600_000)}. Try a later arrival time.`
    : `No connection leaves at or after ${when(search.atMs)}, including later departures that day.`;
  return settingsNarrowed(settings) ? `${searched} Your trip settings (transfers, walking, extra walking time) may be ruling it out.` : searched;
}

/** Stricter than the defaults (fewer transfers, shorter walks, more time added to walks). */
function settingsNarrowed(s: Settings): boolean {
  return s.maxTransfers < DEFAULT_SETTINGS.maxTransfers || s.maxWalkMin < DEFAULT_SETTINGS.maxWalkMin || s.walkExtraMin > DEFAULT_SETTINGS.walkExtraMin;
}
