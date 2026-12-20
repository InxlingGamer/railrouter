# RailRouter

A rail-only journey planner for New Jersey and New York: **NJ Transit Rail, Hudson-Bergen Light Rail (HBLR), PATH, LIRR and the NYC Subway**. Live at **https://railrouter.app**.

Routing runs in the browser (a Web Worker) over compact timetable bundles compiled from the agencies' official GTFS feeds. Live delays and cancellations come through a small Cloudflare Worker relay. There are no accounts: settings, pins and the journey you're following stay on your device.

Not affiliated with any transit agency. Always check the agency's own information before you travel.

- Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Data sources and licences: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)
- Operations: [docs/RUNBOOK.md](docs/RUNBOOK.md)
- Decisions: [docs/decisions/](docs/decisions/)

## Hard rules
These are constraints the engine and an independent validator enforce, not ranking hints.

1. **No buses, ever.** Only rail route types (0 light rail, 1 subway, 2 rail, and NJT's extended rail type 113) on allow-listed routes (`config/agencies.json`). Bus substitutions listed on rail routes (headsign "(Bus)", etc.) are dropped at load and rejected by the validator. This applies to static data, realtime-added trips and every itinerary.
2. **Minimum transfer time (ADR-008):** a change at the **same stop** needs **300 s**; a change that means **walking** between stops needs **walk + the rider's extra time** (a trip setting of 0–15 min, default 120 s). Agency-published minimums still apply. Only staying seated on the same vehicle (block continuation) is exempt.
3. **PATH 33rd St ↔ NY Penn complex needs at least walk + 300 s** (or walk + the rider's extra time, if larger). Required time at the same stop: `max(300, ruleMin, feedMin, userBuffer)`; between different stops: `max(walkSec + walkExtra, walkSec + pairWalkPlus, ruleMin, feedMin, userBuffer)`. The UI shows the time to connect and a Comfortable/OK/Tight label, never rule names or reserved minutes.
4. **Never fabricate times.** Every time shown comes from agency timetable or realtime data, tagged `scheduled` or `live` with its fetch time. Mock and fixture data live only under `**/test/fixtures/` and are never imported by production code.
5. **Every itinerary returned to the UI is re-checked** by the independent validator (`packages/verify/src/validate.ts`). Failing itineraries are dropped and logged as bugs.
6. **All service-day and clock math is in `America/New_York`**, using the GTFS "noon minus 12 h" rule (DST-safe). GTFS times may exceed 24:00:00.

## Layout
| Path | Responsibility |
|---|---|
| `apps/web` | Next.js static-export PWA (UI only; no server code) |
| `apps/edge` | Cloudflare Worker: realtime relay and NJT token handling (pass-through, no heavy CPU) |
| `packages/core` | Shared data model, time/service-day helpers, config schemas |
| `packages/pipeline` | Feed fetch, inventory, normalisation, station complexes, bundle compiler (Node only) |
| `packages/engine` | RAPTOR, transfer rules, arrive-by, ranking, realtime overlay (pure TypeScript, browser and Node) |
| `packages/realtime` | GTFS-RT decoding, per-agency providers, trip matching, overlay |
| `packages/fares` | Fare model and lookups |
| `packages/verify` | Independent validator and brute-force reference solver (shares no code with `engine`) |
| `config/` | Curated station complexes and walks, transfer rules, route allow-lists, fares |
| `tools/` | OpenTripPlanner cross-check, engine benchmark, NJT fare tooling (never deployed) |

## Getting started
Requires Node 22+. pnpm is used through corepack (no global install).

```sh
corepack pnpm install
corepack pnpm typecheck
corepack pnpm test                     # Vitest, all packages
corepack pnpm feeds:fetch              # download agency feeds into data/raw/ (gitignored)
corepack pnpm data:build               # compile timetable bundles into data/build/
corepack pnpm data:gate                # pre-deploy data checks
corepack pnpm --filter @railrouter/web build
corepack pnpm --filter @railrouter/web exec playwright install chromium   # once
corepack pnpm e2e                      # Playwright against the built site
corepack pnpm plan "<from>" "<to>" --at "YYYY-MM-DD HH:MM" [--arrive-by]
```

NJ TRANSIT's developer APIs need an account; put its credentials in `.env.local` (see `.env.example`). Other agencies' feeds are public. `corepack pnpm js-budget` and `corepack pnpm bench` check the first-load JavaScript budget and engine speed.

## Conventions
- TypeScript strict, ESM, no default exports in packages. Pure functions in `engine` and `core` (no I/O, no globals, no `Date.now()`: time is passed in).
- Times inside the engine are integer **seconds relative to the search's service-day midnight** (negative for the day before, over 86,400 for the next day).
- IDs are namespaced by agency: `lirr:237`, `path:26734`, `njt-rail:105`, `njt-hblr:…`, `subway:A27N`.
- Tests sit next to the code as `*.test.ts`; fixtures live in `test/fixtures/` with a README saying whether they are synthetic or recorded agency data. Production code never imports them.
- Never commit `data/raw/`, `.env*` (except `.env.example`) or credentials.

## Design system (ADR-010)
- Two surface materials, defined in `apps/web/src/styles/globals.css`: the **frosted rim** (`.rr-rim`, a 3 px frosted band around a solid inner surface, painted opaque with no `backdrop-filter`) for cards, and **solid frost** (`.rr-sfrost`, opaque and grained) for buttons and chips. No blur anywhere; text always sits on a solid surface.
- Motion uses the spring tokens (`--ease-snappy` 480 ms, `--ease-smooth` 647 ms) and animates only transform, opacity and grid rows. `prefers-reduced-motion` makes every change instant. Check motion changes with `apps/web/e2e/motion-perf.mjs`.
- Nothing is sticky or fixed at the top edge, so iOS shows the page behind the status bar. Interactive elements pad by `env(safe-area-inset-*)`.

## Active journey (ADR-009)
One journey is saved as a full copy in `localStorage` and validated on every read. `trackItinerary` (`packages/engine/src/track.ts`) only re-times the saved rides: it never reroutes, reorders or drops a leg. Wording follows the timetable; only the rider's "I'm on this train" may say "On board". "Find another way" is an ordinary validated search, never automatic.

## Licence
[MIT](LICENSE). Agency timetable data is subject to each agency's own terms; see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
