import { createHash } from "node:crypto";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { addDays, localDateOf } from "@railrouter/core";
import { join, resolve } from "node:path";
import { FEEDS } from "../feeds.ts";
import { download, fetchFeed, installFeed, prunePredecessor, readFeedBody } from "../fetch.ts";
import { NjtClient, readEnvFile } from "../njt-client.ts";
import { GtfsZip } from "../gtfs-zip.ts";
import { buildPathGtfs, keepForHolidayTimetables, parsePathHolidayPages, parsePathSchedule, PATH_SCHEDULE_PAGES, PATH_SCHEDULES_INDEX } from "../path-web.ts";
import { zipBytes } from "../zip-write.ts";

const root = resolve(import.meta.dirname, "../../../..");
const rawDir = join(root, "data/raw");
const only = process.argv.slice(2);
let failed = false;

const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
/**
 * NJT allows ~10 logins per API per day, so in CI the static files come through the realtime relay,
 * which already holds a token (RT_URL + RELAY_STATIC_KEY). Locally, log in directly (cached tokens).
 */
const viaRelay = !!env.RT_URL && !!env.RELAY_STATIC_KEY;
async function njtStatic(api: "railgtfs" | "busgtfs", relayName: string): Promise<{ status: number; body: Uint8Array }> {
  if (viaRelay) {
    const res = await fetch(`${env.RT_URL!.replace(/\/$/, "")}/static/${relayName}`, { headers: { authorization: `Bearer ${env.RELAY_STATIC_KEY}` }, signal: AbortSignal.timeout(180_000) });
    return { status: res.status, body: await readFeedBody(res) };
  }
  return new NjtClient(env.NJT_USERNAME!, env.NJT_PASSWORD!, join(rawDir, ".njt-tokens.json")).call(api, "getGTFS");
}

for (const feed of FEEDS.filter((f) => only.length === 0 || only.includes(f.id))) {
  const started = performance.now();
  try {
    const { meta, predecessorActions, keptAfter } = await fetchFeed(feed, rawDir, new Date());
    const ms = Math.round(performance.now() - started);
    if (keptAfter) {
      const message = `${feed.id}: download failed, keeping the copy last confirmed ${meta.checkedAt ?? meta.fetchedAt} (${keptAfter.join("; ")})`;
      console.warn(`⚠ ${message}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Feed download failed::${message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);
    } else {
      const status = meta.notModified ? "not modified" : `${(meta.bytes / 1e6).toFixed(1)} MB`;
      console.log(`✔ ${feed.id.padEnd(12)} ${status.padEnd(14)} ${ms} ms  ${meta.url}`);
    }
    for (const action of predecessorActions) console.log(`  ${action}`);
  } catch (err) {
    failed = true;
    console.error(`✘ ${feed.id}: ${(err as Error).message}`);
  }
}

/**
 * NJ TRANSIT rail from the developer API (credentials required). Its trip ids match NJT's
 * GTFS-RT, unlike the public rail_data.zip. Refreshed at most every 6 h; on failure the last
 * good copy is kept (the build then uses it, and feed-health reports its age/coverage).
 */
if (only.length === 0 || only.includes("njt-rail-api")) {
  const zipPath = join(rawDir, "njt-rail-api.zip");
  const ageMs = await stat(zipPath).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (ageMs < 6 * 3600_000) {
    console.log(`✔ njt-rail-api fresh (${Math.round(ageMs / 60000)} min old), skipped`);
  } else if (!viaRelay && (!env.NJT_USERNAME || !env.NJT_PASSWORD)) {
    console.error(`✘ njt-rail-api: NJT_USERNAME/NJT_PASSWORD not set${ageMs < Infinity ? " — keeping the existing copy" : ""}`);
    if (ageMs === Infinity) failed = true;
  } else {
    try {
      const r = await njtStatic("railgtfs", "njt-rail-gtfs");
      if (r.status !== 200 || r.body[0] !== 0x50 || r.body[1] !== 0x4b) throw new Error(`HTTP ${r.status}, not a zip`);
      // NJT regenerates this file daily and drops past dates, so trains still running after
      // midnight lose their schedule. Keep the last file from an earlier day as a predecessor.
      const prevMeta = await readFile(join(rawDir, "njt-rail-api.meta.json"), "utf8").then((t) => JSON.parse(t) as { fetchedAt: string }, () => undefined);
      const prevDate = prevMeta && localDateOf(Date.parse(prevMeta.fetchedAt));
      if (prevDate && prevDate < localDateOf(Date.now())) {
        await copyFile(zipPath, join(rawDir, "njt-rail-api-prev.zip"));
        await copyFile(join(rawDir, "njt-rail-api.meta.json"), join(rawDir, "njt-rail-api-prev.meta.json"));
        console.log(`  kept previous NJT file (generated ${prevDate}) as njt-rail-api-prev`);
      } else if (prevDate) {
        console.log(`  previous NJT file is from today (${prevDate}); njt-rail-api-prev unchanged`);
      }
      await writeFile(zipPath, r.body);
      const meta = { id: "njt-rail-api", url: viaRelay ? "relay:/static/njt-rail-gtfs" : "njt-api:GTFSRT/getGTFS", sha256: createHash("sha256").update(r.body).digest("hex"), bytes: r.body.length, fetchedAt: new Date().toISOString() };
      await writeFile(join(rawDir, "njt-rail-api.meta.json"), JSON.stringify(meta, null, 2));
      console.log(`✔ njt-rail-api ${(r.body.length / 1e6).toFixed(1)} MB  NJT developer API`);
    } catch (err) {
      console.error(`✘ njt-rail-api: ${(err as Error).message}${ageMs < Infinity ? " — keeping the existing copy" : ""}`);
      if (ageMs === Infinity) failed = true;
    }
  }
}

/**
 * HBLR from the developer API's bus + light rail GTFS (GTFSG2/getGTFS, credentials required).
 * Unlike the public rail_data.zip it carries short-notice schedules (e.g. the 2026-10-10/11
 * weekend Bayonne–Newport service, verified against live boards), but only a few days ahead;
 * the build uses it for the dates it covers and the public file after that.
 */
if (only.length === 0 || only.includes("njt-hblr-api")) {
  const zipPath = join(rawDir, "njt-hblr-api.zip");
  const ageMs = await stat(zipPath).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (ageMs < 6 * 3600_000) {
    console.log(`✔ njt-hblr-api fresh (${Math.round(ageMs / 60000)} min old), skipped`);
  } else if (!viaRelay && (!env.NJT_USERNAME || !env.NJT_PASSWORD)) {
    // Optional: without it the build falls back to the public file for HBLR.
    console.error(`✘ njt-hblr-api: NJT_USERNAME/NJT_PASSWORD not set${ageMs < Infinity ? " — keeping the existing copy" : ""}`);
  } else {
    try {

      const r = await njtStatic("busgtfs", "njt-hblr-gtfs");
      if (r.status !== 200 || r.body[0] !== 0x50 || r.body[1] !== 0x4b) throw new Error(`HTTP ${r.status}, not a zip`);
      await writeFile(zipPath, r.body);
      const meta = { id: "njt-hblr-api", url: viaRelay ? "relay:/static/njt-hblr-gtfs" : "njt-api:GTFSG2/getGTFS", sha256: createHash("sha256").update(r.body).digest("hex"), bytes: r.body.length, fetchedAt: new Date().toISOString() };
      await writeFile(join(rawDir, "njt-hblr-api.meta.json"), JSON.stringify(meta, null, 2));
      console.log(`✔ njt-hblr-api ${(r.body.length / 1e6).toFixed(1)} MB  NJT developer API`);
    } catch (err) {
      console.error(`✘ njt-hblr-api: ${(err as Error).message}${ageMs < Infinity ? " — keeping the existing copy" : ""}`);
    }
  }
}
/**
 * PATH's timetable from its schedule pages on panynj.gov (ADR-014), converted against the official
 * GTFS in path.zip for stop ids, lines and any shapes. Used by the build only on dates the official
 * file doesn't cover. Optional: on any failure the last good copy is kept, and feed-health reports
 * it once its coverage runs low. Like the downloaded feeds, a copy that only starts after today
 * leaves the outgoing one as path-web-prev.
 */
const PATH_WEB_DAYS = 30;
if (only.length === 0 || only.includes("path-web")) {
  const predecessorActions: string[] = [];
  try {
    const today = localDateOf(Date.now());
    const prevCoverage = await prunePredecessor("path-web", rawDir, today, predecessorActions);
    const page = async (url: string) => {
      const got = await download(url, { headers: { accept: "application/json", "user-agent": "RailRouter timetable build (+https://railrouter.app)" }, timeoutMs: 60_000, maxBytes: 32 * 1024 * 1024 });
      if ("error" in got) throw new Error(`${got.error} for ${url}`);
      if (got.res.status !== 200 || !got.body) throw new Error(`HTTP ${got.res.status} for ${url}`);
      return JSON.parse(new TextDecoder().decode(got.body)) as unknown;
    };
    const schedule = parsePathSchedule(await page(PATH_SCHEDULE_PAGES.weekday), await page(PATH_SCHEDULE_PAGES.weekend));
    const zip = await GtfsZip.open(join(rawDir, "path.zip"), { feed: true });
    let official;
    try {
      official = { agency: await zip.readAll("agency.txt"), routes: await zip.readAll("routes.txt"), stops: await zip.readAll("stops.txt"), trips: await zip.readAll("trips.txt"), stopTimes: await zip.readAll("stop_times.txt"), shapes: zip.has("shapes.txt") ? await zip.readAll("shapes.txt") : [] };
    } finally {
      zip.close();
    }
    // Holiday pages are extra: a problem with them costs only the dates concerned. If none can be
    // read at all, a copy that still has upcoming holiday timetables is kept rather than replaced.
    const holidayPages = await page(PATH_SCHEDULES_INDEX)
      .then((index) => parsePathHolidayPages(index, schedule))
      .catch((err: Error) => ({ specials: [], pages: 0, notes: [`holiday pages not used: ${err.message}`] }));
    for (const note of holidayPages.notes) console.warn(`  path-web: ${note}`);
    const current = await readFile(join(rawDir, "path-web.zip")).then(() => readFile(join(rawDir, "path-web.meta.json"), "utf8")).then((t) => JSON.parse(t) as unknown).catch(() => undefined);
    if (keepForHolidayTimetables(holidayPages.pages, current, today)) throw new Error(`${holidayPages.notes.join("; ")}, and the current copy has upcoming holiday timetables`);
    const result = buildPathGtfs({ ...schedule, specials: holidayPages.specials }, official, addDays(today, PATH_WEB_DAYS));
    const body = zipBytes(result.files);
    const meta = {
      id: "path-web", url: PATH_SCHEDULE_PAGES.weekday, sha256: createHash("sha256").update(body).digest("hex"), bytes: body.length, fetchedAt: new Date().toISOString(),
      effective: schedule.weekday.effective, pagesModified: [schedule.weekday.modified, schedule.weekend.modified], trains: result.tripsByDay, holidays: result.holidays, specials: result.specials,
    };
    await installFeed("path-web", rawDir, body, meta, today, prevCoverage, predecessorActions);
    const specials = result.specials.map((s) => `${s.date} (${s.trains} trains, ${s.page}, modified ${s.modified ?? "?"})`).join(", ");
    console.log(`✔ path-web     effective ${schedule.weekday.effective} · ${result.tripsByDay.weekday}/${result.tripsByDay.saturday}/${result.tripsByDay.sunday} trains (wkd/sat/sun) · ${result.coverage.first}→${result.coverage.last}  panynj.gov schedule pages${specials ? ` · dated timetables: ${specials}` : ""}`);
  } catch (err) {
    const kept = await stat(join(rawDir, "path-web.zip")).then(() => true, () => false);
    console.error(`✘ path-web: ${(err as Error).message}${kept ? " — keeping the existing copy" : ""}`);
  }
  for (const action of predecessorActions) console.log(`  ${action}`);
}
process.exitCode = failed ? 1 : 0;
