# Independent itinerary verification

`@railrouter/verify` exports `validateItinerary`, `referenceEarliestArrival`,
`referenceItinerary`, and their context/rules types. It imports only core and never reads or
imports the production engine. All public functions are pure and consume raw, unshifted days.

The validator resolves trip instances by service date and trip ID, occurrences by stop ID and
GTFS sequence, and timestamps from that day's GTFS origin. It checks hard transfer rules,
structure, access flags, query bounds, chronological events, and live transfer feasibility.

The reference solver enumerates every board/alight ride segment, then performs exhaustive BFS
over paths with at most `maxTransfers` vehicle changes. It retains all paths without arrival-label
pruning, uses explicit single-hop transfer edges, and materializes a scheduled itinerary. This
is intentionally suitable only for small test networks. Staying aboard within a ride is allowed;
splitting into another transit leg always incurs the transfer requirement, even on the same trip.

Test integration:

```ts
import { referenceEarliestArrival, referenceItinerary, validateItinerary } from "@railrouter/verify";
import { arbitraryNetwork } from "@railrouter/verify/generators";
```

`arbitraryNetwork()` returns a fast-check arbitrary of `{ network, days, rules, query }` with
one or two raw service days, repeated stop occurrences, access flags, negative and >24h times,
non-overtaking multi-trip patterns, explicit self-transfers, optional street edges and pair rules.
The generator is a separate test-only export backed by the package's fast-check devDependency;
production exports never import synthetic fixtures or fast-check.

Interpretations: parallel transfer edges are alternative walks (any feasible edge suffices);
`Transfer.requiredSec` already includes walk/feed minima per core's contract. All matching pair
rules are independently applied. `windowSec` does not bound this earliest-arrival oracle because
the brief specifies only departure/arrival bounds and transfer count. With no departure bound,
the reference solver considers all provided trips and honors an arrival bound if present. Equal
earliest arrivals use enumeration order. Intermediate stop events use scheduled arrivals.
