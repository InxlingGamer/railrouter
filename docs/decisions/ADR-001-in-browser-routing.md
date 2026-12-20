# ADR-001: Route in the browser on a $0 static host

- Status: Accepted (2026-10-09), pending go/no-go measurement (task 5)
- Deciders: project maintainer

## Context
The goals are $0 hosting, instant results, and live data in the first release. Free server tiers (Render free) sleep after 15 idle minutes (~1 min cold start, 0.1 CPU); Oracle Always Free needs a card and upkeep.

## Decision
Ship a static Next.js PWA on Cloudflare Pages. The routing engine runs in a Web Worker over compact per-agency, per-service-day timetable bundles produced by a scheduled GitHub Actions pipeline. A Cloudflare Worker (free tier) relays realtime feeds (pass-through + 15–30 s edge cache) and holds NJT credentials as secrets.

## Consequences
- + No cold starts; scheduled routing works offline; $0.
- + The engine is isolated pure TS, so moving it to a server later requires no rewrite.
- − Devices download timetable data (target ≤ 1.5 MB brotli/day, cap 3 MB) and compute locally.
- − No push notifications while the app is closed (not a requirement).
- **Go/no-go:** if a full-day bundle exceeds ~3 MB brotli or ~300 ms parse on a mid-range phone, fall back to a ~$5/mo server running the same engine.

## Go/no-go result (2026-10-09) — **GO**
The spike script (removed after measurement, commit 054b477) (pattern-grouped varint timetable + JSON trip metadata, brotli q11):

| Date | NJT+HBLR | PATH | LIRR | Subway | **Total brotli** |
|---|---|---|---|---|---|
| 2026-10-13 (Tue) | 11 KB | 3 KB | 10 KB | 41 KB | **63 KB** |
| 2026-10-17 (Sat) | | | | | **31 KB** |

Decode of the full weekday timetable into typed arrays: ~4 ms on desktop Node (≈ 20 ms expected on a mid-range phone). Budgets were 1.5 MB / 300 ms, so the in-browser approach has > 20× headroom. Station names and route geometry ship separately (geometry lazily, with the map).

Data issue found during the spike: PATH GTFS writes after-midnight times inside a trip as `00:xx` instead of `24:xx`; the loader repairs > 12 h backwards jumps by adding 24 h and rejects any other backwards step (`repairMidnightWrap`, tested).
