# @railrouter/realtime

GTFS-Realtime decoding and fail-closed matching of live data to the timetable:
LIRR, NYC Subway and NJ Transit rail GTFS-RT (`src/match.ts`), PATH countdowns
(`src/path.ts`), NJ Transit and HBLR station boards (`src/njt.ts`) and service
alerts (`src/alerts.ts`). There are no third-party dependencies; the only package
dependency is the `@railrouter/core` workspace package.
Public exports are in `src/index.ts`; wire model names use camelCase.
Unknown protobuf fields are skipped, including unrecognized extensions.
No production module loads recordings or performs I/O.

```ts
const feed = decodeFeedMessage(bytes);
const result = matchLirr(feed, timetables, network); // or matchSubway, matchNjtRail
const state = new RealtimeState(timetables);
if (feed.header.timestamp !== undefined) {
  state.apply({
    feed: "lirr",
    observedAtMs: feed.header.timestamp * 1000,
    updates: result.matched,
  }, nowMs);
}
const active = state.getUpdates(nowMs);
```

Each snapshot represents one upstream feed response, including empty responses.
For subway, apply each endpoint separately; equal timestamps can add distinct
instances, but only a strictly newer timestamp supersedes an existing instance.
Omitted instances retain controls. Differential entity deletion is not interpreted
as a scheduled reinstatement; the relay/overlay should handle feed incrementality
before constructing snapshots. The recorded feeds are full datasets.

`RealtimeState` requires the static timetables for every controlled instance so
cancellations/skips expire at the scheduled end plus 30 minutes. Unknown controlled
instances throw before mutation. Predictions (and tracks) expire strictly after
300 seconds; `isStale` becomes true strictly after 90 seconds. No fetch timestamp
is used as a substitute for an absent upstream header timestamp. Caller-provided
`nowMs` makes expiration deterministic.

LIRR and NJ Transit rail trips match on the exact trip id and service date. NYCT
identity uses service date, exact static route, the six-digit departure
hundredths-of-a-minute token, and N/S direction. Path suffixes do not break ties.
The trip id's N/S and the NYCT extension direction must agree when both are
present, and they outrank the generic `direction_id` (the L feed sends 0 on
southbound trains). NYCT dates a train leaving after midnight by the calendar day,
so the previous service day is tried too; when both days have a candidate, the one
scheduled nearer the feed's timestamp wins. No approximate-time, route-name or
shuttle aliases are guessed. Known network routes are assumed to be the pipeline's
allow-listed rail-only routes. Added updates require at least two known ordered
stops with absolute event times and cannot collide with static instances; the
planner does not route them (ADR-004).

PATH countdowns and HBLR boards give estimates that adjust one departure only.
NJ Transit rail boards give tracks and cancellations. Service alerts are display
only.

Run Vitest from the repository root with `corepack pnpm test`. If process spawning
is restricted, execute the synthetic decoder, matcher and lifecycle cases
in-process on Node 22.22:

```
node --experimental-transform-types packages/realtime/test/offline-runner.ts
```

This fallback does not run the PATH, NJ Transit or alert tests, or the other
workspace packages' tests. The synthetic builders and recorded fixtures live under
`test/fixtures`; `src/decode.test.ts`, `src/match.test.ts` and `src/state.test.ts`
register the same cases with Vitest.
