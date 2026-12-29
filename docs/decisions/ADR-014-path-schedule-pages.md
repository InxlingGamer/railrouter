# ADR-014: PATH's timetable from its schedule pages when its GTFS runs out

**Status:** accepted (2026-12-03) · **Relates to:** README rule 4, ADR-003 #7 (regular-schedule fallback), ADR-004 (realtime policy)

## Context
PATH publishes GTFS only now and then, as one file on RTAP (`PATHGTFS.zip`). The 26B file (Last-Modified 2026-08-10) ended **2026-11-14**. Since then RailRouter has had no PATH timetable at all, and every search involving PATH has said "Timetable not available" (issue #9). Mobility Database, the Trillium mirror and Transitland had nothing newer either (checked 2026-12-03).

PATH did publish the new schedule, on its website. The **Weekday** page (`/path/en/schedules-maps/weekday-schedules`, "Effective November 16, 2026", updated 2026-11-20) and the **Weekend** page (Saturday and Sunday lists, updated 2026-11-20) carry the full timetable. It is laid out as one table per line and direction, one row per train, with a time at every station and "---" where the train doesn't stop. The page model is served as JSON (`<page>.model.json`).

Compared with 26B, the weekday tables differ (e.g. overnight Newark trains moved 4 minutes), so this is the new schedule, not a copy. Trip counts: 954 weekday, 519 Saturday, 519 Sunday (26B weekday: 952). Each line and direction agrees with 26B to within one train.

## Decision
1. **A converted feed, `path-web`** (`packages/pipeline/src/path-web.ts`, run by `feeds:fetch`):
   - It reads the two pages and builds a GTFS zip: three services (weekday / Saturday / Sunday) from the effective date through fetch date + 30 days.
   - **Every time is a cell from PATH's tables**; nothing is interpolated or extended.
   - Stations, lines, directions, headsigns and shapes come from the official GTFS (`path.zip`). Each table must visit exactly the same stations, in the same order, as trips of one line there, and that line's stop ids are used. Live matching, transfer rules, fares and the map therefore work unchanged.
   - The conversion **fails closed**: an unknown station column, a row with the wrong number of cells, a time it can't read, times going backwards, a table that matches no official line, a missing effective date, or a day below its trip floor (450 / 250 / 250) all fail it. The previous `path-web.zip` is then kept and the failure is logged. A wrong PATH timetable is worse than none.
2. **The official GTFS always wins.** The build uses `path-web` only on dates neither `path` nor `path-prev` covers. Those days are marked `regular-schedule`, so the app shows "PATH: regular schedule only — planned service changes for this date aren't included." (The same mechanism already backs the subway's regular schedule.)
3. **Holidays are left out.** PATH's own GTFS has named special timetables: "Major Holiday Schedule", New Year's Eve/Day, MLK Jr Day, Presidents Day, July 4th, Labor Day, Day After Thanksgiving, plus a Memorial Day page. `pathHolidays()` removes those dates, plus Thanksgiving, Christmas and the weekdays a fixed holiday is observed on. On them riders see "Timetable not available" rather than regular times. The build lists these dates in `manifest.noService`, so the data gate knows they're deliberate.
4. **Monitoring.**
   - The data gate counts `path-web` as PATH coverage, so the PATH journey check runs again.
   - feed-health reports a lapsed `path` as info while `path-web` has 14+ days left, and alarms on `path-web` itself if its coverage runs low (i.e. the pages stopped converting for ~2 weeks).
   - The E2E suite has a PATH-only search, skipped on PATH holidays.
5. **Option 2 (live PATH without a timetable) is limited to a departures board, not trip planning.**
   - PATH's live feed (`ridepath.json`) gives countdowns for trains *leaving* each station, never arrival times at a line's last stop, and no train ids. Nearly every PATH trip ends at a terminal (WTC, 33 St, Hoboken, Newark, JSQ), so planning from it would mean inventing arrival times (rule 4).
   - So on a date with no PATH timetable, close to now, the results show the live next departures at the PATH stations in the search, labelled live with their age. They are not presented as an itinerary.

## Consequences
- PATH works again from the next build, and keeps working whenever PATH lags with its GTFS, as long as panynj.gov keeps the same page structure.
- Planned weekend work and short-notice changes PATH posts as separate pages are **not** in `path-web`; the notice says so, and live estimates (ADR-004) still adjust departures near now.
- PATH says trains may leave up to 3 minutes before or after the times shown. Its GTFS carried the same uncertainty, unstated.
- The tables don't say which trains continue as another train (GTFS `block_id`), so `path-web` never offers staying seated through a change. Riders get a normal transfer, which is the conservative choice.
- If PATH publishes a new GTFS, it takes over automatically for the dates it covers. Nothing needs switching off.

## Amendment (2026-12-29): holiday pages and handover
- **PATH's dated holiday pages are read (changes decision 3).** The fetch step also reads the holiday pages under `/path/en/schedules-maps/holidays/`, found through the schedules-maps page model. A dated list is used only when its title gives the full date with a matching weekday and it carries every line and direction; partial lists (such as the day after Memorial Day) are ignored. Such a date gets PATH's own timetable for that day and isn't labelled "regular schedule only". Holidays with no usable page are still left out ("Timetable not available"). A problem with a holiday page affects only that date. If no holiday page can be read at all (PATH's index page is down), a copy that already holds an upcoming holiday timetable is kept until that date has passed, so an outage can't remove it.
- **`path-web` hands over like the public feeds.** When the pages switch to a schedule that takes effect in the future, the outgoing `path-web.zip` is kept as `path-web-prev` and supplies the dates before the new one starts. The official `path` and `path-prev` still win over both (decision 2).
