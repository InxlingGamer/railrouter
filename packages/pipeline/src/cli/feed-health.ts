/**
 * Feed health: warn well before an agency's published timetable runs out (PATH and the subway
 * publish their next schedule late, sometimes only days before the old one ends).
 *
 * This is an upstream-data alarm, not a build failure: nothing in this repo can make an agency
 * publish sooner, and the site already says "timetable unavailable" past a feed's coverage while
 * every other agency keeps deploying. So the CLI exits 0 and reports through
 *  - $GITHUB_STEP_SUMMARY (table) and ::warning:: annotations on the run,
 *  - $GITHUB_OUTPUT `level` (ok | warn) and `signature` (changes only when a status changes),
 *  - $FEED_HEALTH_ISSUE_BODY (Markdown for the single `feed-health` issue CI keeps in step,
 *    see .github/scripts/feed-health-issue.sh).
 * It exits 1 only when the manifest itself can't be read.
 */
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { addDays, localDateOf } from "@railrouter/core";
import { FEEDS } from "../feeds.ts";
import { PATH_SCHEDULE_PAGE_URL } from "../path-web.ts";

/** Feeds that aren't downloaded as GTFS files (see cli/fetch.ts). */
const EXTRA_SOURCES: Record<string, { label: string; urls: string[] }> = {
  "path-web": { label: "PATH (panynj.gov schedule pages)", urls: [PATH_SCHEDULE_PAGE_URL] },
};

export const WARN_DAYS = 14;
export const SOON_DAYS = 5;

export type FeedStatus = "ok" | "info" | "warn" | "soon" | "ended" | "no-dates";
export interface FeedRow { feed: string; last?: string | undefined; status: FeedStatus; text: string }
export interface FeedHealth { today: string; rows: FeedRow[]; level: "ok" | "warn"; signature: string }

const ALERT: readonly FeedStatus[] = ["warn", "soon", "ended", "no-dates"];
const pretty = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

/** Pure: classify each feed's last published service date against `today` (YYYYMMDD, New York). */
export function assessFeeds(coverage: Record<string, { first?: string; last?: string }>, today: string): FeedHealth {
  // The base subway schedule only backs up the supplemented feed, so judge the subway by the later of the two.
  const subwayLast = [coverage.subway?.last, coverage["subway-base"]?.last].filter(Boolean).sort().at(-1);
  const rows: FeedRow[] = [];
  for (const [feed, cov] of Object.entries(coverage)) {
    if (feed.endsWith("-prev")) continue; // predecessor files are expected to age out
    const last = feed.startsWith("subway") ? subwayLast : cov.last;
    let status: FeedStatus = "ok";
    let text = "✅ ok";
    if (feed === "njt-hblr-api") {
      // Only ever a few days ahead by design; the public file covers HBLR after it. Stale = fallback.
      if (!last || last < today) { status = "info"; text = "ℹ️ stale — HBLR uses the public file only"; }
    } else if (feed === "path" && (!last || last < today) && (coverage["path-web"]?.last ?? "") >= addDays(today, WARN_DAYS)) {
      // PATH's own GTFS has lapsed, but its schedule pages carry the timetable (ADR-014); path-web's row alarms if that stops.
      status = "info"; text = "ℹ️ ended — PATH runs on its schedule pages (path-web)";
    } else if (!last) { status = "no-dates"; text = "❌ no service dates"; }
    else if (last < today) { status = "ended"; text = "❌ ended — shows “timetable unavailable”"; }
    else if (last < addDays(today, SOON_DAYS)) { status = "soon"; text = `🟠 ends within ${SOON_DAYS} days`; }
    else if (last < addDays(today, WARN_DAYS)) { status = "warn"; text = `⚠️ ends within ${WARN_DAYS} days`; }
    rows.push({ feed, last: cov.last, status, text });
  }
  const alerts = rows.filter((r) => ALERT.includes(r.status));
  return {
    today, rows,
    level: alerts.length ? "warn" : "ok",
    signature: alerts.map((r) => `${r.feed}:${r.status}:${r.last ?? "-"}`).sort().join(","),
  };
}

/**
 * The date the CI expiry rehearsal pretends it is: two days after the soonest run-out among the
 * required feeds still running, so that railway has no timetable "today" or "tomorrow". A feed that
 * has already ended is past its run-out and doesn't count. The subway's two files, and PATH's GTFS
 * and schedule pages (path-web), each supply one railway, which runs out at the later of its two.
 * Ignores predecessors and the short-horizon HBLR API. With every feed ended, tomorrow.
 */
export function rehearsalDate(coverage: Record<string, { first?: string; last?: string }>, today: string): string {
  const later = (...ids: string[]) => ids.map((id) => coverage[id]?.last).filter(Boolean).sort().at(-1);
  const subwayLast = later("subway", "subway-base");
  const pathLast = later("path", "path-web");
  const lasts = Object.entries(coverage)
    .filter(([feed]) => !feed.endsWith("-prev") && feed !== "njt-hblr-api")
    .map(([feed, cov]) => (feed.startsWith("subway") ? subwayLast : feed.startsWith("path") ? pathLast : cov.last))
    .filter((d): d is string => !!d);
  const running = lasts.filter((d) => d >= today).sort();
  if (lasts.length && !running.length) return addDays(today, 1);
  return addDays(running[0] ?? today, 2);
}

export function summaryMarkdown(h: FeedHealth, generation: string): string {
  return [
    `### Feed health (${h.today}, generation \`${generation}\`)`, "",
    "| Feed | Service through | Status |", "|---|---|---|",
    ...h.rows.map((r) => `| ${r.feed} | ${r.last ?? "—"} | ${r.text} |`),
  ].join("\n");
}

export function issueTitle(h: FeedHealth): string {
  const alerts = h.rows.filter((r) => ALERT.includes(r.status));
  const label = (feed: string) => FEEDS.find((f) => f.id === feed)?.label ?? EXTRA_SOURCES[feed]?.label ?? feed;
  return `Timetable running out: ${alerts.map((r) => `${label(r.feed)} (service through ${r.last ? pretty(r.last) : "?"})`).join(", ")}`;
}

export function issueBody(h: FeedHealth, generation: string, runUrl: string): string {
  const alerts = h.rows.filter((r) => ALERT.includes(r.status));
  const sources = alerts.map((r) => {
    const src = FEEDS.find((f) => f.id === r.feed) ?? EXTRA_SOURCES[r.feed];
    return `- **${src?.label ?? r.feed}**: ${src ? src.urls.map((u) => `<${u}>`).join(" · ") : "NJT developer API"}`;
  });
  return [
    `<!-- feed-health-signature: ${h.signature} -->`,
    "An agency's published timetable is about to run out (or has). CI opened this issue and keeps it up to date; it closes it by itself once every feed has at least 14 days of service again.",
    "",
    summaryMarkdown(h, generation), "",
    "**What riders see:** past a feed's last date the site says “timetable unavailable” for that railway. Times are never extended or made up (README rule 4). Every other railway keeps updating; the pre-deploy data gate does not block on a feed that has simply run out.",
    "",
    "**What to do:** usually nothing. The fetcher checks every 4 hours and picks up the agency's next file automatically, even one dated in the future (the outgoing file is kept as `-prev`). If the end date is close and nothing has appeared:",
    "1. Check the source by hand: `corepack pnpm feeds:fetch <feed>`, then look at `calendar.txt` / `calendar_dates.txt`.",
    "2. Look for a new download location on the agency's or Transitland's page; if it moved, update `packages/pipeline/src/feeds.ts` and `docs/DATA_SOURCES.md`.",
    "",
    "Sources:", ...sources, "",
    `Last checked: ${runUrl}`,
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(import.meta.dirname, "../../../..");
  let manifest: { generation: string; coverage: Record<string, { first?: string; last?: string }> };
  try {
    manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
  } catch (error) {
    console.error(`Feed health: can't read data/build/manifest.json: ${(error as Error).message}`);
    process.exit(1);
  }
  if (process.argv.includes("--rehearsal-date")) {
    console.log(rehearsalDate(manifest.coverage, localDateOf(Date.now())));
    process.exit(0);
  }
  const health = assessFeeds(manifest.coverage, localDateOf(Date.now()));
  const summary = summaryMarkdown(health, manifest.generation);
  console.log(summary);
  for (const r of health.rows) {
    if (ALERT.includes(r.status)) console.log(`::warning title=Timetable running out::${r.feed}: ${r.text.replace(/^\S+\s/, "")} (service through ${r.last ?? "?"})`);
  }
  const env = process.env;
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, summary + "\n");
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `level=${health.level}\nsignature=${health.signature}\ntitle=${issueTitle(health)}\n`);
  if (env.FEED_HEALTH_ISSUE_BODY) {
    const runUrl = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : "local run";
    await writeFile(env.FEED_HEALTH_ISSUE_BODY, issueBody(health, manifest.generation, runUrl));
  }
}
