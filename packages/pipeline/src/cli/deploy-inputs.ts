/**
 * Decide whether a run needs the full build, test and deploy, or can stop after `fetch`.
 *
 * A scheduled run stops early only when it would rebuild what is already live and production still
 * serves that build:
 * 1. Inputs: the same commit, the same New York date (the timetable window starts at yesterday, so
 *    it moves daily), the same public site configuration (the relay URL baked into the site), and
 *    every fetched feed's contents (see zipContentSha256; plus the NJT file dates the build reads)
 *    equal to the record saved after the last deploy that passed its smoke check.
 * 2. Production: the live site serves that deploy's build id (`/build.json`, stamped into the tested
 *    site by CI with the run id), data generation and CSP, and the relay answers with a valid frame
 *    (the app's own `parseFrame`). A dashboard rollback, a deploy that failed its smoke check, or a
 *    broken relay therefore forces a full run, and the full run's smoke check reports it. This is a
 *    light probe: timetable file checksums and the service worker are checked only by smoke.
 * Pushes and manual runs always run everything, and so does a run with no usable record (first run,
 * expired cache) or one where production can't be checked.
 *
 * The skip treats builds as equivalent when the timetable contents and site inputs are unchanged.
 * It is not byte-for-byte: a new build would record newer fetch times and zip hashes in its network
 * metadata, and that difference is deliberately ignored.
 *
 * Usage (CI): tsx deploy-inputs.ts --event <event> --commit <sha> [--record <file>]
 *   [--site-config <string>] [--site <url>] [--relay <url>]
 * Prints the decision; writes `full` and `inputs` (this run's inputs, one line of JSON) to
 * $GITHUB_OUTPUT and the reason to $GITHUB_STEP_SUMMARY when they are set.
 */
import { createHash } from "node:crypto";
import { appendFile, readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import yauzl from "yauzl";
import { localDateOf } from "@railrouter/core";
import { parseFrame } from "../../../../apps/web/src/worker/relay-frame.ts";
import { MAX_GTFS_ENTRY_BYTES } from "../gtfs-zip.ts";

/** What a run would build from, computed by the `fetch` job. */
export interface BuildInputs {
  v: 2;
  commit: string;
  /** New York service date (YYYYMMDD) the run was made on. */
  date: string;
  /** sha256 of the public site configuration (the relay URL baked into the site). */
  site: string;
  /** feed id → `content:<sha256>` of the zip's tables or `file:<sha256>` from its meta, then `@YYYYMMDD` where the build reads the fetch date */
  feeds: Record<string, string>;
}

/** Saved by the smoke job after a deploy passed: its inputs plus what production should serve. */
export interface DeployRecord extends BuildInputs {
  /** Build id of the deployed site (`<run id>-<attempt>`, from its `/build.json`). */
  build: string;
  /** Data generation of the deployed site. */
  generation: string;
  /** sha256 of the deployed site's Content-Security-Policy (carries that build's script hashes). */
  csp: string;
}

/** What production serves now (read only when every input matched). */
export interface LiveState {
  build?: string;
  generation?: string;
  csp?: string;
  relayOk: boolean;
  error?: string;
}

export interface Decision {
  full: boolean;
  reason: string;
}

/** The build picks NJT's rail file or its predecessor by the New York date each was fetched on. */
const FETCH_DATE_MATTERS = new Set(["njt-rail-api", "njt-rail-api-prev"]);

const HEX64 = /^[0-9a-f]{64}$/;
const FEED_ID = /^[a-z0-9][a-z0-9-]*$/;
const FEED_HASH = /^(content|file):[0-9a-f]{64}(@\d{8})?$/;

export interface ZipLimits {
  maxEntryBytes: number;
  maxTotalBytes: number;
}

/**
 * sha256 of the tables a feed zip gives the build: each table's name and uncompressed bytes, in name
 * order. Like the GTFS reader (`GtfsZip`), tables are keyed by basename and a later entry with the
 * same basename replaces an earlier one, so the hash covers exactly what the compiler reads. Zip
 * timestamps and compression are left out: the MTA rewrites its subway file every hour with new
 * entry dates even when no table changed, so the zip file's own sha256 changes with them.
 */
export async function zipContentSha256(path: string, limits: ZipLimits = { maxEntryBytes: MAX_GTFS_ENTRY_BYTES, maxTotalBytes: 4 * MAX_GTFS_ENTRY_BYTES }): Promise<string> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, z) => (err || !z ? reject(err) : resolve(z))),
  );
  try {
    const tables = new Map<string, yauzl.Entry>();
    await new Promise<void>((resolve, reject) => {
      zip.on("entry", (entry: yauzl.Entry) => {
        if (entry.uncompressedSize > limits.maxEntryBytes) {
          reject(new Error(`${entry.fileName}: uncompressed size exceeds ${limits.maxEntryBytes} byte limit`));
          return;
        }
        const name = entry.fileName.split("/").pop() ?? entry.fileName;
        if (name) tables.set(name, entry);
        zip.readEntry();
      });
      zip.on("end", () => resolve());
      zip.on("error", reject);
      zip.readEntry();
    });
    const total = createHash("sha256");
    let totalBytes = 0;
    for (const name of [...tables.keys()].sort()) {
      const stream = await new Promise<Readable>((resolve, reject) => zip.openReadStream(tables.get(name)!, (err, s) => (err || !s ? reject(err) : resolve(s))));
      const part = createHash("sha256");
      let bytes = 0;
      try {
        for await (const chunk of stream) {
          bytes += (chunk as Buffer).length;
          totalBytes += (chunk as Buffer).length;
          if (bytes > limits.maxEntryBytes) throw new Error(`${name}: uncompressed stream exceeds ${limits.maxEntryBytes} byte limit`);
          if (totalBytes > limits.maxTotalBytes) throw new Error(`${path}: uncompressed total exceeds ${limits.maxTotalBytes} byte limit`);
          part.update(chunk as Buffer);
        }
      } finally {
        stream.destroy();
      }
      total.update(`${name}\0${part.digest("hex")}\n`);
    }
    return total.digest("hex");
  } finally {
    zip.close();
  }
}

/**
 * Every top-level `<id>.meta.json` in the raw folder → a hash of that feed: the content hash of
 * `<id>.zip`, or the meta's file sha256 if there is no zip next to it; plus `@YYYYMMDD` (New York
 * fetch date) for the feeds whose fetch date the build reads. A meta without a sha256 is an error.
 */
export async function readFeedHashes(rawDir: string, limits?: ZipLimits): Promise<Record<string, string>> {
  const feeds: Record<string, string> = {};
  const names = (await readdir(rawDir, { withFileTypes: true })).filter((d) => d.isFile() && d.name.endsWith(".meta.json")).map((d) => d.name).sort();
  for (const name of names) {
    const id = name.slice(0, -".meta.json".length);
    if (!FEED_ID.test(id)) throw new Error(`${name}: unexpected feed id`);
    const meta = JSON.parse(await readFile(join(rawDir, name), "utf8")) as { sha256?: unknown; fetchedAt?: unknown };
    if (typeof meta.sha256 !== "string" || !HEX64.test(meta.sha256)) throw new Error(`${name}: no sha256`);
    const zipPath = join(rawDir, `${id}.zip`);
    let hash = (await stat(zipPath).then((s) => s.isFile(), () => false)) ? `content:${await zipContentSha256(zipPath, limits)}` : `file:${meta.sha256}`;
    if (FETCH_DATE_MATTERS.has(id)) {
      const at = typeof meta.fetchedAt === "string" ? Date.parse(meta.fetchedAt) : NaN;
      if (!Number.isFinite(at)) throw new Error(`${name}: no fetchedAt`);
      hash += `@${localDateOf(at)}`;
    }
    feeds[id] = hash;
  }
  if (!names.length) throw new Error(`no feeds in ${rawDir}`);
  return feeds;
}

export function sha256Hex(config: string): string {
  return createHash("sha256").update(config).digest("hex");
}

function validInputs(r: Partial<BuildInputs>): boolean {
  return r.v === 2
    && typeof r.commit === "string" && /^[0-9a-f]{40}$/.test(r.commit)
    && typeof r.date === "string" && /^\d{8}$/.test(r.date)
    && typeof r.site === "string" && HEX64.test(r.site)
    && !!r.feeds && typeof r.feeds === "object" && !Array.isArray(r.feeds)
    && Object.keys(r.feeds).length > 0
    && Object.entries(r.feeds).every(([id, h]) => FEED_ID.test(id) && typeof h === "string" && FEED_HASH.test(h));
}

/** A saved record, or undefined when it is missing, unreadable, malformed or from another format version. */
export function parseRecord(text: string | undefined): DeployRecord | undefined {
  if (!text) return undefined;
  try {
    const r = JSON.parse(text) as Partial<DeployRecord>;
    if (!validInputs(r)) return undefined;
    if (typeof r.build !== "string" || !/^\d+-\d+$/.test(r.build)) return undefined;
    if (typeof r.generation !== "string" || !/^[0-9a-f]{12}$/.test(r.generation)) return undefined;
    if (typeof r.csp !== "string" || !HEX64.test(r.csp)) return undefined;
    return r as DeployRecord;
  } catch {
    return undefined;
  }
}

/** Step 1: undefined when every input matches the record (production must then be checked). */
export function compareInputs(event: string, current: BuildInputs, last: DeployRecord | undefined): Decision | undefined {
  if (event !== "schedule") return { full: true, reason: `${event} run: always runs everything` };
  if (!last) return { full: true, reason: "no usable record of the last successful deploy" };
  if (last.commit !== current.commit) return { full: true, reason: `code changed since the last successful deploy (${last.commit.slice(0, 7)} → ${current.commit.slice(0, 7)})` };
  if (last.date !== current.date) return { full: true, reason: `daily full run: timetable window moves from ${last.date} to ${current.date}` };
  if (last.site !== current.site) return { full: true, reason: "site configuration (relay URL) changed since the last successful deploy" };
  const ids = [...new Set([...Object.keys(last.feeds), ...Object.keys(current.feeds)])].sort();
  const changed = ids.filter((id) => last.feeds[id] !== current.feeds[id]);
  if (changed.length) return { full: true, reason: `feeds changed since the last successful deploy: ${changed.join(", ")}` };
  return undefined;
}

/** Step 2: skip only if production still serves the recorded deploy and the relay answers. */
export function compareLive(last: DeployRecord, live: LiveState): Decision {
  if (live.error) return { full: true, reason: `couldn't check production (${live.error}); a full run re-checks it` };
  if (live.build !== last.build) return { full: true, reason: `production serves site build ${live.build ?? "?"}, not ${last.build} from the last successful deploy (rollback or failed deploy)` };
  if (live.generation !== last.generation) return { full: true, reason: `production serves data generation ${live.generation ?? "?"}, not ${last.generation} from the last successful deploy (rollback or failed deploy)` };
  if (live.csp !== last.csp) return { full: true, reason: "production serves a different site build than the last successful deploy (rollback or failed deploy)" };
  if (!live.relayOk) return { full: true, reason: "relay check failed; a full run re-runs the production smoke check" };
  return { full: false, reason: `inputs match the last successful deploy (${last.date}, ${last.commit.slice(0, 7)}, build ${last.build}, generation ${last.generation}) and production serves it; stopping after fetch` };
}

/** True when a relay response is a well-formed frame holding exactly one part, `lirr`, with status 200. */
export function relayFrameOk(status: number, bytes: Uint8Array): boolean {
  if (status !== 200) return false;
  try {
    const parts = parseFrame(bytes);
    return parts.length === 1 && parts[0]!.name === "lirr" && parts[0]!.status === 200;
  } catch {
    return false;
  }
}

/** Read-only GETs, mirroring apps/web/scripts/smoke.mjs. */
export async function readLive(site: string, relay: string | undefined, get: (url: string, init?: RequestInit) => Promise<Response> = (url, init) => fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000), ...init })): Promise<LiveState> {
  try {
    const now = Date.now();
    const stamp = await get(`${site}/build.json?probe=${now}`);
    const build = stamp.status === 200 ? String(((await stamp.json()) as { build?: unknown }).build ?? "") : undefined;
    const manifest = await get(`${site}/data/manifest.json?probe=${now}`);
    if (manifest.status !== 200) return { relayOk: false, error: `manifest HTTP ${manifest.status}` };
    const generation = String(((await manifest.json()) as { generation?: unknown }).generation ?? "");
    const home = await get(`${site}/?probe=${now}`);
    await home.arrayBuffer();
    const header = home.headers.get("content-security-policy");
    if (home.status !== 200 || !header) return { relayOk: false, error: `home page HTTP ${home.status}${header ? "" : ", no CSP"}` };
    let relayOk = false;
    if (relay) {
      const res = await get(`${relay}/rt?feeds=lirr`, { headers: { origin: new URL(site).origin } });
      relayOk = relayFrameOk(res.status, new Uint8Array(await res.arrayBuffer()));
    }
    return { ...(build === undefined ? {} : { build }), generation, csp: sha256Hex(header), relayOk };
  } catch (err) {
    return { relayOk: false, error: (err as Error).name === "TimeoutError" ? "timeout" : "request failed" };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const event = arg("event"), commit = arg("commit"), recordPath = arg("record");
  const site = (arg("site") ?? "https://railrouter.app").replace(/\/$/, ""), relay = arg("relay")?.replace(/\/$/, "") || undefined;
  if (!event || !commit) throw new Error("usage: deploy-inputs.ts --event <name> --commit <sha> [--record <file>] [--site-config <s>] [--site <url>] [--relay <url>]");
  const current: BuildInputs = { v: 2, commit, date: localDateOf(Date.now()), site: sha256Hex(arg("site-config") ?? ""), feeds: await readFeedHashes(resolve(import.meta.dirname, "../../../../data/raw")) };
  if (!validInputs(current)) throw new Error("unexpected build inputs (commit must be a 40-hex sha)");
  const last = parseRecord(recordPath ? await readFile(recordPath, "utf8").catch(() => undefined) : undefined);
  const decision = compareInputs(event, current, last) ?? compareLive(last!, await readLive(site, relay));
  console.log(`${decision.full ? "Full run" : "Skip"}: ${decision.reason}`);
  for (const [id, sha] of Object.entries(current.feeds)) console.log(`  ${id.padEnd(18)} ${sha}${last && last.feeds[id] !== sha ? "  (changed)" : ""}`);
  if (process.env.GITHUB_OUTPUT) {
    // JSON.stringify escapes newlines, and every value was validated above.
    await appendFile(process.env.GITHUB_OUTPUT, `full=${decision.full}\ninputs=${JSON.stringify(current)}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `### ${decision.full ? "Full run" : "Skipped build and deploy"}\n${decision.reason.replace(/[\r\n]/g, " ")}\n`);
  }
}
