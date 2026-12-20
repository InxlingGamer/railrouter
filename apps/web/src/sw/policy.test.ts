import { describe, expect, it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import * as policy from "./policy";
import { addDays, classify, generationComplete, generationFiles, generationsToKeep, nyDate, OFFLINE_DAYS_AHEAD, OFFLINE_DAYS_BACK, savedSearchDates, shellsToKeep } from "./policy";
import type { OfflineManifest } from "./policy";

// All manifests below are synthetic and used only by these tests.
function manifest(dates: string[]): OfflineManifest {
  return {
    generation: "test-gen", network: "test-gen/network.json.gz", stations: "test-gen/stations.json",
    rules: "test-gen/rules.json", geometry: { path: { file: "test-gen/path/geometry.json.gz" } },
    days: Object.fromEntries(dates.map((date) => [date, {
      path: { file: `test-gen/${date}/path.json.gz`, sha256: "a".repeat(64) },
      subway: { file: `test-gen/${date}/subway.json.gz`, sha256: "b".repeat(64) },
    }])),
  };
}

function allCached(m: OfflineManifest): Set<string> {
  return new Set([m.network, m.stations!, m.rules!, ...Object.values(m.days).flatMap((day) => Object.values(day).map((file) => file.file))]
    .map((file) => `/data/${file}`));
}

describe("New York calendar dates", () => {
  it.each([
    ["2026-01-02T00:00:00Z", "20260101"],
    ["2026-01-02T04:59:59Z", "20260101"],
    ["2026-01-02T05:00:00Z", "20260102"],
    ["2026-07-02T03:59:59Z", "20260701"],
    ["2026-07-02T04:00:00Z", "20260702"],
    ["2026-03-08T04:59:59Z", "20260307"],
    ["2026-03-08T05:00:00Z", "20260308"],
    ["2026-03-08T06:59:59Z", "20260308"],
    ["2026-03-08T07:00:00Z", "20260308"],
    ["2026-03-09T03:59:59Z", "20260308"],
    ["2026-03-09T04:00:00Z", "20260309"],
    ["2026-11-01T03:59:59Z", "20261031"],
    ["2026-11-01T04:00:00Z", "20261101"],
    ["2026-11-01T05:59:59Z", "20261101"],
    ["2026-11-01T06:00:00Z", "20261101"],
    ["2026-11-02T04:59:59Z", "20261101"],
    ["2026-11-02T05:00:00Z", "20261102"],
  ])("formats %s as %s", (iso, expected) => {
    expect(nyDate(Date.parse(iso))).toBe(expected);
  });

  it.each([
    ["20260307", 1, "20260308"], ["20260308", 1, "20260309"], ["20260309", -2, "20260307"],
    ["20261031", 1, "20261101"], ["20261101", 1, "20261102"], ["20261102", -2, "20261031"],
    ["20261231", 1, "20270101"], ["20260101", -2, "20251230"], ["20280228", 1, "20280229"],
  ])("adds calendar days to %s", (date, offset, expected) => {
    expect(addDays(date, offset)).toBe(expected);
  });
});

describe("request classification", () => {
  const origin = "https://railrouter.test";
  it.each([
    ["/", "navigate", "navigate"], ["/results?from=path", "navigate", "navigate"],
    ["/_next/static/chunks/main.js?v=1", "cors", "shell"],
    ["/_next/static/media/font.woff2", "cors", "shell"], ["/icons/192.png?v=2", "cors", "shell"],
    ["/icon.svg?x=1", "cors", "shell"], ["/manifest.webmanifest", "cors", "shell"],
    ["/data/manifest.json?refresh=1", "cors", "data-manifest"], ["/data/rules.json?x=1", "cors", "data-root"],
    ["/data/test-gen/network.json.gz", "cors", "data-gen"],
    ["/data/test-gen/20261011/path.json.gz?v=1", "cors", "data-gen"],
    ["/vendor/maplibre-gl-6.11.2/maplibre-gl.js?v=1", "cors", "vendor"],
    ["/data/", "cors", "passthrough"], ["/data/test-gen", "cors", "passthrough"],
    ["/_next/image?url=icon", "cors", "passthrough"], ["/api/status", "cors", "passthrough"],
    ["/icon.svg/extra", "cors", "passthrough"], ["/vendor-other/lib.js", "cors", "passthrough"],
    ["https://rt.railrouter.app/data/manifest.json", "cors", "passthrough"],
    ["https://tiles.example/icons/192.png", "cors", "passthrough"],
    ["https://elsewhere.test/", "navigate", "passthrough"],
    ["http://railrouter.test/icon.svg", "cors", "passthrough"],
  ] as const)("classifies %s", (path, mode, expected) => {
    expect(classify(new URL(path, origin), origin, mode)).toBe(expected);
  });
});

describe("generation files", () => {
  it("includes both window edges, every agency and geometry, and excludes outside days", () => {
    const m = manifest(["20261008", "20261009", "20261010", "20261011", "20261012", "20261013", "20261014", "20261015"]);
    const files = generationFiles(m, "20261011");
    expect(OFFLINE_DAYS_BACK).toBe(2);
    expect(OFFLINE_DAYS_AHEAD).toBe(3);
    expect(files.slice(0, 4)).toEqual([
      { url: "/data/test-gen/network.json.gz" }, { url: "/data/test-gen/stations.json" },
      { url: "/data/test-gen/rules.json" }, { url: "/data/test-gen/path/geometry.json.gz" },
    ]);
    expect(files.slice(4)).toEqual(["20261009", "20261010", "20261011", "20261012", "20261013", "20261014"]
      .flatMap((date) => [
        { url: `/data/test-gen/${date}/path.json.gz`, sha256: "a".repeat(64) },
        { url: `/data/test-gen/${date}/subway.json.gz`, sha256: "b".repeat(64) },
      ]));
  });

  it("includes all geometry files and skips absent days and optional metadata", () => {
    const m = manifest(["20261009", "20261011", "20261014"]);
    delete m.stations;
    delete m.rules;
    m.geometry!.subway = { file: "test-gen/subway/geometry.json.gz" };
    expect(generationFiles(m, "20261011").map((file) => file.url)).toEqual([
      "/data/test-gen/network.json.gz", "/data/test-gen/path/geometry.json.gz", "/data/test-gen/subway/geometry.json.gz",
      ...["20261009", "20261011", "20261014"].flatMap((date) => [`/data/test-gen/${date}/path.json.gz`, `/data/test-gen/${date}/subway.json.gz`]),
    ]);
  });

  it("deduplicates URLs and allows day files without hashes", () => {
    const m = manifest(["20261011"]);
    m.geometry!.duplicate = { file: m.network };
    delete m.days["20261011"]!.path!.sha256;
    const files = generationFiles(m, "20261011");
    expect(files.filter((file) => file.url === `/data/${m.network}`)).toHaveLength(1);
    expect(files.find((file) => file.url.endsWith("20261011/path.json.gz"))).toEqual({ url: "/data/test-gen/20261011/path.json.gz" });
  });

  it.each(["20260308", "20261101"])("has DST-safe edges around %s", (today) => {
    const dates = Array.from({ length: 8 }, (_, i) => addDays(today, i - 3));
    const m = manifest(dates);
    expect(generationFiles(m, today).length).toBe(16);
    expect(generationFiles(m, today).some((file) => file.url.includes(dates[0]!))).toBe(false);
    expect(generationFiles(m, today).some((file) => file.url.includes(dates[7]!))).toBe(false);
  });
});

describe("saved search dates", () => {
  it("requires all existing days in D-2 through D+1, and returns sorted dates", () => {
    const m = manifest(["20261014", "20261011", "20261009", "20261013", "20261010", "20261012"]);
    const cached = allCached(m);
    cached.delete("/data/test-gen/20261012/subway.json.gz");
    expect(savedSearchDates(m, cached)).toEqual(["20261009", "20261010"]);
  });

  it("requires D itself and next day even when earlier days are missing from the manifest", () => {
    const m = manifest(["20261011", "20261012"]);
    const cached = allCached(m);
    expect(savedSearchDates(m, cached)).toEqual(["20261011", "20261012"]);
    cached.delete("/data/test-gen/20261011/path.json.gz");
    expect(savedSearchDates(m, cached)).toEqual([]);
  });

  it.each(["network", "stations", "rules"] as const)("requires shared %s", (key) => {
    const m = manifest(["20261011"]);
    const cached = allCached(m);
    cached.delete(`/data/${m[key]}`);
    expect(savedSearchDates(m, cached)).toEqual([]);
  });

  it("saves the fare tables with the generation but does not require them for offline search", () => {
    const m = { ...manifest(["20261011"]), fares: "test-gen/fares.json" };
    expect(generationFiles(m, "20261011").map((file) => file.url)).toContain("/data/test-gen/fares.json");
    expect(savedSearchDates(m, allCached(m))).toEqual(["20261011"]);
  });

  it("ignores absent days and optional metadata, and does not require geometry", () => {
    const m = manifest(["20261014", "20261011"]);
    delete m.stations;
    delete m.rules;
    const cached = new Set([`/data/${m.network}`, ...Object.values(m.days).flatMap((day) => Object.values(day).map((file) => `/data/${file.file}`))]);
    expect(savedSearchDates(m, cached)).toEqual(["20261011", "20261014"]);
    expect(savedSearchDates(manifest([]), allCached(manifest([])))).toEqual([]);
  });

  it("advertises today through today+2 for a complete window inside a longer manifest", () => {
    const m = manifest(Array.from({ length: 12 }, (_, i) => addDays("20261011", i - 5)));
    const cached = new Set(generationFiles(m, "20261011").map((file) => file.url));
    expect(savedSearchDates(m, cached)).toEqual(["20261011", "20261012", "20261013"]);
  });
});

describe("cache retention", () => {
  it.each([
    [[], "a", ["a"]], [["a"], "a", ["a"]], [["a", "b", "c"], "d", ["d", "a"]],
    [["a", "b"], "a", ["a", "b"]], [["b", "a", "b"], "a", ["a", "b"]],
  ])("keeps current and previous without duplicates", (previous, current, expected) => {
    expect(shellsToKeep(previous as string[], current as string)).toEqual(expected);
    expect(generationsToKeep(previous as string[], current as string)).toEqual(expected);
  });
});

describe("offline generation promotion", () => {
  it.each(["interrupted download", "quota error", "hash mismatch"])("keeps the complete manifest after %s and promotes only when a retry saves everything", () => {
    const old = { ...manifest(["20261011"]), generation: "old-complete" };
    const candidate = manifest(["20261011"]);
    const required = generationFiles(candidate, "20261011");
    const saved = new Set(required.slice(0, -1).map((f) => f.url));
    let offline = old;
    // A failed download/write/hash check never adds that URL to the verified saved set.
    if (generationComplete(required, saved)) offline = candidate;
    expect(offline.generation).toBe("old-complete");
    saved.add(required.at(-1)!.url);
    if (generationComplete(required, saved)) offline = candidate;
    expect(offline.generation).toBe("test-gen");
  });

  it.each(["download", "quota", "hash"])("executes interrupted %s saves, offline boot, retry and cached-byte verification", async (failure) => {
    // Execute the service worker with in-memory CacheStorage, transport and clients.
    const origin = "https://railrouter.test";
    const handlers = new Map<string, (event: unknown) => void>();
    const stores = new Map<string, Map<string, Response>>();
    let candidate: OfflineManifest;
    let failed = false;
    let offline = false;
    const key = (input: Request | string) => new URL(typeof input === "string" ? input : input.url, origin).pathname;
    const cacheStorage = {
      has: async (name: string) => stores.has(name), keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      open: async (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name)!;
        return {
          match: async (input: Request | string) => store.get(key(input))?.clone(),
          keys: async () => [...store.keys()].map((path) => new Request(new URL(path, origin))),
          delete: async (input: Request | string) => store.delete(key(input)),
          put: async (input: Request | string, response: Response) => {
            if (failed && failure === "quota" && key(input).endsWith("/day.gz")) throw new Error("quota exceeded");
            store.set(key(input), response.clone());
          },
        };
      },
    };
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("valid timetable"));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const today = nyDate(Date.now());
    const makeManifest = (generation: string): OfflineManifest => ({ generation, network: `${generation}/network.gz`, days: { [today]: { path: { file: `${generation}/day.gz`, sha256: hash } } } });
    candidate = makeManifest("old-complete");
    const fetchMemory = async (input: Request | string) => {
      if (offline) throw new Error("offline");
      if (key(input) === "/data/manifest.json") return Response.json(candidate);
      if (key(input).endsWith("/day.gz")) {
        if (failed && failure === "download") throw new Error("interrupted");
        return new Response(failed && failure === "hash" ? "wrong bytes" : "valid timetable");
      }
      return new Response("network bytes");
    };
    const source = readFileSync(new URL("./sw.ts", import.meta.url), "utf8");
    const js = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2023 } }).outputText;
    const makeWorker = () => new Function("require", "exports", "self", "caches", "fetch", "__BUILD_ID__", "__PRECACHE__", js)(() => policy, {}, {
      location: { origin }, clients: { matchAll: async () => [] },
      addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
    }, cacheStorage, fetchMemory, "test", []);
    makeWorker();
    const get = async (path: string) => {
      const work: Promise<unknown>[] = [];
      let response: Promise<Response> | undefined;
      handlers.get("fetch")!({ request: new Request(new URL(path, origin)), respondWith: (p: Promise<Response>) => { response = p; }, waitUntil: (p: Promise<unknown>) => work.push(p) });
      assert.ok(response);
      const result = await response;
      await Promise.all(work);
      return result;
    };
    await get("/data/manifest.json");
    const meta = await cacheStorage.open("rr-meta");
    assert.equal((await (await meta.match("/rr-meta/complete-manifest"))!.json()).generation, "old-complete");
    candidate = makeManifest("new"); failed = true;
    await get("/data/manifest.json"); // Online tab sees the new generation, even though saving fails.
    offline = true;
    assert.equal((await (await get("/data/manifest.json")).json()).generation, "old-complete");
    assert.equal(await (await get("/data/old-complete/network.gz")).text(), "network bytes");
    offline = false; failed = false;
    await get("/data/manifest.json");
    offline = true;
    assert.equal((await (await get("/data/manifest.json")).json()).generation, "new");
    assert.equal(await (await get("/data/new/day.gz")).text(), "valid timetable");
    // On a new worker lifetime, pre-existing cached bytes must be checked, not trusted by URL.
    await (await cacheStorage.open("rr-data-new")).put("/data/new/day.gz", new Response("corrupt cached bytes"));
    makeWorker(); offline = false;
    await get("/data/manifest.json");
    offline = true;
    assert.equal(await (await get("/data/new/day.gz")).text(), "valid timetable");
  });
});
