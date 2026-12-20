# ADR-004: How realtime data may change itineraries

- Status: Accepted (2026-10-09)
- Context: C4 delivered decoding/matching, followed by the engine overlay. The validator originally forbade predictions from ever making a scheduled-infeasible connection feasible.

## Decision
1. **Routing uses effective times** (agency prediction where present, else schedule). Itinerary `departureMs`/`arrivalMs` and query bounds use effective times; `scheduledMs` is always kept and checked against the raw timetable.
2. **Agency predictions (`source: "live"` — LIRR/subway/NJT GTFS-RT) may rescue a tight connection** (e.g. the onward train is running 4 min late, so a 3-min scheduled change becomes a 7-min live change). The 5-min / 10-min rules still apply to the predicted times. The UI must say the connection depends on the delay.
3. **Inferred estimates (`source: "live-estimate"` — PATH countdowns, HBLR stop predictions) never rescue a connection** and are never propagated downstream; they only adjust the observed departure.
4. Unknown stops in a matched trip's update (pass-through occurrences our network omits) are skipped individually; the rest of the update is applied (LIRR acceptance 100 → 117 of 118 on the recorded snapshot).
5. Cancellations/skips persist per trip instance per ADR-003 #8 (`RealtimeState`).

## Consequences
The independent validator enforces 2–3 (`Transfer i: … not rescued by an agency prediction`) and provenance consistency (a `scheduled` event may not carry a prediction and vice versa).

## Amendments (2026-10-11, C7 audit)
- **Failed refresh → schedule (M1).** When a feed's latest refresh fails, its retained predictions are not used; cancellations and skipped stops are kept until their ADR-003 expiry. The UI says "unavailable, using schedule" only when that is true; reachable-but-old data (>90 s) is labelled "N min old".
- **Board cancellations are controls (H3).** NJT RailData cancellations are held until scheduled trip end + 30 min, lifted only by a newer board row showing the train running.
- **Estimates never contradict the schedule (H1/H2).** An estimate-only trip whose observed departure is later than a downstream scheduled time is not routed; if an estimate-based itinerary is rejected, the search is re-run with those trips on schedule.
- **Added trips are not routed (M14, deferred).** GTFS-RT trips with no static counterpart stay unroutable even when fully specified (ADR-003 #9 allowed it); building temporary trip instances that the independent validator can check is future work. Only scheduled trips are offered.
- **Service alerts are display-only (H6).** Planned work is already in the static feeds; agencies leave the alert `effect` unset, so alerts are shown on matching rides but never change routing.

## Amendment (2026-10-12): NJT login budget
- **Tokens are used until NJT rejects them.** NJT allows ~10 logins per API per day. A 20 h timed renewal made the relay log in at 8:03 PM ET on 2026-10-11 after the day's logins were spent, and NJ Transit live went down. The relay now keeps each token (KV, 7-day safety TTL) until NJT answers "Invalid token." (HTTP 500 on the rail APIs, HTTP 200 JSON on BUSDV2; probed with a fake token), logs in only then, backs off failed logins 10 → 20 → 40 → 60 min, and reports the last failure reason in its 502s. Other NJT errors never trigger a login. NJT counts failed attempts too; the counter appears to reset at midnight ET.

## Amendment (2026-10-12): overnight subway matching; added trips stay unrouted (data)
- **Census** (`corepack pnpm exec tsx packages/pipeline/src/cli/rt-census.ts`, 12:05 AM ET): only 1 of ~360 LIRR + subway trip updates was a GTFS-RT `ADDED` trip (LIRR, timed at 3 of 10 stops, others `NO_DATA`, already finished). Subway had **84 of 285** updates unmatched, almost all overnight.
- **Cause and fix:** after midnight NYCT dates trains by calendar day — `000800_A..N` or `144000_6..N` with start 20261012 — while the static timetable keeps them on 20261011 as 24:08 / 24:00. The matcher now also tries the previous service day (h + 24 h, or h as is when already ≥ 24:00) and, when both days have a candidate, takes the one scheduled nearer the feed timestamp. The L feed sends `direction_id` 0 on southbound trains; the trip id's N/S and the NYCT extension (which must agree) now outrank it. Result: subway 248/276 matched (90 %), overall 330/359 (92 %); the rest are trains running off their timetable (e.g. late-night D trains a few minutes off schedule), which stay unmatched — fuzzy time matching could attach predictions to the wrong train.
- **M14 stays deferred:** with ~0 usable `ADDED` trips, temporary trip instances (plus validator support for timetable-less legs) aren't worth their risk now. Re-run the census in daytime and during disruptions; revisit if `ADDED` or off-timetable trains become common.
