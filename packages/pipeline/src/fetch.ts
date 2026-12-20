import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  /** True when the server answered 304 and the cached copy was kept. */
  notModified?: boolean;
}

export interface FetchResult {
  meta: FetchMeta;
  zipPath: string;
  predecessorActions: string[];
}

// 2026-10-12 cached metadata: largest download 54,887,858 bytes (NJT HBLR API),
// public subway 19,333,621 bytes. 256 MiB gives nearly 5x headroom over the largest.
export const MAX_FEED_DOWNLOAD_BYTES = 256 * 1024 * 1024;

/** Bound actual streamed bytes, including responses without an honest Content-Length. */
export async function readFeedBody(res: Response, maxBytes = MAX_FEED_DOWNLOAD_BYTES): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid download size limit");
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Feed response has no body");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    const declared = Number(res.headers.get("content-length"));
    if (declared > maxBytes) throw new Error(`Feed download exceeds ${maxBytes} byte limit`);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error(`Feed download exceeds ${maxBytes} byte limit`);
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

/**
 * Download a feed into `rawDir/<id>.zip`, using conditional requests so unchanged
 * feeds are not re-downloaded. Falls back through mirror URLs in order.
 */
export async function fetchFeed(feed: FeedSource, rawDir: string, now: Date): Promise<FetchResult> {
  await mkdir(rawDir, { recursive: true });
  const zipPath = join(rawDir, `${feed.id}.zip`);
  const metaPath = join(rawDir, `${feed.id}.meta.json`);
  const previous = await readMeta(metaPath);
  const prevZipPath = join(rawDir, `${feed.id}-prev.zip`);
  const prevMetaPath = join(rawDir, `${feed.id}-prev.meta.json`);
  const today = localDateOf(now.getTime());
  const predecessorActions: string[] = [];
  let prevCoverage: ServiceCoverage | undefined;
  if (await stat(prevZipPath).catch(() => undefined)) {
    prevCoverage = await coverageOf(prevZipPath);
    if (stalePredecessor(prevCoverage, today)) {
      await rm(prevZipPath);
      await rm(prevMetaPath, { force: true });
      predecessorActions.push(`removed ${feed.id}-prev (service ended ${prevCoverage.last})`);
      prevCoverage = undefined;
    }
  }
  const errors: string[] = [];

  for (const url of feed.urls) {
    const headers: Record<string, string> = { "user-agent": "RailRouter/0.1 (personal journey planner)" };
    if (previous?.url === url) {
      if (previous.etag) headers["if-none-match"] = previous.etag;
      if (previous.lastModified) headers["if-modified-since"] = previous.lastModified;
    }
    let res: Response;
    try {
      res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(180_000) });
    } catch (err) {
      errors.push(`${url}: ${(err as Error).message}`);
      continue;
    }
    // Timetables decide what riders are told: only accept bytes that arrived over HTTPS, redirects included.
    if (!url.startsWith("https://") || !res.url.startsWith("https://")) {
      errors.push(`${url}: not HTTPS (final URL ${res.url})`);
      continue;
    }
    if (res.status === 304 && previous) {
      return { zipPath, meta: { ...previous, notModified: true }, predecessorActions };
    }
    if (!res.ok) {
      errors.push(`${url}: HTTP ${res.status}`);
      continue;
    }
    let body: Buffer;
    try {
      body = await readFeedBody(res);
    } catch (err) {
      errors.push(`${url}: ${(err as Error).message}`);
      continue;
    }
    // Zip local file header magic "PK\x03\x04" — guards against HTML error pages served with 200.
    if (body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) {
      errors.push(`${url}: response is not a zip (${body.length} bytes)`);
      continue;
    }
    const meta: FetchMeta = {
      id: feed.id,
      url,
      sha256: createHash("sha256").update(body).digest("hex"),
      bytes: body.length,
      fetchedAt: now.toISOString(),
    };
    const etag = res.headers.get("etag");
    const lastModified = res.headers.get("last-modified");
    if (etag) meta.etag = etag;
    if (lastModified) meta.lastModified = lastModified;

    const tmpPath = `${zipPath}.tmp`;
    await writeFile(tmpPath, body);
    try {
      const incoming = await coverageOf(tmpPath);
      if (await stat(zipPath).catch(() => undefined)) {
        const current = await coverageOf(zipPath);
        if (keepPredecessor(incoming, current, today, prevCoverage)) {
          if (!previous) throw new Error(`Cannot preserve ${feed.id}: current fetch metadata is missing`);
          await rename(zipPath, prevZipPath);
          await rename(metaPath, prevMetaPath);
          predecessorActions.push(`kept ${feed.id}-prev (${current.first}→${current.last}); replacement starts ${incoming.first}`);
        }
      }
      await rename(tmpPath, zipPath);
    } finally {
      await rm(tmpPath, { force: true });
    }
    await writeFile(metaPath, JSON.stringify(meta, null, 2));
    return { zipPath, meta, predecessorActions };
  }
  throw new Error(`All sources failed for ${feed.id}:\n  ${errors.join("\n  ")}`);
}
