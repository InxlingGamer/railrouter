/** Device-only persistence (no accounts). Every access is guarded: storage may be unavailable. */

export interface Settings {
  /** Minutes added to every walk between stations when changing trains (0-15, default 2; ADR-008). */
  walkExtraMin: number;
  maxTransfers: number;
  maxWalkMin: number;
  defaultOriginId: string;
}

export interface RecentTrip {
  fromId: string;
  toId: string;
  at: number;
}

/** A saved commute: one tap plans it "leave now" with live data. */
export interface PinnedTrip {
  fromId: string;
  toId: string;
}

export const MAX_PINS = 6;
const MAX_RECENTS = 8;
const MAX_FAVORITES = 50;

export const DEFAULT_SETTINGS: Settings = { walkExtraMin: 2, maxTransfers: 4, maxWalkMin: 15, defaultOriginId: "" };

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

function readSettings(): Settings {
  const value = read("rr-settings");
  if (!isObject(value)) return { ...DEFAULT_SETTINGS };
  return {
    // Older versions stored a different setting (bufferMin, a minimum transfer time); it is ignored.
    walkExtraMin: bounded(value.walkExtraMin, 0, 15, DEFAULT_SETTINGS.walkExtraMin),
    maxTransfers: bounded(value.maxTransfers, 0, 4, DEFAULT_SETTINGS.maxTransfers),
    maxWalkMin: bounded(value.maxWalkMin, 3, 15, DEFAULT_SETTINGS.maxWalkMin),
    defaultOriginId: typeof value.defaultOriginId === "string" && value.defaultOriginId.trim() ? value.defaultOriginId : DEFAULT_SETTINGS.defaultOriginId,
  };
}

function readFavorites(): string[] {
  const value = read("rr-favorites");
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && !!id.trim()))].slice(0, MAX_FAVORITES) : [];
}

function isTrip(value: unknown): value is Record<string, unknown> & PinnedTrip {
  return isObject(value) && typeof value.fromId === "string" && !!value.fromId.trim() && typeof value.toId === "string" && !!value.toId.trim();
}

function readTrips(key: string, recent: true): RecentTrip[];
function readTrips(key: string, recent: false): PinnedTrip[];
function readTrips(key: string, recent: boolean): (PinnedTrip | RecentTrip)[] {
  const value = read(key);
  if (!Array.isArray(value)) return [];
  const trips: (PinnedTrip | RecentTrip)[] = [];
  for (const entry of value) {
    if (!isTrip(entry) || (recent && (typeof entry.at !== "number" || !Number.isFinite(entry.at)))) continue;
    if (trips.some((trip) => samePin(trip, entry))) continue;
    trips.push(recent ? { fromId: entry.fromId, toId: entry.toId, at: entry.at as number } : { fromId: entry.fromId, toId: entry.toId });
    if (trips.length === (recent ? MAX_RECENTS : MAX_PINS)) break;
  }
  return trips;
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: favorites simply won't persist */
  }
}

export const storage = {
  settings: readSettings,
  saveSettings: (s: Settings) => write("rr-settings", s),
  favorites: readFavorites,
  saveFavorites: (ids: string[]) => write("rr-favorites", ids),
  recents: () => readTrips("rr-recents", true),
  pushRecent: (trip: RecentTrip) => {
    const list = readTrips("rr-recents", true).filter((r) => !samePin(r, trip));
    write("rr-recents", [trip, ...list].slice(0, MAX_RECENTS));
  },
  pins: () => readTrips("rr-pins", false),
  savePins: (pins: PinnedTrip[]) => write("rr-pins", pins.slice(0, MAX_PINS)),
};

export const samePin = (a: PinnedTrip, b: PinnedTrip) => a.fromId === b.fromId && a.toId === b.toId;
