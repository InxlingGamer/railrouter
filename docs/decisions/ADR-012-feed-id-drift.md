# ADR-012: NJT stations keyed by station code; feed id drift fails the build

**Status:** accepted 2026-11-04

## Context
On 2026-11-03 NJ TRANSIT's developer-API rail GTFS (`GTFSRT/getGTFS`) switched to the public `rail_data.zip` numbering for every route and stop id. The old numbers were reused for other lines and stations: stop 109 (New York Penn) became North Elizabeth, 112 (Newark Penn) became Orange, and route 10 (labelled NJCL here) became the Northeast Corridor. With the old config:
- five lines were quarantined and njt-rail fell from 164 stops / 771 weekday trips to 127 / 544, and every trip floor still passed;
- curated complexes would have folded North Elizabeth into the NY Penn complex under the curated name "New York Penn Station";
- allowed routes kept their old labels while naming other lines.

The only symptom was 24 browser tests timing out on hardcoded `njt-rail-40` / `njt-rail-138`. CI was red for two days while production stayed on the last good generation.

## Decision
1. **The build fails on id drift** (`packages/pipeline/src/cli/build.ts`), before writing a generation. Any of these is fatal:
   - a rail-type route that is not on the allow-list and not `knownExcluded`;
   - an allowed route whose `route_long_name` no longer matches `expectRouteNames`;
   - a curated reference (complex member, walk, transfer rule, `stopNames`, `expectNames`, station-code reference, `formerIds`) that resolves to no stop or to the wrong name.
2. **Curated config names NJT stops by RailData code**, `njt-rail@NY`, resolved to the current stop_id at build time (`compile/code-refs.ts`). The generation's `rules.json` still holds concrete ids for the independent validator.
3. **NJT rail station ids are `njt-<code>`** (`njt-ez` Elizabeth), not `njt-rail-<stop_id>`. Saved pins, recents and share links from before carry `njt-rail-<old id>`; those are listed as `formerIds` in `config/complexes.json`. A former id may never equal a current station id, because the app resolves current ids first.
4. **Fares** (`config/fares/njt-rail.json`, still keyed by the old ids) are re-keyed through each station's recorded code at build time. An id whose code is not in the network is dropped, never mapped by number.
5. **A predecessor file** (`*-prev`) that uses an id for a different station than the current file is skipped.
6. **The data gate has per-agency stop floors**, and E2E looks stations up by name.
7. **`pnpm feeds:ids`** (a CI report step) prints the feed's routes and stops, production's old id → code → current id, NJT GTFS-RT id coverage, and LIRR/subway realtime freshness.

## Consequences
- Another renumbering stops the pipeline within seconds with a list of what moved. The report gives the new ids, and production keeps the last good generation meanwhile (16 days).
- Station-code changes are rarer but are caught the same way (code reference errors, `expectNames`).

## Amendment 2026-11-06: NJT routes keyed by line code
**Context.** Scheduled runs 193 and 194 (2026-11-05 22:00 and 2026-11-06 06:50 UTC) stopped on "Feed ids no longer match". NJT published a new timetable edition (coverage 20261104→20270502) without the Meadowlands Rail Line (`MRL`, event service). NJT numbers its rail routes by position in the file, so every id after it moved down by one: 9 became NEC, 13 became Pascack Valley (`PASC`), and 14 became Princeton Shuttle. The guard in decision 1 worked as designed: it caught six mislabelled lines and 16 Pascack Valley stations that had dropped out. But the same failure would come back every time a seasonal line is added or removed.

**Decision.**
1. `config/agencies.json` keys NJT rail routes by `route_short_name` (`"routeKey": "route_short_name"`): `allowRoutes`, `routeNames`, `expectRouteNames` and `knownExcluded` list line codes (`NEC`, `PASC`, `MRL`, …), and `MRL` stays allowed while it is absent. Trips and compiled routes keep the feed's `route_id`, because NJT's GTFS-RT trip updates and alerts use those ids. Other feeds keep `route_id` keys.
2. A predecessor file whose route ids name other lines (by line code and long name) is skipped, like one whose stop ids clash. Otherwise the network, which merges routes by namespaced id, would label yesterday's late trains with the current file's lines.
3. A `formerIds` entry for a station with no service in this file is a build warning, not an error. Station ids come from station codes (decision 3), so a missing station means a suspended or seasonal line, not drifted ids. Former ids that equal a current station id are still fatal.

**Still fatal:** an unknown line code of a rail type (a new line, or NJT changing its codes), and an allowed code whose long name no longer matches.

## Amendment 2026-11-28: HBLR keyed by line code too
**Context.** Scheduled run 46085841122 (2026-11-28 00:03 UTC) stopped on "rail routes not on the allow-list: 12 (Newark Light Rail), 16 (Riverline Light Rail)" in `njt-rail`, the public `rail_data.zip` that supplies HBLR. That file picked up the edition without `MRL` three weeks after the developer-API file, and the same positional shift moved Newark Light Rail 13 → 12 and RiverLINE 17 → 16. The 2026-11-06 amendment had rekeyed only the `njt-rail` config ("other feeds keep `route_id` keys"), although `njt-hblr` reads a file numbered the same way. HBLR (id 4) sorts before `MRL`, so it did not move this time, but a line added before it would have renamed it.

**Decision.**
1. `njt-hblr` uses `"routeKey": "route_short_name"`: `allowRoutes` `HBLR`, `knownExcluded` `NLR`/`RVLN`, and `expectRouteNames` `HBLR` → `/hudson.?bergen/i`. Compiled routes keep the feed's `route_id` (`njt-hblr:4` today).
2. The developer-API HBLR feed is rebased onto whatever route_id the public file currently gives `HBLR`, not a hardcoded `4`.
3. `packages/pipeline/src/agency-config.test.ts` fails if any NJT feed config keys routes by a numeric id, and requires an `expectRouteNames` guard for every allowed line keyed by code.
