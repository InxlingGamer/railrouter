# ADR-006 — Offline PWA: hand-written service worker, generation-aware data cache

**Status:** accepted (2026-10-11) · **Audit item:** C7 M6

## Context
RailRouter routes in the browser over static timetable files, so it can work without a connection
if the app shell and the right timetable files are on the device. Constraints:
- Static export (`next build`, `output: "export"`), built by Turbopack (Next 16). No server code.
- Data is published in **generations** (`/data/<gen>/…`, `manifest.json` names the current one). A
  tab must use one generation throughout (C7 M5), and a 404 for its generation's file means "a newer
  deploy replaced it → Reload". The service worker must not hide that signal.
- Rule 4 (never fabricate): offline results are scheduled times from the saved timetable files,
  labelled as such. Live data needs the relay, so offline = scheduled only.
- Day files are small (~50–150 KB gz per service day, all agencies). A search for day D loads
  D−2…D+1 (`planOnce` in `planner.worker.ts`).

## Decision
1. **Hand-written service worker** (`apps/web/src/sw/`), bundled with esbuild after `next build`
   into `out/sw.js` with a generated precache list. No Serwist/Workbox: their Next integration
   targets webpack builds, and our caching rules are specific (generation-aware data, M5 404s,
   date window). The worker is small, unit-tested (pure policy module) and has no dependencies.
2. **Caches:** `rr-shell-<build>` (precached app shell: `/` HTML + `/_next/static/**` + icons +
   web manifest), `rr-data-<gen>` (that generation's data files), `rr-vendor` (MapLibre, runtime),
   `rr-meta` (manifest copy + bookkeeping). The two newest shells and the current + previous data
   generation are kept, so a tab opened before a deploy keeps working.
3. **Strategies:** navigations network-first (short timeout) → cached shell offline;
   `/_next/static` and `/data/<gen>/…` cache-first (immutable URLs); `/data/manifest.json`
   network-first → cached copy offline. A network 404 is always passed through, never cached.
   Cross-origin requests (relay, map tiles) are not intercepted.
4. **Offline window:** after each successful manifest fetch the worker saves the current
   generation's network, stations, rules, geometry and the day files for **today−2 … today+3**
   (America/New_York), so searches for today, tomorrow and the day after work offline. Day files
   are checked against the manifest's sha256 before caching. ~0.6 MB per window.
5. **Updates are silent:** `skipWaiting` + `clients.claim`; online navigations always get the
   newest HTML (network-first). Old tabs keep their chunks via the previous shell cache.
6. **UI:** an "Offline · scheduled times only" banner naming the saved dates, no relay calls while
   offline (and the relay backoff resets when the connection returns), days outside the window
   are reported as "not saved for offline use", and the map says it needs a connection.

## Consequences
- The offline window is a constant (`OFFLINE_DAYS_BACK/AHEAD`); widening it costs ~100 KB/day.
- Map tiles (OpenFreeMap) are never cached; the map is online-only.
- Install icons are PNGs rendered from `public/icon.svg` (192/512, maskable, Apple touch).
