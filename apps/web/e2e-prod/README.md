# Production journey diagnostic

Run from the worktree root:

```powershell
corepack pnpm prod-journeys
# Discovery only: no network requests or browser launch
corepack pnpm --filter @railrouter/web prod-journeys --list
```

This suite navigates only to `https://railrouter.app`. It uses production
timetables and the production relay. It does not intercept requests, block
tiles/live feeds, submit anything except the shared search, pin trips, or alter
the clock. A fresh browser context isolates each search. One worker, zero retries,
and an unconditional six-second pause before each navigation keep traffic polite,
including when a failed test replaces the worker. Avoid concurrent suite runs.
Do not add this suite to CI: investigate red results against current service.

The browser and its Chromium installation must already be available on the
machine running this suite. No local build/server or new dependencies are needed.
In a sandbox where browser/esbuild launches hit `spawn EPERM`, tests can still be
listed, but the browser run needs a normal shell.

## Journeys and dates

`journeys.json` has 40 station pairs selected from copied generation
`9ed10082590e` (`data/build/manifest.json` and its `stations.json`). It includes
every agency multiple times, the requested cross-agency interfaces and hubs,
direct candidates, and Tonnelle Avenue–Bellmore (at least three separate
vehicles to cross the Hudson and reach LIRR). Actual observed direct and
multi-transfer cards and first-card agencies are summarized in the report.

Each pair gets three distinct modes by rotating indices `i`, `i+2`, `i+4` modulo
six: next weekday 08:00, next weekday 12:00, next weekend 15:00, next weekday
01:30, next weekday arrive-by 09:00, and the next clock fall-back date (first Sunday
of November, today included) at 01:30. The DST slot alternates
between the first and second occurrence via `fold=2`, as `share-search.ts` defines.
All calendar dates come from today's New York date; adding days is calendar
arithmetic, not 24-hour epoch increments. `C27_RUN_AT` snapshots startup time for
discovery and replacement workers. Its default is the actual current instant.

The final two pairs force a late-night slot. Atlantic City–Penn and Staten Island
St George–Penn are disconnected in the allowed rail network: no bus, ferry,
SEPTA, or Amtrak link is allowed. Only those late-night slots require the exact
`No rail connection found` message. Other no-service outcomes are recorded for
inspection rather than asserting invented service availability.

Before searches, fetch the production manifest and station index. Missing station
IDs are findings. For endpoints served by a single agency, require that agency's
published coverage and a built bundle for the requested date; HBLR uses the NJT
GTFS bundle's feed ID. Always require the requested date in `manifest.days`.
Multi-agency endpoints do not require every possible agency to have coverage.
Intermediate services are determined by the UI; unexpected timetable-unavailable
states are findings. Coverage skips have individual date/reason/share links.
DST slots skip while the fall-back date is beyond the built range; they run
automatically once production publishes applicable bundles.

## Checks and source rules

All itinerary observations come from rendered article/button/list text and the
line pill titles accessible to riders. No React state, worker RPC, decoded bundle,
engine result, or network itinerary data is inspected. The manifest is the one
explicit metadata exception. DOM selectors follow `ItineraryCard.tsx` and
`LinePill.tsx`; update this diagnostic if their markup changes.

| Check / observation | Source |
| --- | --- |
| Two card clocks, positive elapsed time, duration, requested depart/arrive bounds | `ItineraryCard.tsx`; `lib/format.ts` floors departure, ceils arrival, rounds duration. Allow two minutes for display rounding, next-day arrival and EDT/EST offsets. Depart bounds use each card's first departure; arrive bounds apply to every card. |
| Day attribution | `lib/day.ts` displays Tomorrow or weekday/month/day for later departures. The requested year anchors calendar labels. |
| Pills, transfers, walking minutes, connection label, fare text | `ItineraryCard.tsx`, `LinePill.tsx`, `Fare.tsx`. Fare absence is recorded as null; HBLR-only totals can be absent. Fare values are never asserted against invented prices. |
| Transfer count equals transit pills minus one | `ItineraryCard.tsx` maps `transitLegs`; `packages/engine/src/itinerary.ts` sets `transfers: transits.length - 1`. Connecting walks have no pills and do not break this identity. |
| Scheduled times / Live times on every card | `ItineraryCard.tsx` provenance branch; README rule 4. |
| No bus text in visible page/cards/timeline or line names | README rule 1. Agency alert text is left out, since it quotes the agency. No other exemptions are currently needed. |
| Expanded first card: every displayed connection meets the minimum for its label (below); ride clocks non-decreasing inside the card's elapsed interval | README rule 2, ADR-008; `lib/transfer-label.ts`; `TransferStep` rounds `availableSec / 60`. `RideStep` and `LiveClock` show effective ride clocks; struck scheduled alternatives are excluded. Midnight rollover cannot conceal a reversed timeline. |
| Restored origin/destination/date/time/mode; DST occurrence | `share-search.ts`, `search-input.ts`. Search bounds account for `fold=2`. |
| Console errors, page exceptions, CSP events/messages, validator rejection, rendered error/unavailable states, 20-second result timeout | README rule 5; `App.tsx` error/result states. No failures are suppressed for deliberately blocked traffic, because no traffic is blocked. |
| Generation metadata and a generation change during navigation | Production `/data/manifest.json`; report the preflight and page-observed IDs. |

Connection minimums, with the default settings the suite searches with:

| Change label | Displayed "N min to connect" |
| --- | --- |
| `Change trains here` (same stop) | N >= 5 |
| `Walk ~M min to …` | N >= M + 1: the walk plus 2 extra minutes, allowing 1 because M and N are rounded separately |
| `Change to …` (another stop, no walking time) | N >= 2 |
| Anything else | reported as `transfer-label` |

A walk has no five-minute floor. The suite does not check PATH 33rd St <-> Penn
Station (walk + 5 min), because the change label alone does not say where the walk
starts, and it cannot check unrounded transfer seconds from UI text. The
independent production validator remains responsible for those hard rules.

## Reports and validation

The custom reporter writes `out/<UTC timestamp>.json` and `.md` incrementally
after each test. JSON includes every discovered search, records, raw card/timeline
text, clocks, fare, health events, production generation and coverage. Markdown
lists counts, every invariant failure with a share link, skipped dates/reasons,
no-service observations, and runner errors or incomplete searches. Failed tests
continue; this describe is deliberately not `serial` (which would skip successors).
Reports still identify searches whose worker fails before attaching a record.

Playwright also stores per-test attachments/traces/screenshots under the same
output directory. Playwright clears this output directory at the start of a run;
copy reports you want to retain before running again. The path to gitignore is
`apps/web/e2e-prod/out/`, already covered by the existing generic `out/` rule;
this task does not edit `.gitignore`.

Normal runtime is approximately 15–30 minutes before coverage skips, with a
12-minute minimum from pacing alone for 120 executed searches. Widespread
20-second timeouts take longer; the suite has a 90-minute overall cap and saves
incomplete searches as such.

```powershell
corepack pnpm typecheck
corepack pnpm exec tsc -p apps/web/e2e-prod/tsconfig.json
node --experimental-strip-types apps/web/e2e-prod/test/helper-checks.mjs
```

The root typecheck includes this suite and `playwright.prod.config.ts`; the
standalone tsconfig checks just these files with the same strict base options.

The 17 helper checks use explicitly synthetic UI, manifest and reporter examples.
They check date rotation, the fall-back date, both DST folds, nonexistent spring times, midnight,
bounds, rounding, provenance, rail-only text, transfer counting, connection
minimums, timeline order, coverage handling and incremental reporting of file/body
attachments. When a local `data/build` exists, one more check confirms that every
station id in `journeys.json` is in its station index; otherwise it prints `SKIP`.
They do not launch a browser or access the network. On the first production run,
verify selector extraction, all five agencies/direct/multi-transfer
observations, no-service controls, any skips, and the generated JSON/Markdown.
