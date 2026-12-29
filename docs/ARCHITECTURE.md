# RailRouter: Architecture & Implementation Plan

## 1. Context

RailRouter is a rail-only journey planner for trips between New Jersey, New York City and Long Island on NJ Transit Rail, Hudson-Bergen Light Rail (HBLR), PATH, LIRR and the subway. Instead of comparing several apps by hand to find connections that work, it is one fast, installable website that:
- Calculates **real, timetable-accurate, rail-only** itineraries across all five systems.
- Treats transfer minimums as hard rules (README rules 2–3, ADR-008): 5 min at the same stop, walk + the rider's extra time between stops, and at least walk + 5 min from PATH 33rd St to NY Penn.
- Shows exact trains, times, train numbers, tracks and walks as a timeline.
- Applies live delays and cancellations where agencies publish them.

Reference trips used for validation: **Example A**, 9th Street–Congress Street (HBLR) → Bellmore (LIRR), and **Example B**, 9th Street–Congress Street → Union (NJT). Together they cross HBLR, PATH, the subway, LIRR and NJT rail.

### Key decisions

| Topic | Decision |
|---|---|
| Hosting | **$0**: static site with routing in the browser. Cloudflare Pages + a free Cloudflare Worker relay for live feeds + a scheduled GitHub Actions timetable build |
| Accounts | None. Favorites, recents, pins and settings are stored on each device (localStorage) |
| Locations | Station autocomplete (names + aliases) + "use my location" (nearest stations, with their distance) |
| Mobile | Responsive site + installable PWA |
| Live data | **Required in the first release.** Shipped only after timetable-only routing passes its tests; each agency is labeled Live or Scheduled |
| NJT account | NJ TRANSIT developer API account (RailData, GTFS-Rail, BUSDATA, GTFS-BUS) for NJT rail and HBLR live data and the NJT developer timetables; credentials only as secrets |
| Transfer minimums | Same stop: 5 min. Walking between stops: walk + the rider's extra time (0–15 min, default 2). PATH 33rd St ↔ NY Penn: at least walk + 5 min. Agency minimums still apply (ADR-008) |
| Ranking | Earliest arrival first (arrive-by: latest departure first). Fastest / Fewest transfers / Most comfortable labels; one route can carry more than one |
| Scope | NJT Rail, HBLR, PATH, LIRR, Subway. No other rail for now (configurable later). **Never buses.** |
| Routing engine | Our own RAPTOR engine in TypeScript (my decision as architect, explained in §4). OpenTripPlanner (OTP) used only as a local cross-check |

---

## 2. Transit data availability matrix (verified 2026-10-09)

This table is the 2026-10-09 record; current source status is in [DATA_SOURCES.md](DATA_SOURCES.md). Since 2026-12-29 PATH's static file is read from `panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip`, not the RTAP copy named below, which stopped being updated.

| | Static timetable | Live data | Key? | Train # / headsign / track / cancellations | Update cadence & weekend accuracy | Terms |
|---|---|---|---|---|---|---|
| **NJT Rail** | `njtransit.com/rail_data.zip`. Public, 200 OK, 6.4 MB. Valid 2026-09-15 → 2027-03-13 | GTFS-RT TripUpdates (GTFS-Rail) + RailData API (status, stop lists, vehicle data, likely track) | **Yes**, NJT dev account. Token valid 24h; token minting is rate-limited | Headsign ✔, train # (trip_short_name) ✔, track: via RailData (to confirm), cancellations: RT | Static revised a few times a year plus RT for same-day changes | 100k req/day; "not to be relied on for commercial purposes"; may be discontinued; must disclose if latency is over 1 min; no claim of NJT endorsement |
| **HBLR** | Almost certainly in `bus_data.zip` (49.8 MB, public) as route_type 0. **Confirm in task 4** | BUSDATA departures with `mode=HBLR` (stop-level predictions). **Not yet verified** | **Yes**, same account | Headsign ✔, no train numbers, no platforms | As NJT | As NJT |
| **PATH** | Official GTFS via RTAP mirror (`rapid.nationalrtap.org/.../PATHGTFS.zip`). Current version valid 2026-07-20 → **2026-11-14** (refreshed every 1–2 months) | `panynj.gov/bin/portauthority/ridepath.json`: **live, verified**. Per-station countdowns: headsign, line color, `lastUpdated`. **No trip IDs or platforms.** It's undocumented (used by PA's own site). A community GTFS-RT wrapper also exists (path.transitdata.nyc) | No | Headsign ✔; no train #, no track; cancellations implicit only | Weekend/overnight patterns are in the GTFS, but **ad-hoc weekend closures may appear only as alerts** | Undocumented source; could change without notice |
| **LIRR** | `rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip`. Live; includes changes 7–10 days ahead | `api-endpoint.mta.info/.../lirr%2Fgtfs-lirr`: **live, no key needed** (verified). Trip IDs follow static format, train numbers present | No | Train # ✔, headsign ✔, track: MTA rail extension (confirm in task 4), cancellations ✔ | Frequent; good weekend accuracy | Free; MTA logos/bullets need a license |
| **Subway** | `gtfs_supplemented.zip`: hourly, includes the next 7 days of service changes | Per-line-group GTFS-RT feeds, no key needed | No | Headsign ✔, NYCT extension (track, assigned) | Hourly static + RT | As LIRR |

**How we handle missing, stale or partial data:**
- Every time shown carries where it came from (`scheduled` | `live`) and when it was fetched.
- Live data older than 90 s is shown as "stale". Older than 5 min, it's dropped and the scheduled time is shown with a notice.
- Each agency's live data is fetched separately, so one failing source never blocks a search.

---

## 3. System architecture

```
                ┌──────────────── GitHub Actions (cron, every ~4h + on demand) ──────────────┐
 agency feeds → │ pipeline: fetch → validate → normalize → filter (no bus) → station complexes │
                │ → transfers (curated + computed) → compile per-agency, per-service-day       │
                │ bundles + stations.json + shapes → manifest.json → deploy to CF Pages        │
                │ + feed-health check (opens/updates an issue when a feed ends within 14 days) │
                └──────────────────────────────────────────────────────────────────────────────┘
 Browser (PWA)
  ├─ UI thread: Next.js static export (React 19, Tailwind v4)
  ├─ Web Worker: engine (RAPTOR + rules + validator + ranking) + realtime overlay
  ├─ localStorage: favorites, recents, pins, settings
  └─ Service worker (hand-written, ADR-006): app shell + current data generation, offline
     scheduled routing for today−2 … today+3 (Cache Storage)
 Cloudflare Worker (free, rt.railrouter.app): /rt?feeds=a,b,c (allow-listed feeds in one framed
 response; origin check, per-IP budget) and /static/* (NJT static GTFS for CI, shared key)
  - passes raw protobuf/JSON through, edge-cached 20 s (stays within the free 10 ms CPU limit)
  - stores NJT credentials as secrets and keeps the NJT token until NJT rejects it; the browser never sees them
```

### Tech stack and why

| Layer | Choice | Why |
|---|---|---|
| UI | **Next.js (Pages Router since ADR-011, webpack build, `output: 'export'`) + React 19 + TypeScript (strict)** | Static export runs on Cloudflare Pages for free with no server |
| Styling | **Tailwind v4**; CSS transitions and animations with spring easing tokens (ADR-010); no component or animation library | Small amount of JS |
| Engine | Plain TypeScript in its own package, run in a **Web Worker via Comlink** | The same code runs in the browser, in Node tests and CLIs, and on a paid server later if ever needed |
| Live feed decoding | Small hand-written protobuf reader with schemas for GTFS-RT + MTA extensions (`packages/realtime/src/decode.ts`) | Much smaller than full protobufjs |
| Map | **MapLibre GL JS**, loaded only when the map is opened; free OpenFreeMap tiles; route lines from `shapes.txt` (PATH's file has none: `config/path-shapes.json`, copied from its earlier file), simplified in the pipeline | $0, nothing loads until you open the map |
| Storage | localStorage (settings, pins) + Cache Storage via the service worker (timetables, app shell) | Device-only |
| Pipeline | Node 22 + TypeScript; streaming CSV parsing; custom compact binary bundle (delta-encoded varints), gzipped | Fast downloads, fast parsing |
| Monorepo | pnpm workspaces (via corepack) | Clear package boundaries |
| Tests | Vitest, fast-check (property tests), Playwright (+ axe); engine benchmark and Lighthouse as report-only CI jobs | |

### Repository layout

```
railrouter/
  apps/web/          Next.js UI, service worker, worker bootstrap
  apps/edge/         Cloudflare Worker: live-feed relay + NJT token handling
  packages/core/     shared data model, time/service-day helpers, timetable encoding
  packages/engine/   RAPTOR, transfer rules, arrive-by, ranking, realtime overlay
  packages/realtime/ GTFS-RT decode, per-agency providers, trip matching, overlay
  packages/pipeline/ fetch/normalize/compile, station complexes, feed-health check
  packages/fares/    fare estimates
  packages/verify/   independent validator and brute-force reference solver
  config/            complexes.json, rules.json, agencies.json, hblr-board-codes.json, fares/
  tools/otp-check/   local OpenTripPlanner cross-check harness (never deployed)
  tools/             also bench/ (benchmarks), dev-relay/ (local relay), njt-fares/ (NJT fare collection)
  docs/              ARCHITECTURE.md, DATA_SOURCES.md, RUNBOOK.md, decisions/ (ADRs)
```

### The nine responsibilities, separated

1. UI → `apps/web`
2. Station search → `apps/web/src/lib/stations.ts` (over the `stations.json` the pipeline builds)
3. Data acquisition → `packages/pipeline/src/fetch.ts`, `packages/pipeline/src/cli/fetch.ts`, `apps/edge`
4. Normalization → `packages/pipeline/src/load-feed.ts`
5. Inter-agency station and transfer mapping → `packages/pipeline/src/compile/network.ts` + `config/complexes.json`
6. Journey planning → `packages/engine/src/plan.ts`, `packages/engine/src/raptor.ts`
7. Live data → `packages/realtime`, `packages/engine/src/overlay.ts`
8. Ranking and validation → `packages/engine/src/rank.ts`, `packages/verify/src/validate.ts`
9. Caching and monitoring → `apps/web/src/sw/` (service worker, Cache Storage), `apps/edge/src/relay.ts` (edge cache), `packages/pipeline/src/cli/feed-health.ts`

### Common internal data model (`packages/core`)

- **AgencyInfo**: `id` (`njt-rail | njt-hblr | path | lirr | subway`), name, shortName, color.
- **StationComplex** (what you pick): id, name, aliases, formerIds, locality, lat/lon, agencies, `stops[]`.
- **StopInfo**: one feed's platform or station. Stops in the same complex are **never merged**. They're linked only by transfers.
- **RouteInfo** (color, short/long name, mode ∈ {rail, lightrail, subway}), **TripMeta** (id, route, headsign, trainNumber, directionId), **Pattern** (stop sequence, stop flags, its trips and their times).
- **Transfer**: `{from, to, walkSec, requiredSec, kind: same-stop|in-station|street, source, rule?}`.
- **Itinerary / TransitLeg / TransferLeg** (`itinerary.ts`): every stop time is `{scheduledMs, predictedMs?, source, observedAtMs?}`.
- **Live data**: the matchers in `packages/realtime` turn each agency's source into trip updates, and the engine applies them as overrides (`packages/engine/src/overlay.ts`). Adding or improving a live feed means changing its matcher and the web worker that calls it; the routing code doesn't change.

---

## 4. Routing architecture

**Why our own engine instead of OTP2 in production.**
- The rail-only network is about 800 station complexes and fewer than ~1M connections per day. RAPTOR answers a search in tens of milliseconds, even on a phone.
- The transfer rules are hard limits written into the engine itself; OTP would only let us approximate them with settings like `transferSlack`.
- It runs in the browser, which makes $0 hosting possible.
- PATH's countdown-style live data needs custom matching that OTP can't do.
- OTP still runs on this PC (Java 25 is installed) as an **independent oracle**: it builds a graph from the same feeds minus buses, and we compare earliest arrivals.

**Algorithm:**
- **Range-RAPTOR with multiple criteria**: each round is one more transit leg. This naturally gives the best trade-offs between arrival time and number of transfers.
- Run across a departure window (default 2 h) to collect several departures, including "next train if I miss this one".
- **Arrive-by** is a forward search bounded by the deadline. It first looks for departures within the window before the deadline, then doubles that lookback (up to 8 h) until something is found.

**Service days and overnight:**
- Each search builds a timeline from the bundles for D-1, D and D+1 (arrive-by also loads D-2):
  - D-1 trips with times past 24:00 are shifted by −86,400 s.
  - D+1 trips are shifted by +86,400 s.
- Service is resolved from `calendar` + `calendar_dates` (holidays come from the feeds themselves).
- Times use GTFS's "noon minus 12 h" rule in America/New_York, so DST transition days are correct. **DST ends 2026-11-01**, which becomes a dedicated test.
- All displayed times are in New York time regardless of the device's time zone.

**Stay-seated:** not implemented. Every change between trips is a transfer with its minimum, even where the agency's `block_id` suggests the same vehicle continues.

**Bus exclusion, enforced at two layers:**
1. The pipeline keeps only allow-listed routes whose route_type is listed for that feed in `config/agencies.json` (0, 1, 2 and, for NJ Transit rail, extended rail types such as 113). Bus substitutions listed on rail routes are dropped at load.
2. The validator rejects any bus leg. A test fixture includes a faster bus that must never appear.

**Trips that an agency's live feed adds are not routed** (ADR-004 amendment).

---

## 5. Transfer feasibility strategy

For a transfer from stop *p* to stop *p′*:

```
same stop:       earliest boarding = arrival + max(300 s, ruleMin, feedMin, bufferSec)
different stops: earliest boarding = arrival + max(walk + rider's extra time, walk + pairWalkPlus, ruleMin, feedMin, bufferSec)
```

- **Same-stop transfers** (including same-agency, e.g. HBLR→HBLR at Hoboken or PATH→PATH at Journal Square) need ≥ 5 min. Walks between stops need walk + the rider's extra time (0–15 min, default 2), with no 5-minute floor (ADR-008). Only staying seated on the same vehicle is exempt.
- **Special rule:** `config/rules.json` sets PATH 33rd St ↔ the NY Penn complex (NJT, LIRR, and the 1/2/3 and A/C/E subway stops) to **at least walk + 300 s** (`walkPlusSec`), or walk + the rider's extra time if larger.
- **Curated walks in `config/complexes.json`**, each with walk time, source and optional note:
  - Hoboken Terminal: HBLR ↔ PATH ↔ NJT (separate stops with real walk times, never treated as the same platform)
  - Exchange Place and Newport/Pavonia (HBLR ↔ PATH)
  - Newark Penn (PATH ↔ NJT)
  - Secaucus (NJT ↔ NJT levels)
  - NY Penn (NJT ↔ LIRR ↔ subway)
  - 33rd St PATH ↔ Penn and ↔ Herald Sq subway
  - WTC/Oculus ↔ Fulton/Cortlandt/Chambers subway
  - PATH 9th, 14th and 23rd St / Christopher St ↔ subway
  - Jamaica (LIRR ↔ E/J/Z, AirTrain excluded)
  - Atlantic Terminal ↔ subway
  - Grand Central Madison ↔ subway
  - Woodside (LIRR ↔ 7)
  - `tools/otp-check` compares these walks with walking times from a local OTP street graph built from OpenStreetMap.
- **Computed street transfers:** other stops within 400 m get haversine distance × 1.35 at 1.25 m/s, flagged "estimate".
- Transfers that break the rules are **never generated**. Separately, every returned itinerary is **re-checked** by the validator, a different code path:
  - each trip actually serves the boarding stop before the alighting stop, on that service date
  - times only increase along the journey
  - every transfer gap ≥ its required time
  - no bus legs

  If an itinerary fails, it's dropped and logged as an engine bug.
- **Connection risk:** spare = available − required.
  - Tight: under 3 min spare. OK: 3–9 min. Comfortable: 10 min or more.
  - With live data, searches are routed on predicted times, so options that no longer make a connection aren't offered. On a saved journey (ADR-009), a connection with less than the required time is flagged At risk (Likely missed if it's shorter than the walk), and the rider can use Find another way.

---

## 6. Ranking

1. Collect every valid itinerary found across the departure window, remove duplicates (same trips, boarding and alighting stops), and drop any option that another one beats on departure, arrival, transfers and spare time.
2. **Default order: earliest arrival.** Tie-breaks: fewer transfers, then larger minimum spare, then less walking, then later departure. Arrive-by lists the latest departure first.
3. Labels (one itinerary can carry more than one):
   - **Fastest**: the top result.
   - **Fewest transfers**: the minimum transfer count; earliest arrival among ties.
   - **Most comfortable**: the largest minimum spare among itineraries arriving within 20 min of the fastest (configurable), shown only if that spare is at least 5 min or there are no transfers.
4. Up to 8 options are listed, plus any labelled one. No alternatives are invented.

---

## 7. Live data (first release, per agency)

| Agency | Source → matching | Shown as |
|---|---|---|
| LIRR | GTFS-RT TripUpdates matched by trip_id (match rate checked in task 4); MTA extension for track | Live: delay, track, cancellations |
| Subway | NYCT GTFS-RT; NYCT trip-ID matching rules (route + origin time + direction) | Live |
| NJT Rail | GTFS-RT TripUpdates by trip_id + RailData for track/status at boarding station | Live |
| HBLR | BUSDV2 `getBusDV` stop boards, matched to the scheduled departure by stop, destination and exact scheduled minute; used only when a vehicle is assigned (ADR-004) | "Live estimate" where matched, otherwise Scheduled |
| PATH | ridepath.json station countdowns, matched by station, line color and destination. A countdown is used only if exactly one scheduled departure is within reach (countdown from 2 min before to 8 min after it). It adjusts only that departure, never later stops, and a missing countdown changes nothing (ADR-004) | "Live estimate" |

**How live data is applied:**
- Live changes are layered over the timetable without copying all of it: delays, skipped stops and cancellations (trips the feed adds are not routed).
- Then the search is re-run (about 50 ms).

**Live journey mode (ADR-009):**
- Countdown to the next departure.
- Refreshes every 30 s while the page is visible.
- Live labels carry their age.
- Warnings for cancellations and at-risk connections, and Find another way.

NJ Transit's terms ask that riders be told when data is more than a minute old. In search results, the live chips for train feeds show the data's age, and data older than 90 s is marked as old.

---

## 8. UI / UX direction

**Identity:**
- Transit-map language: thin colored route lines, station-dot markers, numbers that line up in columns (Geist + Geist Mono).
- Calm neutral surfaces: frosted-rim cards and solid-frost buttons, with no blur (ADR-010).
- Light and dark themes using CSS variables.
- Line colors come from GTFS `route_color`. **No agency logos or MTA bullets**: those need a license, so we use our own pill style.

**Home:**
- One large search card:
  - From and To, with a swap button
  - **Leave now** / Depart at / Arrive by control
  - Date and time (for Depart at and Arrive by)
  - **Search** button
- An "Options" section, collapsed by default:
  - extra time on walks (0–15 min, default 2)
  - max walk
  - max transfers
- Pinned commutes and recent trips below the card; favorite and recent stations are suggested in the autocomplete.

**Autocomplete:**
- Runs entirely on the device: prefix > word-prefix > fuzzy matching, with alias, favorite and recent boosts.
- Each result shows its line pills and town to keep similar names apart:
  - *Penn Station, New York* vs *Newark Penn*
  - *Union (NJT)* vs *Union Sq* vs *Union Tpke*
  - *33 St (PATH)* vs *34 St–Herald Sq*

**Results:**
- Each option card shows:
  - leave in **N min** (countdown) or the departure time
  - depart → arrive and total duration
  - number of transfers and walking time
  - whether its times are Live or Scheduled (feed freshness chips sit above the list)
- Option cards with Fastest / Fewest / Comfortable badges and a strip of segments sized by time: `HBLR → PATH → Walk → LIRR`.
- Expanding a card shows a **vertical timeline**:
  - each leg as a colored line with boarding and alighting stops
  - times; when live differs, the scheduled time is struck through
  - train number, headsign, track
  - transfer blocks showing the walk, the time to connect and a Comfortable/OK/Tight label (never rule names or reserved minutes)
  - tapping a leg shows its intermediate stops

**Map:**
- Desktop: a side panel.
- Mobile: a collapsible bottom sheet, with the itinerary as the main focus.
- Shows route lines, transfer points, walking segments and direction arrows.
- MapLibre loads only when the map is first opened.

**Accessibility:** WCAG AA contrast, ARIA combobox autocomplete, full keyboard support, `prefers-reduced-motion`.

---

## 9. Performance targets (measured, not claimed)

| Metric | Target | How measured |
|---|---|---|
| Home page LCP | ≤ 1.2 s desktop; ≤ 2.0 s Lighthouse mobile (slow 4G, mid-tier phone) | Lighthouse report-only job in CI (local server); production measured by hand |
| JS on first load for modern browsers (excluding the routing worker, map and the `noModule` polyfills) | app-owned code ≤ 20 KB gz; total ratchet in CI (150 KB on 2026-10-12; 127 KB since ADR-011, 2026-10-20: Pages Router + webpack, first load 124.6 KB). Floors measured for ADR-011: App Router 129.5–132 KB, Pages Router 108–110 KB, plain React 67.6 KB. | `apps/web/scripts/js-budget.mjs` (gating) |
| INP / CLS | < 100 ms / < 0.05 | Not gated; CLS measured by hand with Lighthouse, INP not measured automatically |
| Autocomplete keystroke → results | ≤ 30 ms | Not measured automatically |
| Timetable data for one day, all 5 systems | target ≤ 1.5 MB gzip, ceiling 3 MB; split per agency | sizes printed by `data:build`; not enforced |
| Bundle parse → ready | ≤ 300 ms on a mid-range phone | Not measured automatically |
| Route search (depart-at, 2 h window) | p95 ≤ 150 ms in the worker on a phone, ≤ 40 ms on desktop | `corepack pnpm bench` on real bundles (report only) + device check |
| Live refresh | ≤ 1 request per agency per 30 s, only while visible | Worker logs |

**Measured 2026-10-12 (C12/C13):** first-load JS 146.8 KB gz (framework 131.8 + app 15.0). Engine on desktop Node, real bundles (`corepack pnpm bench`): after C16 depart p50/p95 5.8/34 ms, arrive-by 7.0/31 ms (was 6.6/52 and 9.2/47; 40 ms desktop target met; phone not yet measured). Lighthouse mobile against the uncompressed local server: performance 86, accessibility 98, LCP 4.3 s. **Production** (https://railrouter.app, compressed; Lighthouse 13 mobile, simulated throttling, 3 runs on 2026-10-12): performance 96–100, LCP 1.08–1.57 s, TBT ≤ 8 ms, CLS ≤ 0.011. The mobile LCP target is met; the local 4.3 s comes from the uncompressed test server. E2E: 22 Playwright cases incl. axe and offline gate every deploy.

**Go/no-go check (task 5):** if a full-day bundle can't meet ~3 MB / 300 ms, the fallback is a ~$5/mo server running the *same* engine. Nothing gets rewritten.

---

## 10. Development process

- **Decisions** are recorded as ADRs in `docs/decisions/`.
- **Two independent implementations check each other:** the itinerary validator and brute-force reference solver in `packages/verify` are written from the spec and share no code with the engine. Every itinerary shown is re-checked by the validator.
- **Reviews:** engine, transfer-rule and realtime changes get an adversarial review before they merge.
- **Gates:** nothing merges without `typecheck`, the full Vitest suite and the browser E2E suite passing; CI repeats them on every push to `main` and before every deploy.

---

## 11. Phases & milestones

These phases are complete and kept as a record; the product is live at https://railrouter.app.

Phases are reordered because live data is required in the first release: live-data work starts in parallel early, but never ships before timetable-only routing is proven.

| Phase | Contents | Milestone (exit criteria) |
|---|---|---|
| **0. Setup** | git init, pnpm monorepo, ARCHITECTURE.md, DATA_SOURCES.md, ADR-001 (in-browser routing), ADR-002 (custom RAPTOR), CI skeleton. C1 architecture review | Repo builds; review triaged into ADRs |
| **1. Data foundation** | Feed fetch + inventory, normalization, bus filter, station complexes + aliases, curated walks, bundle compiler, manifest, scheduled Action, feed-health check | **M1**: bundles for 14 service days build in CI within size budget; data-check report clean; HBLR source confirmed |
| **2. Routing engine** | RAPTOR (depart-at, range, arrive-by), transfer rules, stay-seated, ranking, CLI `pnpm plan "9th St" "Bellmore" --at …`. independent validator + property tests; OTP harness | **M2**: Examples A and B produce itineraries checked leg by leg against official agency timetables and spot-checked on real trips; all fixture tests green; OTP agrees on earliest arrival for ≥ 95% of sample trips (differences investigated) |
| **3. Live data** (starts during Phase 1) | Cloudflare Worker relay + NJT token, providers for LIRR, subway, NJT rail, HBLR, PATH; live layer; stale-data handling | **M3**: CLI shows live-adjusted itineraries; each agency's matching checked against its official app/board at that moment; Live claimed only where checked |
| **4. Frontend** | Search, autocomplete, results, timeline, countdown, live badges, risk/replan, map, PWA, themes | **M4**: preview deployed to Cloudflare Pages; usable on a phone |
| **5. Hardening** | Performance budgets, accessibility, desktop + mobile Playwright E2E, DST/holiday/weekend tests, monitoring | **v1.0**: all acceptance tests in §12 pass; budgets met |

---

## 12. Testing strategy

**Deterministic fixtures:** small hand-made networks, timetables and feeds under `packages/verify/test/fixtures/` and other packages' `test/fixtures/` folders, clearly mock and never used in production. The tests cover:
- Arrive 2:15, next train 2:18 → rejected, takes the next train ≥ 2:20.
- The PATH 33rd St → Penn pair rule, in both directions.
- A missed train leads to the next departure.
- Weekday vs weekend calendars and holidays (calendar_dates).
- An overnight trip across midnight, plus D-1 trips with times past 24:00.
- The DST changeover day.
- Cancellation (RT fixture), a delay that breaks a connection leading to a replan, and missing or stale RT falling back to scheduled.
- Arrive-by.
- No service (an empty result with the reason).
- **Bus exclusion**: a faster bus route present in the fixture is never used.
- No stay-seated exemption: a change between trips is always a transfer.
- Same-stop transfers, same agency included, still ≥ 5 min; walks need walk + the rider's extra time.

**Property tests (fast-check):** on random small networks, every itinerary passes the validator, and RAPTOR's earliest arrival equals a brute-force reference search.

**Real-feed checks:** the pre-deploy data gate (`corepack pnpm data:gate`) plans and validates journeys for every agency on the built timetables, and the E2E suite searches the real feeds. Recorded live-feed snapshots are under `packages/realtime/test/fixtures/`.

**Production checks (run by hand, not part of CI):** `corepack pnpm prod-journeys` runs searches against the live site (`apps/web/e2e-prod/README.md`). No scheduled job cross-checks legs against a second source.

**OTP cross-check:** `tools/otp-check` compares earliest arrivals for N random origin/destination pairs.

**E2E (Playwright, desktop + mobile viewports, axe):**
- searches on real feeds, including Example A
- expand the timeline, map, swap, arrive-by
- pinned commutes and the active journey
- offline timetable-only routing
- light and dark themes

---

## 13. Risks & mitigations

| Risk | Mitigation |
|---|---|
| HBLR boards rarely report a vehicle (BUSDV2) | Countdowns are used only with a vehicle assigned; otherwise HBLR shows as Scheduled |
| PATH live source is undocumented (ridepath.json) | Isolated adapter + defensive parsing + automatic fallback to Scheduled |
| PATH publishes its GTFS late, or moves it; weekend closures may be missing | When it runs out, PATH's schedule pages (including dated holiday pages) supply the timetable (ADR-014); feed-health warns 14 days before the official file ends: look for a new address then, not only a new file |
| Phone download/memory for timetable data | Per-agency split, compact binary format, early go/no-go measurement; fallback to a $5 server using the same engine |
| Subway RT trip matching quirks | Known NYCT rules; tests on recorded feed snapshots |
| NJT credentials leaking | Stored only as Worker and Actions secrets and in a gitignored `.env.local`; never committed |
| NJT terms (may discontinue; 100k/day) | Edge caching; per-IP request limit in the Worker; attribution page |
| Inaccurate transfer walk times / station identity (Hoboken) | Stops never merged; curated walks with sources; checked against OTP's street graph; tests per complex |
| Worker free-tier 10 ms CPU limit | Pass-through only; decoding happens in the browser |
| Timezone/DST bugs | All times computed in New York time; DST and overnight fixtures |
| Branding/legal | No agency logos; data attribution and "not affiliated" page |

---

## 14. Hosting & operations

| Item | Cost |
|---|---|
| Cloudflare Pages (static site, unlimited static requests) | $0 |
| Cloudflare Worker (live-feed relay; 100k req/day free, ~1k/day expected) | $0 |
| GitHub repo + Actions (scheduled timetable build every 4 h; it stops after the fetch when nothing changed) | $0 for a public repo |
| Map tiles (OpenFreeMap) | $0 |
| Optional: custom domain (~$10/yr); Cloudflare Access to make the site private (free ≤ 50 users) | optional |

**One-time setup:** a GitHub repository, a Cloudflare account (Pages project and Worker), and an NJ TRANSIT developer account. Secrets and variables the workflow needs are listed in `docs/RUNBOOK.md`.

**Ongoing:** none expected. The feed-health job flags expiring feeds; a change to a feed's ids or layout stops the fetch, build or data gate.

---

## 15. Verification (end to end)

- `corepack pnpm test` (unit, fixtures, property) and `corepack pnpm e2e` (Playwright desktop + mobile + axe) all green.
- `pnpm plan "9th St–Congress St" "Bellmore" --at "<date time>"` and `… "Union" …`: each leg's times and train numbers are checked against official NJT/PATH/LIRR timetables or apps for that date, and a few real trips are spot-checked.
- OTP cross-check (`tools/otp-check/README.md`): earliest-arrival agreement report.
- The Lighthouse report and bundle-size output meet §9; route-search benchmark on a real phone.
- Live: during a weekday peak, compare RailRouter's live-adjusted A and B trips against TrainTime, the NJT app and the PATH boards in real time; Live labels stay only for agencies that pass.
