import { modeForRouteType, type AgencyId, type AgencyInfo, type Network, type RouteInfo, type StationComplex, type StopInfo, type Transfer } from "@railrouter/core";
import { accessFromCode, type FeedData } from "../load-feed.ts";
import { displayStopName } from "./names.ts";

export interface RulesConfig {
  floorSec: number;
  /** Slack on top of the walking time for any walk between two different stops. */
  walkSlackSec?: number;
  /**
   * Slack on top of the walk when a train serving the alighting stop goes on to the destination
   * station of the walk, i.e. getting off early to walk there instead of riding (rule "early-alight").
   */
  earlyAlightSlackSec?: number;
  /** minSec: fixed minimum; walkPlusSec: at least walk + this (e.g. PATH 33rd St <-> Penn, walk + 5 min). */
  pairRules: { id: string; minSec?: number; walkPlusSec?: number; bidirectional: boolean; reason: string; a: string[]; b: string[] }[];
}

export interface ComplexesConfig {
  complexes: { id: string; name: string; locality: string; aliases: string[]; members: string[] }[];
  walks: { a: string[]; b: string[]; walkSec: number; source: string; note?: string }[];
  /** Display-name overrides for individual stops (e.g. which Secaucus level). */
  stopNames?: Record<string, string>;
  /**
   * Guards for curated raw stop ids: the feed's own stop_name must match this case-insensitive
   * pattern. Agencies renumber ids between releases (NJT did, 2026-11-03); a reused id must fail the
   * build, never quietly fold a different station into a complex under a curated display name.
   */
  expectNames?: Record<string, string>;
  /** Station id → ids it had in earlier generations (e.g. before NJT's 2026-11-03 renumbering). */
  formerIds?: Record<string, string[]>;
}

export interface NamespacedFeed {
  /** Namespace for ids ("subway" for both subway feeds). */
  ns: string;
  feed: FeedData;
}

export const AGENCIES: AgencyInfo[] = [
  { id: "njt-rail", name: "NJ Transit Rail", shortName: "NJT", color: "1A4B8C" },
  { id: "njt-hblr", name: "Hudson-Bergen Light Rail", shortName: "HBLR", color: "008080" },
  { id: "path", name: "PATH", shortName: "PATH", color: "0E5AA7" },
  { id: "lirr", name: "Long Island Rail Road", shortName: "LIRR", color: "00305E" },
  { id: "subway", name: "NYC Subway", shortName: "Subway", color: "2B2B2B" },
];

/** Max straight-line distance for generated (non-curated) walking transfers. */
const STREET_RADIUS_M = 400;
/** Detour factor and walking speed used for estimates. */
const DETOUR = 1.35;
const WALK_MPS = 1.25;

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const estimateWalkSec = (meters: number) => Math.max(60, Math.round((meters * DETOUR) / WALK_MPS / 10) * 10);

export interface CompiledNetwork {
  network: Network;
  stopIndex: Map<string, number>;
  routeIndex: Map<string, number>;
  warnings: string[];
  /** Curated config no longer matches the feeds (stale or reused ids): the build must not ship. */
  errors: string[];
}

export function compileNetwork(feeds: NamespacedFeed[], rules: RulesConfig, curated: ComplexesConfig, feedMeta: Network["feeds"], hblrBoardCodes: Record<string, string> = {}): CompiledNetwork {
  const hblrCodeByName = new Map(Object.entries(hblrBoardCodes).map(([code, name]) => [name, code]));
  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Routes
  const routes: RouteInfo[] = [];
  const routeIndex = new Map<string, number>();
  for (const { ns, feed } of feeds) {
    for (const r of feed.routes.values()) {
      const id = `${ns}:${r.routeId}`;
      if (routeIndex.has(id)) continue;
      routeIndex.set(id, routes.length);
      routes.push({
        id,
        agency: r.agency as AgencyId,
        mode: modeForRouteType(r.routeType),
        shortName: r.shortName,
        longName: r.longName,
        color: r.color,
        textColor: r.textColor,
      });
    }
  }

  // 2. Passenger stops actually used by allow-listed trips
  const used = new Map<string, { ns: string; feed: FeedData; rawId: string; agencies: Set<AgencyId> }>();
  for (const { ns, feed } of feeds) {
    for (const trip of feed.trips) {
      const agency = feed.routes.get(trip.routeId)!.agency as AgencyId;
      for (let i = 0; i < trip.stops.length; i++) {
        const access = trip.access[i]!;
        const pickupNone = (access & 3) === 1;
        const dropNone = ((access >> 2) & 3) === 1;
        if (pickupNone && dropNone) continue; // pass-through occurrence: not a passenger stop here
        const rawId = feed.stopIds[trip.stops[i]!]!;
        const id = `${ns}:${rawId}`;
        let u = used.get(id);
        if (!u) used.set(id, (u = { ns, feed, rawId, agencies: new Set() }));
        u.agencies.add(agency);
      }
    }
  }

  const stops: StopInfo[] = [];
  const stopIndex = new Map<string, number>();
  const parentOf = new Map<string, string>(); // namespaced stop → namespaced parent
  for (const [id, u] of [...used].sort(([a], [b]) => a.localeCompare(b))) {
    const row = u.feed.stops.get(u.rawId);
    if (!row) throw new Error(`Stop ${id} used by trips but missing from stops.txt`);
    if (u.agencies.size !== 1) warnings.push(`Stop ${id} served by several agencies: ${[...u.agencies].join(", ")}`);
    const agency = [...u.agencies][0]!;
    if (row.parent_station) parentOf.set(id, `${u.ns}:${row.parent_station}`);
    stopIndex.set(id, stops.length);
    const code = u.ns === "njt-rail" ? row.stop_code : u.ns === "njt-hblr" ? hblrCodeByName.get(row.stop_name ?? "") : undefined;
    stops.push({ id, agency, name: curated.stopNames?.[id] ?? displayStopName(u.ns, row.stop_name ?? u.rawId), lat: Number(row.stop_lat), lon: Number(row.stop_lon), complex: -1, ...(code ? { code } : {}) });
    if (u.ns === "njt-hblr" && !code) warnings.push(`HBLR stop ${id} "${row.stop_name}" has no departure-board code`);
    const expected = curated.expectNames?.[id];
    if (expected !== undefined && !new RegExp(expected, "i").test(row.stop_name ?? "")) {
      errors.push(`Curated stop ${id} is now "${row.stop_name ?? ""}" (expected /${expected}/i): the feed reused this id for another station`);
    }
  }
  for (const id of Object.keys(curated.expectNames ?? {})) {
    if (!id.startsWith("$") && !stopIndex.has(id)) errors.push(`Curated stop ${id} (expected /${curated.expectNames![id]}/i) matches no passenger stop`);
  }

  // Expand a member reference: exact stop, or a parent station → its child platforms.
  const expand = (ref: string): number[] => {
    const exact = stopIndex.get(ref);
    if (exact !== undefined) return [exact];
    const children = [...parentOf].filter(([, p]) => p === ref).map(([c]) => stopIndex.get(c)!).filter((i) => i !== undefined);
    if (children.length === 0) errors.push(`Curated reference ${ref} matches no passenger stop`);
    return children;
  };

  // 3. Complexes: curated first, then subway parents, PATH by name, everything else alone.
  const complexes: StationComplex[] = [];
  const addComplex = (c: Omit<StationComplex, "agencies" | "lat" | "lon">) => {
    const members = c.stops.filter((s) => stops[s]!.complex === -1);
    if (members.length === 0) return;
    const idx = complexes.length;
    for (const s of members) stops[s]!.complex = idx;
    const ms = members.map((s) => stops[s]!);
    complexes.push({
      ...c,
      stops: members,
      agencies: [...new Set(ms.map((s) => s.agency))],
      lat: ms.reduce((a, s) => a + s.lat, 0) / ms.length,
      lon: ms.reduce((a, s) => a + s.lon, 0) / ms.length,
    });
  };
  for (const c of curated.complexes) {
    addComplex({ id: c.id, name: c.name, locality: c.locality, aliases: c.aliases, stops: c.members.flatMap(expand) });
  }
  // Subway: one complex per station as riders know it. MTA splits e.g. "Times Sq-42 St" into four
  // parents (127, 725, 902, R16) linked in transfers.txt; join parents that the feed links AND that
  // share a name — never unconnected namesakes ("86 St" on different lines) or differently named
  // neighbours (42 St-Port Authority stays its own station, still reachable by transfer). C7 M7.
  const subwayRep = new Map<string, string>();
  const findRep = (k: string): string => {
    let r = k;
    while (subwayRep.has(r)) r = subwayRep.get(r)!;
    return r;
  };
  for (const { ns, feed } of feeds) {
    if (ns !== "subway") continue;
    for (const t of feed.transfers) {
      const a = t.from_stop_id, b = t.to_stop_id;
      if (!a || !b || a === b || t.from_trip_id || t.to_trip_id || t.from_route_id || t.to_route_id || t.transfer_type === "3") continue;
      const name = feed.stops.get(a)?.stop_name;
      if (!name || name !== feed.stops.get(b)?.stop_name) continue;
      const ra = findRep(`subway:${a}`), rb = findRep(`subway:${b}`);
      if (ra !== rb) subwayRep.set(ra < rb ? rb : ra, ra < rb ? ra : rb); // smaller id represents (deterministic)
    }
  }
  const groups = new Map<string, number[]>();
  stops.forEach((s, i) => {
    if (s.complex !== -1) return;
    const parent = parentOf.get(s.id);
    // NJT rail stations are keyed by their RailData code (stable since 2026-11-03 renumbered every stop_id).
    const key = parent ? (s.agency === "subway" ? findRep(parent) : parent) : s.agency === "path" ? `path-name:${s.name}` : s.agency === "njt-rail" && s.code ? `njt-${s.code}` : s.id;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(i);
  });
  const localityFor: Record<AgencyId, string> = { "njt-rail": "New Jersey", "njt-hblr": "Hudson County, NJ", path: "", lirr: "Long Island", subway: "New York, NY" };
  for (const [key, members] of groups) {
    const first = stops[members[0]!]!;
    const toId = (k: string) => k.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const merged = [...new Set(members.map((m) => parentOf.get(stops[m]!.id)).filter((p): p is string => !!p && p !== key))].sort();
    addComplex({ id: toId(key), name: first.name, locality: localityFor[first.agency], aliases: [], ...(merged.length ? { formerIds: merged.map(toId) } : {}), stops: members });
  }
  // Ids that saved pins, recents and share links may still carry. A former id must never be a current
  // one: the app resolves current ids first, so a reused number would open a different station.
  const complexById = new Map(complexes.map((c) => [c.id, c]));
  for (const [id, former] of Object.entries(curated.formerIds ?? {})) {
    if (id.startsWith("$")) continue;
    const c = complexById.get(id);
    // Station ids come from stable station codes, so a missing one has no service in this file (a
    // suspended or seasonal line, e.g. Pascack Valley on 2026-11-05), not drifted ids. Its old links
    // cannot resolve until it returns; say so without stopping the timetable build.
    if (!c) { warnings.push(`formerIds: station ${id} has no service in this timetable; its former ids are unused`); continue; }
    const clash = former.filter((f) => complexById.has(f));
    if (clash.length) errors.push(`formerIds: ${clash.join(", ")} (listed for ${id}) are current station ids`);
    c.formerIds = [...new Set([...(c.formerIds ?? []), ...former])].sort();
  }
  for (const id of Object.keys(curated.stopNames ?? {})) if (!id.startsWith("$") && !stopIndex.has(id)) errors.push(`stopNames: ${id} matches no passenger stop`);
  for (const r of rules.pairRules) for (const ref of [...r.a, ...r.b]) if (!stopIndex.has(ref)) errors.push(`Transfer rule ${r.id}: ${ref} matches no passenger stop`);

  // 4. Transfers
  const curatedWalk = new Map<string, { walkSec: number; source: string }>();
  for (const w of curated.walks) {
    for (const a of w.a.flatMap(expand)) for (const b of w.b.flatMap(expand)) {
      curatedWalk.set(`${a}>${b}`, w);
      curatedWalk.set(`${b}>${a}`, w);
    }
  }
  const feedMin = new Map<string, number>();
  const forbidden = new Set<string>();
  for (const { ns, feed } of feeds) {
    for (const t of feed.transfers) {
      if (t.from_trip_id || t.to_trip_id || t.from_route_id || t.to_route_id) continue; // trip/route-specific: ignored (cannot relax our floor)
      for (const a of expand(`${ns}:${t.from_stop_id}`)) for (const b of expand(`${ns}:${t.to_stop_id}`)) {
        if (t.transfer_type === "3") forbidden.add(`${a}>${b}`);
        else if (t.min_transfer_time) feedMin.set(`${a}>${b}`, Math.max(feedMin.get(`${a}>${b}`) ?? 0, Number(t.min_transfer_time)));
      }
    }
  }
  const pairRuleFor = (a: number, b: number): { id: string; minSec?: number; walkPlusSec?: number }[] => {
    const ia = stops[a]!.id;
    const ib = stops[b]!.id;
    return rules.pairRules.filter((r) => (r.a.includes(ia) && r.b.includes(ib)) || (r.bidirectional && r.b.includes(ia) && r.a.includes(ib)));
  };

  // For each stop, the station complexes some train continues to after it (alighting allowed).
  // Static per stop, so the rule is the same for every search and the brute-force reference.
  const continuesTo = new Map<number, Set<number>>();
  if (rules.earlyAlightSlackSec) {
    const seen = new Set<string>();
    for (const { ns, feed } of feeds) {
      for (const trip of feed.trips) {
        const seq: number[] = [];
        const canAlightAt: boolean[] = [];
        trip.stops.forEach((x, i) => {
          seq.push(stopIndex.get(`${ns}:${feed.stopIds[x]}`) ?? -1);
          canAlightAt.push(accessFromCode((trip.access[i]! >> 2) & 3) !== "none");
        });
        const sig = seq.map((v, i) => (canAlightAt[i] ? v : `~${v}`)).join(",");
        if (seen.has(sig)) continue;
        seen.add(sig);
        const later = new Set<number>();
        for (let i = seq.length - 1; i >= 0; i--) {
          const st = seq[i]!;
          if (st < 0) continue;
          if (later.size) {
            let set = continuesTo.get(st);
            if (!set) continuesTo.set(st, (set = new Set()));
            for (const c of later) set.add(c);
          }
          if (canAlightAt[i] && stops[st]!.complex >= 0) later.add(stops[st]!.complex);
        }
      }
    }
  }

  const transfers: Transfer[] = [];
  const addTransfer = (a: number, b: number, kind: Transfer["kind"], walkSec: number, source: string) => {
    if (forbidden.has(`${a}>${b}`)) return;
    // Same stop: the 5-minute floor. Different stops: the walk (+ the rider's extra time, per search).
    let requiredSec = a === b ? rules.floorSec : walkSec;
    let rule = a === b ? "floor" : "walk";
    const consider = (sec: number, why: string) => {
      if (sec > requiredSec) {
        requiredSec = sec;
        rule = why;
      }
    };
    for (const r of pairRuleFor(a, b)) {
      consider(r.minSec ?? 0, r.id);
      if (r.walkPlusSec !== undefined) consider(walkSec + r.walkPlusSec, r.id);
    }
    const target = stops[b]!.complex;
    if (rules.earlyAlightSlackSec && target !== stops[a]!.complex && continuesTo.get(a)?.has(target)) consider(walkSec + rules.earlyAlightSlackSec, "early-alight");
    consider(feedMin.get(`${a}>${b}`) ?? 0, "feed-min");
    transfers.push({ from: a, to: b, walkSec, requiredSec, kind, source, rule });
  };

  for (let a = 0; a < stops.length; a++) {
    addTransfer(a, a, "same-stop", 0, "same-stop");
    const sa = stops[a]!;
    for (let b = 0; b < stops.length; b++) {
      if (a === b) continue;
      const sb = stops[b]!;
      const key = `${a}>${b}`;
      const curatedW = curatedWalk.get(key);
      const sameComplex = sa.complex === sb.complex;
      const dist = haversineM(sa.lat, sa.lon, sb.lat, sb.lon);
      // A curated walk over an MTA in-system transfer (transfers.txt) stays behind the fare gates.
      if (curatedW) addTransfer(a, b, sameComplex || feedMin.has(key) ? "in-station" : "street", curatedW.walkSec, curatedW.source);
      else if (feedMin.has(key)) addTransfer(a, b, "in-station", Math.min(feedMin.get(key)!, estimateWalkSec(dist)), "feed");
      else if (sameComplex) addTransfer(a, b, "in-station", estimateWalkSec(dist), "estimate");
      else if (dist <= STREET_RADIUS_M) addTransfer(a, b, "street", estimateWalkSec(dist), "estimate");
    }
  }

  const network: Network = {
    version: "",
    builtAt: "",
    agencies: AGENCIES,
    stops,
    complexes,
    routes,
    transfers,
    floorSec: rules.floorSec,
    walkSlackSec: rules.walkSlackSec ?? 0,
    feeds: feedMeta,
  };
  return { network, stopIndex, routeIndex, warnings, errors };
}
