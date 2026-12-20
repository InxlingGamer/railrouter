/**
 * Curated config may name an NJT rail stop by its RailData station code ("njt-rail@NY") instead of the
 * feed's stop_id ("njt-rail:105"). NJT renumbered every stop_id on 2026-11-03 (and reused the old
 * numbers for other stations); the two-letter codes did not change. Code references are resolved to the
 * current stop ids before anything else reads the config, so the compiled network, the generation's
 * rules.json and the independent validator only ever see concrete ids.
 */
import type { FeedData } from "../load-feed.ts";

export const CODE_REF = /^([a-z][a-z-]*)@([A-Z0-9]{2,6})$/;

/** ns → stop_code → stop ids carrying it (should be exactly one). */
export function codeIndex(feeds: readonly { ns: string; feed: Pick<FeedData, "stops"> }[]): Map<string, Map<string, Set<string>>> {
  const out = new Map<string, Map<string, Set<string>>>();
  for (const { ns, feed } of feeds) {
    let byCode = out.get(ns);
    if (!byCode) out.set(ns, (byCode = new Map()));
    for (const [id, row] of feed.stops) {
      const code = row.stop_code?.trim();
      if (!code) continue;
      let ids = byCode.get(code);
      if (!ids) byCode.set(code, (ids = new Set()));
      ids.add(id);
    }
  }
  return out;
}

/**
 * Deep-copy `value`, replacing every string or object key that is a code reference with its
 * namespaced stop id. Unknown or ambiguous codes are reported and left as they are, so they then
 * also fail the "matches no passenger stop" checks.
 */
export function resolveCodeRefs<T>(value: T, index: Map<string, Map<string, Set<string>>>, errors: string[]): T {
  const resolve = (s: string): string => {
    const m = CODE_REF.exec(s);
    if (!m) return s;
    const ids = index.get(m[1]!)?.get(m[2]!);
    if (!ids || ids.size !== 1) {
      const msg = `Code reference ${s} ${ids ? `is ambiguous (stops ${[...ids].sort().join(", ")})` : "matches no stop_code in the feed"}`;
      if (!errors.includes(msg)) errors.push(msg);
      return s;
    }
    return `${m[1]}:${[...ids][0]}`;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return resolve(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [resolve(k), walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/**
 * Ids two files of one namespace both use for different stations (by stop_code, else stop_name).
 * A predecessor file from before a renumbering must not be merged with the current one.
 */
export function conflictingStopIds(a: Pick<FeedData, "stops">, b: Pick<FeedData, "stops">): string[] {
  const out: string[] = [];
  for (const [id, row] of a.stops) {
    const other = b.stops.get(id);
    if (!other) continue;
    const same = row.stop_code && other.stop_code ? row.stop_code.trim() === other.stop_code.trim() : (row.stop_name ?? "").trim().toLowerCase() === (other.stop_name ?? "").trim().toLowerCase();
    if (!same) out.push(id);
  }
  return out.sort();
}

/**
 * Route ids two files of one namespace both use for different lines (by config key, then long name).
 * The network merges routes by namespaced id, so a predecessor file from before a renumbering would
 * otherwise label its trains with the current file's line (2026-11-05: NJT route 14 went from
 * Pascack Valley to Princeton Shuttle).
 */
export function conflictingRouteIds(a: Pick<FeedData, "routes">, b: Pick<FeedData, "routes">): string[] {
  const out: string[] = [];
  for (const [id, route] of a.routes) {
    const other = b.routes.get(id);
    if (!other) continue;
    const same = (route.key ?? route.routeId) === (other.key ?? other.routeId) && route.longName.trim().toLowerCase() === other.longName.trim().toLowerCase();
    if (!same) out.push(id);
  }
  return out.sort();
}
