import { describe, expect, it } from "vitest";
import boardCodes from "./board-codes.json";
import { CACHE_SEC, ERROR_BODY_MAX_BYTES, LOGIN_BODY_MAX_BYTES, LOGIN_COOLDOWN_MAX_SEC, LOGIN_COOLDOWN_SEC, RT_BODY_MAX_BYTES, RT_REQUESTS_PER_MINUTE, TOKEN_MEMORY_CACHE_SEC, LoginCoordinator, handle, parseFrame, upstreamFor, type CoordinatorStorage, type Deps } from "./relay.ts";

function deps(responses: Record<string, Response | Error>) {
  const store = new Map<string, Response>();
  const calls: string[] = [];
  let clock = 1_000;
  const d: Deps = {
    fetch: (async (input: RequestInfo | URL) => {
      const u = String(input);
      calls.push(u);
      const r = Object.entries(responses).find(([k]) => u.includes(k))?.[1];
      if (!r) throw new Error("unexpected " + u);
      if (r instanceof Error) throw r;
      return r.clone();
    }) as typeof fetch,
    cache: {
      match: async (req) => store.get(req.url)?.clone(),
      put: async (req, res) => void store.set(req.url, res),
    },
    now: () => clock,
  };
  return { d, calls, advance: (ms: number) => (clock += ms) };
}

const env = { ALLOWED_ORIGINS: "http://localhost:3000,https://railrouter.app,https://railrouter.pages.dev" };
const req = (q: string, origin = "http://localhost:3000") => new Request(`https://rt.example/rt?feeds=${q}`, { headers: { origin } });

describe("NJ TRANSIT via relay", () => {
  const njtEnv = { ...env, NJT_USERNAME: "user", NJT_PASSWORD: "pw" };
  it("logs in once, caches the token and serves boards", async () => {
    let tokens = 0;
    const { d, calls } = deps({});
    d.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      calls.push(u);
      if (u.endsWith("/getToken")) {
        tokens++;
        return new Response(JSON.stringify({ Authenticated: "True", UserToken: "tok" }));
      }
      const form = init?.body as FormData;
      expect(form.get("token")).toBe("tok");
      if (u.endsWith("/getTrainSchedule")) return new Response(JSON.stringify({ STATION_2CHAR: form.get("station"), ITEMS: [] }));
      if (u.endsWith("/getTripUpdates")) return new Response(new Uint8Array([8, 1]));
      throw new Error("unexpected " + u);
    }) as typeof fetch;
    const parts = parseFrame(new Uint8Array(await (await handle(req("njt-rail,njt-board-HB"), njtEnv, d)).arrayBuffer()));
    expect(parts.map((p) => [p.name, p.status])).toEqual([["njt-rail", 200], ["njt-board-HB", 200]]);
    expect(tokens).toBe(2); // GTFS-RT and RailData are separate NJT APIs, each with its own token
    // A board for another station reuses the cached RailData token.
    await handle(req("njt-board-NP"), njtEnv, d);
    expect(tokens).toBe(2);
    void calls;
  });

  /** In-memory stand-in for Workers KV (ignores expiry; tests clear keys explicitly, TTLs are recorded). */
  const kv = () => {
    const m = new Map<string, string>();
    const ttl = new Map<string, number | undefined>();
    return {
      m,
      ttl,
      store: {
        get: async (k: string) => m.get(k) ?? null,
        put: async (k: string, v: string, o?: { expirationTtl?: number }) => void (m.set(k, v), ttl.set(k, o?.expirationTtl)),
        delete: async (k: string) => void m.delete(k),
      },
    };
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  /**
   * NJT stub: counts logins; data calls succeed only with the currently valid token. A bad token is
   * answered as NJT does (probed 2026-10-12): HTTP 500 "Invalid token." on rail APIs, HTTP 200 on BUSDV2.
   */
  const njtStub = (d: Deps, opts: { valid: () => string; loginOk?: () => boolean; dataError?: () => Response | undefined }) => {
    let logins = 0;
    d.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.endsWith("/getToken") || u.endsWith("/authenticateUser")) {
        logins++;
        if (opts.loginOk && !opts.loginOk()) return json({ Authenticated: "False", errorMessage: "Too many logins" });
        return json({ Authenticated: "True", UserToken: opts.valid() });
      }
      const failure = opts.dataError?.();
      if (failure) return failure;
      if ((init?.body as FormData).get("token") === opts.valid()) return json({ ITEMS: [] });
      return u.includes("/BUSDV2/") ? json({ message: { message: "invalid token" }, DVTrip: null }) : json({ errorMessage: "Invalid token." }, 500);
    }) as typeof fetch;
    return { logins: () => logins };
  };
  const statusOf = async (r: Response) => parseFrame(new Uint8Array(await r.arrayBuffer()))[0]!;

  it("uses a token stored in KV without logging in, across locations", async () => {
    const { store } = kv();
    await store.put("njt-token-rail", "seeded");
    const a = deps({});
    const b = deps({}); // a second Cloudflare location: its own edge cache, same KV
    const sa = njtStub(a.d, { valid: () => "seeded" });
    const sb = njtStub(b.d, { valid: () => "seeded" });
    const e = { ...njtEnv, NJT_TOKENS: store };
    expect((await statusOf(await handle(req("njt-board-NP"), e, a.d))).status).toBe(200);
    expect((await statusOf(await handle(req("njt-board-EZ"), e, b.d))).status).toBe(200);
    expect(sa.logins() + sb.logins()).toBe(0);
  });

  it("logs in at most once per cooldown when logins fail, and reports why", async () => {
    const { store } = kv();
    const { d, advance } = deps({});
    const s = njtStub(d, { valid: () => "t", loginOk: () => false });
    const e = { ...njtEnv, NJT_TOKENS: store };
    const first = await statusOf(await handle(req("njt-board-NP"), e, d));
    expect(first.status).toBe(502);
    expect(new TextDecoder().decode(first.body)).toBe("NJT login refused (HTTP 200)");
    for (let i = 0; i < 5; i++) await handle(req("njt-board-NP"), e, d);
    expect(s.logins()).toBe(1);
    void advance;
  });

  it("keeps a token until NJT rejects it (no timed renewal)", async () => {
    const { ttl, store } = kv();
    const { d } = deps({});
    const s = njtStub(d, { valid: () => "t" });
    await handle(req("njt-board-NP"), { ...njtEnv, NJT_TOKENS: store }, d);
    expect(s.logins()).toBe(1);
    expect(ttl.get("njt-token-rail")).toBeGreaterThanOrEqual(7 * 86400);
  });

  it("does not spend a login on NJT errors other than a rejected token", async () => {
    const { store } = kv();
    await store.put("njt-token-rail", "t");
    const { d } = deps({});
    const s = njtStub(d, { valid: () => "t", dataError: () => json({ errorMessage: "Internal error" }, 500) });
    const part = await statusOf(await handle(req("njt-board-NP"), { ...njtEnv, NJT_TOKENS: store }, d));
    expect(part.status).toBe(500);
    expect(s.logins()).toBe(0);
  });

  it("detects a rejected HBLR token although BUSDV2 answers 200, and logs in once", async () => {
    const { m, store } = kv();
    await store.put("njt-token-busdv", "stale");
    const { d } = deps({});
    const s = njtStub(d, { valid: () => "fresh" });
    const part = await statusOf(await handle(req(`hblr-board-${boardCodes.hblr[0]}`), { ...njtEnv, NJT_TOKENS: store }, d));
    expect(part.status).toBe(200);
    expect(new TextDecoder().decode(part.body)).not.toMatch(/invalid token/i);
    expect(m.get("njt-token-busdv")).toBe("fresh");
    expect(s.logins()).toBe(1);
  });

  it("reports a rejected token as unavailable when no new login is possible, never as data", async () => {
    const { store } = kv();
    await store.put("njt-token-busdv", "stale");
    const { d } = deps({});
    njtStub(d, { valid: () => "fresh", loginOk: () => false });
    const part = await statusOf(await handle(req(`hblr-board-${boardCodes.hblr[0]}`), { ...njtEnv, NJT_TOKENS: store }, d));
    expect(part.status).toBe(502);
    expect(new TextDecoder().decode(part.body)).toBe("NJT login refused (HTTP 200)");
  });

  it("doubles the login cooldown per consecutive failure up to the cap, and resets it on success", async () => {
    const { m, ttl, store } = kv();
    const { d } = deps({});
    let ok = false;
    const s = njtStub(d, { valid: () => "t", loginOk: () => ok });
    const e = { ...njtEnv, NJT_TOKENS: store };
    const cooldowns: (number | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      await handle(req("njt-board-NP"), e, d);
      cooldowns.push(ttl.get("njt-login-attempt-rail"));
      m.delete("njt-login-attempt-rail"); // the cooldown expiring
    }
    expect(cooldowns).toEqual([LOGIN_COOLDOWN_SEC, 2 * LOGIN_COOLDOWN_SEC, 4 * LOGIN_COOLDOWN_SEC, LOGIN_COOLDOWN_MAX_SEC, LOGIN_COOLDOWN_MAX_SEC]);
    ok = true;
    expect((await statusOf(await handle(req("njt-board-NP"), e, d))).status).toBe(200);
    expect(m.has("njt-login-failed-rail")).toBe(false);
    expect(s.logins()).toBe(6);
  });

  it("replaces a rejected stored token with one new login, then reuses it", async () => {
    const { m, store } = kv();
    await store.put("njt-token-rail", "stale");
    const { d } = deps({});
    const s = njtStub(d, { valid: () => "new" });
    const e = { ...njtEnv, NJT_TOKENS: store };
    expect((await statusOf(await handle(req("njt-board-NP"), e, d))).status).toBe(200);
    expect(m.get("njt-token-rail")).toBe("new");
    await handle(req("njt-board-HB"), e, d);
    expect(s.logins()).toBe(1);
  });

  describe("login coordinator (F16)", () => {
    /** In-memory stand-in for Durable Object storage. */
    const memoryStorage = (): CoordinatorStorage => {
      const m = new Map<string, unknown>();
      return { get: async <T>(k: string) => m.get(k) as T | undefined, put: async (k, v) => void m.set(k, v) };
    };
    /**
     * N isolates in different locations: each has its own edge cache, memory and a KV view that lags
     * (eventual consistency: it keeps returning what it read first, so it never sees another
     * location's lock or new token). All share the real KV map and one NJT counter.
     */
    const isolates = (n: number, valid: () => string, seed?: string) => {
      const shared = kv();
      if (seed) shared.m.set("njt-token-rail", seed);
      const master = deps({});
      const stub = njtStub(master.d, { valid });
      const views = Array.from({ length: n }, () => {
        const seen = new Map<string, string | null>();
        const lagging = {
          get: async (k: string) => (seen.has(k) ? seen.get(k)! : (seen.set(k, shared.m.get(k) ?? null), shared.m.get(k) ?? null)),
          put: shared.store.put,
          delete: shared.store.delete,
        };
        const d = deps({}).d;
        d.fetch = master.d.fetch;
        return { d, kv: lagging };
      });
      const coordinator = new LoginCoordinator(memoryStorage(), { ...njtEnv, NJT_TOKENS: shared.store }, master.d);
      let reachable = true;
      const ns = {
        idFromName: (name: string) => name,
        get: () => ({ fetch: async (u: string, init?: RequestInit) => { if (!reachable) throw new Error("unreachable"); return coordinator.fetch(new Request(u, init)); } }),
      };
      return { shared, stub, views, ns, coordinator, cut: () => (reachable = false) };
    };
    const all = (t: ReturnType<typeof isolates>, withCoordinator: boolean) =>
      Promise.all(t.views.map(async (v) => (await statusOf(await handle(req("njt-board-NP"), { ...njtEnv, NJT_TOKENS: v.kv, ...(withCoordinator ? { NJT_LOGIN: t.ns } : {}) }, v.d))).status));

    it("models the race: without the coordinator, simultaneous cold isolates each log in", async () => {
      const t = isolates(12, () => "fresh");
      expect(await all(t, false)).toEqual(Array(12).fill(200));
      expect(t.stub.logins()).toBeGreaterThan(1);
    });

    it("logs in once for 12 simultaneous cold isolates", async () => {
      const t = isolates(12, () => "fresh");
      expect(await all(t, true)).toEqual(Array(12).fill(200));
      expect(t.stub.logins()).toBe(1);
      expect(t.shared.m.get("njt-token-rail")).toBe("fresh");
    });

    it("replaces a token NJT rejected in every isolate at once with one login", async () => {
      const t = isolates(12, () => "fresh", "expired");
      expect(await all(t, true)).toEqual(Array(12).fill(200));
      expect(t.stub.logins()).toBe(1);
    });

    it("hands out a KV token newer than its own instead of logging in", async () => {
      const t = isolates(1, () => "reseeded", "reseeded");
      await t.coordinator.token("rail");
      expect(await t.coordinator.token("rail", "old-memory-token")).toBe("reseeded");
      expect(t.stub.logins()).toBe(0);
    });

    it("fails closed when the coordinator is unreachable (no uncoordinated login)", async () => {
      const t = isolates(3, () => "fresh");
      t.cut();
      expect(await all(t, true)).toEqual([502, 502, 502]);
      expect(t.stub.logins()).toBe(0);
    });

    it("keeps the login cooldown when NJT refuses", async () => {
      const shared = kv();
      const { d } = deps({});
      const s = njtStub(d, { valid: () => "t", loginOk: () => false });
      const c = new LoginCoordinator(memoryStorage(), { ...njtEnv, NJT_TOKENS: shared.store }, d);
      for (let i = 0; i < 5; i++) expect(await c.token("rail")).toBeUndefined();
      expect(s.logins()).toBe(1);
    });

    it("keeps the cooldown when KV hides its lock (negative caching), C28 finding 1", async () => {
      const shared = kv();
      // KV that never shows the lock or failure record back (cached "missing" reads).
      const blind = { ...shared.store, get: async (k: string) => (/login-(attempt|failed)/.test(k) ? null : shared.m.get(k) ?? null) };
      const { d, advance } = deps({});
      const s = njtStub(d, { valid: () => "t", loginOk: () => false });
      const c = new LoginCoordinator(memoryStorage(), { ...njtEnv, NJT_TOKENS: blind }, d);
      for (let i = 0; i < 5; i++) expect(await c.token("rail")).toBeUndefined();
      expect(s.logins()).toBe(1);
      advance(LOGIN_COOLDOWN_SEC * 1000 - 1);
      expect(await c.token("rail")).toBeUndefined();
      expect(s.logins()).toBe(1);
      advance(1); // first window over; the next one is doubled after a failure
      await c.token("rail");
      expect(s.logins()).toBe(2);
      advance(LOGIN_COOLDOWN_SEC * 1000);
      await c.token("rail");
      expect(s.logins()).toBe(2);
    });

    it("never hands back a token NJT rejected, even when its storage and KV disagree, C28 finding 2", async () => {
      // The coordinator saved token A; KV was later reseeded by hand with B; NJT now accepts neither.
      const shared = kv();
      shared.m.set("njt-token-rail", "B");
      const storage = memoryStorage();
      await storage.put("token:rail", { token: "A", at: 1_000 });
      const { d } = deps({});
      const stub = njtStub(d, { valid: () => "C" });
      const coordinator = new LoginCoordinator(storage, { ...njtEnv, NJT_TOKENS: shared.store }, d);
      const ns = { idFromName: (n: string) => n, get: () => ({ fetch: async (u: string, init?: RequestInit) => coordinator.fetch(new Request(u, init)) }) };
      const e = { ...njtEnv, NJT_TOKENS: shared.store, NJT_LOGIN: ns };
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) statuses.push((await statusOf(await handle(req("njt-board-NP"), e, d))).status);
      // Both dead tokens are reported within the first request, which then logs in once and succeeds.
      expect(statuses).toEqual([200, 200, 200, 200]);
      expect(stub.logins()).toBe(1);
      expect(await coordinator.token("rail", "A")).toBe("C");
      expect(await coordinator.token("rail", "B")).toBe("C");
    });

    it("rejects unknown APIs", async () => {
      const c = new LoginCoordinator(memoryStorage(), njtEnv, deps({}).d);
      expect((await c.fetch(new Request("https://njt-login/token", { method: "POST", body: JSON.stringify({ api: "constructor" }) }))).status).toBe(400);
    });
  });

  it("never logs in without credentials (stored tokens only) and rejects malformed board names", async () => {
    const { d } = deps({});
    const parts = parseFrame(new Uint8Array(await (await handle(req("njt-board-HB"), env, d)).arrayBuffer()));
    expect(parts[0]!.status).toBe(502); // no token stored, and no login attempted (deps.fetch would throw)
    expect((await handle(req("njt-board-hob"), env, d)).status).toBe(400);
    expect((await handle(req("hblr-board-x;drop"), env, d)).status).toBe(400);
  });
});

describe("realtime relay", () => {
  it("frames several feeds in one response, unmodified", async () => {
    const { d } = deps({ "lirr%2Fgtfs-lirr": new Response(new Uint8Array([1, 2, 3])), ridepath: new Response('{"results":[]}') });
    const res = await handle(req("lirr,path"), env, d);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    const parts = parseFrame(new Uint8Array(await res.arrayBuffer()));
    expect(parts.map((p) => [p.name, p.status, [...p.body].length])).toEqual([
      ["lirr", 200, 3],
      ["path", 200, 14],
    ]);
  });

  it("serves repeat requests from the edge cache (one upstream fetch per feed)", async () => {
    const { d, calls } = deps({ "lirr%2Fgtfs-lirr": new Response(new Uint8Array([9])) });
    await handle(req("lirr"), env, d);
    await handle(req("lirr"), env, d);
    expect(calls).toHaveLength(1);
    expect(CACHE_SEC).toBeGreaterThanOrEqual(15);
  });

  it("reports upstream failures per feed instead of failing the whole call", async () => {
    const { d } = deps({ "lirr%2Fgtfs-lirr": new Error("network"), ridepath: new Response("{}") });
    const parts = parseFrame(new Uint8Array(await (await handle(req("lirr,path"), env, d)).arrayBuffer()));
    expect(parts.find((p) => p.name === "lirr")!.status).toBe(504);
    expect(parts.find((p) => p.name === "path")!.status).toBe(200);
  });

  it("is not an open proxy and only answers allowed origins", async () => {
    const { d } = deps({});
    expect((await handle(req("https://evil.example"), env, d)).status).toBe(400);
    expect((await handle(req("bus-feed"), env, d)).status).toBe(400);
    const { d: d2 } = deps({ ridepath: new Response("{}") });
    const res = await handle(req("path", "https://other.site"), env, d2);
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("relay request guards", () => {
  const clientReq = (ip?: string, feeds = "path", origin = "http://localhost:3000") => new Request(`https://rt.example/rt?feeds=${feeds}`, {
    headers: { origin, ...(ip === undefined ? {} : { "cf-connecting-ip": ip }) },
  });

  it("allows exactly the curated RailData and HBLR board codes", () => {
    for (const station of boardCodes.njtRail) {
      expect(upstreamFor(`njt-board-${station}`)?.njt).toEqual({ api: "rail", endpoint: "getTrainSchedule", fields: { station } });
    }
    for (const stop of boardCodes.hblr) {
      expect(upstreamFor(`hblr-board-${stop}`)?.njt).toEqual({ api: "busdv", endpoint: "getBusDV", fields: { stop, direction: "", route: "", IP: "" } });
    }
    expect(upstreamFor("njt-board-ZZ")).toBeUndefined();
    expect(upstreamFor("hblr-board-UNKNOWN")).toBeUndefined();
    expect(upstreamFor("njt-board-HB/extra")).toBeUndefined();
    expect(upstreamFor("hblr-board-hoboken")).toBeUndefined();
  });

  it("accepts each configured origin, including whitespace around entries", async () => {
    const { d } = deps({ ridepath: new Response("{}") });
    const e = { ALLOWED_ORIGINS: " http://localhost:3000 , https://railrouter.app , https://railrouter.pages.dev " };
    for (const origin of ["http://localhost:3000", "https://railrouter.app", "https://railrouter.pages.dev"]) {
      const res = await handle(req("path", origin), e, d);
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
    }
  });

  it.each([
    ["bad rail board", req("njt-board-ZZ,njt-board-HB"), 400],
    ["bad HBLR board", req("hblr-board-UNKNOWN,njt-board-HB"), 400],
    ["bad origin", req("njt-board-HB", "https://other.site"), 403],
    ["missing origin", new Request("https://rt.example/rt?feeds=njt-board-HB"), 403],
    ["empty origin", req("njt-board-HB", ""), 403],
    ["over budget", req("njt-board-HB"), 429],
  ])("rejects %s with zero upstream calls or KV writes", async (reason, request, status) => {
    const { d, calls } = deps({});
    if (reason === "over budget") {
      await d.cache.put(new Request("https://relay.cache/rt-budget/unknown/0"), new Response(String(RT_REQUESTS_PER_MINUTE)));
    }
    let kvReads = 0;
    let kvWrites = 0;
    const e = { ...env, ALLOWED_ORIGINS: `${env.ALLOWED_ORIGINS},`, NJT_USERNAME: "user", NJT_PASSWORD: "pw", NJT_TOKENS: {
      get: async () => { kvReads++; return null; },
      put: async () => { kvWrites++; },
      delete: async () => { kvWrites++; },
    } };
    const res = await handle(request, e, d);
    expect(res.status).toBe(status);
    expect(calls).toHaveLength(0);
    expect(kvReads).toBe(0);
    expect(kvWrites).toBe(0);
  });

  it("keeps OPTIONS preflight behaviour without consuming the budget", async () => {
    const { d, calls } = deps({});
    for (let i = 0; i <= RT_REQUESTS_PER_MINUTE; i++) {
      const res = await handle(new Request("https://rt.example/rt", { method: "OPTIONS", headers: { origin: "http://localhost:3000" } }), env, d);
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
      expect(res.headers.get("access-control-allow-methods")).toBe("GET");
      expect(res.headers.get("access-control-max-age")).toBe("86400");
    }
    const denied = await handle(new Request("https://rt.example/rt", { method: "OPTIONS", headers: { origin: "https://other.site" } }), env, d);
    expect(denied.status).toBe(204);
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    expect(await d.cache.match(new Request("https://relay.cache/rt-budget/unknown/0"))).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it("allows 30 requests, counts cache hits and batches once, then returns 429", async () => {
    const { d, calls } = deps({ ridepath: new Response("{}"), "lirr%2Fgtfs-lirr": new Response(new Uint8Array([1])) });
    expect(RT_REQUESTS_PER_MINUTE).toBe(30);
    for (let i = 0; i < RT_REQUESTS_PER_MINUTE; i++) {
      expect((await handle(clientReq("192.0.2.1", "path,lirr"), env, d)).status).toBe(200);
    }
    expect(calls).toHaveLength(2);
    const res = await handle(clientReq("192.0.2.1", "njt-board-HB"), env, d);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect(calls).toHaveLength(2);
    const counter = await d.cache.match(new Request("https://relay.cache/rt-budget/192.0.2.1/0"));
    expect(await counter!.text()).toBe("30");
    expect(counter!.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("rejects invalid origins and boards before consuming the budget", async () => {
    const { d } = deps({});
    await handle(req("njt-board-ZZ"), env, d);
    await handle(req("njt-board-HB", "https://other.site"), env, d);
    expect(await d.cache.match(new Request("https://relay.cache/rt-budget/unknown/0"))).toBeUndefined();
  });

  it("separates IPs, shares missing-IP requests and resets at the minute boundary", async () => {
    const { d, advance } = deps({ ridepath: new Response("{}") });
    for (let i = 0; i < RT_REQUESTS_PER_MINUTE; i++) {
      await handle(clientReq("2001:db8::1"), env, d);
      await handle(clientReq(), env, d);
    }
    expect((await handle(clientReq("2001:db8::1"), env, d)).status).toBe(429);
    expect((await handle(clientReq(undefined, "path", "https://railrouter.pages.dev"), env, d)).status).toBe(429);
    expect((await handle(clientReq("2001:db8::2"), env, d)).status).toBe(200);
    advance(58_999); // clock starts at 1,000 ms: still in minute zero
    expect((await handle(clientReq("2001:db8::1"), env, d)).status).toBe(429);
    advance(1);
    expect((await handle(clientReq("2001:db8::1"), env, d)).status).toBe(200);
    expect((await handle(clientReq(), env, d)).status).toBe(200);
  });
});

describe("static GTFS for the data workflow", () => {
  const sEnv = { ...env, NJT_USERNAME: "user", NJT_PASSWORD: "pw", STATIC_KEY: "k3y" };
  const get = (name: string, key?: string) => new Request(`https://rt.example/static/${name}`, key ? { headers: { authorization: `Bearer ${key}` } } : {});
  const njt = () => {
    let logins = 0;
    const { d } = deps({});
    d.fetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.endsWith("/getToken") || u.endsWith("/authenticateUser")) {
        logins++;
        await new Promise((r) => setTimeout(r, 5));
        return new Response(JSON.stringify({ Authenticated: "True", UserToken: "tok" }));
      }
      if (u.endsWith("/GTFSRT/getGTFS") || u.endsWith("/GTFSG2/getGTFS")) return new Response(new Uint8Array([0x50, 0x4b, 3, 4]));
      if (u.endsWith("/getTripUpdates")) return new Response(new Uint8Array([8, 1]));
      throw new Error("unexpected " + u);
    }) as typeof fetch;
    return { d, logins: () => logins };
  };

  it("streams the zip only with the shared key", async () => {
    const { d } = njt();
    expect((await handle(get("njt-rail-gtfs"), sEnv, d)).status).toBe(404);
    expect((await handle(get("njt-rail-gtfs", "wrong"), sEnv, d)).status).toBe(404);
    expect((await handle(get("njt-rail-gtfs", "k3y"), env, d)).status).toBe(404); // no key configured → disabled
    expect((await handle(get("anything", "k3y"), sEnv, d)).status).toBe(404);
    const ok = await handle(get("njt-hblr-gtfs", "k3y"), sEnv, d);
    expect(ok.status).toBe(200);
    expect([...new Uint8Array(await ok.arrayBuffer())].slice(0, 2)).toEqual([0x50, 0x4b]);
  });

  it("reuses the relay's token: realtime and static share one login", async () => {
    const { d, logins } = njt();
    await handle(new Request("https://rt.example/rt?feeds=njt-rail", { headers: { origin: "http://localhost:3000" } }), sEnv, d);
    await handle(get("njt-rail-gtfs", "k3y"), sEnv, d);
    expect(logins()).toBe(1);
  });

  it("keeps static key access independent of the realtime origin and budget", async () => {
    const { d } = njt();
    await d.cache.put(new Request("https://relay.cache/rt-budget/unknown/0"), new Response(String(RT_REQUESTS_PER_MINUTE)));
    const request = new Request("https://rt.example/static/njt-rail-gtfs", { headers: { authorization: "Bearer k3y", origin: "https://other.site" } });
    const res = await handle(request, sEnv, d);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("coalesces simultaneous logins within an instance (C7 M3)", async () => {
    const { d, logins } = njt();
    await Promise.all([handle(get("njt-rail-gtfs", "k3y"), sEnv, d), handle(get("njt-rail-gtfs", "k3y"), sEnv, d)]);
    expect(logins()).toBe(1);
  });
});

describe("relay hardening 2", () => {
  const marker = "synthetic-sensitive-marker";
  const partOf = async (r: Response) => parseFrame(new Uint8Array(await r.arrayBuffer()))[0]!;
  const textOf = (p: { body: Uint8Array }) => new TextDecoder().decode(p.body);
  const kv = (initial: Record<string, string> = {}) => {
    const values = new Map(Object.entries(initial));
    const reads: string[] = [];
    const writes: string[] = [];
    const store = {
      get: async (key: string) => { reads.push(key); return values.get(key) ?? null; },
      put: async (key: string, value: string) => { writes.push(value); values.set(key, value); },
      delete: async (key: string) => { values.delete(key); },
    };
    return { store, values, reads, writes };
  };
  const staticReq = (name = "njt-rail-gtfs") => new Request(`https://rt.example/static/${name}`, { headers: { authorization: "Bearer test-key" } });
  const stream = (sizes: number[], status = 200, type = "application/octet-stream") => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const size = sizes[pulls++];
        if (size === undefined) controller.close();
        else controller.enqueue(new Uint8Array(size).fill(65));
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    return { response: new Response(body, { status, headers: { "content-type": type } }), pulls: () => pulls, cancelled: () => cancelled };
  };

  it.each(["constructor", "__proto__", "toString", "hasOwnProperty"])("rejects inherited membership %s before upstream or KV work", async (name) => {
    const { d, calls } = deps({});
    const k = kv();
    const e = { ...env, NJT_TOKENS: k.store, STATIC_KEY: "test-key" };
    expect(upstreamFor(name)).toBeUndefined();
    expect((await handle(req(name), e, d)).status).toBe(400);
    expect((await handle(staticReq(name), e, d)).status).toBe(404);
    expect(calls).toHaveLength(0);
    expect(k.reads).toHaveLength(0);
    expect(k.writes).toHaveLength(0);
  });

  it.each(["lirr", "path", "njt-board-HB"])("never forwards upstream error text for %s", async (feed) => {
    const { d } = deps({});
    const k = kv({ "njt-token-rail": "seeded" });
    d.fetch = (async () => new Response(marker, { status: 503 })) as typeof fetch;
    const p = await partOf(await handle(req(feed), { ...env, NJT_TOKENS: k.store }, d));
    expect(p.status).toBe(503);
    expect(textOf(p)).toBe("upstream HTTP 503");
    expect(k.writes.join("")).not.toContain(marker);
  });

  it.each([
    [401, marker],
    [200, JSON.stringify({ Authenticated: "False", UserToken: marker, errorMessage: marker })],
    [200, marker],
    [200, "null"],
  ])("stores only a login category for HTTP %s failure", async (status, body) => {
    const { d } = deps({});
    const k = kv();
    d.fetch = (async () => new Response(body, { status })) as typeof fetch;
    const p = await partOf(await handle(req("njt-board-HB"), { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" }, d));
    expect(p.status).toBe(502);
    expect(textOf(p)).toBe(`NJT login refused (HTTP ${status})`);
    expect(k.writes.join("")).not.toContain(marker);
    const failure = JSON.parse(k.values.get("njt-login-failed-rail")!);
    expect(failure.category).toBe("refused");
    expect(failure.httpStatus).toBe(status);
    expect(failure.count).toBe(1);
    expect(failure.reason).toBeUndefined();
    expect(typeof failure.at).toBe("string");
  });

  it("ignores legacy raw login reasons and caught exception text", async () => {
    const k = kv({ "njt-login-failed-rail": JSON.stringify({ reason: marker, at: marker }) });
    const { d } = deps({});
    const p = await partOf(await handle(req("njt-board-HB"), { ...env, NJT_TOKENS: k.store }, d));
    expect(textOf(p)).toBe("NJT login unavailable (cooling down)");
    d.fetch = (async () => { throw new Error(marker); }) as typeof fetch;
    expect(textOf(await partOf(await handle(req("path"), env, d)))).toBe("upstream timeout");
    const s = await handle(staticReq(), { ...env, STATIC_KEY: "test-key", NJT_TOKENS: kv({ "njt-token-railgtfs": "seeded" }).store }, d);
    expect(s.status).toBe(504);
    expect(await s.text()).toBe("upstream timeout");
  });

  it("returns only fixed static HTTP and login failures", async () => {
    const { d } = deps({});
    const k = kv({ "njt-token-railgtfs": "seeded" });
    d.fetch = (async () => new Response(marker, { status: 503 })) as typeof fetch;
    const res = await handle(staticReq(), { ...env, STATIC_KEY: "test-key", NJT_TOKENS: k.store }, d);
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("upstream HTTP 503");
    const failed = kv();
    const login = await handle(staticReq(), { ...env, STATIC_KEY: "test-key", NJT_TOKENS: failed.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" }, d);
    expect(login.status).toBe(502);
    expect(await login.text()).toBe("NJT login refused (HTTP 503)");
    expect(failed.writes.join("")).not.toContain(marker);
  });

  it.each(["lirr", "path", "njt-rail", "njt-board-HB"])("bounds streamed %s successes and never caches an oversized part", async (feed) => {
    const { d, calls } = deps({});
    const k = kv({ "njt-token-railgtfs": "seeded", "njt-token-rail": "seeded" });
    const bodies: ReturnType<typeof stream>[] = [];
    d.fetch = (async (input) => {
      calls.push(String(input));
      const s = stream([RT_BODY_MAX_BYTES, 1, RT_BODY_MAX_BYTES], 200, feed === "njt-board-HB" ? "application/json" : "application/octet-stream");
      bodies.push(s);
      return s.response;
    }) as typeof fetch;
    for (let i = 0; i < 2; i++) {
      const p = await partOf(await handle(req(feed), { ...env, NJT_TOKENS: k.store }, d));
      expect(p.status).toBe(502);
      expect(textOf(p)).toBe("upstream response too large");
      expect(bodies[i]!.pulls()).toBe(2);
      expect(bodies[i]!.cancelled()).toBe(true);
    }
    expect(calls).toHaveLength(2);
  });

  it("passes a feed exactly at the limit and preserves other parts on overflow", async () => {
    const { d } = deps({});
    d.fetch = (async (input) => stream([RT_BODY_MAX_BYTES, ...(String(input).includes("ridepath") ? [1] : [])]).response) as typeof fetch;
    const parts = parseFrame(new Uint8Array(await (await handle(req("lirr,path"), env, d)).arrayBuffer()));
    expect(parts.map((p) => [p.name, p.status, p.body.byteLength])).toEqual([["lirr", 200, RT_BODY_MAX_BYTES], ["path", 502, "upstream response too large".length]]);
  });

  it("bounds login success bodies and error-prefix reads", async () => {
    const { d } = deps({});
    const bodies: ReturnType<typeof stream>[] = [];
    d.fetch = (async () => {
      const s = stream([LOGIN_BODY_MAX_BYTES, 1, LOGIN_BODY_MAX_BYTES]);
      bodies.push(s);
      return s.response;
    }) as typeof fetch;
    const k = kv();
    const p = await partOf(await handle(req("njt-board-HB"), { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" }, d));
    expect(textOf(p)).toBe("NJT login response too large");
    expect(JSON.parse(k.values.get("njt-login-failed-rail")!).category).toBe("response too large");
    expect(bodies[0]!.pulls()).toBe(2);
    expect(bodies[0]!.cancelled()).toBe(true);
    const error = stream([ERROR_BODY_MAX_BYTES, RT_BODY_MAX_BYTES], 503);
    d.fetch = (async () => error.response) as typeof fetch;
    const e = await partOf(await handle(req("njt-board-HB"), { ...env, NJT_TOKENS: kv({ "njt-token-rail": "seeded" }).store }, d));
    expect(textOf(e)).toBe("upstream HTTP 503");
    expect(error.pulls()).toBe(1);
    expect(error.cancelled()).toBe(true);
    const loginError = stream([ERROR_BODY_MAX_BYTES, RT_BODY_MAX_BYTES], 401);
    d.fetch = (async () => loginError.response) as typeof fetch;
    const refused = await partOf(await handle(req("njt-board-HB"), { ...env, NJT_TOKENS: kv().store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" }, d));
    expect(textOf(refused)).toBe("NJT login refused (HTTP 401)");
    expect(loginError.pulls()).toBe(1);
    expect(loginError.cancelled()).toBe(true);
  });

  it("keeps a static zip larger than the realtime ceiling streamed", async () => {
    const { d } = deps({});
    const s = stream([RT_BODY_MAX_BYTES, RT_BODY_MAX_BYTES, 1]);
    d.fetch = (async () => s.response) as typeof fetch;
    const res = await handle(staticReq(), { ...env, STATIC_KEY: "test-key", NJT_TOKENS: kv({ "njt-token-railgtfs": "seeded" }).store }, d);
    expect(s.pulls()).toBe(0);
    expect(res.body).toBe(s.response.body);
    expect((await res.arrayBuffer()).byteLength).toBe(2 * RT_BODY_MAX_BYTES + 1);
  });

  it.each([
    req("path"), req("path", "https://denied.example"), req("constructor"), req(""),
    new Request("https://rt.example/unknown", { headers: { origin: "http://localhost:3000" } }),
    new Request("https://rt.example/rt", { method: "POST" }),
    new Request("https://rt.example/rt", { method: "OPTIONS", headers: { origin: "http://localhost:3000" } }),
    new Request("https://rt.example/rt", { method: "OPTIONS", headers: { origin: "https://denied.example" } }),
    staticReq(),
  ])("adds nosniff and Vary on CORS-dependent responses", async (request) => {
    const { d } = deps({ ridepath: new Response("{}") });
    const res = await handle(request, env, d);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    if (!new URL(request.url).pathname.startsWith("/static/")) expect(res.headers.get("vary")).toBe("origin");
  });

  it("adds nosniff to rate limits and static success/error responses", async () => {
    const { d } = deps({});
    await d.cache.put(new Request("https://relay.cache/rt-budget/unknown/0"), new Response(String(RT_REQUESTS_PER_MINUTE)));
    const limited = await handle(req("path"), env, d);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("x-content-type-options")).toBe("nosniff");
    expect(limited.headers.get("vary")).toBe("origin");
    for (const status of [200, 503]) {
      d.fetch = (async () => new Response(new Uint8Array([0x50, 0x4b]), { status })) as typeof fetch;
      const s = await handle(staticReq(), { ...env, STATIC_KEY: "test-key", NJT_TOKENS: kv({ "njt-token-railgtfs": "seeded" }).store }, d);
      expect(s.headers.get("x-content-type-options")).toBe("nosniff");
      expect(s.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("coalesces 16 concurrent KV token reads and rechecks KV after five minutes without a login", async () => {
    const { d, advance, calls } = deps({});
    const k = kv({ "njt-token-rail": "seeded" });
    d.fetch = (async (input) => { calls.push(String(input)); return new Response("{}", { headers: { "content-type": "application/json" } }); }) as typeof fetch;
    // Ignore private entries like the production Cache API; tokens must not rely on it.
    const put = d.cache.put;
    d.cache.put = async (key, response) => { if (!response.headers.get("cache-control")?.includes("private")) await put(key, response); };
    const feeds = boardCodes.njtRail.slice(0, 16).map((code) => `njt-board-${code}`).join(",");
    const e = { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" };
    await handle(req(feeds), e, d);
    expect(k.reads).toEqual(["njt-token-rail"]);
    expect(calls).toHaveLength(16);
    // A feed not present in the batch proves memory reuse independent of feed caching.
    await handle(req(`njt-board-${boardCodes.njtRail[16]}`), e, d);
    expect(k.reads).toHaveLength(1);
    advance(TOKEN_MEMORY_CACHE_SEC * 1000);
    await handle(req(`njt-board-${boardCodes.njtRail[17]}`), e, d);
    expect(k.reads).toEqual(["njt-token-rail", "njt-token-rail"]);
    expect(k.writes).toHaveLength(0);
    expect(calls).toHaveLength(18);
    expect(await d.cache.match(new Request("https://relay.cache/njt-token-rail"))).toBeUndefined();
  });

  it("coalesces missing-token logins for a 16-feed batch", async () => {
    const { d } = deps({});
    const k = kv();
    let logins = 0;
    let dataCalls = 0;
    d.fetch = (async (input) => {
      if (String(input).endsWith("/getToken")) { logins++; return new Response(JSON.stringify({ UserToken: "seeded" })); }
      dataCalls++;
      return new Response("{}");
    }) as typeof fetch;
    await handle(req(boardCodes.njtRail.slice(0, 16).map((code) => `njt-board-${code}`).join(",")), { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" }, d);
    expect(k.reads.filter((key) => key === "njt-token-rail")).toHaveLength(1);
    expect(logins).toBe(1);
    expect(dataCalls).toBe(16);
  });

  it("reads each API token once in a mixed batch, without logging in", async () => {
    const { d, calls } = deps({});
    const k = kv({ "njt-token-rail": "rail", "njt-token-railgtfs": "railgtfs", "njt-token-busdv": "busdv" });
    d.fetch = (async (input) => { calls.push(String(input)); return new Response("{}"); }) as typeof fetch;
    await handle(req(`njt-rail,njt-alerts,njt-board-HB,njt-board-NP,hblr-board-${boardCodes.hblr[0]},hblr-board-${boardCodes.hblr[1]}`), { ...env, NJT_TOKENS: k.store }, d);
    expect([...k.reads].sort()).toEqual(["njt-token-busdv", "njt-token-rail", "njt-token-railgtfs"]);
    expect(calls).toHaveLength(6);
    expect(k.writes).toHaveLength(0);
  });

  it("cancels non-NJT error bodies without reading them", async () => {
    const { d } = deps({});
    const s = stream([RT_BODY_MAX_BYTES, RT_BODY_MAX_BYTES], 503);
    d.fetch = (async () => s.response) as typeof fetch;
    const p = await partOf(await handle(req("path"), env, d));
    expect(textOf(p)).toBe("upstream HTTP 503");
    expect(s.pulls()).toBe(0);
    expect(s.cancelled()).toBe(true);
  });

  it("suppresses a second rejection's HTTP 200 body and invalidates the renewed token", async () => {
    const { d } = deps({});
    const k = kv({ "njt-token-busdv": "stale" });
    let logins = 0;
    d.fetch = (async (input) => {
      if (String(input).endsWith("/authenticateUser")) { logins++; return new Response(JSON.stringify({ UserToken: "renewed" })); }
      return new Response(JSON.stringify({ message: "Invalid token.", token: marker }), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const e = { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" };
    const feed = `hblr-board-${boardCodes.hblr[0]}`;
    const p = await partOf(await handle(req(feed), e, d));
    expect(p.status).toBe(401);
    expect(textOf(p)).toBe("NJT token rejected");
    expect(await d.cache.match(new Request(`https://relay.cache/${encodeURIComponent(feed)}`))).toBeUndefined();
    await handle(req(feed), e, d);
    expect(logins).toBe(1); // renewed token is invalidated; existing cooldown prevents another login
    expect(k.reads.filter((key) => key === "njt-token-busdv")).toHaveLength(4); // lookup and rejection recheck in each request
  });

  it("invalidates rejected memory tokens and coalesces renewal without extra upstream calls", async () => {
    const { d } = deps({});
    const k = kv({ "njt-token-rail": "stale" });
    let current = "stale";
    let logins = 0;
    let dataCalls = 0;
    d.fetch = (async (input, init) => {
      if (String(input).endsWith("/getToken")) { logins++; return new Response(JSON.stringify({ UserToken: current })); }
      dataCalls++;
      return (init?.body as FormData).get("token") === current ? new Response("{}") : new Response("Invalid token.", { status: 500 });
    }) as typeof fetch;
    const e = { ...env, NJT_TOKENS: k.store, NJT_USERNAME: "user", NJT_PASSWORD: "pw" };
    await handle(req("njt-board-HB"), e, d); // populate memory
    current = "renewed";
    const parts = parseFrame(new Uint8Array(await (await handle(req("njt-board-NP,njt-board-EZ"), e, d)).arrayBuffer()));
    expect(parts.map((p) => p.status)).toEqual([200, 200]);
    expect(logins).toBe(1);
    expect(dataCalls).toBe(5); // initial, two rejections, two retries
    expect(k.reads.filter((key) => key === "njt-token-rail")).toHaveLength(2);
    expect(k.values.get("njt-token-rail")).toBe("renewed");
    await handle(req("njt-board-NY"), e, d);
    expect(logins).toBe(1);
    expect(k.reads.filter((key) => key === "njt-token-rail")).toHaveLength(2);
  });
});
