# @railrouter/realtime

Dependency-free GTFS-Realtime decoding and fail-closed LIRR/NYCT matching.
The only package dependency is the existing `@railrouter/core` workspace package.
Public exports are in `src/index.ts`; wire model names use camelCase.
Unknown protobuf fields are skipped, including unrecognized extensions.
No production module loads recordings or performs I/O.

```ts
const feed = decodeFeedMessage(bytes);
const result = matchLirr(feed, timetables, network); // or matchSubway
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

NYCT identity uses service date, exact static route, the six-digit departure
hundredths-of-a-minute token, and N/S direction. Path suffixes do not break ties.
GTFS direction and NYCT extension direction, when supplied, must agree with the
encoded direction. No approximate-time, next-day, route-name or shuttle aliases
are guessed. Known network routes are assumed to be the pipeline's allow-listed
rail-only routes. Added updates require at least two known ordered stops with
absolute event times and cannot collide with static instances. Added route
metadata for the overlay must currently be retained from the decoded descriptor:
the required normalized C4 model has no route field.

Run Vitest from the repository root with `corepack pnpm test`. If process spawning
is restricted, execute the same 29 C4 assertions in-process on Node 22.22:

```
node --experimental-transform-types packages/realtime/test/offline-runner.ts
```

This fallback does not run the other workspace packages' tests. The synthetic
builders and all byte/static fixtures live under `test/fixtures`; the three
`src/*.test.ts` wrappers register the same assertions with Vitest.
