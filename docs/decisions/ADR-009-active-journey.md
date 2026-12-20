# ADR-009 — Active Journey Tracking

**Status:** accepted (2026-10-20)

## Context
RailRouter plans journeys but forgets the chosen itinerary on the next search, refresh or reload. This is one new feature, an exception to the production-readiness roadmap's "no major new features" rule: following a chosen itinerary step by step while travelling. Constraints: account-free and device-local, no new backend or paid infrastructure, all README hard rules, truthful provenance, and a look that is a natural extension of the existing UI.

## Decision
1. **Saved copy, not a reference.** Starting a journey stores the complete `Itinerary` (plus stations, trip settings, fare, generation) in `localStorage` key `rr-journey`, schema version 1, validated on every read; invalid, unknown-version, non-rail or expired data is removed with a one-line notice. The itinerary key is never the only identity (it can change between timetable generations).
2. **Independent of search state.** Searches, result refreshes, pins and recents never modify the journey. One journey at a time; replacing it needs a confirm.
3. **Hybrid progress, timetable wording.** The current step follows the clock using live times where present, but the UI never claims the rider boarded or arrived; it says what the timetable says ("Should have left 8:42"). Optional "I'm on this train" / "I missed it" / "Undo" correct it. No confirmations required.
4. **No location tracking.** No GPS/geolocation and no vehicle-position claims.
5. **Live re-timing of the exact itinerary.** A new pure engine function `trackItinerary` re-reads the saved trip instances from the realtime-overlaid timetable (match by `tripId@serviceDate`, fallback train number + route + service date + board stop + scheduled time). It never reroutes or drops a leg; it reports per-leg status (scheduled / live / live-estimate / canceled / skipped-stop / not-in-timetable) and per-connection state (ok / at-risk / likely-missed) against the **saved** `requiredSec` (which already contains every transfer rule and the rider's walk extra, ADR-008). Live data only within the existing 3 h horizon, only while the page is visible, every 30 s.
6. **Replanning only on request.** "Find another way" runs an ordinary validated search from the rider's current/next station, leaving now; "Switch to this" replaces the journey only after a confirm. Never automatic or silent.
7. **UI:** compact bar on home/results + in-page journey view (hash `#journey`), built from existing components and tokens; auto-opens the view while a journey is under way (30 min before departure → arrival); a shared search link still opens its search. Ends with "Done", "End journey" (confirm), or automatically 3 h after final arrival.
8. **Offline:** the saved copy and last live times (with their age) are shown; schedule only, no relay calls; live resumes on reconnect.
9. **Deferred:** notifications/reminders (needs a push backend; unreliable on iOS), Wake Lock, GPS, journey history, multiple journeys, sharing a journey.

## Consequences
- New code: `packages/engine/src/track.ts`, worker `api.track`, `apps/web/src/lib/journey*.ts`, `JourneyBar`/`JourneyView` components; `toItinerary` event building is shared with `trackItinerary` (zero-change refactor, bench-checked).
- `/about` privacy text gains "the journey you're following" among the things stored only in the browser.
- The first-load JS budget (150 KB gz) constrains the bar; the view is lazy-loaded.
- Background tracking is impossible in a web app (and iOS suspends PWAs): the journey updates when the page is open and visible, and says how old its live data is.

## Implementation (2026-10-20)
Built as planned. Contract types first (`engine/src/track-types.ts`, `web/src/lib/journey-types.ts`), then in parallel **C29** (engine `trackItinerary` + worker `track()`) and **C30** (`lib/journey.ts` persistence/validation/corrections, `lib/journey-progress.ts` progress + wording), the UI (`components/Journey.tsx`: bar, view, tracker; App glue; Start/Open/Switch in the card timeline), **C31** (E2E + axe) and **C32** (adversarial review, 9 findings, all fixed with regression tests).

**Refinements made during implementation (within the decisions above):**
- *Find another way from a ride (decision 6):* while on a train, or during a change, the search runs from that ride's boarding stop at its departure and keeps only answers that start with the rider's own train (`continuesRide`), so staying on is an option and every change is routed and validated like any search (rule 2). Switching keeps the rider marked on board. Otherwise it searches from the next boarding station, leaving now.
- *Which times are shown (decision 8):* online → always the latest tracking answer (a failed relay call keeps known cancellations and says "live data unavailable right now"); offline → the saved live copy with its age ("Last live update N min ago · offline"), with any cancellation/skip the worker still holds on top. Step rows use the same provenance.
- *Disruptions (plan decision 9):* a cancellation or likely-missed change further ahead also appears in the Now card ("Later: Train 130 is cancelled") and in the polite live region.
- *Wording:* EDT/EST named in journey text on clock-change nights; "Arriving"/Done only once the last ride has left (or the rider is on it).
- Confirms are inline in the page style; a tracked ride drops saved agency alerts (current ones are re-attached); `lastLive` may lose skipped intermediate stops; a reload of a results URL shows the search with the bar (same as a shared link — the app can't tell them apart), opening the app (`/`) during the journey opens the view.

**Evidence:** Vitest 735/735; `bench --check` byte-identical to the pre-feature snapshot (324 searches); E2E 134 passed + 4 intended skips across desktop/390 × light/dark with the all-impact axe gate (journey bar, view before/mid/change/arriving/arrived, disruption, confirms, Other ways); first-load JS 148.80 / 150 KB (all journey code lazy); 320/390/768/1440 × light/dark: 0 px overflow, no target < 24 px; live checks against the production relay (PATH estimates, subway/LIRR live with struck-through timetable times, one relay call per ~30 s, Find another way / Switch); midnight and DST-night checks; `trackItinerary` + validation 2–8 ms per refresh (desktop).

**Open / deferred:** everything in decision 9 stays deferred. Real-phone checks (iOS PWA resume, VoiceOver) are done by hand. The first-load budget has ~1.2 KB headroom left.
