import { addDays, classify, generationComplete, generationFiles, generationsToKeep, nyDate, OFFLINE_DAYS_BACK, savedSearchDates, shellsToKeep } from "./policy";
import type { OfflineManifest } from "./policy";

declare const __BUILD_ID__: string;
declare const __PRECACHE__: string[];
const sw = self as unknown as ServiceWorkerGlobalScope;
const SHELL = `rr-shell-${__BUILD_ID__}`;
const META = "rr-meta";
const MANIFEST = "/data/manifest.json";
const COMPLETE_MANIFEST = "/rr-meta/complete-manifest";
const SHELL_ORDER = "/rr-meta/shell-order";
const GEN_ORDER = "/rr-meta/generation-order";
const syncing = new Map<string, Promise<void>>();
/** Verification is remembered only for this worker lifetime, keyed by URL and expected hash. */
const verified = new Set<string>();
const hashes = new Map<string, string>();
let syncQueue = Promise.resolve();

function serialize(work: () => Promise<void>): Promise<void> {
  const pending = syncQueue.then(work);
  syncQueue = pending.catch(() => {});
  return pending;
}

async function order(key: string): Promise<string[]> {
  return (await (await caches.open(META)).match(key))?.json() ?? [];
}

async function recordOrder(key: string, ids: string[]): Promise<void> {
  await (await caches.open(META)).put(key, Response.json(ids));
}

async function prune(prefix: string, keep: string[]): Promise<void> {
  await Promise.all((await caches.keys()).filter((name) => name.startsWith(prefix) && !keep.includes(name.slice(prefix.length)))
    .map((name) => caches.delete(name)));
}

async function cachedUrls(cache: Cache): Promise<Set<string>> {
  return new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
}

async function timedFetch(request: Request, ms: number): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetch(request, { signal: controller.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject(new Error("network timeout")); controller.abort(); }, ms);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

function background(event: ExtendableEvent, work: Promise<unknown>): void {
  event.waitUntil(work.catch((error) => console.warn("offline cache", error)));
}

sw.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(__PRECACHE__.map((path) => new Request(new URL(path, sw.location.origin), { cache: "reload" })));
    await sw.skipWaiting();
  })());
});

sw.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keep = shellsToKeep(await order(SHELL_ORDER), __BUILD_ID__);
    await recordOrder(SHELL_ORDER, keep);
    await prune("rr-shell-", keep);
    await sw.clients.claim();
  })());
});

async function shellMatch(request: Request | string): Promise<Response | undefined> {
  const names = [SHELL, ...(await caches.keys()).filter((name) => name.startsWith("rr-shell-") && name !== SHELL)];
  for (const name of names) {
    if (!await caches.has(name)) continue;
    const response = await (await caches.open(name)).match(request, { ignoreSearch: true });
    if (response) return response;
  }
  return undefined;
}

async function navigate(request: Request): Promise<Response> {
  try { return await timedFetch(request, 3500); }
  // Offline: the page itself if it was precached (e.g. /about), else the app shell.
  catch { return await shellMatch(new URL(request.url).pathname) ?? await shellMatch("/") ?? Response.error(); }
}

async function shell(request: Request, event: FetchEvent): Promise<Response> {
  const cached = await shellMatch(request);
  // A worker's location is its response URL, and Turbopack passes the worker's config in the URL
  // fragment (#params=…), which a cached response doesn't carry. The same bytes in a new Response
  // have no URL, so the browser uses the request URL, fragment included.
  if (cached) return request.destination === "worker" ? new Response(cached.body, cached) : cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      background(event, caches.open(SHELL).then((cache) => cache.put(request, copy)));
    }
    return response;
  } catch { return Response.error(); }
}

async function networkFirst(request: Request, event: FetchEvent, manifest: boolean): Promise<Response> {
  let response: Response;
  try { response = manifest ? await timedFetch(request, 4000) : await fetch(request); }
  catch {
    const meta = await caches.open(META);
    // Clients installed before the complete-manifest pointer existed fall back to their stored manifest.
    const saved = (manifest ? await meta.match(COMPLETE_MANIFEST) : undefined) ?? await meta.match(new URL(request.url).pathname);
    if (saved && manifest) rememberHashes(await saved.clone().json() as OfflineManifest);
    return saved ?? Response.error();
  }
  if (response.status === 200) {
    const copy = response.clone();
    const json = manifest ? await response.clone().json() as OfflineManifest : undefined;
    // Cached bytes are verified on read (data) and by saveGeneration in the background, so the
    // manifest itself is returned without hashing anything on the boot path.
    if (json) rememberHashes(json);
    background(event, (async () => {
      await (await caches.open(META)).put(new URL(request.url).pathname, copy);
      if (json) await syncGeneration(json);
    })());
  }
  return response;
}

async function data(request: Request, generation: string, event: FetchEvent): Promise<Response> {
  const name = `rr-data-${generation}`;
  const key = new URL(request.url).pathname;
  if (await caches.has(name)) {
    const cache = await caches.open(name);
    const cached = await cache.match(key);
    const hash = hashes.get(key);
    const verifiedKey = `${generation}|${key}|${hash}`;
    if (cached) {
      if (!hash || verified.has(verifiedKey)) return cached;
      if (await hashMatches(cached.clone(), hash)) { verified.add(verifiedKey); return cached; }
      await cache.delete(key);
    }
  }
  try {
    const response = await fetch(request);
    if (response.status === 200) {
      const hash = hashes.get(key);
      if (hash && !await hashMatches(response.clone(), hash)) return Response.error();
      const copy = response.clone();
      background(event, serialize(async () => {
        if ((await order(GEN_ORDER)).includes(generation)) await (await caches.open(name)).put(key, copy);
      }));
    }
    return response;
  } catch { return Response.error(); }
}

async function vendor(request: Request, event: FetchEvent): Promise<Response> {
  const cache = await caches.open("rr-vendor");
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) background(event, cache.put(request, response.clone()));
    return response;
  } catch { return Response.error(); }
}

sw.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  switch (classify(url, sw.location.origin, event.request.mode)) {
    case "navigate": event.respondWith(navigate(event.request)); break;
    case "shell": event.respondWith(shell(event.request, event)); break;
    case "data-manifest": event.respondWith(networkFirst(event.request, event, true)); break;
    case "data-root": event.respondWith(networkFirst(event.request, event, false)); break;
    case "data-gen": event.respondWith(data(event.request, url.pathname.split("/")[2]!, event)); break;
    case "vendor": event.respondWith(vendor(event.request, event)); break;
  }
});

function syncGeneration(manifest: OfflineManifest): Promise<void> {
  rememberHashes(manifest);
  const pending = syncing.get(manifest.generation);
  if (pending) return pending;
  // Serialize promotion and pruning as well as deduping a generation's downloads.
  const work = serialize(() => saveGeneration(manifest));
  syncing.set(manifest.generation, work);
  void work.finally(() => syncing.delete(manifest.generation)).catch(() => {});
  return work;
}

async function saveGeneration(manifest: OfflineManifest): Promise<void> {
  const today = nyDate(Date.now());
  const files = generationFiles(manifest, today);
  const cache = await caches.open(`rr-data-${manifest.generation}`);
  const cached = await cachedUrls(cache);
  await verifyCachedFiles(manifest, cache, files, cached);
  const missing = files.filter((file) => !cached.has(file.url));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, missing.length) }, async () => {
    while (next < missing.length) {
      const file = missing[next++]!;
      try {
        const response = await fetch(file.url, { cache: "no-cache" });
        if (response.status !== 200) continue;
        if (file.sha256) {
          if (!await hashMatches(response.clone(), file.sha256)) continue;
        }
        await cache.put(file.url, response);
        cached.add(file.url);
        if (file.sha256) verified.add(`${manifest.generation}|${file.url}|${file.sha256.toLowerCase()}`);
      } catch { /* An incomplete generation is retried on the next manifest fetch. */ }
    }
  }));
  if (!generationComplete(files, cached)) return;
  const keep = generationsToKeep(await order(GEN_ORDER), manifest.generation);
  await recordOrder(GEN_ORDER, keep);
  // This pointer is independent of the latest online manifest, and changes only after all saves.
  await (await caches.open(META)).put(COMPLETE_MANIFEST, Response.json(manifest));
  await prune("rr-data-", keep);
  const first = addDays(today, -OFFLINE_DAYS_BACK);
  const protectedUrls = new Set(files.map((file) => file.url));
  for (const [date, day] of Object.entries(manifest.days)) {
    if (date >= first) continue;
    for (const file of Object.values(day)) {
      const url = `/data/${file.file}`;
      if (!protectedUrls.has(url)) { await cache.delete(url); cached.delete(url); }
    }
  }
  const dates = savedSearchDates(manifest, cached);
  for (const client of await sw.clients.matchAll({ type: "window" })) {
    client.postMessage({ type: "rr-offline-ready", generation: manifest.generation, dates });
  }
}

function rememberHashes(manifest: OfflineManifest): void {
  for (const day of Object.values(manifest.days)) for (const file of Object.values(day)) {
    if (file.sha256) hashes.set(`/data/${file.file}`, file.sha256.toLowerCase());
  }
}

async function verifyCachedFiles(manifest: OfflineManifest, cache: Cache, files: ReturnType<typeof generationFiles>, cached: Set<string>): Promise<void> {
  // Re-check pre-existing bytes, including older saved days outside today's download window.
  const toCheck = [...files, ...Object.values(manifest.days).flatMap((day) => Object.values(day)
    .map((file) => ({ url: `/data/${file.file}`, ...(file.sha256 ? { sha256: file.sha256 } : {}) })))];
  for (const file of toCheck) {
    if (!cached.has(file.url) || !file.sha256) continue;
    const key = `${manifest.generation}|${file.url}|${file.sha256.toLowerCase()}`;
    if (verified.has(key)) continue;
    const response = await cache.match(file.url);
    if (response && await hashMatches(response, file.sha256)) verified.add(key);
    else { await cache.delete(file.url); cached.delete(file.url); }
  }
}

sw.addEventListener("message", (event) => {
  const port = event.ports[0];
  if (event.data?.type !== "rr-offline-status" || !port) return;
  event.waitUntil((async () => {
    let generation: string | null = null;
    let dates: string[] = [];
    try {
      const meta = await caches.open(META);
      const response = await meta.match(COMPLETE_MANIFEST) ?? await meta.match(MANIFEST);
      if (response) {
        const manifest = await response.json() as OfflineManifest;
        rememberHashes(manifest);
        generation = manifest.generation;
        const name = `rr-data-${generation}`;
        if (await caches.has(name)) dates = savedSearchDates(manifest, await cachedUrls(await caches.open(name)));
      }
    } catch { /* No usable saved manifest or cache. */ }
    port.postMessage({ generation, dates });
    // First visit: the page fetched the manifest before this worker controlled it, so nothing has
    // been saved yet. Fetch it now; rr-offline-ready tells the page when the window is saved.
    if (dates.length === 0) await refreshManifest();
  })());
});

async function refreshManifest(): Promise<void> {
  try {
    const response = await fetch(MANIFEST, { cache: "no-cache" });
    if (response.status !== 200) return;
    await (await caches.open(META)).put(MANIFEST, response.clone());
    await syncGeneration(await response.json() as OfflineManifest);
  } catch { /* Offline or a failed save: retried on the next manifest fetch. */ }
}

async function hashMatches(response: Response, expected: string): Promise<boolean> {
  const hash = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex === expected.toLowerCase();
}
