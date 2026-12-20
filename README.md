# RailRouter

**https://railrouter.app**

RailRouter plans train trips across New Jersey and New York using only rail: NJ Transit trains, the Hudson-Bergen Light Rail, PATH, the Long Island Rail Road and the NYC Subway.

These five systems are run by three agencies (NJ Transit, the Port Authority and the MTA), and their apps don't plan trips across each other. A trip like Hoboken to Long Island means checking two or three apps and guessing whether a connection will work. RailRouter puts all five timetables in one search and only shows connections you can actually make.

It's a website that installs like an app on your phone. There's no account. Your settings, saved trips and the trip you're following stay on your device.

RailRouter isn't affiliated with any of the transit agencies. Check the agency's own information before you travel.

## What it does

- Finds rail-only routes between any two stations on the five systems. Buses never appear, including bus substitutions that an agency lists on a rail line.
- Gives every connection enough time. Changing at the same stop takes at least 5 minutes. Walking between stations takes the walk plus extra time you choose (2 minutes by default). PATH 33rd St to Penn Station gets at least the walk plus 5 minutes.
- Shows each leg with train numbers, times, tracks where the agency publishes them, and how much time you have to connect.
- Adds live delays and cancellations where the agency provides them, and labels every time as scheduled or live.
- Lets you follow a trip as you ride it and find another way if a connection breaks.
- Estimates the fare from each agency's published fares, and says so when a fare isn't known.
- Keeps working offline with the timetables it has already downloaded.

## How it works

A GitHub Actions workflow downloads each agency's official GTFS timetables, checks them, and compiles them into small per-day timetable files. It does this every four hours and on every push. The site is a static Next.js export hosted on Cloudflare Pages, and route searches run in your browser in a Web Worker. A small Cloudflare Worker passes live data from the agencies to the site. It holds the NJ Transit API login so the browser never sees it.

Every route the planner returns is checked again by a separate validator that shares no code with the planner. A route that fails the check is dropped.

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Data sources are listed in [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md), how the site is run is in [docs/RUNBOOK.md](docs/RUNBOOK.md), and design decisions are in [docs/decisions/](docs/decisions/).

## Rules the code must follow

Other docs refer to these by number.

1. **No buses.** Only rail route types are loaded (light rail, subway, rail, and NJ Transit's rail type 113), and only routes on the allow-list in `config/agencies.json`. Bus trips listed on rail routes are dropped when the data loads, and the validator rejects any that get through.
2. **Transfer time.** A change at the same stop needs 300 seconds. A change that means walking to another stop needs the walk plus the rider's extra time (0–15 minutes, default 2), with no 300-second floor. Agency-published minimums still apply. Only staying on the same train is exempt. See ADR-008.
3. **PATH 33rd St ↔ Penn Station** needs at least the walk plus 300 seconds, or the walk plus the rider's extra time if that's longer. The app shows the time to connect and a Comfortable/OK/Tight label, never the rule itself.
4. **No made-up times.** Every time comes from an agency timetable or live feed and is marked scheduled or live, with when it was fetched. Test data lives only in `test/fixtures/` folders and is never used by the site.
5. **Every route is validated** by `packages/verify/src/validate.ts` before the site shows it.
6. **All dates and times use New York time**, with the GTFS "noon minus 12 hours" rule so daylight saving changes work. GTFS times can go past 24:00:00.

## Running it locally

You need Node 22 or later. pnpm runs through corepack, so there's nothing else to install.

```sh
corepack pnpm install
corepack pnpm typecheck
corepack pnpm test
```

To build timetables and the site:

```sh
corepack pnpm feeds:fetch                   # download agency feeds into data/raw/
corepack pnpm data:build                    # compile timetables into data/build/
corepack pnpm data:gate                     # the checks CI runs before a deploy
corepack pnpm --filter @railrouter/web build
```

NJ Transit's feeds need a free developer account. Put its username and password in `.env.local` (see `.env.example`). The other agencies' feeds are public.

Browser tests run against the built site. Install Chromium once, then run them:

```sh
corepack pnpm --filter @railrouter/web exec playwright install chromium
corepack pnpm e2e
```

You can also plan a trip from the command line:

```sh
corepack pnpm plan "Hoboken" "Jamaica" --at "2026-12-21 08:00"
```

## Project layout

| Path | What's there |
|---|---|
| `apps/web` | The website (Next.js static export, installable PWA) |
| `apps/edge` | Cloudflare Worker that relays live data |
| `packages/core` | Data model, time and service-day helpers |
| `packages/pipeline` | Feed download, cleanup and timetable compiler |
| `packages/engine` | Route planner (RAPTOR), transfer rules, live updates |
| `packages/realtime` | Live feed decoding and matching to scheduled trips |
| `packages/fares` | Fare lookups |
| `packages/verify` | The independent validator and a brute-force reference planner |
| `config/` | Stations, walking transfers, transfer rules, route allow-lists, fares |
| `tools/` | Cross-checks against OpenTripPlanner, benchmarks, fare tooling |

## Code conventions

- TypeScript in strict mode, ES modules, no default exports in packages.
- `engine` and `core` are pure: no I/O and no `Date.now()`. The current time is passed in.
- Inside the engine, times are whole seconds from the search day's midnight. They can be negative or over 86,400.
- IDs carry their agency, for example `lirr:237`, `path:26734`, `njt-rail:105` or `subway:A27N`.
- Tests sit next to the code as `*.test.ts`. Each fixture folder has a README saying whether its data is synthetic or recorded from an agency.
- Never commit `data/raw/`, `.env` files (other than `.env.example`) or credentials.

## Licence

The code is under the [MIT licence](LICENSE). Timetable and live data belong to the agencies and fall under their own terms; see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
