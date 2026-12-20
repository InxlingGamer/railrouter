# ADR-002: Custom RAPTOR engine; OpenTripPlanner only as a test oracle

- Status: Accepted (2026-10-09)
- Deciders: project maintainer

## Context
Requirements include hard (not penalty-based) transfer minimums with per-pair rules (PATH 33rd St ↔ NY Penn ≥ 10 min), strict bus exclusion, scheduled-vs-live provenance per time, matching PATH's countdown-only realtime, and $0 hosting (ADR-001). OTP2 is mature and handles GTFS + OSM + GTFS-RT, but needs a 2–4 GB JVM server, models transfer minimums as slack/constrained transfers, and cannot run in a browser.

## Decision
Implement Range-RAPTOR (multi-criteria on arrival time × transfers) plus a reverse search for arrive-by, in `packages/engine`, as pure TypeScript. Transfers are generated so that `required = max(300, ruleMin, walk, userBuffer)` and an independent validator re-checks every itinerary. OTP2 (Java 25 is available locally) is used in `tools/otp-check` as a differential oracle on the same bus-free feeds and to derive OSM walking times for curated transfers.

## Consequences
- + Exact control of feasibility rules and provenance; small, testable, browser-capable.
- − We own correctness of an algorithm OTP already provides → mitigated by fixtures, property tests vs brute force, an independently written validator, and OTP differential checks.
- − Street routing is limited to curated/estimated walks (sufficient for station-to-station use and "use my location" estimates).
