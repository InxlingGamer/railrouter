# RailRouter — operations runbook

What to do when production misbehaves. Keep it short and current; record every real incident at the
bottom. Never print or paste secrets.

## What runs where
| Piece | Where | Deployed by | Rollback |
|---|---|---|---|
| Site (static export + timetable data) | Cloudflare Pages project `railrouter` → https://railrouter.app (`www` → apex; https://railrouter.pages.dev) | `.github/workflows/data-and-deploy.yml` on push to `main` and every 4 h (fresh data) | Pages dashboard rollback, or `git revert` + push |
| Realtime relay | Worker `railrouter-rt` → https://rt.railrouter.app (+ `railrouter-rt.railroute-edge.workers.dev`) | `cd apps/edge && corepack pnpm exec wrangler deploy` (manual) | `wrangler rollback <version-id>` |
| NJT tokens | KV namespace bound as `NJT_TOKENS` in `apps/edge/wrangler.toml` (`njt-token-*`) | relay logins (≤ 10 per API per day, NJT limit) | — (see "NJT live data down") |

**Configuration (values never go in the repo):**
- GitHub Actions secrets: `NJT_USERNAME`, `NJT_PASSWORD` (fallback for NJT static files), `RELAY_STATIC_KEY` (same value as the Worker's `STATIC_KEY`), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Actions variable: `RT_URL` (the relay's URL).
- Worker secrets (`wrangler secret put`): `NJT_USERNAME`, `NJT_PASSWORD`, `STATIC_KEY`.
- Local development: `.env.local` (gitignored), see `.env.example`.

The site workflow uses fresh runners: `fetch` → `build-test` → `deploy` → `smoke`.
Only the fetch step receives NJT credentials and the relay static key; its dependency install
disables lifecycle scripts. It always deletes the NJT token cache before saving raw feeds to the
Actions cache (key `raw-feeds-<run>-<attempt>`), which is how later jobs get them: no raw-feed
artifact, since ~93 MB per run is too large to keep as one. The cache
preserves raw-file timestamps and fetch metadata. `build-test` has no secrets and builds/tests those exact feeds before uploading
the tested site, smoke script and timetables (one-day retention; failure reports retain three days).
`deploy` runs only on main, with Cloudflare credentials confined to its deploy step. It installs
the lockfile with scripts disabled (no dependency code runs before deploy), then uploads the tested
static export with the lockfile-pinned Wrangler. `smoke` downloads that same export and runs
the smoke script without secrets. Independent `feed-health` and report-only benchmark/Lighthouse
jobs consume the tested generation after `build-test`; neither gates or delays deploy.

## Detecting a problem
- **Every deploy:** the workflow gates on typecheck, unit tests, JS budget and Playwright E2E (incl. axe and the production CSP), then runs `apps/web/scripts/smoke.mjs` against production after deploying: the live data generation and CSP must match the build, timetable files must match their sha256, the relay must answer. A red run emails the repo owner.
- **Every 4 h:** the scheduled run fetches the feeds and repeats all of the above with fresh data, unless it would rebuild what is already live. It stops after `fetch` (green, nothing deployed; the reason is in the run summary) only when the commit, the New York date, the relay URL and every feed's contents (sha256 of the tables inside each feed zip, ignoring zip timestamps: the MTA re-stamps its subway file hourly; plus the NJT file dates the build reads) match the last deploy that passed its smoke check, **and** production still serves that deploy (same build id in `/build.json`, which CI stamps with its run id, same data generation and CSP) **and** the relay returns a valid frame. A dashboard rollback, a deploy that failed smoke, or a broken relay therefore forces a full run, whose smoke check reports it. This is a light probe: timetable checksums and the service worker are checked only by the full smoke check. Record: Actions cache, logic in `packages/pipeline/src/cli/deploy-inputs.ts`. Pushes and manual runs always run in full, and so does the first scheduled run on a New York date that no successful deploy has covered yet, so the timetable window moves about daily (consecutive full runs can be up to ~28 h apart around the autumn DST change). A skipped run leaves out the full smoke check (timetable file checksums), the feed id report, `expiry-rehearsal`, `feed-health` issue updates and the benchmark/Lighthouse reports; they run on the next full run. `feed-health` opens one GitHub issue (label `feed-health`) 14 days before any agency timetable runs out, comments when the status changes (5 days left, ended) and closes it when the agency publishes; it never turns the run red, since nothing in the repo can fix upstream lag. `expiry-rehearsal` (report job, doesn't gate deploy) builds and gates today's real feeds as of two days after the soonest-ending feed runs out; red there means pipeline code would break at that run-out — fix it before the date. The data gate doesn't block deploys for a feed that has simply run out (that railway shows "timetable unavailable"; the rest keep updating).
- **Manually:** `node scripts/smoke.mjs https://railrouter.app https://rt.railrouter.app` from `apps/web` checks production against your local `out/` — after a local build the generation will differ, so for a pure health probe compare by eye or use "Probing the relay" below.

## When a run goes red (what the emails mean)
GitHub emails the owner for every red run, and the scheduled run repeats every 4 h, so one cause can mean
several emails. A run that fails before `deploy` publishes nothing, so production keeps serving the last
good timetable (`smoke` runs after the deploy, and `expiry-rehearsal` doesn't gate it). Find the first failed step (`Actions` → run → red job), then:

| Red step | Usual cause | What to do |
|---|---|---|
| Fetch agency feeds | An agency's download URL is down or answered with an error page. A public feed's temporary failure (network error or timeout, HTTP 408, 429 or 5xx) is tried 3 times; if it still fails, the run continues on the cached copy with a `::warning::`, provided the agency's server confirmed that copy (download or 304) in the last 48 hours. So the step is red only without such a copy, or for another failure (404, not a zip, not HTTPS, too large) | Re-run; if it repeats for a day, check the feed's URL in `packages/pipeline/src/feeds.ts` |
| Build timetables / Pre-deploy data gate | **The agency changed its data** (NJT renumbered stops or routes: 2026-11-03, 2026-11-05, 2026-11-27) | Real fix needed in config/pipeline; read the "Feed id report" step. Every scheduled run stays red until it is fixed |
| Typecheck & tests / Browser end-to-end gates | A code change broke something, or today's timetable trips a test (E2E searches **tomorrow on the real feeds**, so a feed running out changes what the site truthfully shows: 2026-11-14) | Read the test output; Playwright report artifact on failure. If the failing expectation only holds while every feed covers the date, make it ask `everyTimetableOn()` (`apps/web/e2e/helpers.ts`) |
| Install Playwright Chromium | GitHub runner or download outage | Now retried, apt is best effort, Chromium cached (2026-11-11). If red, the log's `::error` line names the cause; re-run |
| Upload/download artifact, "Set up job", job stuck "in progress" | GitHub Actions itself is degraded (2026-11-11 20:26 UTC) | Nothing to fix in the repo: re-run failed jobs once GitHub recovers (githubstatus.com) |
| (no red step) feed-health issue names **path-web** | PATH's schedule pages stopped converting: panynj.gov changed the page layout or was unreachable, so the last good `path-web.zip` is ageing out (30-day horizon) | Read the "Fetch agency feeds" log line `✘ path-web: …`: it names the table, row or column it couldn't read. Fix `packages/pipeline/src/path-web.ts` (ADR-014); never loosen the fail-closed checks to get a partial timetable. A line `path-web: holiday … not used: …` is about one of PATH's dated holiday pages; only that date is affected |
| Production smoke check | Cloudflare served a stale or failing file during the deploy | Retries for 3 min already; re-run, then follow "Detecting a problem" |

## Rolling back the site
1. **Fastest (≈ 1 min), needs the Cloudflare dashboard:** Workers & Pages → `railrouter` → Deployments → pick the last good production deployment → ⋯ → *Rollback to this deployment*. `corepack pnpm exec wrangler pages deployment list --project-name railrouter` (from `apps/edge`) lists deployments with their commit and an immutable preview URL (`https://<id>.railrouter.pages.dev`) to check a candidate before rolling back.
2. **From the repo (≈ 6 min):** `git revert <bad commit>` → push to `main` → the workflow rebuilds, tests and redeploys. Use this when the dashboard isn't available, or after a dashboard rollback so `main` matches production again (otherwise the next scheduled run redeploys the bad code).
3. **After either:** run the smoke check, open the site at desktop and 390 px, and note it below.

**Data and offline clients:** timetable files live under content-addressed generation ids (the id covers feeds, fares, rules and compiler code), so rolling back the site also rolls back the manifest to the older generation; browsers and the service worker fetch it again if they pruned it. Riders who are offline keep their last complete saved generation until they reconnect. If a *published timetable* was wrong (not the code), a rollback is not enough for clients that already saved it: publish a corrected build (new generation) — the SW switches when it next sees the manifest.

## Rolling back the relay
- `cd apps/edge && corepack pnpm exec wrangler deployments list` → `corepack pnpm exec wrangler rollback <previous-version-id>`. Note the current version id before each relay deploy.
- Then verify: `/rt?feeds=lirr,path,njt-rail` with `origin: https://railrouter.app` returns 200 parts, and the KV token expirations are unchanged (no new NJT login).
- If the relay is down, the site keeps working with scheduled times and says live data is unavailable (by design).

## NJT live data down
Read the 502 category, list KV keys (names + expirations only), never force logins (10 per API per day, failures count, reset at midnight ET). `njt-login-attempt-<api>` is the backoff lock — let it expire.

**Probing the relay:**
- Feeds: fetch `https://rt.railrouter.app/rt?feeds=njt-rail,njt-board-NP` with header `origin: https://railrouter.app` and parse the response with `parseFrame` from `apps/edge/src/relay.ts` (e.g. a throwaway script run with `corepack pnpm exec tsx`); print each part's name, status and byte length. Non-200 parts carry the failure reason as text.
- KV (names and expirations only, never values): `cd apps/edge && corepack pnpm exec wrangler kv key list --binding NJT_TOKENS --remote`. Healthy: `njt-token-railgtfs`, `njt-token-rail`, `njt-token-busdv` with ~7-day expirations and no `njt-login-failed-*`.
- The relay keeps tokens until NJT rejects them and backs off failed logins 10 → 60 min (`LOGIN_COOLDOWN_MAX_SEC`).

All NJT logins go through the `NjtLogin` Durable Object (binding `NJT_LOGIN`, since relay `37c7bdb4`, 2026-10-12; F16). It fails closed: if it is unreachable, the relay reports "NJT login unavailable" rather than logging in uncoordinated. **If the coordinator itself misbehaves:** comment out the `[[durable_objects.bindings]]` block in `apps/edge/wrangler.toml` (keep `[[migrations]]` and the `NjtLogin` export) and deploy; the relay falls back to the KV-lock login path. A plain `wrangler rollback` to a version from before the migration (before 2026-10-12) may be refused by Cloudflare.

## Staging / previews
- Production deploys only from `refs/heads/main` (workflow guard). A manual workflow run on another branch builds and runs every gate without deploying.
- Every production deployment also stays reachable at its immutable `https://<id>.railrouter.pages.dev` URL (from `wrangler pages deployment list`), useful for checking an older build. Live data isn't available there (the relay only allows the production origins), which is expected.

## Incident log
| Date (ET) | What | Action | Follow-up |
|---|---|---|---|
| 2026-10-11/12 | NJT live data down: daily login limit spent | Relay backoff + KV tokens; recovered 12:55 AM ET Oct 12 | ADR-004 amendment (login budget) |
| 2026-11-10 | Scheduled run 42817757904 red: `feed-health` — PATH's published file (RTAP, Last-Modified 2026-08-10, pick "26B") ends Sat 2026-11-14 and PATH hadn't published the next one. Deploy and smoke were green | None possible upstream; fetcher picks up the successor automatically | feed-health now reports via one auto-closing issue instead of red runs; data gate no longer blocks every deploy once a feed has run out (it would have from Nov 14), and the build keeps an expired feed's stations (it would have exited from Nov 16); new `expiry-rehearsal` CI job builds + gates today's feeds as of 2 days after the soonest run-out |
| 2026-11-11 | Scheduled run 43055905973 red at "Install Playwright Chromium" (11:11 AM ET): the runner couldn't resolve Ubuntu's package mirrors for 10 min, so `playwright install --with-deps` failed. Every library Chromium needs was already on the image; apt was only adding 9 font packages (CJK, Thai, unifont, X11) that no test uses. Deploy skipped; production stayed on the 1:24 AM ET build | Fix `840788a` pushed the same day; branch run 43093110783 green (Chromium install 44 s, all E2E). Its push run 43094616565 then hit a second GitHub-side failure: "Upload tested site" failed after 11 min while the Actions API returned 502s (no repo change can prevent that; re-run when GitHub recovers) | `.github/scripts/install-playwright.sh`: Chromium cached per Playwright version, download retried 3×, apt best effort (5 min cap, warning only), then a Chromium launch check that fails with a clear message if a library really is missing. "When a run goes red" table added above |
| 2026-11-14 | Scheduled runs 43590234359 (6:29 AM ET) and 43624494376 red at "Browser end-to-end gates": `accessibility.e2e.ts` "no-service results" expected Union → Bellmore (no transfers) on *tomorrow* to say "No rail connection found". PATH's timetable ends Nov 14 (issue #9), so for Nov 15 the planner correctly said "Timetable not available for this date" (it can't rule out a connection without PATH; rule 4). The app was right, the test assumed every feed covers tomorrow. Deploy skipped; production stayed on the 7:53 PM ET Nov 13 build | Test now searches the first fully covered day of the coming week (`everyTimetableOn()` reads the built manifest) and audits the unavailable state when none is covered | Convention: E2E expectations that depend on feed coverage read the manifest. The `expiry-rehearsal` job only gates data, not E2E, so it couldn't have flagged this |
| 2026-11-27 | Scheduled run 46085841122 red at "Build timetables" (7:03 PM ET): `njt-rail: rail routes not on the allow-list: 12 (Newark Light Rail), 16 (Riverline Light Rail)`. NJT's public `rail_data.zip` got the edition without the Meadowlands line (`MRL`) that the developer-API file got on Nov 5, so every route after it moved down one id: Newark Light Rail 13 → 12, RiverLINE 17 → 16. The HBLR config, which reads that file, was still keyed by positional route_id. HBLR itself (id 4, before MRL) was unaffected. Deploy skipped; production stayed on the Nov 27 9:04 AM ET build | `njt-hblr` keyed by line code like `njt-rail` (`HBLR`, `NLR`, `RVLN`); the build looks up HBLR's current route_id for the developer-API rebase instead of hardcoding `4` | ADR-012 amendment 2026-11-28; `agency-config.test.ts` fails if any NJT feed config keys routes by a numeric id |
| 2026-12-03 | PATH had shown "Timetable not available" for every date since 2026-11-15 (issue #9): its RTAP GTFS ended 11-14 and PATH never uploaded the Nov 16 schedule, which appeared only on panynj.gov | `path-web` (ADR-014): the fetch step converts PATH's weekday and weekend schedule pages into GTFS with the official stop ids, used only where the official file has no date, labelled regular schedule, holidays left out | feed-health now alarms on `path-web` running low; PATH-only E2E search; runbook row above |
| 2026-12-24/27 | Scheduled runs 51576201339 (Dec 24), 52065135477 and 52129602030 (both Dec 27) red at "Fetch agency feeds": `www.njtransit.com/rail_data.zip` answered HTTP 503 once in each. A later scheduled run was green each time (the two on Dec 27 were consecutive). Production kept the last good timetable | None needed: upstream | Public feed downloads are retried, and a cached copy confirmed within 48 h is used with a warning if the failure persists |
