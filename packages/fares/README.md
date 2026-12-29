# @railrouter/fares

Pure adult one-way estimates, in integer USD cents, for tickets bought before boarding.
Fares are display-only. This package has no I/O and does not alter routing or validation.

```ts
import { estimateFare, loadFareTables } from "@railrouter/fares";

const tables = loadFareTables(json); // fetched from manifest.fares by the caller
const estimate = estimateFare(itinerary, tables);
// totalCents is null when any ticket is unknown; knownCents still gives the known subtotal.
// parts[].legs indexes transit legs in the original itinerary; asOf reports effective dates.
```

Consecutive rides on one agency, with transfers between them, share one endpoint ticket.
A different agency starts another ticket, and so does a subway ride after a walk that
leaves the fare gates (the `inSystem` option). HBLR is excluded.
A subway or PATH flat fare may carry an announced price,
`next: { single, effectiveFrom, source }`. It applies when the New York calendar date of
the ticket's first scheduled boarding is on or after `next.effectiveFrom`, and `asOf`
reports the `effectiveFrom` of the price used (the newer one if tickets fall on both sides).
LIRR peak trip identities come from scheduled terminal events; each ride's service date
determines whether weekdays or off-peak holidays apply. Realtime delays do not change fares.
NJT rail is priced from NJT's own tariff (ADR-013), in this order:
1. the rows printed for the pair;
2. the hub tables;
3. Table 4, from both stations' zones;
4. the collected fares.

A row printed for a route (via the Waterfront Connection, a Secaucus change, a direct train) applies only on that route. A ticket that changes at New York Penn has no listed price, and one that changes at Hoboken only takes a price printed for that route. Reverse lookup of collected fares is allowed only when the source explicitly declares symmetry.

`config/fares/lirr.json` records the official January 4, 2026 chart, all station zones,
CityTicket prices, holiday dates, source links and policy limits. The requested zone-pair
model uses ordinary fares and does not infer eligibility for restricted Far Rockaway
tickets, tickets via a direction-changing transfer, or event-specific exceptions.
Substitute holiday observance days are not inferred from federal holiday calendars.

Compiled JSON format: `version: 1`, `currency: "USD"`, `flat`, optional `lirr` and
optional `njtRail`; see `src/types.ts`. Money in source configs is dollars; compiled
money is cents. `loadFareTables` accepts an object or JSON string, validates it, and
returns fresh objects. Compilation warns and drops unknown stop IDs, records LIRR
zone gaps, and sorts output for deterministic bytes. Fare content is included in the
data generation hash. Existing manifests may omit `fares`.

Run `corepack pnpm test` and `corepack pnpm typecheck`.
