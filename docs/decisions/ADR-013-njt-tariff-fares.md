# ADR-013: NJ TRANSIT rail fares come from NJT's own tariff, zones included

**Status:** accepted (2026-12-03) · **Amends:** ADR-007 rule 4 (for NJ TRANSIT rail only)

## Context
ADR-007 left 23,175 of 26,732 ordered NJT station pairs as "Fare not listed". We had NJT's hub fare sheets, rider guides and direct-train quotes, but no full table. ADR-007 also banned pricing by zone, because the only zones we had (GTFS `zone_id`) are not fare zones.

On 2026-12-02 NJ TRANSIT answered a public-records (OPRA) request with its complete rail tariff, **"Rail Fares effective 7-1-2026"** (19 pages). It contains:
- the fares to and from New York Penn, Newark Penn and Hoboken;
- the zone of every station;
- **Table 4**, the zone-to-zone fares for all other station pairs;
- exception tables for the Main/Bergen and Pascack Valley lines;
- the Atlantic City line table;
- the NJT–MTA tables for the New York State stations.

The PDF is committed at `tools/njt-fares/sources/njt-rail-tariff-2026-07-01.pdf` (SHA-256 `3258faff…1dac`, with the PDF's author metadata blanked; the text is unchanged). The response letter is not committed.

## Decision (2026-12-03)
1. **Zones are allowed for NJT rail** because they are NJT's own: the tariff defines each fare by zone. A pair's fare is looked up in this order:
   1. the exception and inter-agency rows printed for that pair;
   2. the hub tables (NY Penn, Newark Penn, Hoboken, including the "continuing via Waterfront Connection" fares, which only apply on that route);
   3. Table 4, from both stations' zones;
   4. the collected fares from ADR-007, for pairs the tariff doesn't cover (e.g. Newark Airport).
2. **Trips that change between lines also use Table 4.** The tariff prints Table 4 with no line condition. One exception: a ticket whose rides **change at New York Penn** has no listed price, and one that **changes at Hoboken** only takes a price printed for that route (the Waterfront Connection). The zone fares cover travel within New Jersey's zone system, not a trip into New York and back out.
3. **The tariff PDF is committed** as the source record.
4. **Gate:** `data:build` fails if any collected fare (hub sheets, rider guides, direct-train quotes) differs from the tariff's price for the same pair and route. At adoption all 3,491 comparable pairs agree to the cent, 2,149 of them through Table 4 alone. The other 66 are pairs the tariff doesn't price.
5. Everything else in ADR-007 stands: adult one-way bought before boarding, display only, no reverse-direction or distance guessing, route conditions fail closed, and "Fare not listed" for anything the tariff and the collected fares don't give.

## How the tariff was read
- **Numbers** come from the PDF text (`pdftotext`; Table 4 by word position), via `tools/njt-fares/tariff/make-tariff.py`, which writes `config/fares/njt-tariff.json`.
- **Zones** were read by eye from pages 1 and 3. The hub tables, exception rows and all collected fares then check them: a wrong zone would break the gate.
- Readings the gate settled, each recorded in the config:
  - **Secaucus Junction is one station.** Rows printed for its lower level apply to the upper level too.
  - **From Newark Division stations (NEC, NJCL, Raritan Valley), Secaucus costs the New York Penn fare.** Page 1 draws Secaucus on that line's path into Penn Station, outside the zone rows. All 86 collected pairs (NJT's own planner quotes) agree.
  - **Wesmont** (zone 4, Bergen) shares the zone-4 "Passaic/Garfield" exception rows. NJT's planner quotes for Wesmont–Suffern and Wesmont–Mahwah agree.
  - **The Hoboken exception fares** (Main/Bergen, Pascack Valley) also apply to Newark Penn via the Waterfront Connection, as the page title says. All 38 collected pairs (NJT's Hoboken fare sheet) agree.

## Consequences
- **Coverage: 20,888 of 26,732 ordered pairs priced** (was 3,557). The remaining 5,844 are:
  - pairs between the Atlantic City line and the other lines (no through fares are printed);
  - New York State stations to stations the NJT–MTA tables don't name;
  - Newark Airport, which isn't in the tariff (its fares include the AirTrain fee);
  - Princeton, whose Table 4 row only lists Northeast Corridor zones;
  - Hoboken ↔ New York Penn.

  The full list is in `docs/reports/njt-fares-gaps-2026-12.md`.
- `fares.json` grows from about 13 KB to about 18 KB gzipped. The tariff is stored in zone form (zones + Table 4 + 947 printed pairs), not as all 26,732 pairs.
- **Refresh:** NJT raises fares 3 % every July 1. The 2027 tariff needs a new records request (file it in May 2027). Then re-run `make-tariff.py`, check the zones, run `data:build`, and the gate checks the result against the collected fares.
