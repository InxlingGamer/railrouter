"use client";
import { useEffect, useId, useRef, useState } from "react";
import { StationInput } from "./StationInput";
import { SlidersIcon, SwapIcon } from "./icons";
import type { Station, StationIndex } from "@/lib/stations";
import type { Settings } from "@/lib/storage";
import { isAmbiguousTime, outsideTimetableRange, searchTimeMs, timetableBounds, timetableRangeHint, type TimeMode, type TimeOccurrence } from "@/lib/search-input";

export type { TimeMode } from "@/lib/search-input";

interface Props {
  index: StationIndex | undefined;
  from: Station | undefined;
  to: Station | undefined;
  setFrom: (s: Station | undefined) => void;
  setTo: (s: Station | undefined) => void;
  mode: TimeMode;
  setMode: (m: TimeMode) => void;
  date: string;
  time: string;
  setDate: (d: string) => void;
  setTime: (t: string) => void;
  occurrence: TimeOccurrence;
  setOccurrence: (o: TimeOccurrence) => void;
  dates: string[] | undefined;
  today: string;
  settings: Settings;
  setSettings: (s: Settings) => void;
  favorites: string[];
  recentIds: string[];
  onToggleFavorite: (id: string) => void;
  onSearch: () => void;
  busy: boolean;
  summary: { route: string; when: string } | undefined;
}

const MODES: { id: TimeMode; label: string }[] = [
  { id: "now", label: "Leave now" },
  { id: "depart", label: "Depart at" },
  { id: "arrive", label: "Arrive by" },
];

export function SearchCard(p: Props) {
  const [showOptions, setShowOptions] = useState(false);
  const [editing, setEditing] = useState(false);
  const bodyId = useId();
  const body = useRef<HTMLDivElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  /** Focus was in the form when it was submitted: return it to Edit even if the browser already moved it (C36 R6). */
  const refocus = useRef(false);
  const compact = !!p.summary;
  // CSS owns the layout; inert/aria-hidden must also follow the breakpoint for keyboard/AT.
  useEffect(() => {
    const phone = matchMedia("(max-width: 639px)");
    const sync = () => {
      if (!body.current) return;
      const closed = phone.matches && compact && !editing;
      if (closed && (refocus.current || body.current.contains(document.activeElement))) edit.current?.focus();
      refocus.current = false;
      body.current.inert = closed;
      body.current.setAttribute("aria-hidden", String(closed));
    };
    sync();
    phone.addEventListener("change", sync);
    return () => phone.removeEventListener("change", sync);
  }, [compact, editing]);
  const validTime = p.mode === "now" || searchTimeMs(p.date, p.time, p.occurrence) !== undefined;
  const bounds = timetableBounds(p.dates ?? []);
  const searchDate = p.mode === "now" ? p.today : p.date;
  const outsideRange = !!p.dates && (!p.dates.length || outsideTimetableRange(searchDate, p.dates));
  const ambiguous = p.mode !== "now" && isAmbiguousTime(p.date, p.time);
  const canSearch = !!p.from && !!p.to && p.from.id !== p.to.id && validTime && !!p.dates && !outsideRange && !p.busy;

  return (
    <form
      className="rr-rim rr-search relative z-20"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSearch) {
          refocus.current = editing && body.current?.contains(document.activeElement) === true;
          setEditing(false);
          p.onSearch();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && compact && editing && matchMedia("(max-width: 639px)").matches) {
          e.preventDefault();
          setEditing(false);
          edit.current?.focus();
        }
      }}
    >
      <div className="rr-rim-inner">
        {p.summary && (
          <div className="flex items-center gap-2.5 py-[11px] pl-3.5 pr-2.5 sm:hidden">
            <div className="min-w-0 flex-1">
              <div className="break-words text-[15px] font-semibold tracking-tight">{p.summary.route}</div>
              <div className="tabular text-[12px] text-ink-2">{p.summary.when}</div>
            </div>
            <button ref={edit} type="button" aria-label={editing ? "Close search" : "Edit search"} aria-expanded={editing} aria-controls={bodyId} onClick={() => setEditing((v) => !v)} className="rr-edit min-h-[34px] shrink-0 rounded-[10px] bg-accent-soft px-3 text-[13px] font-semibold text-accent">
              {editing ? "Close" : "Edit"}
            </button>
          </div>
        )}
        <div id={bodyId} ref={body} className={`rr-expand rr-search-body ${!compact || editing ? "is-open" : ""}`}>
          <div>
            <div className="p-2">
              {/* From / To with a transit-line connector */}
              <div className="relative pr-11">
                <StationInput label="From" value={p.from} onChange={p.setFrom} index={p.index} favorites={p.favorites} recentIds={p.recentIds} onToggleFavorite={p.onToggleFavorite} allowLocate />
                <div className="mx-3 h-px bg-line" />
                <StationInput label="To" value={p.to} onChange={p.setTo} index={p.index} favorites={p.favorites} recentIds={p.recentIds} onToggleFavorite={p.onToggleFavorite} />
                <button
                  type="button"
                  onClick={() => {
                    if (p.from && p.to) {
                      const f = p.from;
                      p.setFrom(p.to);
                      p.setTo(f);
                    }
                  }}
                  className="rr-sfrost absolute right-1 top-1/2 z-10 min-h-9 min-w-9 -translate-y-1/2 rounded-full p-2 text-ink-2 hover:rotate-180 hover:text-accent"
                  aria-label="Swap origin and destination"
                >
                  <SwapIcon />
                </button>
              </div>

              <div className="rr-search-row mt-2 grid items-center gap-2 border-t border-line pt-3">
                <div role="radiogroup" aria-label="When" className="rr-modes relative isolate grid grid-cols-3 rounded-xl bg-surface-2 p-[3px]">
                  {MODES.map((m, i) => (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={p.mode === m.id}
                      tabIndex={p.mode === m.id ? 0 : -1}
                      onClick={() => p.setMode(m.id)}
                      onKeyDown={(e) => {
                        const next = e.key === "Home" ? 0 : e.key === "End" ? MODES.length - 1
                          : e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % MODES.length
                          : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i + MODES.length - 1) % MODES.length : undefined;
                        if (next === undefined) return;
                        e.preventDefault();
                        p.setMode(MODES[next]!.id);
                        e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
                      }}
                      className={`relative z-10 min-h-8 whitespace-nowrap rounded-[9px] px-1 py-1.5 text-[12px] font-medium min-[390px]:text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${p.mode === m.id ? "text-ink" : "text-ink-2 hover:text-ink"}`}
                    >
                      {m.label}
                    </button>
                  ))}
                  <span aria-hidden="true" className="rr-mode-ind rr-sfrost" />
                </div>
                {p.mode !== "now" && (
                  <div className="rr-search-time flex min-w-0 flex-wrap items-center gap-1.5">
                    <input type="date" min={bounds?.min} max={bounds?.max} value={p.date} onChange={(e) => p.setDate(e.target.value)} className="tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent" aria-label="Date" aria-describedby={validTime && outsideRange ? "timetable-range-hint" : undefined} />
                    <input type="time" value={p.time} onChange={(e) => p.setTime(e.target.value)} className="tabular rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent" aria-label="Time" />
                    {ambiguous && (
                      <select value={p.occurrence} onChange={(e) => p.setOccurrence(e.target.value as TimeOccurrence)} aria-label="Repeated 1 AM hour" className="rounded-lg border border-line bg-surface px-2 py-1.5 text-[12px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent">
                        <option value="first">1 AM (EDT, first)</option>
                        <option value="second">1 AM (EST, second)</option>
                      </select>
                    )}
                  </div>
                )}
                <div className="rr-search-actions">
                  <button
                    type="button"
                    onClick={() => setShowOptions((v) => !v)}
                    aria-expanded={showOptions}
                    className={`rr-options-button rounded-lg p-2 ${showOptions ? "bg-accent-soft text-accent" : "text-ink-2 hover:bg-surface-2"}`}
                    aria-label="Trip options"
                  >
                    <SlidersIcon />
                  </button>
                  <button
                    type="submit"
                    aria-busy={p.busy}
                    disabled={!canSearch}
                    aria-describedby={validTime && outsideRange ? "timetable-range-hint" : undefined}
                    className={`rr-search-submit min-h-[38px] rounded-xl bg-accent px-3 py-2 text-[14px] font-semibold text-accent-ink enabled:active:scale-[0.97] ${p.busy ? "cursor-wait opacity-80" : "disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3"}`}
                  >
                    {p.busy ? "Searching…" : "Search"}
                  </button>
                </div>
              </div>

              {!validTime && <p className="mt-2 px-2 text-[12px] text-ink-3" role="status">Enter a valid date and time to search.</p>}
              {validTime && outsideRange && <p id="timetable-range-hint" className="mt-2 px-2 text-[12px] text-ink-3" role="status">{timetableRangeHint(searchDate, p.dates!)}</p>}

              <div className={`rr-expand ${showOptions ? "is-open" : ""}`} inert={!showOptions} aria-hidden={!showOptions}>
                <div><div className="mt-3 grid gap-4 rounded-xl bg-surface-2 p-4 text-[13px] sm:grid-cols-3">
                  <label className="block">
                    <span className="flex justify-between font-medium">
                      Extra time on walks <span className="tabular text-ink-2">+{p.settings.walkExtraMin} min</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      step={1}
                      value={p.settings.walkExtraMin}
                      onChange={(e) => p.setSettings({ ...p.settings, walkExtraMin: Number(e.target.value) })}
                      className="mt-1 h-6 w-full accent-[var(--accent)]"
                    />
                    <span className="text-[11px] text-ink-3">
                      Added to the walking time when a change means walking (default +2). Changes at the same stop always get 5 min.
                    </span>
                  </label>
                  <label className="block">
                    <span className="flex justify-between font-medium">
                      Max transfers <span className="tabular text-ink-2">{p.settings.maxTransfers}</span>
                    </span>
                    <input type="range" min={0} max={4} value={p.settings.maxTransfers} onChange={(e) => p.setSettings({ ...p.settings, maxTransfers: Number(e.target.value) })} className="mt-1 h-6 w-full accent-[var(--accent)]" />
                  </label>
                  <label className="block">
                    <span className="flex justify-between font-medium">
                      Max walk per transfer <span className="tabular text-ink-2">{p.settings.maxWalkMin} min</span>
                    </span>
                    <input type="range" min={3} max={15} value={p.settings.maxWalkMin} onChange={(e) => p.setSettings({ ...p.settings, maxWalkMin: Number(e.target.value) })} className="mt-1 h-6 w-full accent-[var(--accent)]" />
                  </label>
                </div></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
