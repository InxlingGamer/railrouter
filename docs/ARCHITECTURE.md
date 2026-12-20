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
| Locations | Station autocomplete (names + aliases) + "use my location" (nearest stations, estimated walk) |
| Mobile | Responsive site + installable PWA |
| Live data | **Required in the first release.** Shipped only after timetable-only routing passes its tests; each agency is labeled Live or Scheduled |
| NJT account | NJ TRANSIT developer API account (RailData, GTFS-Rail, BUSDATA, GTFS-BUS) for NJT rail and HBLR live data and the NJT developer timetables; credentials only as secrets |
| Transfer minimums | Same stop: 5 min. Walking between stops: walk + the rider's extra time (0–15 min, default 2). PATH 33rd St ↔ NY Penn: at least walk + 5 min. Agency minimums still apply (ADR-008) |
| Ranking | Earliest arrival first. Fastest / Fewest transfers / Most comfortable labels shown only when they're genuinely different routes |
| Scope | NJT Rail, HBLR, PATH, LIRR, Subway. No other rail for now (configurable later). **Never buses.** |
| Routing engine | Our own RAPTOR engine in TypeScript (my decision as architect, explained in §4). OpenTripPlanner (OTP) used only as a local cross-check |

---

## 2. Transit data availability matrix (verified 2026-10-09)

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
                │ + feed-health check (fails/opens issue when any feed expires in < 14 days)   │
                └──────────────────────────────────────────────────────────────────────────────┘
 Browser (PWA)
  ├─ UI thread: Next.js static export (React 19, Tailwind v4, shadcn/ui)
  ├─ Web Worker: engine (RAPTOR + rules + validator + ranking) + realtime overlay
  ├─ localStorage: favorites, recents, pins, settings
  └─ Service worker (hand-written, ADR-006): app shell + current data generation, offline
     scheduled routing for today−2 … today+3 (Cache Storage)
 Cloudflare Worker (free, rt.railrouter.app): /rt?feeds=a,b,c (allow-listed feeds in one framed
 response; origin check, per-IP budget) and /static/* (NJT static GTFS for CI, shared key)
  - passes raw protobuf/JSON through, edge-cached 20 s (stays within the free 10 ms CPU limit)
  - stores NJT credentials as secrets and caches the NJT token (24 h); the browser never sees them
```

### Tech stack and why

| Layer | Choice | Why |
|---|---|---|
| UI | **Next.js (Pages Router since ADR-011, webpack build, `output: 'export'`) + React 19 + TypeScript (strict)** | Static export runs on Cloudflare Pages for free with no server |
| Styling | **Tailwind v4 + shadcn/ui (Radix)**; CSS transitions + View Transitions; `motion` only where it earns it | Small amount of JS, accessible building blocks |
| Engine | Plain TypeScript in its own package, run in a **Web Worker via Comlink** | The same code runs in the browser, in Node tests and CLIs, and on a paid server later if ever needed |
| Live feed decoding | Small hand-written protobuf reader with schemas for GTFS-RT + MTA extensions (`packages/realtime/src/decode.ts`) | Much smaller than full protobufjs |
| Map | **MapLibre GL JS**, loaded only when the map is opened; free OpenFreeMap tiles; route lines from `shapes.txt`, simplified in the pipeline | $0, nothing loads until you open the map |
| Storage | localStorage (settings, pins) + Cache Storage via the service worker (timetables, app shell) | Device-only |
| Pipeline | Node 22 + TypeScript; streaming CSV parsing; custom compact binary bundle (typed arrays + string table, brotli) | Fast downloads, fast parsing |
| Monorepo | pnpm workspaces (via corepack) | Clear package boundaries |
| Tests | Vitest (+ bench), fast-check (property tests), Playwright (+ axe), Lighthouse CI | |

### Repository layout

```
railrouter/
  apps/web/          Next.js UI, service worker, worker bootstrap
  apps/edge/         Cloudflare Worker: live-feed relay + NJT token handling
  packages/core/     shared data model, time/service-day helpers, config schemas (zod)
  packages/engine/   RAPTOR, transfer rules, arrive-by, ranking, validator
  packages/realtime/ GTFS-RT decode, per-agency providers, trip matching, overlay
  packages/pipeline/ fetch/normalize/compile, station complexes, feed-health check
  config/            complexes.json, rules.json, agencies.json, hblr-board-codes.json, fares/
  tools/otp-check/   local OpenTripPlanner cross-check harness (never deployed)
  docs/              ARCHITECTURE.md, DATA_SOURCES.md, RUNBOOK.md, decisions/ (ADRs)
```

### The nine responsibilities, separated

1. UI → `apps/web`
2. Station search → `packages/core/stations` + client index
3. Data acquisition → `pipeline/fetch`, `apps/edge`
4. Normalization → `pipeline/normalize`
5. Inter-agency station and transfer mapping → `pipeline/complexes` + `config/complexes.json`
6. Journey planning → `engine/raptor`
7. Live data → `realtime/*`
8. Ranking and validation → `engine/rank`, `engine/validate`
9. Caching and monitoring → service worker / Cache Storage / edge cache / feed-health job

### Common internal data model (`packages/core`)

- **Agency**: `id` (`njt-rail | njt-hblr | path | lirr | subway`), mode, timezone, liveCapabilities.
- **StationComplex** (what you pick): id, name, aliases, locality, lat/lon, agencies, `stops[]`.
- **Stop**: one feed's platform or station. Stops in the same complex are **never merged**. They're linked only by transfers.
- **Route** (color, short/long name, mode ∈ {rail, lightrail, subway}), **Trip** (serviceId, headsign, trainNumber, directionId, blockId, patternId), **Pattern** (stop sequence).
- **Transfer**: `{fromStop, toStop, walkSec, requiredSec, kind: same-platform|in-station|street, source}`.
- **Itinerary / Leg / TransferLeg**: every time carries `{scheduled, predicted?, source, fetchedAt}`.
- **RealtimeProvider** interface: `fetch() → {tripUpdates, stopPredictions, alerts, sourceTimestamp, coverage}`. Adding or improving an agency's live feed means adding an adapter; the routing code doesn't change.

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
- **Arrive-by** runs the same search backwards over a time-reversed timetable to find the latest departure.

**Service days and overnight:**
- Each search builds a timeline from the bundles for D-1, D and D+1:
  - D-1 trips with times past 24:00 are shifted by −86,400 s.
  - D+1 trips are shifted by +86,400 s.
- Service is resolved from `calendar` + `calendar_dates` (holidays come from the feeds themselves).
- Times use GTFS's "noon minus 12 h" rule in America/New_York, so DST transition days are correct. **DST ends 2026-11-01**, which becomes a dedicated test.
- All displayed times are in New York time regardless of the device's time zone.

**Stay-seated:** if one trip continues as another (same `block_id`, continuous at the same stop), that's one vehicle. It doesn't count as a transfer and has no minimum.

**Bus exclusion, enforced at three layers:**
1. The pipeline keeps only allow-listed routes with route_type ∈ {0, 1, 2}. This also catches bus substitutions and shuttle buses inside rail and subway feeds.
2. The engine asserts every leg's mode is allowed.
3. The validator rejects any bus leg. A test fixture includes a faster bus that must never appear.

**Live trips added by an agency are only accepted on allow-listed routes.**

---

## 5. Transfer feasibility strategy

For a transfer from stop *p* to stop *p′*:

```
same stop:       earliest boarding = arrival + max(300 s, ruleMin, feedMin, bufferSec)
different stops: earliest boarding = arrival + max(walk + rider's extra time, walk + pairWalkPlus, ruleMin, feedMin, bufferSec)
```

- **Same-stop transfers** (including same-agency, e.g. HBLR→HBLR at Hoboken or PATH→PATH at Journal Square) need ≥ 5 min. Walks between stops need walk + the rider's extra time (0–15 min, default 2), with no 5-minute floor (ADR-008). Only staying seated on the same vehicle is exempt.
- **Special rule:** `config/rules.json` sets PATH 33rd St ↔ the NY Penn complex (NJT, LIRR, and the 1/2/3 and A/C/E subway stops) to **at least walk + 300 s** (`walkPlusSec`), or walk + the rider's extra time if larger.
- **Curated walks in `config/complexes.json`**, about 60 pairs, each with walk time, source and notes:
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
  - Each pair is checked against walking times computed by the local OTP street graph built from OpenStreetMap.
- **Computed street transfers:** other stops within the max-walk radius get haversine distance × 1.35 at 1.25 m/s, flagged "estimate".
- Transfers that break the rules are **never generated**. Separately, every returned itinerary is **re-checked** by the validator, a different code path:
  - each trip actually serves the boarding stop before the alighting stop, on that service date
  - times only increase along the journey
  - every transfer gap ≥ its required time
  - no bus legs

  If an itinerary fails, it's dropped and logged as an engine bug.
- **Connection risk:** spare = available − required.
  - Tight: under 3 min spare. OK: 3–9 min. Comfortable: 10 min or more.
  - With live data, spare is recalculated from predicted times. If it falls below required, the connection is flagged as broken and a replan is offered.

---

## 6. Ranking

1. Collect every valid itinerary found across the departure window, then remove duplicates that share the same sequence of routes and transfer points.
2. **Default order: earliest arrival.** Tie-breaks: fewer transfers, then larger minimum spare, then less walking, then later departure.
3. Labels, each shown only if it's a different itinerary:
   - **Fastest**: the top result.
   - **Fewest transfers**: the minimum transfer count; earliest arrival among ties.
   - **Most comfortable**: the largest minimum spare among itineraries arriving within 20 min of the fastest (configurable).
4. "Later departures" lists the next feasible options. No alternatives are invented.

---

## 7. Live data (first release, per agency)

| Agency | Source → matching | Shown as |
|---|---|---|
| LIRR | GTFS-RT TripUpdates matched by trip_id (match rate checked in task 4); MTA extension for track | Live: delay, track, cancellations |
| Subway | NYCT GTFS-RT; NYCT trip-ID matching rules (route + origin time + direction) | Live |
| NJT Rail | GTFS-RT TripUpdates by trip_id + RailData for track/status at boarding station | Live |
| HBLR | BUSDATA `mode=HBLR` stop predictions, matched to scheduled trips by route/direction/headsign/time (±4 min) | Live where matched, otherwise Scheduled |
| PATH | ridepath.json countdowns at the boarding and transfer stations, matched to scheduled trips by line/headsign/time (±4 min). Delay is carried forward to later stops. A missing expected train on the countdown board marks it as possibly not running | "Live estimate" |

**How live data is applied:**
- Live changes are layered over the timetable without copying all of it: delays, skipped stops, cancellations, and added trips (allow-listed routes only).
- Then the search is re-run (about 50 ms).

**Live journey mode:**
- Countdown to the next departure.
- Refreshes every 30 s while the page is visible.
- Per-agency "updated Xs ago" chips.
- Connection-risk banner, a replan button, and manual refresh.

Per NJT's terms, NJT live data older than 60 s is marked as possibly not real-time.

---

## 8. UI / UX direction

**Identity:**
- Transit-map language: thin colored route lines, station-dot markers, numbers that line up in columns (Geist + Geist Mono).
- Calm neutral surfaces with subtle layered glass only on the search card and the mobile map sheet.
- Light and dark themes using CSS variables.
- Line colors come from GTFS `route_color`. **No agency logos or MTA bullets**: those need a license, so we use our own pill style.

**Home:**
- One large search card:
  - From and To, with a swap button
  - Depart at / Arrive by control
  - Date and time, with a **Now** chip
  - **Search** button
- An "Options" section, collapsed by default:
  - extra time on walks (0–15 min, default 2)
  - max walk
  - max transfers
  - optimize-for
- Favorites and recent searches as chips.

**Autocomplete:**
- Runs entirely on the device: prefix > word-prefix > fuzzy matching, with alias, favorite and recent boosts.
- Each result shows its agency pills and town to keep similar names apart:
  - *Penn Station, New York* vs *Newark Penn*
  - *Union (NJT)* vs *Union Sq* vs *Union Tpke*
  - *33 St (PATH)* vs *34 St–Herald Sq*

**Results:**
- A hero summary:
  - departs in **N min** (countdown)
  - depart → arrive and total duration
  - number of transfers and walking time
  - a Live/Scheduled badge with freshness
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
| Home page LCP | ≤ 1.2 s desktop; ≤ 2.0 s Lighthouse mobile (slow 4G, mid-tier phone) | Lighthouse CI on every PR |
| JS on first load for modern browsers (excluding the routing worker, map and the `noModule` polyfills) | app-owned code ≤ 20 KB gz; total ratchet in CI (150 KB on 2026-10-12; 127 KB since ADR-011, 2026-10-20: Pages Router + webpack, first load 124.6 KB). Floors measured for ADR-011: App Router 129.5–132 KB, Pages Router 108–110 KB, plain React 67.6 KB. | `apps/web/scripts/js-budget.mjs` (gating) |
| INP / CLS | < 100 ms / < 0.05 | Lighthouse + web-vitals in development |
| Autocomplete keystroke → results | ≤ 30 ms | Vitest bench + Playwright trace |
| Timetable data for one day, all 5 systems | target ≤ 1.5 MB brotli, hard cap 3 MB; split per agency; only changed parts re-downloaded | pipeline size report (fails CI over the cap) |
| Bundle parse → ready | ≤ 300 ms on a mid-range phone | in-browser benchmark page |
| Route search (depart-at, 2 h window) | p95 ≤ 150 ms in the worker on a phone, ≤ 40 ms on desktop | Vitest bench on real bundles + device check |
| Live refresh | ≤ 1 request per agency per 30 s, only while visible | Worker logs |

**Measured 2026-10-12 (C12/C13):** first-load JS 146.8 KB gz (framework 131.8 + app 15.0). Engine on desktop Node, real bundles (`corepack pnpm bench`): after C16 depart p50/p95 5.8/34 ms, arrive-by 7.0/31 ms (was 6.6/52 and 9.2/47; 40 ms desktop target met; phone not yet measured). Lighthouse mobile against the uncompressed local server: performance 86, accessibility 98, LCP 4.3 s. **Production** (https://railrouter.app, compressed; Lighthouse 13 mobile, simulated throttling, 3 runs on 2026-10-12): performance 96–100, LCP 1.08–1.57 s, TBT ≤ 8 ms, CLS ≤ 0.011. The mobile LCP target is met; the local 4.3 s comes from the uncompressed test server. E2E: 22 Playwright cases incl. axe and offline gate every deploy.

**Go/no-go check (task 5):** if a full-day bundle can't meet ~3 MB / 300 ms, the fallback is a ~$5/mo server running the *same* engine. Nothing gets rewritten.

---

## 10. Development process

- **Decisions** are recorded as ADRs in `docs/decisions/`.
- **Two independent implementations check each other:** the itinerary validator and brute-force reference solver in `packages/verify` are written from the spec and share no code with the engine. Every itinerary shown is re-checked by the validator.
- **Reviews:** engine, transfer-rule and realtime changes get an adversarial review before they merge.
- **Gates:** nothing merges without `typecheck`, the full Vitest suite and the browser E2E suite passing; CI repeats them on every push and before every deploy.

---

## 11. Phases & milestones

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

**Deterministic fixtures:** small hand-made GTFS sets under `packages/engine/test/fixtures/`, clearly mock and never used in production. They cover:
- Arrive 2:15, next train 2:18 → rejected, takes the next train ≥ 2:20.
- The 10-min 33rd St → Penn rule, including a 9-min walk-only gap being rejected.
- A missed train leads to the next departure.
- Weekday vs weekend calendars and holidays (calendar_dates).
- An overnight trip across midnight, plus D-1 trips with times past 24:00.
- The DST changeover day.
- Cancellation (RT fixture), a delay that breaks a connection leading to a replan, and missing or stale RT falling back to scheduled.
- Duplicate or similar station names.
- Arrive-by.
- No service (an empty result with the reason).
- **Bus exclusion**: a faster bus route present in the fixture is never used.
- Staying seated via block_id.
- Same-stop transfers, same agency included, still ≥ 5 min; walks need walk + the rider's extra time.

**Property tests (fast-check):** on random small networks, every itinerary passes the validator, and RAPTOR's earliest arrival equals a brute-force reference search.

**Real-feed tests (pinned):** extracted subsets of real feeds for fixed dates. Examples A and B must produce valid multi-agency itineraries, and each trip must serve its stops in the right order on that date.

**Live validation (scheduled, not part of the blocking test run):** a daily job runs A and B for today and cross-checks every leg against:
- an independent read of the raw GTFS stop_times
- NJT RailData train stop lists
- LIRR RT

Any mismatch is reported. A deterministic fixture is **never** treated as proof that production data is right.

**OTP cross-check:** `tools/otp-check` compares earliest arrivals for N random origin/destination pairs.

**E2E (Playwright, desktop + mobile viewports, axe):**
- searches A and B
- expand the timeline, swap, arrive-by, Now
- favorites/recents
- offline timetable-only routing
- dark mode

---

## 13. Risks & mitigations

| Risk | Mitigation |
|---|---|
| HBLR live data unverified (BUSDATA) | Probe as soon as credentials exist; show HBLR as Scheduled until checked |
| PATH live source is undocumented (ridepath.json) | Isolated adapter + schema validation + automatic fallback to Scheduled; the community GTFS-RT wrapper as a secondary source |
| PATH GTFS expires **2026-11-14**; weekend closures may be missing | Feed-health job alerts 14 days before expiry; fall back to the latest mirror; read PATH alerts; missing countdowns → "may not be running" |
| Phone download/memory for timetable data | Per-agency split, compact binary format, early go/no-go measurement; fallback to a $5 server using the same engine |
| Subway RT trip matching quirks | Known NYCT rules; tests on recorded feed snapshots |
| NJT credentials leaking | Stored only as Worker and Actions secrets and in a gitignored `.env.local`; never committed |
| NJT terms (may discontinue; 100k/day) | Edge caching; per-route rate limit in the Worker; attribution page |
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

**Ongoing:** none expected. The feed-health job flags expiring feeds or schema changes.

---

## 15. Verification (end to end)

- `corepack pnpm test` (unit, fixtures, property) and `corepack pnpm e2e` (Playwright desktop + mobile + axe) all green.
- `pnpm plan "9th St–Congress St" "Bellmore" --at "<date time>"` and `… "Union" …`: each leg's times and train numbers are checked against official NJT/PATH/LIRR timetables or apps for that date, and a few real trips are spot-checked.
- OTP cross-check (`tools/otp-check/README.md`): earliest-arrival agreement report.
- Lighthouse CI and bundle-size reports meet §9; route-search benchmark on a real phone.
- Live: during a weekday peak, compare RailRouter's live-adjusted A and B trips against TrainTime, the NJT app and the PATH boards in real time; Live labels stay only for agencies that pass.
