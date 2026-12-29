import { afterEach, beforeEach, describe, it } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchFeed, installFeed, prunePredecessor, readFeedBody, type FetchMeta } from "./fetch.ts";
import type { FeedSource } from "./feeds.ts";
import { zipBytes } from "./zip-write.ts";

function response(chunks: number[], length?: string) {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const n = chunks.shift();
      if (n === undefined) controller.close();
      else controller.enqueue(new Uint8Array(n));
    },
    cancel() { cancelled = true; },
  });
  return { res: new Response(body, { headers: length === undefined ? {} : { "content-length": length } }), cancelled: () => cancelled };
}

describe("bounded feed downloads", () => {
  it("accepts the exact size ceiling without Content-Length", async () => {
    const r = response([2, 3]);
    assert.equal((await readFeedBody(r.res, 5)).length, 5);
    assert.equal(r.res.body!.locked, false);
  });
  it("rejects a declared oversized body and cancels it before reading", async () => {
    const r = response([1, 1], "6");
    await assert.rejects(readFeedBody(r.res, 5), /exceeds 5 byte limit/);
    assert.equal(r.cancelled(), true);
    assert.equal(r.res.body!.locked, false);
  });
  it("counts streamed bytes with absent or misleading Content-Length", async () => {
    for (const length of [undefined, "1"]) {
      const r = response([3, 3, 3, 3], length);
      await assert.rejects(readFeedBody(r.res, 5), /exceeds 5 byte limit/);
      assert.equal(r.cancelled(), true);
      assert.equal(r.res.body!.locked, false);
    }
  });
  it("propagates a failed response stream", async () => {
    const res = new Response(new ReadableStream({ start(c) { c.error(new Error("download interrupted")); } }));
    await assert.rejects(readFeedBody(res, 5), /download interrupted/);
    assert.equal(res.body!.locked, false);
  });
  it("rejects a response without a body", async () => {
    await assert.rejects(readFeedBody(new Response(null), 5), /no body/);
  });
});

// Synthetic feed zips and a scripted fetch: no network, no real waiting.
const gtfs = (first: string, last: string, note = "") => zipBytes({
  "routes.txt": "route_id\n", "trips.txt": "trip_id\n", "stops.txt": "stop_id\n", "stop_times.txt": `trip_id${note}\n`,
  "calendar.txt": `service_id,start_date,end_date\ns,${first},${last}\n`,
});
const URL_A = "https://a.example.test/feed.zip";
const URL_B = "https://b.example.test/feed.zip";
const feed: FeedSource = { id: "path", label: "Synthetic", urls: [URL_A], agencies: ["path"] };
const NOW = new Date("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

type Answer = number | Buffer | "throw" | "broken" | "timeout" | "stalled" | { status: number; finalUrl: string };
/** Answers each request with the next entry; records URLs, request headers, waits and unread bodies. */
function script(...answers: Answer[]) {
  const urls: string[] = [], headers: Record<string, string>[] = [], waits: number[] = [], bodies: { cancelled: boolean }[] = [];
  const get = (async (url: string, init: RequestInit) => {
    urls.push(url);
    headers.push(init.headers as Record<string, string>);
    const answer = answers.shift();
    if (answer === undefined) throw new Error("unexpected request");
    if (answer === "throw") throw new TypeError("fetch failed");
    // What AbortSignal.timeout raises, before the response or while its body is being read.
    const timedOut = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
    if (answer === "timeout") throw timedOut();
    const state = { cancelled: false };
    let res: Response;
    if (answer === "broken" || answer === "stalled") {
      res = new Response(new ReadableStream({ start(c) { c.error(answer === "stalled" ? timedOut() : new Error("socket hang up")); } }));
    } else if (Buffer.isBuffer(answer)) {
      res = new Response(new Uint8Array(answer), { headers: { etag: '"new"' } });
    } else {
      const status = typeof answer === "number" ? answer : answer.status;
      bodies.push(state);
      res = new Response(status === 304 ? null : new ReadableStream({ cancel() { state.cancelled = true; } }), { status });
    }
    Object.defineProperty(res, "url", { value: typeof answer === "object" && !Buffer.isBuffer(answer) ? answer.finalUrl : url });
    return res;
  }) as typeof fetch;
  return { options: { fetch: get, sleep: async (ms: number) => { waits.push(ms); } }, urls, headers, waits, bodies };
}

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "fetch-feed-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const read = (name: string) => readFile(join(dir, name), "utf8");
const readMeta = async (id = "path") => JSON.parse(await read(`${id}.meta.json`)) as FetchMeta;
async function cache(meta: Partial<FetchMeta>, body = gtfs("20261101", "20261231")) {
  const full: FetchMeta = { id: "path", url: URL_A, sha256: "0".repeat(64), bytes: body.length, fetchedAt: hoursAgo(900), etag: '"old"', ...meta };
  await writeFile(join(dir, "path.zip"), body);
  await writeFile(join(dir, "path.meta.json"), JSON.stringify(full, null, 2));
  return { meta: full, body };
}

describe("feed fetching", () => {
  it("retries transient failures with waits, then saves the download", async () => {
    const body = gtfs("20261101", "20261231");
    for (const first of [503, 500, 429, 408, "throw", "broken"] as const) {
      const s = script(first, 502, body);
      const result = await fetchFeed(feed, dir, NOW, s.options);
      assert.equal(result.keptAfter, undefined);
      assert.deepEqual(s.waits, [5_000, 15_000]);
      assert.equal(s.urls.length, 3);
      assert.ok(s.bodies.every((b) => b.cancelled), "discarded bodies are cancelled");
      assert.equal(result.meta.fetchedAt, NOW.toISOString());
      assert.equal(result.meta.checkedAt, NOW.toISOString());
      assert.deepEqual(await readMeta(), result.meta);
      await rm(join(dir, "path.zip"));
      await rm(join(dir, "path.meta.json"));
    }
  });

  it("retries a hanging source only once", async () => {
    await cache({ fetchedAt: hoursAgo(1) });
    for (const answer of ["timeout", "stalled"] as const) {
      const s = script(answer, answer);
      assert.ok((await fetchFeed(feed, dir, NOW, s.options)).keptAfter, "still transient");
      assert.deepEqual([s.urls.length, s.waits], [2, [5_000]]);
    }
    const s = script("timeout", 503, gtfs("20261101", "20261231"));
    assert.equal((await fetchFeed(feed, dir, NOW, s.options)).keptAfter, undefined);
    assert.equal(s.urls.length, 3);
  });

  it("keeps a recently confirmed copy when every source keeps failing transiently", async () => {
    for (const confirmed of [{ fetchedAt: hoursAgo(900), checkedAt: hoursAgo(48) }, { fetchedAt: hoursAgo(20) }]) {
      const { meta, body } = await cache(confirmed);
      const s = script(503, "throw", "broken", 503, 503, 503);
      const result = await fetchFeed({ ...feed, urls: [URL_A, URL_B] }, dir, NOW, s.options);
      assert.deepEqual(s.urls, [URL_A, URL_A, URL_A, URL_B, URL_B, URL_B]);
      assert.equal(result.keptAfter?.length, 2);
      assert.deepEqual(result.meta, meta, "neither fetchedAt nor checkedAt moves");
      assert.deepEqual(await readMeta(), meta);
      assert.deepEqual(await readFile(join(dir, "path.zip")), body);
    }
  });

  it("fails once the copy has gone unconfirmed for over 48 hours, or there is none", async () => {
    await assert.rejects(fetchFeed(feed, dir, NOW, script(503, 503, 503).options), /All sources failed[\s\S]*HTTP 503/);
    for (const confirmed of [{ fetchedAt: hoursAgo(1), checkedAt: hoursAgo(49) }, { fetchedAt: hoursAgo(49) }]) {
      await cache(confirmed);
      await assert.rejects(fetchFeed(feed, dir, NOW, script(503, 503, 503).options), /All sources failed/);
    }
    await cache({ fetchedAt: hoursAgo(1) });
    await rm(join(dir, "path.zip"));
    await assert.rejects(fetchFeed(feed, dir, NOW, script(503, 503, 503).options), /All sources failed/);
  });

  it("neither retries nor covers up a permanent failure", async () => {
    const cached = await cache({ fetchedAt: hoursAgo(1) });
    const permanent: Answer[] = [404, 403, Buffer.from("<html>maintenance</html>"), { status: 200, finalUrl: "http://a.example.test/feed.zip" }];
    for (const answer of permanent) {
      const s = script(answer);
      await assert.rejects(fetchFeed(feed, dir, NOW, s.options), /All sources failed/);
      assert.deepEqual([s.urls.length, s.waits.length], [1, 0]);
    }
    // One permanent failure among transient ones is enough, on the same URL or a mirror.
    await assert.rejects(fetchFeed(feed, dir, NOW, script(503, 404).options), /HTTP 404/);
    await assert.rejects(fetchFeed({ ...feed, urls: [URL_A, URL_B] }, dir, NOW, script(503, 503, 503, 404).options), /HTTP 404/);
    assert.deepEqual(await readMeta(), cached.meta);
  });

  it("falls back to a mirror", async () => {
    const s = script(404, gtfs("20261101", "20261231"));
    assert.equal((await fetchFeed({ ...feed, urls: [URL_A, URL_B] }, dir, NOW, s.options)).meta.url, URL_B);
  });

  it("records a 304 as a confirmation without moving fetchedAt", async () => {
    const { meta, body } = await cache({});
    const s = script(304);
    const result = await fetchFeed(feed, dir, NOW, s.options);
    assert.equal(s.headers[0]!["if-none-match"], '"old"');
    assert.equal(result.meta.notModified, true);
    assert.deepEqual(await readMeta(), { ...meta, checkedAt: NOW.toISOString() });
    assert.deepEqual(await readFile(join(dir, "path.zip")), body);
    // That confirmation is what a later outage is measured from.
    const later = new Date(NOW.getTime() + 47 * 3600_000);
    assert.ok((await fetchFeed(feed, dir, later, script(503, 503, 503).options)).keptAfter);
  });
});

describe("outgoing file handover (path-web)", () => {
  const meta = (tag: string) => ({ id: "path-web", sha256: tag, fetchedAt: NOW.toISOString() });
  const install = async (body: Buffer, tag: string, today: string) => {
    const actions: string[] = [];
    await installFeed("path-web", dir, body, meta(tag), today, await prunePredecessor("path-web", dir, today, actions), actions);
    return actions;
  };

  it("keeps the outgoing file for a replacement that starts later, through repeated refreshes", async () => {
    const outgoing = gtfs("20261116", "20270120");
    await install(outgoing, "old", "20261221");
    const next = gtfs("20270124", "20270125");
    assert.match((await install(next, "new", "20261221")).join(), /kept path-web-prev \(20261116→20270120\); replacement starts 20270124/);
    const refreshed = gtfs("20270124", "20270126", ",refreshed");
    assert.deepEqual(await install(refreshed, "newer", "20261222"), []);
    assert.deepEqual(await readFile(join(dir, "path-web-prev.zip")), outgoing);
    assert.equal((await readMeta("path-web-prev")).sha256, "old");
    assert.deepEqual(await readFile(join(dir, "path-web.zip")), refreshed);
    assert.equal((await readMeta("path-web")).sha256, "newer");
    // Gone once its service is over, by when the new file is the one in force.
    assert.match((await install(refreshed, "newer", "20270124")).join(), /removed path-web-prev/);
    assert.deepEqual((await readdir(dir)).sort(), ["path-web.meta.json", "path-web.zip"]);
  });

  it("replaces in place when the new file already covers today", async () => {
    await install(gtfs("20261116", "20270120"), "old", "20261221");
    assert.deepEqual(await install(gtfs("20261116", "20270121"), "new", "20261222"), []);
    assert.deepEqual((await readdir(dir)).sort(), ["path-web.meta.json", "path-web.zip"]);
  });

  it("leaves the current copy alone when the new one can't be read", async () => {
    const current = gtfs("20261116", "20270120");
    await install(current, "old", "20261221");
    await assert.rejects(install(Buffer.from("not a zip"), "bad", "20261222"));
    assert.deepEqual(await readFile(join(dir, "path-web.zip")), current);
    assert.equal((await readMeta("path-web")).sha256, "old");
    assert.deepEqual((await readdir(dir)).sort(), ["path-web.meta.json", "path-web.zip"]);
  });
});
