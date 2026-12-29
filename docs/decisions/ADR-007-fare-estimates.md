# ADR-007 — Fare estimates: official sources only, display only, unknown stays unknown

**Status:** accepted (2026-10-12); rule 4 amended for NJ TRANSIT rail by [ADR-013](ADR-013-njt-tariff-fares.md) (2026-12-03: NJT's own tariff zones are used) · **Tasks:** C17 (NJT fare database), C18 (fare model)

## Context
Riders asked for the price of a trip. Fares are published very unevenly:
- **Subway / PATH:** one flat fare each (MTA, Port Authority).
- **LIRR:** a zone chart (36 zone pairs, peak/off-peak) plus a station → zone list and a holiday list.
- **NJ Transit rail:** priced per station pair. NJT publishes no complete table. Its four hub/ACRL fare
  PDFs and the line rider guides cover pairs to and from hubs. NJT's trip planner quotes prices, but
  for trips with a change it quotes each leg separately, e.g. New Brunswick → Newark Penn "$6.05"
  where the official fare is $11.80. The ticketing site, the only point-to-point source, returns 403
  to automated requests, and we do not try to get around that.
- Rule 4 (never fabricate times) extends to money: a wrong price looks as authoritative as a wrong
  time.

## Decision
1. **Basis:** adult one-way, bought before boarding. No onboard surcharge, passes, caps, reduced
   fares, CityTicket or transfers between agencies. The basis line is shown under every breakdown.
2. **Official sources only, each with an effective date** (`config/fares/*.json`): MTA (subway,
   LIRR chart, holidays), Port Authority (PATH), NJT PDFs and rider guides (eff. 2026-07-01).
3. **NJT trip-planner quotes count only for direct single-train trips**, and only because they
   passed a **source gate**: on pairs where an official price exists they must agree **≥ 99 %**
   (measured 343/343 unconditional, 369/371 including route-conditioned prices). Multi-leg planner
   totals and schedule-derived values are rejected. Where an official price exists it always wins.
4. **No inference:** no reverse-direction copying, zone or distance interpolation, or percentage
   scaling. A missing pair is **"Fare not listed"**. Today 3,557 of 26,732 ordered NJT station pairs
   are known. The 23,175 gaps are listed in `docs/reports/njt-fares-gaps-2026-10.md`.
5. **Route conditions fail closed:** a fare printed for a route ("via the Waterfront Connection",
   "change at Secaucus", "direct") applies only when the itinerary takes that route. Otherwise the
   ticket shows "Not listed". Unrecognised condition wording drops that fare with a build warning.
6. **Ticket model** (`packages/fares/src/estimate.ts`, pure): consecutive rides on one agency form
   one ticket. NJT and LIRR are priced from first boarding to last alighting. Subway costs $3.00
   per ticket, and a ride after a street walk between stations pays again. PATH costs $3.25 per
   ticket. A LIRR ticket is peak if any of its rides is a peak trip (weekday train arriving at a NYC
   terminal 06:00–10:00 or leaving one 16:00–20:00, scheduled time) on a day that isn't an MTA
   off-peak holiday.
7. **Hudson-Bergen Light Rail is not counted** (proof-of-payment, many ticket types). The basis line
   says so.
8. **Display only:** fares never affect routing, ranking or tags. The card shows the total (`$18.25`),
   a partial total (`$3.25 + NJT`) or "Fare not listed". The timeline lists one row per ticket.
9. **Data path:** `data:build` validates the configs, converts them to integer cents, computes LIRR
   peak trips and writes `<generation>/fares.json` (~13 KB gz, part of the generation hash). The
   worker loads it alongside the network as an optional file. Planning never waits on it (see F23),
   and the service worker saves it for offline use.

## Consequences
- Many NJT trips that need a change and don't start or end at a hub show "Fare not listed". This is
  an honest gap, not an error. A records (OPRA) request to NJT for the full table would close most
  of it. **Done:** a records request returned NJT's full tariff on 2026-12-02; since ADR-013, 20,888
  of 26,732 ordered pairs are priced.
- 278 NJT fares printed "via the Waterfront Connection" show "Not listed" when the planner routes via
  Secaucus. Whether to show them with a note is still open.
- Fares need refreshing by calendar: NJT +3 % every July 1 (next 2027-07-01); PATH $3.50 from
  2027-01-11 (see the 2026-12-29 amendment); LIRR/subway when the MTA changes fares. Procedure: `DATA_SOURCES.md`
  → Fares.

## Amendment (2026-12-29): announced fares switch over by date
- The Port Authority's [fare increase page](https://www.panynj.gov/path/en/fares/path-fare-increase.html)
  (updated 2026-12-15) says PATH's single ride becomes **$3.50 on January 11, 2027**, not the first
  Sunday of January as the approved fare plan said.
- A subway or PATH entry in `config/fares/flat.json` may carry `next: { single, effectiveFrom, source }`.
  The price is chosen per ticket by the New York calendar date of its first scheduled boarding, so the
  new fare applies by itself. This replaces the single $3.25 in rule 6.
- The approved plan has further $0.25 steps in 2028 and 2029. Check each date on the Port Authority's
  page before adding it.
