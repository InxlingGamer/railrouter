/**
 * Realtime relay. Pass-through only (ADR-001/003 #14): no decoding here, so the free tier's
 * 10 ms CPU limit is respected. Upstream responses are edge-cached for CACHE_SEC so each feed is
 * fetched from the agency at most once per CACHE_SEC per Cloudflare location, however many
 * people use the app. Clients request every feed they need in ONE call (/rt?feeds=a,b,c).
 */

import boardCodes from "./board-codes.json";

export const CACHE_SEC = 20;
export const RT_REQUESTS_PER_MINUTE = 30;
/** Generous for 0.1–1 MiB feeds, but bounds each part of a 16-feed frame. */
export const RT_BODY_MAX_BYTES = 2 * 1024 * 1024;
export const LOGIN_BODY_MAX_BYTES = 16 * 1024;
export const ERROR_BODY_MAX_BYTES = 512;

const NJT_BOARD_CODES = new Set(boardCodes.njtRail);
const HBLR_BOARD_CODES = new Set(boardCodes.hblr);

const MTA = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/";

/** Allow-listed upstream feeds. Anything not here is rejected — the relay is not an open proxy. */
export const FEEDS: Record<string, { url: string; type: "protobuf" | "json" }> = {
  lirr: { url: `${MTA}lirr%2Fgtfs-lirr`, type: "protobuf" },
  // NYCT v2 feeds (MTA, 2026-10): v1 mishandles the fall-back DST hour on some lines and retires in 2027.
  "subway-1234567": { url: `${MTA}nyct-v2%2Fgtfs`, type: "protobuf" },
  "subway-ace": { url: `${MTA}nyct-v2%2Fgtfs-ace`, type: "protobuf" },
  "subway-bdfm": { url: `${MTA}nyct-v2%2Fgtfs-bdfm`, type: "protobuf" },
  "subway-g": { url: `${MTA}nyct-v2%2Fgtfs-g`, type: "protobuf" },
  "subway-jz": { url: `${MTA}nyct-v2%2Fgtfs-jz`, type: "protobuf" },
  "subway-nqrw": { url: `${MTA}nyct-v2%2Fgtfs-nqrw`, type: "protobuf" },
  "subway-l": { url: `${MTA}nyct-v2%2Fgtfs-l`, type: "protobuf" },
  "subway-si": { url: `${MTA}nyct-v2%2Fgtfs-si`, type: "protobuf" },
  path: { url: "https://www.panynj.gov/bin/portauthority/ridepath.json", type: "json" },
  "subway-alerts": { url: `${MTA}camsys%2Fsubway-alerts`, type: "protobuf" },
  "lirr-alerts": { url: `${MTA}camsys%2Flirr-alerts`, type: "protobuf" },
};

/**
 * Durable store shared by every Cloudflare location (Workers KV in production). NJT rate-limits
 * logins, so its ~24 h tokens must survive cache eviction and be shared across locations.
 */
export interface TokenStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Durable Object namespace (fetch interface) of the `NjtLogin` login coordinator. */
export interface LoginNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> };
}

export interface Env {
  ALLOWED_ORIGINS: string;
  NJT_USERNAME?: string;
  NJT_PASSWORD?: string;
  NJT_TOKENS?: TokenStore;
  /** When bound, every NJT login goes through this single coordinator (see LoginCoordinator). */
  NJT_LOGIN?: LoginNamespace;
  /** Shared secret for /static (the data workflow); unset → /static is disabled. */
  STATIC_KEY?: string;
}

export interface Deps {
  fetch: typeof fetch;
  cache: { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> };
  now: () => number;
}

interface Fetched {
  name: string;
  status: number;
  fetchedAt: number;
  body: Uint8Array<ArrayBuffer>;
}

/**
 * NJ TRANSIT developer API (credentials are Worker secrets). Only these read-only calls exist:
 *   njt-rail            rail GTFS-RT trip updates
 *   njt-alerts          rail GTFS-RT service alerts
 *   njt-board-XX        RailData departure board for station code XX (tracks, status)
 *   hblr-board-<code>   HBLR departure board for a light-rail stop code
 */
const NJT = {
  rail: { base: "https://raildata.njtransit.com/api/TrainData", token: "getToken" },
  railgtfs: { base: "https://raildata.njtransit.com/api/GTFSRT", token: "getToken" },
  busdv: { base: "https://pcsdata.njtransit.com/api/BUSDV2", token: "authenticateUser" },
  busgtfs: { base: "https://pcsdata.njtransit.com/api/GTFSG2", token: "authenticateUser" },
} as const;
type NjtApi = keyof typeof NJT;
/**
 * NJT allows ~10 logins per API per day, so a token is used until NJT rejects it ("Invalid token."),
 * not renewed on a timer. This TTL only drops a token nobody has used for a week.
 */
const TOKEN_KEEP_SEC = 7 * 86400;
/** After a login attempt, no location tries again for this long, doubling per consecutive failure. */
export const LOGIN_COOLDOWN_SEC = 600;
export const LOGIN_COOLDOWN_MAX_SEC = 3600;
/** How long a run of failed logins is remembered (backoff level and the reason shown in 502s). */
const LOGIN_FAILURES_KEEP_SEC = 86400;
/** Per-isolate copy of the KV token; expiry rechecks KV, never forces a login. */
export const TOKEN_MEMORY_CACHE_SEC = 300;

/**
 * Static GTFS for the data workflow, served with the relay's stored tokens so CI never logs in
 * itself (NJT allows ~10 logins per API per day; separate logins also compete with the relay's).
 */
export const STATIC: Record<string, { api: NjtApi; endpoint: string }> = {
  "njt-rail-gtfs": { api: "railgtfs", endpoint: "getGTFS" },
  "njt-hblr-gtfs": { api: "busgtfs", endpoint: "getGTFS" },
};

interface Upstream {
  njt?: { api: NjtApi; endpoint: string; fields: Record<string, string> };
  url?: string;
}

export function upstreamFor(name: string): Upstream | undefined {
  if (Object.hasOwn(FEEDS, name)) return { url: FEEDS[name]!.url };
  if (name === "njt-rail") return { njt: { api: "railgtfs", endpoint: "getTripUpdates", fields: {} } };
  if (name === "njt-alerts") return { njt: { api: "railgtfs", endpoint: "getAlerts", fields: {} } };
  const board = /^njt-board-([A-Z0-9]{2})$/.exec(name);
  if (board && NJT_BOARD_CODES.has(board[1]!)) return { njt: { api: "rail", endpoint: "getTrainSchedule", fields: { station: board[1]! } } };
  const hblr = /^hblr-board-([A-Z0-9 .']{2,10})$/.exec(name);
  if (hblr && HBLR_BOARD_CODES.has(hblr[1]!)) return { njt: { api: "busdv", endpoint: "getBusDV", fields: { stop: hblr[1]!, direction: "", route: "", IP: "" } } };
  return undefined;
}

/**
 * Token lookup: isolate memory → KV → login. A login happens only when no stored token exists (or NJT
 * rejected the stored one) and no location is inside the login cooldown, which doubles per
 * consecutive failure (LOGIN_COOLDOWN_SEC … LOGIN_COOLDOWN_MAX_SEC).
 */
async function njtToken(api: NjtApi, env: Env, deps: Deps, rejected?: string): Promise<string | undefined> {
  const state = tokenState(env, deps);
  const hit = state.tokens.get(api);
  if (hit && hit.token !== rejected && hit.until > deps.now()) return hit.token;
  state.tokens.delete(api);
  // Share the entire lookup, including a missing KV token and any subsequent login.
  const inFlight = state.pending.get(api);
  if (inFlight) {
    const token = await inFlight;
    if (token !== rejected || rejected === undefined) return token;
    return njtToken(api, env, deps, rejected);
  }
  const pending = (async () => {
    const stored = await env.NJT_TOKENS?.get(`njt-token-${api}`);
    // Another location may have replaced a rejected token. Reuse it without a login, unless a
    // coordinator exists: then every rejection goes to it, so it learns which tokens are dead (C28).
    const token = stored && stored !== rejected && !(env.NJT_LOGIN && rejected) ? stored
      : env.NJT_LOGIN ? await coordinatedToken(api, env.NJT_LOGIN, rejected) : await login(api, env, deps);
    if (token) state.tokens.set(api, { token, until: deps.now() + 1000 * (env.NJT_TOKENS ? TOKEN_MEMORY_CACHE_SEC : TOKEN_KEEP_SEC) });
    return token;
  })().finally(() => state.pending.delete(api));
  state.pending.set(api, pending);
  return pending;
}

interface TokenState {
  tokens: Map<NjtApi, { token: string; until: number }>;
  pending: Map<NjtApi, Promise<string | undefined>>;
}
// Scope to the binding (or Cache API without KV), keeping independent environments separate.
const tokenStates = new WeakMap<object, TokenState>();
function tokenState(env: Env, deps: Deps): TokenState {
  const key = env.NJT_TOKENS ?? deps.cache;
  let state = tokenStates.get(key);
  if (!state) tokenStates.set(key, (state = { tokens: new Map(), pending: new Map() }));
  return state;
}

/**
 * Ask the coordinator for a token. Fails closed: if the coordinator can't be reached, no isolate logs
 * in on its own (an uncoordinated login could spend NJT's daily budget, which takes live data down
 * until midnight ET).
 */
async function coordinatedToken(api: NjtApi, ns: LoginNamespace, rejected: string | undefined): Promise<string | undefined> {
  try {
    const res = await ns.get(ns.idFromName("njt-login")).fetch("https://njt-login/token", {
      method: "POST",
      body: JSON.stringify({ api, rejected: rejected ?? null }),
    });
    if (!res.ok) return undefined;
    const { token } = (await res.json()) as { token?: unknown };
    return typeof token === "string" && token ? token : undefined;
  } catch {
    return undefined;
  }
}

/** Durable Object storage (the subset the coordinator uses). */
export interface CoordinatorStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

/**
 * F16 / C19 S3: the only place NJT logins happen when `NJT_LOGIN` is bound. It runs as one Durable
 * Object instance worldwide, so unlike the KV lock (eventually consistent: isolates in different
 * locations could all see "no lock" and all log in) it serializes logins: one in-flight lookup per
 * API, and a caller whose token was rejected gets the replacement another caller already obtained.
 * Cooldown/backoff (LOGIN_COOLDOWN_SEC doubling to LOGIN_COOLDOWN_MAX_SEC) and the list of rejected
 * tokens are kept in its own strongly consistent storage; `login()` still records failure reasons in KV.
 */
export class LoginCoordinator {
  private readonly pending = new Map<NjtApi, Promise<string | undefined>>();
  constructor(private readonly storage: CoordinatorStorage, private readonly env: Env, private readonly deps: Deps) {}

  async fetch(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => ({}))) as { api?: unknown; rejected?: unknown };
    if (typeof body.api !== "string" || !Object.hasOwn(NJT, body.api)) return new Response("bad request", { status: 400 });
    const token = await this.token(body.api as NjtApi, typeof body.rejected === "string" ? body.rejected : undefined);
    return new Response(JSON.stringify({ token: token ?? null }), { headers: { "content-type": "application/json" } });
  }

  async token(api: NjtApi, rejected?: string): Promise<string | undefined> {
    // Remember rejections durably, so a token NJT refused never cycles back (C28 finding 2).
    if (rejected) await this.markRejected(api, rejected);
    for (let inFlight = this.pending.get(api); inFlight; inFlight = this.pending.get(api)) {
      const token = await inFlight;
      // A lookup that started before this caller's rejection may return the rejected token: look again.
      if (token === undefined || token !== rejected) return token;
    }
    const lookup = (async () => {
      const now = this.deps.now();
      const dead = new Set((await this.storage.get<string[]>(`rejected:${api}`)) ?? []);
      const saved = await this.storage.get<{ token: string; at: number }>(`token:${api}`);
      if (saved && !dead.has(saved.token) && now - saved.at < TOKEN_KEEP_SEC * 1000) return saved.token;
      // KV may hold a newer token (e.g. reseeded by hand, or from before the coordinator existed).
      const stored = await this.env.NJT_TOKENS?.get(`njt-token-${api}`);
      if (stored && !dead.has(stored)) {
        await this.storage.put(`token:${api}`, { token: stored, at: now });
        return stored;
      }
      // Admission control lives here, not in KV: KV is eventually consistent and caches "missing"
      // reads, so a lock or failure count written there may be invisible to the next lookup (C28
      // finding 1). The window is set before contacting NJT and kept after a success, as before.
      const gate = (await this.storage.get<{ retryAt: number; failures: number }>(`gate:${api}`)) ?? { retryAt: 0, failures: 0 };
      if (now < gate.retryAt) return undefined;
      const retryAt = now + 1000 * Math.min(LOGIN_COOLDOWN_MAX_SEC, LOGIN_COOLDOWN_SEC * 2 ** gate.failures);
      await this.storage.put(`gate:${api}`, { retryAt, failures: gate.failures });
      const fresh = await login(api, this.env, this.deps);
      await this.storage.put(`gate:${api}`, { retryAt, failures: fresh ? 0 : gate.failures + 1 });
      if (fresh) await this.storage.put(`token:${api}`, { token: fresh, at: now });
      return fresh;
    })().finally(() => this.pending.delete(api));
    this.pending.set(api, lookup);
    return lookup;
  }

  private async markRejected(api: NjtApi, token: string): Promise<void> {
    const list = (await this.storage.get<string[]>(`rejected:${api}`)) ?? [];
    if (!list.includes(token)) await this.storage.put(`rejected:${api}`, [...list, token].slice(-8));
  }
}

async function login(api: NjtApi, env: Env, deps: Deps): Promise<string | undefined> {
  if (!env.NJT_USERNAME || !env.NJT_PASSWORD) return undefined; // stored tokens only (e.g. the dev relay)
  const kvKey = `njt-token-${api}`;
  const lockKey = `njt-login-attempt-${api}`;
  const lockReq = new Request(`https://relay.cache/${lockKey}`);
  const locked = env.NJT_TOKENS ? await env.NJT_TOKENS.get(lockKey) : await deps.cache.match(lockReq);
  if (locked) return undefined;
  const failKey = `njt-login-failed-${api}`;
  const failures = env.NJT_TOKENS ? (JSON.parse((await env.NJT_TOKENS.get(failKey)) ?? "{}") as { count?: number }).count ?? 0 : 0;
  const cooldown = Math.min(LOGIN_COOLDOWN_MAX_SEC, LOGIN_COOLDOWN_SEC * 2 ** failures);
  if (env.NJT_TOKENS) await env.NJT_TOKENS.put(lockKey, String(deps.now()), { expirationTtl: cooldown });
  else await deps.cache.put(lockReq, new Response("1", { headers: { "cache-control": `private, max-age=${cooldown}` } }));
  const failed = async (category: string, httpStatus?: number) => {
    await env.NJT_TOKENS?.put(failKey, JSON.stringify({ count: failures + 1, category, httpStatus, at: new Date(deps.now()).toISOString() }), { expirationTtl: LOGIN_FAILURES_KEEP_SEC });
    return undefined;
  };
  const form = new FormData();
  form.set("username", env.NJT_USERNAME!);
  form.set("password", env.NJT_PASSWORD!);
  let res: Response;
  try {
    res = await deps.fetch(`${NJT[api].base}/${NJT[api].token}`, { method: "POST", body: form, signal: AbortSignal.timeout(8000) });
  } catch {
    return failed("request failed");
  }
  if (!res.ok) {
    await readBody(res, ERROR_BODY_MAX_BYTES, true).catch(() => {});
    return failed("refused", res.status);
  }
  let text: string;
  try {
    text = new TextDecoder().decode(await readBody(res, LOGIN_BODY_MAX_BYTES));
  } catch (e) {
    return failed(e instanceof RelayFailure ? "response too large" : "request failed", res.status);
  }
  let json: { UserToken?: string; Authenticated?: string } = {};
  try {
    json = JSON.parse(text) as typeof json;
    if (!json || typeof json !== "object") json = {};
  } catch {}
  // Never store or echo a token in the failure reason; failures carry no token.
  if (typeof json.UserToken !== "string" || !json.UserToken || json.Authenticated === "False") return failed("refused", res.status);
  await env.NJT_TOKENS?.put(kvKey, json.UserToken, { expirationTtl: TOKEN_KEEP_SEC });
  if (failures) await env.NJT_TOKENS?.delete(failKey);
  return json.UserToken;
}

class RelayFailure extends Error {
  constructor(readonly status: number, category: string) { super(category); }
}

/** Bound bytes as they arrive, rather than buffering first and then truncating. */
async function readBody(res: Response, limit: number, prefixOnly = false): Promise<Uint8Array<ArrayBuffer>> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > limit - size && !prefixOnly) throw new RelayFailure(502, "upstream response too large");
      const chunk = value.subarray(0, limit - size);
      chunks.push(chunk);
      size += chunk.byteLength;
      if (prefixOnly && size === limit) break;
    }
  } finally {
    // Do not await cancellation: an upstream tee may wait on another branch.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function loginUnavailable(api: NjtApi, env: Env): Promise<never> {
  const last = JSON.parse((await env.NJT_TOKENS?.get(`njt-login-failed-${api}`)) ?? "{}") as { category?: string; httpStatus?: number };
  // Ignore legacy raw reasons, and accept only known categories and numeric HTTP statuses.
  const status = Number.isInteger(last.httpStatus) && last.httpStatus! >= 100 && last.httpStatus! <= 599 ? last.httpStatus : undefined;
  const why = last.category === "refused" && status ? `NJT login refused (HTTP ${status})`
    : last.category === "request failed" ? "NJT login request failed (network/timeout)"
    : last.category === "response too large" ? "NJT login response too large" : "NJT login unavailable (cooling down)";
  throw new RelayFailure(502, why);
}

async function callNjt(up: NonNullable<Upstream["njt"]>, env: Env, deps: Deps, timeoutMs = 8000): Promise<Response> {
  const call = async (token: string) => {
    const form = new FormData();
    form.set("token", token);
    for (const [k, v] of Object.entries(up.fields)) form.set(k, v);
    return deps.fetch(`${NJT[up.api].base}/${up.endpoint}`, { method: "POST", body: form, signal: AbortSignal.timeout(timeoutMs) });
  };
  const token = await njtToken(up.api, env, deps);
  if (!token) return loginUnavailable(up.api, env);
  /** NJT rejects tokens with HTTP 500 on rail APIs, HTTP 200 JSON on BUSDV2. */
  const checked = async (res: Response, usedToken: string): Promise<Response> => {
    if (res.ok && !res.headers.get("content-type")?.includes("json")) return res; // protobuf/zip stay streamed
    const bytes = await readBody(res, res.ok ? RT_BODY_MAX_BYTES : ERROR_BODY_MAX_BYTES, !res.ok);
    if (/invalid token/i.test(new TextDecoder().decode(bytes.subarray(0, ERROR_BODY_MAX_BYTES)))) {
      const state = tokenState(env, deps);
      if (state.tokens.get(up.api)?.token === usedToken) state.tokens.delete(up.api);
      throw new RelayFailure(401, "NJT token rejected");
    }
    return new Response(res.ok ? bytes : null, { status: res.status, headers: res.headers });
  };
  try {
    return await checked(await call(token), token);
  } catch (e) {
    if (!(e instanceof RelayFailure) || e.status !== 401) throw e;
  }
  // Only a rejected token is worth a login; other NJT failures keep their status. With a coordinator,
  // a second rejection is reported too (it may have handed out an older token that is also dead), so
  // it can renew; its cooldown still bounds logins (C28 finding 2).
  let used = token;
  for (let renewals = env.NJT_LOGIN ? 2 : 1; renewals > 0; renewals--) {
    const renewed = await njtToken(up.api, env, deps, used);
    if (!renewed) return loginUnavailable(up.api, env);
    try {
      return await checked(await call(renewed), renewed);
    } catch (e) {
      if (!(e instanceof RelayFailure) || e.status !== 401 || renewals === 1) throw e;
      used = renewed;
    }
  }
  throw new RelayFailure(401, "NJT token rejected");
}

async function getFeed(name: string, env: Env, deps: Deps): Promise<Fetched> {
  const up = upstreamFor(name)!;
  const key = new Request(`https://relay.cache/${encodeURIComponent(name)}`);
  const hit = await deps.cache.match(key);
  if (hit) {
    return { name, status: hit.status, fetchedAt: Number(hit.headers.get("x-fetched-at") ?? 0), body: new Uint8Array(await hit.arrayBuffer()) };
  }
  let status = 502;
  let body: Uint8Array<ArrayBuffer> = new Uint8Array();
  try {
    const res = up.njt ? await callNjt(up.njt, env, deps) : await deps.fetch(up.url!, { headers: { "user-agent": "RailRouter/0.1 (personal journey planner)" }, signal: AbortSignal.timeout(8000) });
    status = res.status;
    if (res.ok) body = await readBody(res, RT_BODY_MAX_BYTES);
    else {
      void res.body?.cancel().catch(() => {}); // No upstream error text is needed here.
      body = new TextEncoder().encode(`upstream HTTP ${status}`);
    }
  } catch (e) {
    status = e instanceof RelayFailure ? e.status : 504;
    body = new TextEncoder().encode(e instanceof RelayFailure ? e.message : "upstream timeout");
  }
  const fetchedAt = deps.now();
  if (status === 200) {
    await deps.cache.put(key, new Response(body, { headers: { "cache-control": `public, max-age=${CACHE_SEC}`, "x-fetched-at": String(fetchedAt) } }));
  }
  return { name, status, fetchedAt, body };
}

/**
 * Frame several feeds in one binary response without transforming them:
 *   "RRRT" u8 version, u8 count, then per feed:
 *   u8 nameLen, name (utf-8), u16 status, f64 fetchedAt (ms), u32 byteLength, bytes
 * Little-endian. Cheap to build (copies only) and trivial to parse in the browser.
 */
export function frame(parts: Fetched[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const names = parts.map((p) => enc.encode(p.name));
  const size = 4 + 2 + parts.reduce((n, p, i) => n + 1 + names[i]!.length + 2 + 8 + 4 + p.body.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(enc.encode("RRRT"), 0);
  let o = 4;
  view.setUint8(o++, 1);
  view.setUint8(o++, parts.length);
  parts.forEach((p, i) => {
    view.setUint8(o++, names[i]!.length);
    out.set(names[i]!, o);
    o += names[i]!.length;
    view.setUint16(o, p.status, true);
    o += 2;
    view.setFloat64(o, p.fetchedAt, true);
    o += 8;
    view.setUint32(o, p.body.length, true);
    o += 4;
    out.set(p.body, o);
    o += p.body.length;
  });
  return out;
}

export function parseFrame(bytes: Uint8Array<ArrayBuffer>): Fetched[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  if (dec.decode(bytes.subarray(0, 4)) !== "RRRT") throw new Error("Not a RailRouter relay frame");
  let o = 5;
  const count = view.getUint8(o++);
  const out: Fetched[] = [];
  for (let i = 0; i < count; i++) {
    const n = view.getUint8(o++);
    const name = dec.decode(bytes.subarray(o, o + n));
    o += n;
    const status = view.getUint16(o, true);
    o += 2;
    const fetchedAt = view.getFloat64(o, true);
    o += 8;
    const len = view.getUint32(o, true);
    o += 4;
    out.push({ name, status, fetchedAt, body: bytes.slice(o, o + len) });
    o += len;
  }
  return out;
}

/** Per-location, best-effort budget: Cache API counters can be evicted and updates are not atomic. No KV writes. */
async function withinRtBudget(req: Request, deps: Deps): Promise<boolean> {
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  const minute = Math.floor(deps.now() / 60_000);
  const key = new Request(`https://relay.cache/rt-budget/${encodeURIComponent(ip)}/${minute}`);
  const hit = await deps.cache.match(key);
  const count = hit ? Number(await hit.text()) : 0;
  if (count >= RT_REQUESTS_PER_MINUTE) return false;
  await deps.cache.put(key, new Response(String(count + 1), { headers: { "cache-control": "public, max-age=60" } }));
  return true;
}

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  const cors: Record<string, string> = { "x-content-type-options": "nosniff", vary: "origin", ...(allowed.includes(origin) ? { "access-control-allow-origin": origin } : {}) };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET", "access-control-max-age": "86400" } });
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405, headers: cors });
  if (url.pathname.startsWith("/static/")) return staticGtfs(url.pathname.slice("/static/".length), req, env, deps);
  if (url.pathname !== "/rt") return new Response("Not found", { status: 404, headers: cors });
  if (!origin || !allowed.includes(origin)) return new Response("Origin not allowed", { status: 403, headers: cors });

  const names = [...new Set((url.searchParams.get("feeds") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (names.length === 0 || names.length > 16) return new Response("Specify 1–16 feeds", { status: 400, headers: cors });
  const unknown = names.filter((n) => !upstreamFor(n));
  if (unknown.length) return new Response(`Unknown feeds: ${unknown.join(", ")}`, { status: 400, headers: cors });
  if (!await withinRtBudget(req, deps)) return new Response("Too many requests", { status: 429, headers: { ...cors, "retry-after": "60" } });

  const parts = await Promise.all(names.map((n) => getFeed(n, env, deps)));
  return new Response(frame(parts), {
    headers: { ...cors, "content-type": "application/octet-stream", "cache-control": "no-store", "x-relay": "railrouter" },
  });
}

/** Constant-time string comparison for the shared key. */
function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * GET /static/<name> with `authorization: Bearer <STATIC_KEY>`: stream an NJT static GTFS zip.
 * Not for browsers (no CORS), not cached; the body is piped through untouched (no CPU cost).
 */
async function staticGtfs(name: string, req: Request, env: Env, deps: Deps): Promise<Response> {
  const spec = Object.hasOwn(STATIC, name) ? STATIC[name] : undefined;
  const headers = { "x-content-type-options": "nosniff", "cache-control": "no-store" };
  const auth = req.headers.get("authorization") ?? "";
  if (!spec || !env.STATIC_KEY || !sameKey(auth, `Bearer ${env.STATIC_KEY}`)) return new Response("Not found", { status: 404, headers });
  try {
    const res = await callNjt({ api: spec.api, endpoint: spec.endpoint, fields: {} }, env, deps, 120_000);
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      return new Response(`upstream HTTP ${res.status}`, { status: res.status, headers });
    }
    return new Response(res.body, { headers: { ...headers, "content-type": "application/zip" } });
  } catch (e) {
    return new Response(e instanceof RelayFailure ? e.message : "upstream timeout", { status: e instanceof RelayFailure ? e.status : 504, headers });
  }
}
