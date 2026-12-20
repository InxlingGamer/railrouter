"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LinePill } from "./LinePill";
import { LocateIcon, StarIcon } from "./icons";
import type { Station, StationIndex } from "@/lib/stations";

interface Props {
  label: string;
  value: Station | undefined;
  onChange: (s: Station | undefined) => void;
  index: StationIndex | undefined;
  favorites: string[];
  recentIds: string[];
  onToggleFavorite: (id: string) => void;
  allowLocate?: boolean;
}

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function StationInput({ label, value, onChange, index, favorites, recentIds, onToggleFavorite, allowLocate }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [nearby, setNearby] = useState<{ s: Station; km: number }[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const boost = (sid: string) => (favorites.includes(sid) ? 20 : 0) + (recentIds.includes(sid) ? 8 : 0);
  const results: { s: Station; note?: string }[] = useMemo(() => {
    if (!index) return [];
    if (query.trim()) return index.search(query, boost).map((s) => ({ s }));
    if (nearby) return nearby.map(({ s, km }) => ({ s, note: `${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} away` }));
    const ids = [...new Set([...favorites, ...recentIds])];
    return ids.map((i) => index.byId.get(i)).filter((s): s is Station => !!s).slice(0, 8).map((s) => ({ s, note: favorites.includes(s.id) ? "Favorite" : "Recent" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, query, favorites, recentIds, nearby]);

  useEffect(() => setActive(0), [query, nearby]);

  const choose = (s: Station) => {
    onChange(s);
    setQuery("");
    setNearby(null);
    setLocateError(null);
    setOpen(false);
    inputRef.current?.blur();
  };

  const locate = () => {
    if (!index) return;
    if (!navigator.geolocation) {
      setLocateError("This browser can't share your location. Type a station instead.");
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        const all = [...new Set(index.byId.values())].map((s) => ({ s, km: haversineKm(here, s) })).sort((a, b) => a.km - b.km);
        setNearby(all.filter((x) => x.km <= 2).slice(0, 6).length ? all.filter((x) => x.km <= 2).slice(0, 6) : all.slice(0, 3));
        setLocating(false);
        setOpen(true);
        inputRef.current?.focus();
      },
      (err) => {
        setLocating(false);
        setLocateError(
          err.code === err.PERMISSION_DENIED
            ? "Location access is off for this site. Type a station instead."
            : "Couldn't find your location. Type a station instead.",
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const isFav = value ? favorites.includes(value.id) : false;

  return (
    <div className="relative">
      <div className="group flex items-center gap-2 rounded-xl px-3 py-2.5 min-[360px]:gap-3 transition-colors focus-within:bg-surface-2 focus-within:ring-2 focus-within:ring-accent hover:bg-surface-2">
        <label htmlFor={id} className="w-9 shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
          {label}
        </label>
        <div className="min-w-0 flex-1">
          <input
            id={id}
            ref={inputRef}
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={value ? value.name : "Station or stop"}
            value={open ? query : (value?.name ?? query)}
            onFocus={() => {
              setOpen(true);
              if (value) setQuery("");
            }}
            onBlur={() => setOpen(false)}
            onChange={(e) => {
              setQuery(e.target.value);
              setNearby(null);
              setLocateError(null);
              setOpen(true);
              const text = e.target.value.trim().toLowerCase();
              const exact = index ? [...new Set(index.byId.values())].filter((s) => s.name.trim().toLowerCase() === text) : [];
              onChange(exact.length === 1 ? exact[0] : undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (open && results[active]) choose(results[active]!.s);
              } else if (e.key === "Escape") {
                setOpen(false);
                inputRef.current?.blur();
              }
            }}
            className="w-full truncate bg-transparent text-[16px] font-medium text-ink outline-none placeholder:text-ink-3"
          />
          {value && !open && (
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1 overflow-hidden">
              {value.routes.slice(0, 7).map((r) => (
                <LinePill key={r.id} name={r.name} color={r.color} agency={r.agency} />
              ))}
              {value.routes.length > 7 && <span className="text-[11px] text-ink-3">+{value.routes.length - 7}</span>}
              {value.locality && <span className="ml-1 text-xs text-ink-3">{value.locality}</span>}
            </div>
          )}
        </div>
        {allowLocate && (
          <button
            type="button"
            onClick={locate}
            // Below 360 px a chosen station needs the room ("Red Ba…" at 320 px); clearing the field brings the button back.
            className={`flex shrink-0 items-center gap-1.5 rounded-lg p-1.5 transition hover:bg-accent-soft hover:text-accent ${value ? "text-ink-3 max-[359px]:hidden" : "text-accent"}`}
            aria-label={value ? "Use my location" : "Near me: use my location"}
            title="Nearest stations"
          >
            <LocateIcon className={locating ? "animate-spin" : ""} />
            {!value && <span className="hidden text-[13px] font-medium min-[360px]:inline">Near me</span>}
          </button>
        )}
        {value && (
          <button
            type="button"
            onClick={() => onToggleFavorite(value.id)}
            className={`rounded-lg p-1.5 transition hover:bg-accent-soft ${isFav ? "text-amber-500" : "text-ink-3 hover:text-ink-2"}`}
            aria-label={isFav ? `Remove ${value.name} from favorites` : `Add ${value.name} to favorites`}
            aria-pressed={isFav}
          >
            <StarIcon filled={isFav} />
          </button>
        )}
      </div>
      <p role="status" className={locateError ? "pb-1 pl-[60px] pr-3 text-[12px] text-warn" : "sr-only"}>
        {locateError}
      </p>

      {open && results.length > 0 && (
        <ul id={listId} role="listbox" className="rr-station-menu absolute inset-x-0 top-full z-30 mt-1 max-h-[22rem] overflow-auto rounded-xl border border-line bg-surface p-1 shadow-raised">
          {results.map(({ s, note }, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ${i === active ? "bg-accent-soft" : ""}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{s.name}</span>
                  {s.locality && <span className="text-xs text-ink-3">{s.locality}</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {s.routes.slice(0, 9).map((r) => (
                    <LinePill key={r.id} name={r.name} color={r.color} agency={r.agency} />
                  ))}
                  {s.routes.length > 9 && <span className="text-[11px] text-ink-3">+{s.routes.length - 9}</span>}
                </div>
              </div>
              {note && <span className="shrink-0 text-[11px] font-medium text-ink-3">{note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
