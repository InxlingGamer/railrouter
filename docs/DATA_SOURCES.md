# Transit data sources

Status legend: ✅ verified by us (date) · ⏳ pending verification · ❌ unavailable.
Update this file whenever a source is (re)verified. Never mark realtime as ✅ without checking predictions against the agency's own app/board.

## Static timetables (GTFS)

| Agency | URL | Auth | Status | Notes |
|---|---|---|---|---|
| NJT Rail | https://www.njtransit.com/rail_data.zip | none | ✅ 2026-10-09 reachable (6.4 MB) | Transitland: active version valid 2026-09-15 → 2027-03-13 |
| NJT Bus | https://www.njtransit.com/bus_data.zip | none | ✅ reachable | **Not used** — buses only; HBLR is in rail_data.zip |
| PATH | https://www.panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip (Transitland's current static feed for PATH, https://www.transit.land/data/feeds/f-dr5r-path~nj~us; the RTAP copy used before is listed there as historic). No mirror: an outage must not swap in an expired file | none | ✅ 2026-12-29 (Last-Modified 2026-12-22, pick "26D", service 2026-12-22 → 2027-03-26) | **The file had moved.** The RTAP copy stopped at 26B (Last-Modified 2026-08-10, ended 2026-11-14). Our checks of 2026-12-03 and earlier on 2026-12-29 concluded nothing newer existed; they missed this source (Transitland had archived newer PATH versions from 2026-11-14 on). Why PATH moved it is unknown. Same stop and route ids as before; no `shapes.txt`, so map lines use `config/path-shapes.json`; station coordinates differ by up to about 110 m |
| PATH (schedule pages, `path-web`, ADR-014) | https://www.panynj.gov/content/path/en/schedules-maps/weekday-schedules.model.json · …/weekend-schedules.model.json | none | ✅ 2026-12-03 (0.6 + 1.3 MB JSON) | PATH's own website timetable: one table per line and direction, every train and station. Weekday "Effective November 16, 2026"; Saturday and Sunday lists on the weekend page. Converted to GTFS with the official file's stop ids (and shapes, if it has any), used only where the official GTFS has no date (since 2026-12-29 a fallback), labelled regular schedule. PATH's dated holiday pages (under `/path/en/schedules-maps/holidays/`, found through `…/schedules-maps.model.json`; added 2026-12-29) give their date PATH's holiday timetable, without that label, when they carry every line and direction; holidays with no usable page are left out. The old `sunday-schedules` page (2024) is stale and not used |
| LIRR | https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip | none | ✅ 2026-10-09 (1.8 MB) | Includes service changes 7–10 days ahead |
| Subway | https://rrgtfsfeeds.s3.amazonaws.com/gtfs_supplemented.zip | none | ⏳ | Hourly; next 7 days of service changes. (`gtfs_subway.zip` = base schedule only) |

## Public static feed handover

For `path`, `lirr`, `subway`, `subway-base`, and `njt-rail`, a replacement whose calendar coverage starts after today in America/New_York preserves the outgoing zip and fetch metadata as `<id>-prev` when it still covers today or later. Repeated refreshes of a future file retain that earlier predecessor. Only one predecessor is kept; files ending before yesterday (ET) are removed, including on an unchanged (304) fetch.

The build loads predecessors through the same rail allow-lists and bus filters. Current files win within their coverage; predecessors supply only dates before the current file starts and within their own published coverage. Subway supplemented schedules (including their predecessor) take precedence; the base schedule and its predecessor are used only beyond supplemented coverage and remain labeled regular schedule. HBLR still prefers its developer API wherever it has service, and NJT rail API predecessor handling is unchanged. Manifest coverage and network fetch provenance include `-prev` entries; feed-health ignores them. No dates or times are extended or synthesized.

PATH's converted schedule pages (`path-web`, ADR-014) hand over the same way: when the pages switch to a schedule that takes effect in the future, the outgoing zip is kept as `path-web-prev` and supplies the dates before the new one starts. The official `path` and `path-prev` files still win over both.

## Realtime

| Agency | Endpoint | Auth | Status | Content |
|---|---|---|---|---|
| LIRR | https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/lirr%2Fgtfs-lirr | none | ✅ reachable 2026-10-09; trip IDs + train numbers observed | GTFS-RT TripUpdates + VehiclePositions; MTA rail extension (track ⏳) |
| Subway | https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct-v2%2Fgtfs[-ace\|-bdfm\|-g\|-jz\|-nqrw\|-l\|-si] | none | ⏳ | GTFS-RT + NYCT extension |
| PATH | https://www.panynj.gov/bin/portauthority/ridepath.json | none | ✅ reachable 2026-10-09 (13 stations, countdowns, `lastUpdated`) | Undocumented; station-level countdowns only, no trip IDs/platforms |
| PATH (alt) | https://path.transitdata.nyc/gtfsrt | none | ✅ reachable 2026-10-09 | Community GTFS-RT wrapper of the above; dummy trips |
| NJT Rail | GTFSRT/getTripUpdates + TrainData/getTrainSchedule (see below) | NJT account | ✅ 2026-10-11 | Trip updates matched by trip id; tracks from station boards |
| HBLR | BUSDV2/getBusDV (see below) | NJT account | ✅ reachable 2026-10-11 · daytime-checked | Stop-level departures; estimate only |

## Fares (display only; policy in ADR-007)

| Agency | Config | Source | Effective | Status |
|---|---|---|---|---|
| Subway | `config/fares/flat.json` | https://www.mta.info/fares-tolls/subway-bus (date: https://www.mta.info/document/190086) | 2026-01-04 | ✅ 2026-10-12 · $3.00 |
| PATH | `config/fares/flat.json` | Approved plan https://www.panynj.gov/content/dam/corporate/public-hearings-pdfs/Approved_Fare_Changes_PATH.pdf · increase https://www.panynj.gov/path/en/fares/path-fare-increase.html | 2026-05-03; next 2027-01-11 | ✅ 2026-12-29 · $3.25, then $3.50 from 2027-01-11 |
| LIRR | `config/fares/lirr.json` | Zone chart https://www.mta.info/document/194866 · policy https://www.mta.info/fares-tolls/lirr-metro-north · terminals https://www.mta.info/document/189001 | 2026-01-04 | ✅ 2026-10-12 · 125 stops zoned, 36 zone pairs, 2026–27 off-peak holidays |
| NJT rail | `config/fares/njt-tariff.json` (NJT's rail tariff: zones, zone table, hub/exception/ACRL/NJT–MTA tables; ADR-013) + `config/fares/njt-rail.json` (collected fares, used where the tariff has none and as the build gate) | Tariff obtained from NJ TRANSIT through a public-records (OPRA) request (released 2026-12-02), committed at `tools/njt-fares/sources/njt-rail-tariff-2026-07-01.pdf`; collected sources in `njt-rail.json` `source`, evidence `tools/njt-fares/` | 2026-07-01 | ✅ 2026-12-03 · 20,888 / 26,732 pairs; all 3,491 comparable collected fares agree; gaps `docs/reports/njt-fares-gaps-2026-12.md` |
| HBLR | — | not counted | — | — |

**Refresh calendar:** NJT +3 % every July 1 (next 2027-07-01); PATH $3.50 on 2027-01-11, then a further $0.25 step each January through 2029 (check each date on the Port Authority's fare page: the 2027 one moved from the approved plan's first Sunday); LIRR/subway whenever the MTA announces a change. **Procedure:** LIRR/flat — edit the JSON with the new official source and `effectiveFrom`. A subway or PATH price that is announced but not yet in effect: add `next` (`single`, `effectiveFrom`, `source`) to that agency's entry in `config/fares/flat.json`; once it is in effect, move it up to be the entry and remove `next`. NJT — new tariff via a records request (file in May; ask for the tables effective July 1 "in the same form as the 2026 release"), then `tools/njt-fares/README.md` → Tariff (re-run `make-tariff.py`, re-check zones); the collected fares: `tools/njt-fares/README.md` (works from cached responses; any new NJT request: ≤ 1 request/s, honest User-Agent, stop on any block, never the ticketing site). Then `corepack pnpm data:build`; it fails on invalid configs and prints `fares:` warnings for dropped stops or unrecognised route-condition wording. Then the usual verification.

## Terms summary
- **NJT** (developer.njtransit.com/terms): free; ≤ 100,000 requests/day; data "as is", may be discontinued anytime; not for commercial reliance; must not imply NJT endorsement or claim accuracy; tell users when latency > 1 minute; host data on our own servers (not NJT's).
- **MTA**: feeds free to use; MTA logos/maps/route bullets require a license → we use our own pill styling with GTFS colors.
- **PATH / Port Authority**: no published API terms for ridepath.json; treat as best-effort, cache politely (≥ 15 s).

## Verification log
- 2026-10-09 — HTTP 200 for: ridepath.json, path.transitdata.nyc/gtfsrt, LIRR GTFS-RT (no key), gtfslirr.zip, rail_data.zip, bus_data.zip, PATH trillium mirror. LIRR RT strings show trip IDs like `GO202_26_809` and train numbers `809`, `7185`.

## Inventory findings (2026-10-09, `pnpm feeds:inventory`)
- **HBLR static (since 2026-10-11):** the developer API `GTFSG2/getGTFS` (bus + light rail, ~55 MB, ~4 days ahead; route `HBLR`, stop_id = public `stop_code`) is preferred per date where it has HBLR service — it carries short-notice schedules the public file lacks (e.g. weekend Bayonne→Newport service). Rebased onto public ids (`packages/pipeline/src/rebase-feed.ts`); public file used after its range and for geometry.
- **HBLR is in `rail_data.zip`** (route_id 4, route_type 0, agency NJB) — *not* the bus feed. `bus_data.zip` is all route_type 3 and is **not needed**; dropped from the pipeline. The rail zip also contains Newark Light Rail (13) and RiverLINE (17), excluded by allow-list.
- **NJT has no `trip_short_name`; `block_id` carries the train number** (e.g. NEC NY→Trenton trips have block 3801/3803). HBLR block_ids are run codes (`342JC203`), not train numbers. ⚠ Therefore NJT block_id must not be used blindly for stay-seated detection. To be confirmed against RailData once the account is approved.
- **HBLR has non-passenger timing points** in stop_times: `TONNELLE - WESTSIDE DEKALB JCT` (41551) and `COMMUNIPAW JUNCTION` (40337). They must never be offered as boarding/alighting stops or transfer points.
- 9th Street–Congress St = NJT stop `38442` "9TH STREET LIGHT RAIL STATION", served only by the northern-branch pattern (766 stop events per feed) — so trips toward Exchange Place may require an HBLR transfer at Hoboken depending on the service pattern; the engine handles this from data.
- NJT: no `calendar.txt` (calendar_dates only); times run past 24:00 (e.g. 26:19). Stop names are upper-case → display names need curation.
- PATH (RTAP source, 0.1 MB zip): 5 routes, valid **2026-07-20 → 2026-11-14**; 41 stops with no parent stations (one stop per direction at some stations); block_id 100%; no train numbers.
- PATH (panynj.gov file, 0.4 MB zip, 2026-12-29): 7 files, no `shapes.txt` (empty `shape_id`), route long names are now the descriptive names, dedicated services for Dec 31, Jan 1, MLK Day (2027-01-18) and Presidents Day (2027-02-15). Of the website's trains for 2026-12-29 → 2027-01-12, regular weekdays match 951 of 953 and Saturdays/Sundays 517 of 519 (line, origin, destination, departure minute).
- PATH schedule pages (2026-12-03): 30 tables (5 lines × 2 directions × weekday/Saturday/Sunday), 954 / 519 / 519 trains; every table matches one 26B stop pattern by station names, including late-night trains that pass 9 St and 23 St ("---"). Times are to the minute; PATH notes trains may leave up to 3 minutes early or late. PATH's older GTFS named holiday timetables (Major Holiday, New Year's Eve/Day, MLK, Presidents Day, July 4th, Labor Day, Day After Thanksgiving), which the pages don't carry. Added 2026-12-29: PATH also publishes dated holiday pages (the New Year's page, modified 2026-12-23, lists Thursday, December 31, 2026 and Friday, January 1, 2027), and the fetch step reads them (ADR-014).
- LIRR: valid 2026-10-09 → 2026-11-08 (rolling); train numbers in `trip_short_name`; `transfers.txt` with 405 rows; no block_id.
- Subway supplemented: **valid only through 2026-10-31** (feed_end_date) — dates after that need the base `gtfs_subway.zip`. Includes SIR (route_type 2). 84k trips, 2.48M stop_times rows; parent stations present.
- Rail-mode stop events per weekday (2026-10-13): NJT 21.7k (incl. NLR/RiverLINE), PATH 6.0k, LIRR 10.1k, Subway 236.6k → ≈ 275k total. Subway dominates bundle size.
- **Both subway feeds (supplemented and base `gtfs_subway.zip`) currently end 2026-10-31.** Until MTA publishes the next schedule, subway routing for 2026-11-01+ is reported as "timetable unavailable" (never silently omitted). The feed-health check must alert on this.
- LIRR lists skipped stops as occurrences with pickup=1 and drop-off=1; the compiler drops those (≈ 100 per day) since passengers can't use them.
- First full build (2026-10-09, generation `30131c994a88`): 1,332 passenger stops, 803 station complexes, 62 routes, 4,486 transfers; 16 service days = 1.3 MB gzip total (~100 KB per weekday).

## NJ TRANSIT developer APIs (verified 2026-10-11)
API docs are published by the hosts themselves: `https://raildata.njtransit.com/swagger/index.html` (RailData, GTFS) and `https://pcsdata.njtransit.com/swagger/index.html` (BUSDV2, GTFS, GTFSG2). All calls are `POST multipart/form-data` with a `token` from `getToken`/`authenticateUser` (~24 h). ⚠ The pcsdata host also exposes operator *write* endpoints (cancelTrip, departBus…) — RailRouter's clients hard-allow-list read-only calls.

| Use | Endpoint | Finding |
|---|---|---|
| NJT rail static | `GTFSRT/getGTFS` | ✅ 3.4 MB zip, rail only (no HBLR), **trip ids match GTFS-RT**, `trip_short_name` = train number, `stop_code` = RailData 2-letter code, route_type 113, service to 2027-05-01. **Since 2026-11-03 it uses the public rail_data.zip stop and route ids** (NY Penn 105, Newark Penn 107, Union 38105, Secaucus lower 38174 / upper 38187; routes 1–17 incl. HBLR 4, Newark LR 13, RiverLINE 17 with no trips). Before that it had its own ids (NY Penn 109, Newark Penn 112, …), and NJT reused those numbers for other stations: curated config therefore names NJT stops by `stop_code` (`njt-rail@NY`), see ADR-012. ~6.6 MB now. NJT regenerates it daily and drops past dates → RailRouter keeps the previous day's copy for trains still running after midnight. |
| NJT rail realtime | `GTFSRT/getTripUpdates` | ✅ Live. At 00:08 on 2026-10-11: 57 updates; all with trip ids exist in the API GTFS. 26 were **added event trains with no trip id or route** (Secaucus ↔ Meadowlands shuttles) — not routable (fail closed). |
| Tracks / status | `TrainData/getTrainSchedule` (station) | ✅ Next ~19 departures with `TRAIN_ID`, `TRACK`, `STATUS`, `SEC_LATE`, stop list, GPS. Used for tracks + cancellations. |
| HBLR departures | `BUSDV2/getBusDV` (stop code from `getLocations mode=HBLR`, 28 codes) | ✅ Per stop: destination, scheduled + current departure, `vehicle_id`. Countdowns used only when a vehicle is assigned (at night the board just echoes the schedule). Daytime check 2026-10-11: `vehicle_id` was `EMPTY` on all 28 boards and `departurestatus` equalled the schedule, so no estimates are produced in practice. |
| Bus/LR realtime | `GTFSG2/getTripUpdates` | Live, but no route ids; not used. |
