import { DEFAULT_SETTINGS, type Settings } from "./storage.ts";
import { isAmbiguousTime, searchTimeMs, type TimeMode, type TimeOccurrence } from "./search-input.ts";

export interface SharedSearch {
  fromId: string | undefined;
  toId: string | undefined;
  mode: TimeMode;
  date: string;
  time: string;
  occurrence: TimeOccurrence;
  settings: Settings;
}

/** Ignore duplicate, unknown, malformed and out-of-range values. IDs must exist in the station index. */
export function decodeSearch(
  params: URLSearchParams,
  hasStation: (id: string) => boolean,
  initial: { date: string; time: string },
): SharedSearch {
  const value = (key: string) => params.getAll(key).length === 1 ? params.get(key) : null;
  const station = (key: string) => {
    const id = value(key);
    return id && hasStation(id) ? id : undefined;
  };
  const rawMode = value("mode");
  const mode = rawMode === "depart" || rawMode === "arrive" ? rawMode : "now";
  const at = value("at");
  let { date, time } = initial;
  if (mode !== "now" && at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) {
    const d = at.slice(0, 10);
    const t = at.slice(11);
    if (searchTimeMs(d, t) !== undefined) { date = d; time = t; }
  }
  const integer = (key: string, min: number, max: number, fallback: number) => {
    const raw = value(key);
    if (!raw || !/^\d{1,2}$/.test(raw)) return fallback;
    const n = Number(raw);
    return n >= min && n <= max ? n : fallback;
  };
  return {
    fromId: station("from"), toId: station("to"), mode, date, time,
    occurrence: mode !== "now" && value("fold") === "2" && isAmbiguousTime(date, time) ? "second" : "first",
    settings: {
      ...DEFAULT_SETTINGS,
      // "wx": minutes added to walks. Older links' "buf" meant something else and is ignored.
      walkExtraMin: integer("wx", 0, 15, DEFAULT_SETTINGS.walkExtraMin),
      maxTransfers: integer("xfer", 0, 4, DEFAULT_SETTINGS.maxTransfers),
      maxWalkMin: integer("walk", 3, 15, DEFAULT_SETTINGS.maxWalkMin),
    },
  };
}

/** Canonical short search URL; omitted options always mean application defaults, not device preferences. */
export function encodeSearch(search: SharedSearch): URLSearchParams {
  const params = new URLSearchParams();
  if (search.fromId) params.set("from", search.fromId);
  if (search.toId) params.set("to", search.toId);
  if (search.mode !== "now") {
    params.set("mode", search.mode);
    params.set("at", `${search.date}T${search.time}`);
    if (search.occurrence === "second" && isAmbiguousTime(search.date, search.time)) params.set("fold", "2");
  }
  const { settings } = search;
  if (settings.walkExtraMin !== DEFAULT_SETTINGS.walkExtraMin) params.set("wx", String(settings.walkExtraMin));
  if (settings.maxTransfers !== DEFAULT_SETTINGS.maxTransfers) params.set("xfer", String(settings.maxTransfers));
  if (settings.maxWalkMin !== DEFAULT_SETTINGS.maxWalkMin) params.set("walk", String(settings.maxWalkMin));
  return params;
}
