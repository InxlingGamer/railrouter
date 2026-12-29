import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { localDateOf } from "@railrouter/core";
import type { FeedSource } from "./feeds.ts";
import { GtfsZip } from "./gtfs-zip.ts";
import { serviceDateRange } from "./service-calendar.ts";
import { keepPredecessor, stalePredecessor, type ServiceCoverage } from "./predecessor.ts";

export interface FetchMeta {
  id: string;
  url: string;
  etag?: string;
  lastModified?: string;
  sha256: string;
  bytes: number;
  fetchedAt: string;
  /** Last time the source vouched for these bytes: downloaded, or answered 304. */
  checkedAt?: string;
  /** True when the server answered 304 and the cached copy was kept. */
  notModified?: boolean;
}

export interface FetchResult {
  meta: FetchMeta;
  zipPath: string;
  predecessorActions: string[];
  /** The errors, when every source failed transiently and the cached copy stands in (see MAX_UNCONFIRMED_MS). */
  keptAfter?: string[];
}

/** Test seams; both default to the real thing. */
export interface FetchOptions {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<unknown>;
}

// 2026-10-12 cached metadata: largest download 54,887,858 bytes (NJT HBLR API),
// public subway 19,333,621 bytes. 256 MiB gives nearly 5x headroom over the largest.
export const MAX_FEED_DOWNLOAD_BYTES = 256 * 1024 * 1024;

/** How long a cached copy may stand in for a failing source, counted from when the source last confirmed it. */
export const MAX_UNCONFIRMED_MS = 48 * 3600_000;
/** Waits before the second and third attempt at a URL that failed transiently. */
const RETRY_WAITS_MS = [5_000, 15_000];

/** A response that asking again cannot fix. */
class UnusableResponse extends Error {}

/** Bound actual streamed bytes, including responses without an honest Content-Length. */
export async function readFeedBody(res: Response, maxBytes = MAX_FEED_DOWNLOAD_BYTES): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid download size limit");
  const reader = res.body?.getReader();
  if (!reader) throw new UnusableResponse("Feed response has no body");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    const declared = Number(res.headers.get("content-length"));
    if (declared > maxBytes) throw new UnusableResponse(`Feed download exceeds ${maxBytes} byte limit`);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new UnusableResponse(`Feed download exceeds ${maxBytes} byte limit`);
      chunks.push(value);
    }
    return Buffer.concat(chunks, bytes);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export interface DownloadRequest {
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes?: number;
}
/** `body` is absent for a 304. `transient`: a later attempt could succeed. */
export type Download = { res: Response; body?: Buffer } | { error: string; transient: boolean; timedOut?: boolean };

const failed = (err: unknown, transient = true): Download => ({ error: (err as Error).message, transient, timedOut: (err as Error).name === "TimeoutError" });

async function downloadOnce(url: string, request: DownloadRequest, get: typeof fetch): Promise<Download> {
  let res: Response;
  try {
    res = await get(url, { headers: request.headers, redirect: "follow", signal: AbortSignal.timeout(request.timeoutMs) });
  } catch (err) {
    return failed(err);
  }
  // An unread body would hold its socket open.
  const discard = async (error: string, transient = false): Promise<Download> => {
    await res.body?.cancel().catch(() => undefined);
    return { error, transient };
  };
  // Timetables decide what riders are told: only accept bytes that arrived over HTTPS, redirects included.
  if (!url.startsWith("https://") || !res.url.startsWith("https://")) return discard(`not HTTPS (final URL ${res.url})`);
  if (res.status === 304) return { res };
  if (!res.ok) return discard(`HTTP ${res.status}`, res.status === 408 || res.status === 429 || res.status >= 500);
  try {
    return { res, body: await readFeedBody(res, request.maxBytes) };
  } catch (err) {
    return failed(err, !(err instanceof UnusableResponse));
  }
}

/** One URL, up to three attempts while the failure is transient; a hanging source gets only one retry. */
export async function download(url: string, request: DownloadRequest, options: FetchOptions = {}): Promise<Download> {
  const get = options.fetch ?? fetch;
  const sleep = options.sleep ?? delay;
  let got = await downloadOnce(url, request, get);
  let timeouts = 0;
  for (const wait of RETRY_WAITS_MS) {
    if (!("error" in got) || !got.transient || (got.timedOut && ++timeouts > 1)) break;
    await sleep(wait);
    got = await downloadOnce(url, request, get);
  }
  return got;
}

async function readMeta(path: string): Promise<FetchMeta | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as FetchMeta;
  } catch {
    return undefined;
  }
}

async function coverageOf(path: string): Promise<ServiceCoverage> {
  const zip = await GtfsZip.open(path, { feed: true });
  try {
    return serviceDateRange(await zip.readAll("calendar.txt"), await zip.readAll("calendar_dates.txt"));
  } finally {
    zip.close();
  }
}

/** Remove `<id>-prev` once its service is over; returns the coverage of one that stays. */
export async function prunePredecessor(id: string, rawDir: string, today: string, actions: string[]): Promise<ServiceCoverage | undefined> {
  const prevZipPath = join(rawDir, `${id}-prev.zip`);
  if (!(await stat(prevZipPath).catch(() => undefined))) return undefined;
  const coverage = await coverageOf(prevZipPath);
  if (!stalePredecessor(coverage, today)) return coverage;
  await rm(prevZipPath);
  await rm(join(rawDir, `${id}-prev.meta.json`), { force: true });
  actions.push(`removed ${id}-prev (service ended ${coverage.last})`);
  return undefined;
}

/**
 * Save `body` as `<id>.zip` with its meta. A file that only starts after today first moves the
 * outgoing one to `<id>-prev`. The new zip is written aside, so a failure here loses no good copy.
 */
export async function installFeed(id: string, rawDir: string, body: Buffer, meta: object, today: string, prevCoverage: ServiceCoverage | undefined, actions: string[]): Promise<void> {
  const zipPath = join(rawDir, `${id}.zip`);
  const metaPath = join(rawDir, `${id}.meta.json`);
  const tmpPath = `${zipPath}.tmp`;
  await writeFile(tmpPath, body);
  try {
    const incoming = await coverageOf(tmpPath);
    if (await stat(zipPath).catch(() => undefined)) {
      const current = await coverageOf(zipPath);
      if (keepPredecessor(incoming, current, today, prevCoverage)) {
        if (!(await readMeta(metaPath))) throw new Error(`Cannot preserve ${id}: current fetch metadata is missing`);
        await rename(zipPath, join(rawDir, `${id}-prev.zip`));
        await rename(metaPath, join(rawDir, `${id}-prev.meta.json`));
        actions.push(`kept ${id}-prev (${current.first}→${current.last}); replacement starts ${incoming.first}`);
      }
    }
    await rename(tmpPath, zipPath);
  } finally {
    await rm(tmpPath, { force: true });
  }
  await writeFile(metaPath, JSON.stringify(meta, null, 2));
}

/**
 * Download a feed into `rawDir/<id>.zip`, using conditional requests so unchanged
 * feeds are not re-downloaded. Falls back through mirror URLs in order. If they all fail only
 * transiently, a copy confirmed within MAX_UNCONFIRMED_MS is kept instead of failing.
 */
export async function fetchFeed(feed: FeedSource, rawDir: string, now: Date, options: FetchOptions = {}): Promise<FetchResult> {
  await mkdir(rawDir, { recursive: true });
  const zipPath = join(rawDir, `${feed.id}.zip`);
  const metaPath = join(rawDir, `${feed.id}.meta.json`);
  const previous = await readMeta(metaPath);
  const today = localDateOf(now.getTime());
  const predecessorActions: string[] = [];
  const prevCoverage = await prunePredecessor(feed.id, rawDir, today, predecessorActions);
  const errors: string[] = [];
  let allTransient = true;
  const fail = (url: string, error: string, transient = false) => {
    errors.push(`${url}: ${error}`);
    allTransient &&= transient;
  };

  for (const url of feed.urls) {
    const headers: Record<string, string> = { "user-agent": "RailRouter/0.1 (personal journey planner)" };
    if (previous?.url === url) {
      if (previous.etag) headers["if-none-match"] = previous.etag;
      if (previous.lastModified) headers["if-modified-since"] = previous.lastModified;
    }
    const got = await download(url, { headers, timeoutMs: 180_000 }, options);
    if ("error" in got) {
      fail(url, got.error, got.transient);
      continue;
    }
    const { res, body } = got;
    if (!body) {
      if (!previous) {
        fail(url, `HTTP ${res.status}`);
        continue;
      }
      const meta = { ...previous, checkedAt: now.toISOString() };
      await writeFile(metaPath, JSON.stringify(meta, null, 2));
      return { zipPath, meta: { ...meta, notModified: true }, predecessorActions };
    }
    // Zip local file header magic "PK\x03\x04" — guards against HTML error pages served with 200.
    if (body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) {
      fail(url, `response is not a zip (${body.length} bytes)`);
      continue;
    }
    const meta: FetchMeta = {
      id: feed.id,
      url,
      sha256: createHash("sha256").update(body).digest("hex"),
      bytes: body.length,
      fetchedAt: now.toISOString(),
      checkedAt: now.toISOString(),
    };
    const etag = res.headers.get("etag");
    const lastModified = res.headers.get("last-modified");
    if (etag) meta.etag = etag;
    if (lastModified) meta.lastModified = lastModified;

    await installFeed(feed.id, rawDir, body, meta, today, prevCoverage, predecessorActions);
    return { zipPath, meta, predecessorActions };
  }
  // A brief upstream outage must not stop the other railways' updates; a long one still turns the run red.
  if (allTransient && previous && now.getTime() - Date.parse(previous.checkedAt ?? previous.fetchedAt) <= MAX_UNCONFIRMED_MS && (await stat(zipPath).catch(() => undefined))) {
    return { zipPath, meta: previous, predecessorActions, keptAfter: errors };
  }
  throw new Error(`All sources failed for ${feed.id}:\n  ${errors.join("\n  ")}`);
}
