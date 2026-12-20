# NJ TRANSIT rail fare database — October 2026

The final database accepts **3,557/26,732 ordered pairs** from official current PDFs/guides and direct single-train planner itineraries. **23,175 pairs remain unknown**. Direct planner quotes add **2,528 pairs**; multi-leg planner totals and schedule scalars remain rejected evidence only. The [gap report](njt-fares-gaps-2026-10.md) lists every missing destination by origin; its [JSON](njt-fares-gaps-2026-10.json) is the exact complement of the accepted map.

## Acceptance decision

| Source category | Agreeing / overlapping ordered official reference pairs | Exact agreement | Decision |
|---|---:|---:|---|
| July 2026 rider guides | 350/350 | 100.00% | Accepted |
| public schedule API | 4/6 | 66.67% | Evidence only |
| public rail-only trip planner | 511/768 | 66.54% | Evidence only |
| NJT trip planner — direct single-train itineraries | 343/343 | 100.00% | Accepted |

The direct source is defined by **exactly one route segment**, a positive literal price, and one shared price across every positive direct option in each response. It does not take options[0] and is never selected by matching an official price. All 2,769 responses with direct options are consistent; none were rejected for ambiguous prices or endpoint mapping. The existing station-code catalogue maps them to 2,899 ordered compiled-stop pairs. The independent gate finds **343/343 unconditional official PDF/guide overlaps (100.00%)**, above the required 99%.

The 28 overlaps with route/fee-conditioned official prices are compared separately: **26/28 agree**. Across all official overlaps, including those conditions, **369/371 (99.46%) agree**, also above 99%. Two disagreements remain: Secaucus Upper → Newark Airport is planner $17.25 versus guide $17.50; Secaucus Upper → Hoboken is direct planner $3.65 versus the printed $5.05 Waterfront route. Both official prices and conditions remain selected; the planner never overwrites them. Every disagreement and response reference is listed below and in [source-validation.json](../../tools/njt-fares/source-validation.json).

Other gate rows compare unique ordered pairs against the original four-PDF floor. The full-planner row is a diagnostic of all returned options, retaining its 511/768 rejection; direct options are accepted only through the separate structural source. Every different candidate value counts, and duplicate trips cannot inflate agreement. Multi-leg quotes and schedule scalars remain rejected. Guides have zero PDF disagreements.

The previous 2,603/3,777 disagreement count compared canonical selections to other sources/routes, including candidate-versus-candidate differences. It was not an acceptance test. The rebuilt evidence-only comparison audit now has 2607/6670 differences after correcting the guide transcription/platform mapping and retaining previously excluded cross-system scalars as evidence. [source-disagreements.json](../../tools/njt-fares/source-disagreements.json) explicitly labels these ungated comparisons; its selected values are **not** the final accepted database. The independent PDF gate above controls acceptance. No value was altered to force source agreement.

## What the cached APIs actually price

The cached schedule frontend `icDq1n9c.js` labels `fare.regularFare` **One Way / Regular**, alongside Reduced and weekly/monthly/pass products. Thus it is intended as the regular/adult one-way display value, not a reduced fare or monthly pass. The selected `getSchedule` response is a scalar `{regularFare,reducedFare,showMessage}` for the requested station titles and date; it contains no route, ticket SKU or ticket-count contract. `showMessage:false` is not evidence of a single ticket. The UI also warns about SEPTA fare exclusions for Philadelphia journeys.

The planner frontend `BPmRT0aT.js` displays overall `fare.regularFare` and route-component `fareDetails[].legregularfare`. The former is the itinerary-level displayed amount; the latter is per-route fare accounting. The returned itinerary specifies actual rail boarding/alighting points and hubs. A zero component does not prove a separately issued free ticket, and one positive component does not prove a through ticket. Among 58,281 rail-only returned itineraries, 51,038 have multiple rail legs: 51,029 have one positive component and 9 have several. Diagnostic component totals equal the displayed total in 57,513 cases and differ in 768; this arithmetic is **never used to generate a fare**.

For multi-leg journeys, the displayed total is **not a reliable station-to-station ticket price**: it may equal only one leg because another leg has $0.00. Those amounts remain rejected, with their raw fareDetails intact. Direct single-train itineraries avoid that connecting-leg accounting problem and pass the separate official-overlap gate. No peak/off-peak flag was requested or returned; October 12, 2026 at 10:00 AM is a trip-search input. No fare is calculated from component arithmetic.

### Schedule request shape

Anonymous POST `https://www.njtransit.com/api/graphql/graphql`, JSON `{"query":"..."}`:

```graphql
{ getSchedule(origin: "Red Bank Station", destination: "Newark Penn Station",
  date: "10/12/2026") { fare { regularFare reducedFare showMessage } } }
```

The cache returns `{"fare":{"regularFare":"$14.30","reducedFare":"$6.20","showMessage":false}}`. This documents the shape only, not acceptance. The planner uses `getTripPlannerSchedule`, `travelMode:"CTR"` (the published Rail Only option), `timeOption:"D"`, `time:"10:00 AM"`, `accessible:false`, `maxWalkingDistance:"0.25"`, `minimizeTime:"T"`; exact query functions and request-hash reconstruction are in collect-quotes.mjs and the README. No new query was made during this review.

## Four concrete raw planner examples

### three rail legs, one positive component

Aberdeen Matawan Station → Newark Broad Street Station; response `19de2e7f83187b7d9deccce8fd2923b4eca9b8aa6a13ee68b539c8fcb5a2be5f`, alias `p11`, itinerary 0, fetched 2026-10-12T06:17:16.000Z. Trimmed original fields (null trailing endpoint marker omitted):

```json
{
  "fare": {
    "regularFare": "$17.95",
    "fareDetails": [
      {
        "route": "NJCL",
        "routeType": "C",
        "sign": "NEW YORK PENN STATION",
        "legregularfare": "17.95"
      },
      {
        "route": "MNBN",
        "routeType": "C",
        "sign": "HOBOKEN",
        "legregularfare": "0.00"
      },
      {
        "route": "BNTNM",
        "routeType": "C",
        "sign": "MSU",
        "legregularfare": "0.00"
      }
    ]
  },
  "legs": [
    {
      "routeType": "C",
      "route": "NJCL",
      "onStopDescription": "ABERDEEN-MATAWAN",
      "offStopDescription": "SECAUCUS UPPER LEVEL",
      "sign": "NEW YORK PENN STATION"
    },
    {
      "routeType": "C",
      "route": "MNBN",
      "onStopDescription": "SECAUCUS LOWER LEVEL",
      "offStopDescription": "HOBOKEN",
      "sign": "HOBOKEN"
    },
    {
      "routeType": "C",
      "route": "BNTNM",
      "onStopDescription": "HOBOKEN",
      "offStopDescription": "NEWARK BROAD ST",
      "sign": "MSU"
    }
  ]
}
```

### New Brunswick to Newark Penn: missing first-leg fare

New Brunswick Station → Newark Penn Station; response `9616eef8bf7ed15bad09c9e352221c78a1187b110f3ab8fc7806cc37530044ab`, alias `p12`, itinerary 2, fetched 2026-10-12T06:22:02.021Z. Trimmed original fields (null trailing endpoint marker omitted):

```json
{
  "fare": {
    "regularFare": "$6.05",
    "fareDetails": [
      {
        "route": "NEC",
        "routeType": "C",
        "sign": "NEW YORK PENN STATION",
        "legregularfare": "0.00"
      },
      {
        "route": "NJCL",
        "routeType": "C",
        "sign": "NEW YORK PENN STATION",
        "legregularfare": "6.05"
      }
    ]
  },
  "legs": [
    {
      "routeType": "C",
      "route": "NEC",
      "onStopDescription": "NEW BRUNSWICK",
      "offStopDescription": "RAHWAY",
      "sign": "NEW YORK PENN STATION"
    },
    {
      "routeType": "C",
      "route": "NJCL",
      "onStopDescription": "RAHWAY",
      "offStopDescription": "NEWARK PENN STATION",
      "sign": "NEW YORK PENN STATION"
    }
  ]
}
```

### direct Secaucus quote

Newark Penn Station → Secaucus Junction Station; response `db9f3302bfa8ce3f405d159190e7d5a1b9e72cef48f659e93e8cb25559ff1061`, alias `p7`, itinerary 0, fetched 2026-10-12T06:24:58.830Z. Trimmed original fields (null trailing endpoint marker omitted):

```json
{
  "fare": {
    "regularFare": "$5.05",
    "fareDetails": [
      {
        "route": "NEC",
        "routeType": "C",
        "sign": "NEW YORK PENN STATION",
        "legregularfare": "5.05"
      }
    ]
  },
  "legs": [
    {
      "routeType": "C",
      "route": "NEC",
      "onStopDescription": "NEWARK PENN STATION",
      "offStopDescription": "SECAUCUS UPPER LEVEL",
      "sign": "NEW YORK PENN STATION"
    }
  ]
}
```

### two rail legs, two positive components

Princeton Junction Station → Jersey Avenue Station (Northeast Corridor); response `e7b7efa64bfe1fbfdd662db3f88f70445f011d8dc29de2b4903327ed904cfd28`, alias `p1`, itinerary 0, fetched 2026-10-12T06:35:34.551Z. Trimmed original fields (null trailing endpoint marker omitted):

```json
{
  "fare": {
    "regularFare": "$9.25",
    "fareDetails": [
      {
        "route": "NEC",
        "routeType": "C",
        "sign": "NEW YORK PENN STATION",
        "legregularfare": "6.60"
      },
      {
        "route": "NEC",
        "routeType": "C",
        "sign": "TRENTON TRANSIT CENTER",
        "legregularfare": "2.65"
      }
    ]
  },
  "legs": [
    {
      "routeType": "C",
      "route": "NEC",
      "onStopDescription": "PRINCETON JCT.",
      "offStopDescription": "NEW BRUNSWICK",
      "sign": "NEW YORK PENN STATION"
    },
    {
      "routeType": "C",
      "route": "NEC",
      "onStopDescription": "NEW BRUNSWICK",
      "offStopDescription": "JERSEY AVE.",
      "sign": "TRENTON TRANSIT CENTER"
    }
  ]
}
```

**New Brunswick → Newark Penn:** the raw fareDetails above gives an NEC legregularfare of **"0.00"** and NJCL legregularfare of **"6.05"**; regularFare is **"$6.05"**, versus the accepted official **$11.80** station-to-station ticket. This multi-leg quote stays rejected. Direct options for that pair quote $11.80 and do not overwrite the official fare.

The direct Secaucus response is $5.05 to Upper Level and is eligible for the separate direct source; the existing official price wins. Aberdeen–Secaucus–Hoboken–Newark Broad puts $17.95 on one component and zero on the others; Princeton Junction–New Brunswick–Jersey Avenue has two positive components ($6.60/$2.65). Both multi-leg examples stay rejected. Exact URL, requestedAt, SHA-256, alias and original fields are in [cache-audit.json](../../tools/njt-fares/cache-audit.json); body files stay ignored.

## Accepted printed fares and route conditions

The four original PDFs linked from [Adjusted Fares](https://www.njtransit.com/adjustedfares), effective July 1, 2026, contribute 916 pairs (844 hub + 72 ACRL). The existing 638 named-table/ACRL checks have zero mismatches. Printed exception rows supersede the main grid within their own source; both originals remain in result-summary.json. The baseline trend audit checks 344 GTFS patterns and changes no prices. Airport prices are absent from those four PDFs; dated guides and direct planner quotes supply them.

Eight rider guides have page-2 **Fares Effective July 1, 2026** adult one-way tables. All eight cached panels were visually rechecked. The previous NEC transcription used $7.85 for Elizabeth/North Elizabeth to New York; the actual printed cell is **$8.75**, also matching the hub PDF. It was corrected from the image, not scaled or forced. Secaucus in the NEC guide means **Upper Level**; the Main/Bergen guide means **Lower Level**, not both compiled platforms. Corrected guide total: 484 directed quotes, 350 unique overlapping floor pairs, 113 new pairs. The Montclair/Morris “Newark” column is Newark Broad Street, not Newark Penn. Merged chart cells are read directly; no zone arithmetic or reverse inference.

Waterfront fares in `fareConditions` explicitly require travel between Newark Penn and Hoboken on the Waterfront Connection rather than a Secaucus transfer. Hoboken-bound guide permission to use Secaucus at the same Hoboken fare is retained only in its printed direction, with the faregate-attendant requirement. Newark Penn ↔ Secaucus Lower has primary **$5.05 via Upper Level** and separate **$3.65 via Hoboken/Waterfront**. Hoboken ↔ Secaucus Lower has primary **$3.65 direct** and separate **$5.05 via Newark Penn/Waterfront using Upper Level**. Both directions retain their respective alternatives in `conditionalFareAlternatives`, with explicit route descriptions in `fareConditions`. Never choose a cheaper alternative without matching that route. Airport guide amounts include the printed $8.50 access fee; do not add it twice. Undated conflicting airport webpage prices ($17.25/$12.30) remain excluded.

There are 2860 primary pairs with plain conditions, including the direct quote's boarding/alighting stations and line. Secaucus code 10 maps to both compiled levels; each direct condition preserves the actual quoted level. C18 must preserve/apply these conditions; this task does not edit consumers or routing. `symmetric:false`: the four PDFs explicitly say to/from; guides and planner quotes are stored only in their quoted direction, never mirrored. Self-fares are absent.

| Accepted source (disjoint) | Ordered pairs |
|---|---:|
| NJT trip planner — direct single-train itineraries | 2,528 |
| hub/ACRL PDFs | 916 |
| July 2026 rider guides | 113 |

## Collection, hosts and pacing

The earlier run was interrupted once and resumed from cache. This review made **zero new requests**. The cache contains 1,416 HTTP response records overall, including the original four PDFs, initial discovery and the historical webtickets 403. Amendment 2 contains **1,410** response records (www.njtransit.com: 1,318; content.njtransit.com: 89; data.nj.gov: 3), from 2026-10-12T06:03:01.553Z to 2026-10-12T07:40:22.662Z: 5841.109 seconds (97.35 minutes). The planner completed **26,406/26,406** distinct ordered station-code lookups in 1,045 cached requests. The schedule source has **6,094/26,406** lookups in 203 requests; it was not exhaustively completed after failing validation. Alias lookups are not HTTP requests. Counts are cached response identities; failures with no response cannot be counted from this ledger.

Sequential Node fetch used the honest User-Agent `RailRouter fare survey (personal, non-commercial)`, credentials omitted and manual redirects. Bulk requests held 16, later 32, supported GraphQL aliases. Median Amendment 2 request-start spacing: **3.359 s**; p90 **5.427 s**. Two early separate probe processes started **0.726 s** apart, violating the 1-second limit; the earlier run added a shared persistent post-response pace guard before bulk collection. Start timestamps alone do not prove finish-time pacing. Run one network collector at a time; the retained client waits at least one second after each response. All collection now defaults to cache-only. Never request webtickets, log in, purchase, enter payment flows, solve challenges, spoof credentials or rotate identities. Historical STOP.json and actual block guards remain. Amendment 2 HTTP statuses: 200: 1408, 400: 1, 404: 1; no actual access blocks in that pass. Schema introspection returned 400 and was not retried/bypassed. A Socrata HTTP 200 catalogue script label caused a documented false challenge detection; its original detector evidence remains cached.

All 59 printable-page PDF links, current combined/weekend timetable documents, dated guides, board/hearing/fare-change materials, tickets/legal/OPRA pages and NJ open-data searches were inventoried in the earlier survey. [source-survey.json](../../tools/njt-fares/source-survey.json) and the gap report preserve every exact URL, retrieval/link-inspection date and outcome. No current full station-pair tariff was found there; old fare-change documents were not scaled. The review used cached bytes exclusively.

## Provenance, reproduction and mapping

`pairSources[from][to]` indexes quote-evidence.json (committed gzipped as [evidence/quote-evidence.json.gz](../../tools/njt-fares/evidence/quote-evidence.json.gz)). Selected direct records contain sourceId `njt-planner-direct`, response source key, sha256, requestedAt, alias, itinerary index(es), quoted station codes, route and raw fareDetails. `sourceDocuments` also stores exact URL, request timestamp and body hash. All selected prices have accepted evidence with identical cents. Full-planner diagnostic and schedule records have `accepted:false`; multi-leg totals never enter `fares` or alternatives. `fareAlternatives` still references printed route permissions only. The accepted retrieval date is 2026-10-12T07:32:12.081Z; survey completion is recorded separately in cache-audit.json.

The committed request manifest allows both ignored collected indexes to be reconstructed from raw cached responses with no network. Every query identity, response hash, alias and candidate amount is verified by the offline builder. Missing cache bytes fail rather than refetch. See the [README pipeline](../../tools/njt-fares/README.md). Probe/inspection/fallback scratch scripts were removed; reusable fetch/cache, extraction, parsers, mapping, source gate, audit and reporting remain. No new dependencies, package/core/web/pipeline changes or commit.

All **164/164 compiled stops** map to 163 public station codes. NY Penn remains njt-rail:109, Newark Penn njt-rail:112 and Hoboken njt-rail:63. The two Secaucus levels share code 10, but printed platform-specific fares remain separate. Public-only Kingsland/Monmouth Park/Meadowlands and aliases/null codes are disclosed in station-mapping/catalog-mapping/guide-fares rather than invented IDs. Original station matching uses documented name aliases and coordinates; original public-ZIP IDs are not substituted for the compiled API IDs. Table distances below are the recorded mapping coordinate checks, not fare inputs.

| Compiled ID | Station | Public code | Public title | ZIP stop ID | Coordinate difference (m) | Mapping |
|---|---|---|---|---|---:|---|
| njt-rail:1 | Aberdeen-Matawan | 250 | Aberdeen Matawan Station | 37169 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:10 | Avenel | 220 | Avenel Station | 11 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:100 | Mountain View | 842 | Mountain View Station | 98 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:101 | Murray Hill | 948 | Murray Hill Station | 99 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:102 | Nanuet | 457 | Nanuet Station | 100 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:103 | Netcong | 878 | Netcong Station | 101 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:104 | Netherwood | 326 | Netherwood Station | 102 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:105 | New Bridge Landing | 430 | New Bridge Landing Station | 110 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:106 | New Brunswick | 144 | New Brunswick Station | 103 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:108 | New Providence | 942 | New Providence Station | 104 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:109 | New York Penn Station | 0 | New York Penn Station | 105 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:110 | Newark Int'l Airport | 101 | EWR Newark Airport Station | 37953 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:111 | Newark Broad St | 508 | Newark Broad Street Station | 106 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:112 | Newark Penn Station | 100 | Newark Penn Station | 107 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:113 | North Branch | 360 | North Branch Station | 108 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:114 | North Elizabeth | 102 | North Elizabeth Station | 109 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:116 | Oradell | 436 | Oradell Station | 111 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:117 | Orange | 518 | Orange Station | 112 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:118 | Otisville | 796 | Otisville Station | 113 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:119 | Park Ridge | 446 | Park Ridge Station | 114 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:120 | Passaic | 716 | Passaic Station | 115 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:121 | Paterson | 728 | Paterson Station | 116 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:122 | Peapack | 968 | Peapack Station | 117 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:123 | Pearl River | 455 | Pearl River Station | 118 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:124 | Pennsauken | 183 | Pennsauken Transit Center Station | 43298 | 1 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:125 | Perth Amboy | 238 | Perth Amboy Station | 119 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:126 | Philadelphia 30th St | 182 | 30th Street Station Philadelphia | 1 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:127 | Plainfield | 334 | Plainfield Station | 120 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:128 | Plauderville | 724 | Plauderville Station | 121 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:129 | Point Pleasant | 286 | Point Pleasant Beach Station | 122 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:13 | Basking Ridge | 960 | Basking Ridge Station | 12 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:130 | Port Jervis | 797 | Port Jervis Station | 123 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:131 | Princeton Station | 172 | Princeton Station | 124 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:132 | Princeton Junction | 164 | Princeton Junction Station | 125 | 0 | exact normalized official name; unique-coordinates-within-25m |
| njt-rail:133 | Radburn | 732 | Radburn Station | 126 | 118 | exact normalized official name; name-and-coordinates |
| njt-rail:134 | Rahway | 116 | Rahway Station | 127 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:135 | Ramsey | 752 | Ramsey Main Street Station | 128 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:136 | Route 17 Station | 754 | Ramsey Route 17 Station | 38417 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:137 | Raritan | 356 | Raritan Station | 129 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:138 | Red Bank | 260 | Red Bank Station | 130 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:139 | Ridgewood | 742 | Ridgewood Station | 131 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:14 | Bay Head | 288 | Bay Head Station | 13 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:140 | River Edge | 432 | River Edge Station | 132 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:141 | Roselle Park | 306 | Roselle Park Station | 31 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:142 | Rutherford | 712 | Rutherford Station | 134 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:143 | Salisbury Mills | 793 | Salisbury Mills Cornwall Station | 135 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:144 | Secaucus Lower Level | 10 | Secaucus Junction Station | 38174 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:145 | Secaucus Upper Level | 10 | Secaucus Junction Station | 38187 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:146 | Short Hills | 536 | Short Hills Station | 136 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:147 | Sloatsburg | 790 | Sloatsburg Station | 137 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:148 | Somerville | 354 | Somerville Station | 138 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:149 | South Amboy | 240 | South Amboy Station | 139 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:15 | Bay Street (Montclair) | 624 | Bay Street Station | 14 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:150 | South Orange | 524 | South Orange Station | 140 | 179 | exact normalized official name; name-and-coordinates |
| njt-rail:151 | Spring Lake | 282 | Spring Lake Station | 141 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:152 | Spring Valley | 459 | Spring Valley Station | 142 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:153 | Stirling | 954 | Stirling Station | 143 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:154 | Suffern | 758 | Suffern Station | 144 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:155 | Summit | 542 | Summit Station | 145 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:156 | Teterboro | 418 | Teterboro Station | 146 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:157 | Towaco | 850 | Towaco Station | 147 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:158 | Trenton Station | 180 | Trenton Transit Center | 148 | 0 | exact normalized official name; unique-coordinates-within-25m |
| njt-rail:159 | Tuxedo | 791 | Tuxedo Station | 149 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:16 | Belmar | 280 | Belmar Station | 15 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:160 | Union Station | 304 | Union Station | 38105 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:161 | Upper Montclair | 824 | Upper Montclair Station | 150 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:162 | Waldwick | 748 | Waldwick Station | 151 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:163 | Walnut Street (Montclair) | 820 | Walnut Street Station | 152 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:165 | Watchung Avenue | 822 | Watchung Avenue Station | 153 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:166 | Watsessing Avenue (Bloomfield) | 614 | Watsessing Avenue Station | 154 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:167 | Route 23 | 840 | Wayne-Route 23 Transit Center Rail Station | 39635 | 68 | explicit official-name alias; name-and-coordinates |
| njt-rail:168 | Wesmont | 714 | Wesmont Station | 43599 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:169 | Westfield | 316 | Westfield Station | 155 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:17 | Berkeley Heights | 950 | Berkeley Heights Station | 17 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:170 | Westwood | 440 | Westwood Station | 156 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:171 | White House | 364 | White House Station | 157 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:174 | Woodbridge | 226 | Woodbridge Station | 158 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:175 | Woodcliff Lake | 444 | Woodcliff Lake Station | 159 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:176 | Wood-Ridge | 412 | Wood Ridge Station | 160 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:18 | Bernardsville | 962 | Bernardsville Station | 18 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:19 | Bloomfield | 616 | Bloomfield Rail Station | 19 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:2 | Absecon | 196 | Absecon Station | 2 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:20 | Boonton | 856 | Boonton Station | 20 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:21 | Bound Brook | 344 | Bound Brook Station | 21 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:22 | Bradley Beach | 278 | Bradley Beach Station | 22 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:23 | Brick Church | 516 | Brick Church Station | 23 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:24 | Bridgewater | 350 | Bridgewater Station | 24 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:25 | Broadway | 730 | Broadway Station Fair Lawn | 25 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:26 | Campbell Hall | 794 | Campbell Hall Station | 26 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:27 | Chatham | 548 | Chatham Station | 27 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:28 | Cherry Hill | 184 | Cherry Hill Station | 28 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:29 | Clifton | 722 | Clifton Station | 29 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:3 | Allendale | 750 | Allendale Station | 3 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:30 | Convent | 552 | Convent Station | 30 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:31 | Cranford | 310 | Cranford Station | 32 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:32 | Delawanna | 710 | Delawanna Station | 33 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:33 | Denville | 563 | Denville Station | 34 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:34 | Dover | 566 | Dover Station | 35 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:35 | Dunellen | 338 | Dunellen Station | 36 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:36 | East Orange | 514 | East Orange Station | 37 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:37 | Edison | 140 | Edison Station | 38 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:38 | Egg Harbor City | 194 | Egg Harbor City Station | 39 | 0 | exact normalized official name; unique-coordinates-within-25m |
| njt-rail:39 | Elberon | 270 | Elberon Station | 40 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:4 | Allenhurst | 274 | Allenhurst Station | 4 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:40 | Elizabeth | 104 | Elizabeth Station | 41 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:41 | Emerson | 438 | Emerson Station | 42 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:42 | Essex Street | 422 | Essex Street Station (PVL) | 43 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:43 | Fanwood | 320 | Fanwood Station | 44 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:44 | Far Hills | 966 | Far Hills Station | 45 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:46 | Garfield | 718 | Garfield Station | 46 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:47 | Garwood | 314 | Garwood Station | 47 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:48 | Gillette | 952 | Gillette Station | 48 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:49 | Gladstone | 970 | Gladstone Station | 49 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:5 | Anderson Street | 424 | Anderson Street Station | 5 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:50 | Glen Ridge | 618 | Glen Ridge Station | 50 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:51 | Glen Rock (Boro Hall) | 739 | Glen Rock Boro Hall Station | 51 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:52 | Glen Rock (Main Line) | 738 | Glen Rock Main Line Station | 52 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:54 | Hackettstown | 882 | Hackettstown Station | 54 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:55 | Hamilton | 176 | Hamilton Station | 32905 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:56 | Hammonton | 192 | Hammonton Station | 55 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:57 | Harriman Station | 792 | Harriman Station | 57 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:58 | Hawthorne | 736 | Hawthorne Station | 58 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:59 | Hazlet | 252 | Hazlet Station | 59 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:6 | Annandale | 370 | Annandale Station | 6 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:60 | High Bridge | 374 | High Bridge Station | 60 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:61 | Highland Ave | 520 | Highland Avenue Station | 61 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:62 | Hillsdale | 442 | Hillsdale Station | 62 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:63 | Hoboken | 999 | Hoboken Terminal | 63 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:64 | Ho-Ho-Kus | 746 | Ho-Ho-Kus Station | 64 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:65 | Jersey Avenue | 146 | Jersey Avenue Station (Northeast Corridor) | 32906 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:67 | Lake Hopatcong | 876 | Lake Hopatcong Station | 67 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:68 | Lebanon | 368 | Lebanon Station | 68 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:69 | Lincoln Park | 848 | Lincoln Park Station | 69 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:7 | Asbury Park | 276 | Asbury Park Station | 8 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:70 | Linden | 110 | Linden Station | 70 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:71 | Lindenwold | 188 | Lindenwold Station | 71 | 33 | exact normalized official name; name-and-coordinates |
| njt-rail:72 | Little Falls | 838 | Little Falls Station | 72 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:73 | Little Silver | 264 | Little Silver Station | 73 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:74 | Long Branch | 268 | Long Branch Station | 74 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:75 | Lyndhurst | 708 | Lyndhurst Station | 75 | 285 | exact normalized official name; name-and-coordinates |
| njt-rail:76 | Lyons | 958 | Lyons Station | 76 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:77 | Madison | 550 | Madison Station | 77 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:78 | Mahwah | 756 | Mahwah Station | 78 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:79 | Manasquan | 284 | Manasquan Station | 79 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:8 | Atco | 190 | Atco Station | 9 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:80 | Maplewood | 532 | Maplewood Station | 81 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:82 | Metropark | 126 | Metropark Station | 83 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:83 | Metuchen | 134 | Metuchen Station | 84 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:84 | Middletown | 254 | Middletown New Jersey Station | 85 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:85 | Middletown, NY | 795 | Middletown New York Station | 86 | 0 | explicit official-name alias; name-and-coordinates |
| njt-rail:86 | Millburn | 534 | Millburn Station | 87 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:87 | Millington | 956 | Millington Station | 88 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:89 | Montclair Heights | 832 | Montclair Heights Station | 89 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:9 | Atlantic City Terminal | 198 | Atlantic City Rail Terminal | 10 | 0 | exact normalized official name; unique-coordinates-within-25m |
| njt-rail:90 | Montclair State University | 834 | Montclair State University Station | 38081 | 0 | exact normalized official name; unique-coordinates-within-25m |
| njt-rail:91 | Montvale | 448 | Montvale Station | 90 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:92 | Morris Plains | 560 | Morris Plains Station | 91 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:93 | Morristown | 558 | Morristown Station | 92 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:94 | Mount Arlington | 874 | Mount Arlington Station | 39472 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:95 | Mount Olive | 880 | Mount Olive Station | 93 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:96 | Mount Tabor | 562 | Mount Tabor Station | 94 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:97 | Mountain Ave | 830 | Mountain Avenue Station | 95 | 0 | explicit official-name alias; unique-coordinates-within-25m |
| njt-rail:98 | Mountain Lakes | 858 | Mountain Lakes Station | 96 | 0 | exact normalized official name; name-and-coordinates |
| njt-rail:99 | Mountain Sta | 522 | Mountain Station | 97 | 0 | explicit official-name alias; unique-coordinates-within-25m |

### Every unmapped printed PDF row

These four priced hub-chart rows are absent from the supplied compiled station set. Their printed values remain evidence only; no station ID is invented. The guide omissions are Kingsland (Main/Bergen) and Monmouth Park (NJ Coast Line), listed separately in guide-fares.json. No compiled NJT stop is unmatched.

| PDF | Printed label | Adult one-way | Reason |
|---|---|---:|---|
| Hoboken Station | KINGSLAND | $4.20 | No matching compiled station |
| Newark Penn Station | MONMOUTH PARK | $14.30 | No matching compiled station |
| New York Penn Station | MONMOUTH PARK | $19.50 | No matching compiled station |
| New York Penn Station | KINGSLAND | $6.30 | No matching compiled station |

## Every remaining API-versus-PDF disagreement

The accepted guides and unconditional direct-source gate have none. Below are all 261 failing comparisons: 259 full-planner/schedule diagnostic records plus the two conditioned direct overlaps. The official value is retained, never used to repair the quote. Routes and evidence IDs make differences inspectable; complete originals are in source-validation.json and quote-evidence.json. Printed Secaucus route alternatives remain separate.

| Source | Ordered pair | PDF | API | Returned route | Evidence index / response key / alias / itinerary |
|---|---|---:|---:|---|---|
| Schedule | Aberdeen-Matawan (njt-rail:1) → Hoboken (njt-rail:63) | $12.75 | $17.95 | No route fields in cached scalar | 1488: 970776031a63e0ce03f061b68b97398f71b8b9628f9164ae4d25f68c265f229a / p13 / - |
| Schedule | Avenel (njt-rail:10) → Hoboken (njt-rail:63) | $6.60 | $11.80 | No route fields in cached scalar | 1588: e8d89bc82efd943281c9d8de03a55f998ac8ba7f63578b0eab76e12b9a830c33 / p15 / - |
| Full planner diagnostic | Aberdeen-Matawan (njt-rail:1) → Hoboken (njt-rail:63) | $12.75 | $17.95 | ABERDEEN-MATAWAN → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 3567: 1b7d4d290f98fcecb433d36ed75000b82a21589f0e102e9d4b487ec22a0c60d0 / p13 / 0 |
| Full planner diagnostic | Avenel (njt-rail:10) → Hoboken (njt-rail:63) | $6.60 | $11.80 | AVENEL → NEWARK PENN STATION (NJCL); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 3735: a5247289241c6ea1a09d2846dd002872580ad15c96f7eb4650439e8cb09ab5d7 / p15 / 0 |
| Full planner diagnostic | Mountain View (njt-rail:100) → New York Penn Station (njt-rail:109) | $11.80 | $14.30 | MOUNTAIN VIEW → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 3785: dfb9e82a8f1c61608f1a2d5ec88639f0c53747e4856df411f7fb24b513080936 / p13 / 2 |
| Full planner diagnostic | Mountain View (njt-rail:100) → Newark Penn Station (njt-rail:112) | $10.95 | $14.30 | MOUNTAIN VIEW → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 3788: ada691ffba7e8ba78d97a428c7529f15f8fc1387c3934890551c199edfc17365 / p0 / 2 |
| Full planner diagnostic | Mountain View (njt-rail:100) → Hoboken (njt-rail:63) | $10.95 | $14.30 | MOUNTAIN VIEW → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 3897: 00ba101c32834b7a72c7e6428c13a131318bd6499860c9facb48633374faa25a / p1 / 0 |
| Full planner diagnostic | Murray Hill (njt-rail:101) → New York Penn Station (njt-rail:109) | $13.05 | $11.80 | MURRAY HILL → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 3947: 705e095bc96fa09c897f52c46d68589361400a2760661cdb81b860c4c0f7d56a / p15 / 1 |
| Full planner diagnostic | Netcong (njt-rail:103) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | NETCONG → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 4286: 36df6ef9e852b5eb161c5e900f4ea37140ba611aef260b952ed8570c12d30ac0 / p3 / 1 |
| Full planner diagnostic | Netherwood (njt-rail:104) → Hoboken (njt-rail:63) | $7.85 | $13.05 | NETHERWOOD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 4552: cbea0428078104ade74e963998af3c2e5ccd4a1de17de2dac45cfcfdcd9d65b8 / p9 / 0 |
| Full planner diagnostic | New Bridge Landing (njt-rail:105) → Newark Penn Station (njt-rail:112) | $7.85 | $9.40 | NEW BRIDGE LANDING → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 4598: 54b8e9beda58a260631863e09dd320e42e30221bb93d2e36dc5a1d868489b145 / p10 / 0 |
| Full planner diagnostic | New Brunswick (njt-rail:106) → Newark Penn Station (njt-rail:112) | $11.80 | $6.05 | NEW BRUNSWICK → RAHWAY (NEC); RAHWAY → NEWARK PENN STATION (NJCL) | 4761: 9616eef8bf7ed15bad09c9e352221c78a1187b110f3ab8fc7806cc37530044ab / p12 / 2 |
| Full planner diagnostic | New Brunswick (njt-rail:106) → Hoboken (njt-rail:63) | $11.80 | $17.00 | NEW BRUNSWICK → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 4881: ed9a54864c715ba1105ffe8bab45b905302683b7d68a61aa7baf79ca5cf2195b / p13 / 0 |
| Full planner diagnostic | New Providence (njt-rail:108) → New York Penn Station (njt-rail:109) | $11.80 | $10.95 | NEW PROVIDENCE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 4934: 7053a05dd6a3abb4d0bae6b0103999b792c8d50c561815259891e0202f2696db / p11 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mountain View (njt-rail:100) | $11.80 | $10.95 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → MOUNTAIN VIEW (BNTN) | 5117: 8ef16412c22e06e38fc214d49ff6b30bc46087be8a8ac61f7260364bf346cd36 / p6 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Murray Hill (njt-rail:101) | $13.05 | $11.80 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MURRAY HILL (MNEG) | 5118: 8ef16412c22e06e38fc214d49ff6b30bc46087be8a8ac61f7260364bf346cd36 / p7 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Netcong (njt-rail:103) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → NETCONG (MNE) | 5120: 8ef16412c22e06e38fc214d49ff6b30bc46087be8a8ac61f7260364bf346cd36 / p9 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → New Providence (njt-rail:108) | $11.80 | $10.95 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → NEW PROVIDENCE (MNEG) | 5124: 8ef16412c22e06e38fc214d49ff6b30bc46087be8a8ac61f7260364bf346cd36 / p13 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Newark Broad St (njt-rail:111) | $6.30 | $5.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → NEWARK BROAD ST (BNTNM) | 5126: 8ef16412c22e06e38fc214d49ff6b30bc46087be8a8ac61f7260364bf346cd36 / p15 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Orange (njt-rail:117) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → ORANGE (MNEG) | 5131: d96ab38dd5419c6291df7e2c8e211143c463d0fe135c2ec730308a9838a2bc39 / p4 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Peapack (njt-rail:122) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → PEAPACK (MNEG) | 5136: d96ab38dd5419c6291df7e2c8e211143c463d0fe135c2ec730308a9838a2bc39 / p9 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Basking Ridge (njt-rail:13) | $18.25 | $14.30 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BASKING RIDGE (MNEG) | 5141: a60a009a00752d357f6c6b6b346524da6321879ad0e2a219ddf39338d72841e3 / p1 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Short Hills (njt-rail:146) | $10.30 | $9.10 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → SHORT HILLS (MNEG) | 5158: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p2 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Bay Street (Montclair) (njt-rail:15) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BAY STREET (BNTNM) | 5162: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p6 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → South Orange (njt-rail:150) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → SOUTH ORANGE (MNEG) | 5163: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p7 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Stirling (njt-rail:153) | $17.00 | $13.35 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → STIRLING (MNEG) | 5166: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p10 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Summit (njt-rail:155) | $11.80 | $10.95 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → SUMMIT (MNEG) | 5168: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p12 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Towaco (njt-rail:157) | $14.30 | $12.75 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → TOWACO (BNTN) | 5170: 4d58b9c116f6389e03e842b43c5f9e22ee4d4c92cc87199272ae97d4bc12b230 / p14 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Upper Montclair (njt-rail:161) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → UPPER MONTCLAIR (BNTNM) | 5175: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p3 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Walnut Street (Montclair) (njt-rail:163) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → WALNUT STREET (BNTNM) | 5177: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p5 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Watchung Avenue (njt-rail:165) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → WATCHUNG AVENUE (BNTNM) | 5178: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p6 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Watsessing Avenue (Bloomfield) (njt-rail:166) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → WATSESSING AVENUE (BNTNM) | 5179: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p7 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Route 23 (njt-rail:167) | $11.80 | $10.95 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → WAYNE/ROUTE 23 TRANSIT CENTER [RR] (BNTN) | 5180: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p8 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Berkeley Heights (njt-rail:17) | $14.30 | $12.75 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BERKELEY HEIGHTS (MNEG) | 5183: 1ff492596e6f71ba4214aaaf1fcfa010054df0433e168a6b2cfbaad5626267e7 / p11 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Bernardsville (njt-rail:18) | $18.25 | $14.30 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BERNARDSVILLE (MNEG) | 5189: 91716a5ac07f79c00a1e88cf01789d29099f3f90b217a170f69df33cc73b567b / p1 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Bloomfield (njt-rail:19) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BLOOMFIELD (BNTNM) | 5190: 91716a5ac07f79c00a1e88cf01789d29099f3f90b217a170f69df33cc73b567b / p2 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Boonton (njt-rail:20) | $17.00 | $13.35 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → BOONTON (BNTN) | 5191: 91716a5ac07f79c00a1e88cf01789d29099f3f90b217a170f69df33cc73b567b / p4 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Brick Church (njt-rail:23) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → BRICK CHURCH (MNEG) | 5194: 91716a5ac07f79c00a1e88cf01789d29099f3f90b217a170f69df33cc73b567b / p7 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → East Orange (njt-rail:36) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → EAST ORANGE (MNEG) | 5203: 3eba2df00f39f2522c98c8ad4c476476b44d0cd73d44c1d90612ea4caf9d9d53 / p5 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Far Hills (njt-rail:44) | $18.50 | $14.30 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → FAR HILLS (MNEG) | 5210: 3eba2df00f39f2522c98c8ad4c476476b44d0cd73d44c1d90612ea4caf9d9d53 / p14 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Gillette (njt-rail:48) | $14.85 | $13.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → GILLETTE (MNEG) | 5212: 99ff4f37c777840ec58931fefd5a9ecf4f8ac01af7129b3dd0c6b079b70253df / p1 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Gladstone (njt-rail:49) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → GLADSTONE (MNEG) | 5213: 99ff4f37c777840ec58931fefd5a9ecf4f8ac01af7129b3dd0c6b079b70253df / p2 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Glen Ridge (njt-rail:50) | $8.15 | $6.05 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → GLEN RIDGE (BNTNM) | 5215: 99ff4f37c777840ec58931fefd5a9ecf4f8ac01af7129b3dd0c6b079b70253df / p4 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Hackettstown (njt-rail:54) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → HACKETTSTOWN (MNE) | 5218: 99ff4f37c777840ec58931fefd5a9ecf4f8ac01af7129b3dd0c6b079b70253df / p7 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Highland Ave (njt-rail:61) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → HIGHLAND AVENUE (MNEG) | 5225: 99ff4f37c777840ec58931fefd5a9ecf4f8ac01af7129b3dd0c6b079b70253df / p15 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Lake Hopatcong (njt-rail:67) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → LAKE HOPATCONG (MNE) | 5229: 913ba0a077ceb2e26744fdd16ae3936ffec6aa5b0f419f6930a543039e6e0db7 / p4 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Lincoln Park (njt-rail:69) | $13.05 | $11.80 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → LINCOLN PARK (BNTN) | 5231: 913ba0a077ceb2e26744fdd16ae3936ffec6aa5b0f419f6930a543039e6e0db7 / p6 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Little Falls (njt-rail:72) | $11.20 | $9.70 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → LITTLE FALLS (BNTN) | 5234: 913ba0a077ceb2e26744fdd16ae3936ffec6aa5b0f419f6930a543039e6e0db7 / p10 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Lyons (njt-rail:76) | $17.00 | $13.35 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → LYONS (MNEG) | 5238: 913ba0a077ceb2e26744fdd16ae3936ffec6aa5b0f419f6930a543039e6e0db7 / p14 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Maplewood (njt-rail:80) | $9.40 | $7.85 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MAPLEWOOD (MNEG) | 5241: 914718c64c5496ccbe37843726dc724766ee5bfe671154ff44a330d77679aa5f / p3 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Millburn (njt-rail:86) | $10.30 | $9.10 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MILLBURN (MNEG) | 5246: 914718c64c5496ccbe37843726dc724766ee5bfe671154ff44a330d77679aa5f / p8 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Millington (njt-rail:87) | $17.00 | $13.35 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MILLINGTON (MNEG) | 5247: 914718c64c5496ccbe37843726dc724766ee5bfe671154ff44a330d77679aa5f / p9 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Montclair Heights (njt-rail:89) | $9.40 | $7.85 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MONTCLAIR HEIGHTS (BNTNM) | 5248: 914718c64c5496ccbe37843726dc724766ee5bfe671154ff44a330d77679aa5f / p10 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Montclair State University (njt-rail:90) | $9.40 | $7.85 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MSU (BNTNM) | 5249: 914718c64c5496ccbe37843726dc724766ee5bfe671154ff44a330d77679aa5f / p12 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mount Arlington (njt-rail:94) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MOUNT ARLINGTON (MNE) | 5251: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p0 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mount Olive (njt-rail:95) | $19.50 | $14.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MOUNT OLIVE (MNE) | 5252: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p1 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mount Tabor (njt-rail:96) | $18.25 | $14.30 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → MOUNT TABOR (MNE) | 5253: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p2 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mountain Ave (njt-rail:97) | $9.40 | $7.85 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MOUNTAIN AVENUE (BNTNM) | 5254: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p3 / 1 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mountain Lakes (njt-rail:98) | $17.00 | $13.35 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → MOUNTAIN LAKES (BNTN) | 5255: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p4 / 2 |
| Full planner diagnostic | New York Penn Station (njt-rail:109) → Mountain Sta (njt-rail:99) | $8.75 | $6.60 | NEW YORK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN); HOBOKEN → MOUNTAIN STATION (MNEG) | 5256: ba9d935b25630677259d77c9d401196bcb9e5a10f82e66370de3b585f53d194a / p5 / 1 |
| Full planner diagnostic | Newark Broad St (njt-rail:111) → New York Penn Station (njt-rail:109) | $6.30 | $5.05 | NEWARK BROAD ST → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 5420: 0a0ecf9fcd1a8d1e3bf04a43011e57497cbfac76da243f88ef62a6f5c264e2c6 / p2 / 1 |
| Full planner diagnostic | Newark Broad St (njt-rail:111) → Newark Penn Station (njt-rail:112) | $4.20 | $5.05 | NEWARK BROAD ST → HOBOKEN (BNTN); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 5422: 0a0ecf9fcd1a8d1e3bf04a43011e57497cbfac76da243f88ef62a6f5c264e2c6 / p4 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → New Bridge Landing (njt-rail:105) | $7.85 | $9.40 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → NEW BRIDGE LANDING (PASC) | 5569: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p1 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Newark Broad St (njt-rail:111) | $4.20 | $5.05 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC); HOBOKEN → NEWARK BROAD ST (BNTNM) | 5574: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p6 / 1 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Oradell (njt-rail:116) | $9.10 | $10.30 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → ORADELL (PASC) | 5577: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p9 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Park Ridge (njt-rail:119) | $9.75 | $11.55 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → PARK RIDGE (PASC) | 5580: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p12 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Passaic (njt-rail:120) | $6.05 | $8.15 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → PASSAIC (MNBN) | 5581: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p13 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Paterson (njt-rail:121) | $7.85 | $9.40 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → PATERSON (MNBN) | 5582: 82cf96d46d5e5fe616887c5dccbf7b6d72fc069aa514fdd57b271f8f9174fa18 / p14 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Plauderville (njt-rail:128) | $6.60 | $8.75 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → PLAUDERVILLE (MNBN) | 5587: cab8c083205217ddb0c076cd89ad67dc5fd52314030fffad8f6e3c1db588e476 / p5 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Radburn (njt-rail:133) | $7.85 | $9.40 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RADBURN (MNBN) | 5592: cab8c083205217ddb0c076cd89ad67dc5fd52314030fffad8f6e3c1db588e476 / p11 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Ramsey (njt-rail:135) | $11.00 | $14.80 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RAMSEY (MNBN) | 5594: cab8c083205217ddb0c076cd89ad67dc5fd52314030fffad8f6e3c1db588e476 / p13 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Route 17 Station (njt-rail:136) | $11.00 | $14.80 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RAMSEY ROUTE 17 STATION (MNBN) | 5595: cab8c083205217ddb0c076cd89ad67dc5fd52314030fffad8f6e3c1db588e476 / p14 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Ridgewood (njt-rail:139) | $10.95 | $11.80 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RIDGEWOOD (MNBN) | 5598: db9f3302bfa8ce3f405d159190e7d5a1b9e72cef48f659e93e8cb25559ff1061 / p1 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → River Edge (njt-rail:140) | $7.85 | $9.40 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RIVER EDGE (PASC) | 5599: db9f3302bfa8ce3f405d159190e7d5a1b9e72cef48f659e93e8cb25559ff1061 / p3 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Rutherford (njt-rail:142) | $5.05 | $6.60 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → RUTHERFORD (MNBN) | 5601: db9f3302bfa8ce3f405d159190e7d5a1b9e72cef48f659e93e8cb25559ff1061 / p5 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Suffern (njt-rail:154) | $11.00 | $14.80 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → SUFFERN (MNBN) | 5614: 0744629922b54bbb636323253dd844bbf3e0d47a5ce65215ff1a3a1fed32fd47 / p1 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Teterboro (njt-rail:156) | $6.05 | $8.15 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → TETERBORO (PASC) | 5616: 0744629922b54bbb636323253dd844bbf3e0d47a5ce65215ff1a3a1fed32fd47 / p3 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Waldwick (njt-rail:162) | $11.00 | $13.05 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → WALDWICK (MNBN) | 5623: 0744629922b54bbb636323253dd844bbf3e0d47a5ce65215ff1a3a1fed32fd47 / p10 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Wesmont (njt-rail:168) | $6.05 | $8.15 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → WESMONT (MNBN) | 5628: 0744629922b54bbb636323253dd844bbf3e0d47a5ce65215ff1a3a1fed32fd47 / p15 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Westwood (njt-rail:170) | $9.75 | $11.55 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → WESTWOOD (PASC) | 5631: 10af8b3a27a9761140c5e852a310d2eb42404bfe7c12649de2929ac2e98c825d / p2 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Woodcliff Lake (njt-rail:175) | $9.75 | $11.55 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → WOODCLIFF LAKE (PASC) | 5634: 10af8b3a27a9761140c5e852a310d2eb42404bfe7c12649de2929ac2e98c825d / p5 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Wood-Ridge (njt-rail:176) | $5.05 | $6.60 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → WOOD-RIDGE (PASC) | 5635: 10af8b3a27a9761140c5e852a310d2eb42404bfe7c12649de2929ac2e98c825d / p6 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Broadway (njt-rail:25) | $7.85 | $9.40 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → BROADWAY (MNBN) | 5643: 10af8b3a27a9761140c5e852a310d2eb42404bfe7c12649de2929ac2e98c825d / p15 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Clifton (njt-rail:29) | $6.60 | $8.75 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → CLIFTON (MNBN) | 5646: 1ba4a3f39b77ed8db5fad5ba324bdff490437309f9a32c9cd1d4a574bc0dcb6f / p3 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Allendale (njt-rail:3) | $11.00 | $14.30 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → ALLENDALE (MNBN) | 5647: 1ba4a3f39b77ed8db5fad5ba324bdff490437309f9a32c9cd1d4a574bc0dcb6f / p4 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Delawanna (njt-rail:32) | $5.05 | $6.60 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → DELAWANNA (MNBN) | 5650: 1ba4a3f39b77ed8db5fad5ba324bdff490437309f9a32c9cd1d4a574bc0dcb6f / p7 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Emerson (njt-rail:41) | $9.70 | $11.20 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → EMERSON (PASC) | 5658: 384f324a64c695796a7d9e2bd2842ad4009d4c8bf6a4f5c7013ea8cbd9f24fa4 / p1 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Garfield (njt-rail:46) | $6.05 | $8.15 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → GARFIELD (MNBN) | 5661: 384f324a64c695796a7d9e2bd2842ad4009d4c8bf6a4f5c7013ea8cbd9f24fa4 / p5 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Anderson Street (njt-rail:5) | $6.60 | $8.75 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → ANDERSON STREET (PASC) | 5665: 384f324a64c695796a7d9e2bd2842ad4009d4c8bf6a4f5c7013ea8cbd9f24fa4 / p9 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Glen Rock (Boro Hall) (njt-rail:51) | $9.70 | $11.20 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → GLEN ROCK BORO HALL (MNBN) | 5667: 384f324a64c695796a7d9e2bd2842ad4009d4c8bf6a4f5c7013ea8cbd9f24fa4 / p11 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Glen Rock (Main Line) (njt-rail:52) | $9.70 | $11.20 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → GLEN ROCK MAIN LINE (MNBN) | 5668: 384f324a64c695796a7d9e2bd2842ad4009d4c8bf6a4f5c7013ea8cbd9f24fa4 / p12 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Hawthorne (njt-rail:58) | $9.10 | $10.30 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HAWTHORNE (MNBN) | 5671: 36c84ac462f5b980e01e03946bb4ae29e58d42d8eaca1cc81023c3d3cd2beb16 / p1 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Hillsdale (njt-rail:62) | $9.75 | $11.55 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HILLSDALE (PASC) | 5676: 36c84ac462f5b980e01e03946bb4ae29e58d42d8eaca1cc81023c3d3cd2beb16 / p6 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Hoboken (njt-rail:63) | $4.20 | $5.05 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 5677: 36c84ac462f5b980e01e03946bb4ae29e58d42d8eaca1cc81023c3d3cd2beb16 / p7 / 1 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Ho-Ho-Kus (njt-rail:64) | $11.00 | $13.05 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOHOKUS (MNBN) | 5678: 36c84ac462f5b980e01e03946bb4ae29e58d42d8eaca1cc81023c3d3cd2beb16 / p8 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Lyndhurst (njt-rail:75) | $4.20 | $6.30 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → LYNDHURST (MNBN) | 5688: e3d55577c1ed78e54a5f4d650ea247d53a65024f6f1df8f0be4dcd3eb644d76e / p3 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Mahwah (njt-rail:78) | $11.00 | $14.80 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → MAHWAH (MNBN) | 5691: e3d55577c1ed78e54a5f4d650ea247d53a65024f6f1df8f0be4dcd3eb644d76e / p6 / 0 |
| Full planner diagnostic | Newark Penn Station (njt-rail:112) → Montvale (njt-rail:91) | $9.75 | $11.55 | NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → MONTVALE (PASC) | 5702: 4a86ec057152af6b42a46eebfbdef9370b335e74775da1860fface5ae5e4ef86 / p3 / 0 |
| Full planner diagnostic | North Branch (njt-rail:113) → Hoboken (njt-rail:63) | $14.30 | $19.50 | NORTH BRANCH → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 5831: 896c8c628be77c7338c4156aa22a4b27dde84a6dd720810badfd0de7a031f433 / p9 / 0 |
| Full planner diagnostic | North Elizabeth (njt-rail:114) → Hoboken (njt-rail:63) | $3.65 | $8.75 | NORTH ELIZABETH → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 5997: e3a82437019a24a5e21d42b747f9fd7285d28f55b40a4b55c20a6a853056980d / p11 / 0 |
| Full planner diagnostic | Oradell (njt-rail:116) → Newark Penn Station (njt-rail:112) | $9.10 | $10.30 | ORADELL → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 6050: b8915ab2a8d2c64534c1bb6ce579f1a1c366487ff15e730099c0149948c9bb8d / p13 / 0 |
| Full planner diagnostic | Orange (njt-rail:117) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | ORANGE → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 6206: 70ab08e1e0ec41cf0aad48ac934fdded7f652e138e08e165a219c31d02f7fc32 / p12 / 1 |
| Full planner diagnostic | Park Ridge (njt-rail:119) → Newark Penn Station (njt-rail:112) | $9.75 | $11.55 | PARK RIDGE → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 6378: 930f6b6aa3835d10a4186989483910c9297a3cc474241aa600e4771fc5f3a69a / p3 / 0 |
| Full planner diagnostic | Passaic (njt-rail:120) → Newark Penn Station (njt-rail:112) | $6.05 | $8.15 | PASSAIC → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 6538: 1f4986837c7cc24258fc002fcbad560de8ffa240e42a3e14e412e07a7190fa97 / p5 / 0 |
| Full planner diagnostic | Paterson (njt-rail:121) → Newark Penn Station (njt-rail:112) | $7.85 | $9.40 | PATERSON → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 6698: ee84d1ad81c8429fa0a7943643851643b79578413d91bf4bc11832e978e19e02 / p7 / 0 |
| Full planner diagnostic | Peapack (njt-rail:122) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | PEAPACK → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 6850: 5e1666f5ed2a0f918ce5105bd909e83652660c2a57605fda6819e1fa88bc2d6f / p6 / 1 |
| Full planner diagnostic | Pennsauken (njt-rail:124) → Hammonton (njt-rail:56) | $5.75 | $7.85 | PENNSAUKEN TRANSIT CENTER → EGG HARBOR (ATLC); EGG HARBOR → HAMMONTON (ATLC) | 7181: bd34400a7ad0c7624478f3570cac17b1c562ea0ea9ba6e59c6c1ba494379a5ac / p5 / 2 |
| Full planner diagnostic | Pennsauken (njt-rail:124) → Atco (njt-rail:8) | $4.20 | $7.85 | PENNSAUKEN TRANSIT CENTER → EGG HARBOR (ATLC); EGG HARBOR → ATCO (ATLC) | 7184: 9faa73be2d82732d8fcfbfd892c33c3a34ed27281757098af015e59deb0acb59 / p14 / 2 |
| Full planner diagnostic | Perth Amboy (njt-rail:125) → Hoboken (njt-rail:63) | $9.70 | $14.85 | PERTH AMBOY → NEWARK PENN STATION (NJCL); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 7314: 6675de185ef460534dbbdf91df44226cfb1dc3b5c441ff48e513ed591b3c8596 / p15 / 0 |
| Full planner diagnostic | Philadelphia 30th St (njt-rail:126) → Hammonton (njt-rail:56) | $9.70 | $12.45 | 30TH ST. PHL. → EGG HARBOR (ATLC); EGG HARBOR → HAMMONTON (ATLC) | 7357: 8aa6639bbe2744d35ab1a09694e273e33a9e06ce2c90f7bb4947c9188b2da680 / p9 / 2 |
| Full planner diagnostic | Philadelphia 30th St (njt-rail:126) → Atco (njt-rail:8) | $8.45 | $12.45 | 30TH ST. PHL. → EGG HARBOR (ATLC); EGG HARBOR → ATCO (ATLC) | 7360: d7c6aa12732a0f813c3bb9ffe18a6b0d5d90f5b9fa83ee9e6dea7d4492ee30fc / p2 / 2 |
| Full planner diagnostic | Plainfield (njt-rail:127) → Hoboken (njt-rail:63) | $9.10 | $14.30 | PLAINFIELD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 7479: e3b54b1d9820b0a75c01ea4f0c7853a763f51b96defa086b7613a6a2a9548f5f / p3 / 0 |
| Full planner diagnostic | Plauderville (njt-rail:128) → Newark Penn Station (njt-rail:112) | $6.60 | $8.75 | PLAUDERVILLE → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 7527: 7a1bf7e6515f62ba9eebf619e1ba2e96dd54ce9edeb5c151535eeae42c7a00cd / p5 / 0 |
| Full planner diagnostic | Basking Ridge (njt-rail:13) → New York Penn Station (njt-rail:109) | $18.25 | $14.30 | BASKING RIDGE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 7687: db2ee2cc97a3daa9fd6180fec1879adf792b8cf1a19f77a21a63b40c3926701f / p6 / 1 |
| Full planner diagnostic | Princeton Station (njt-rail:131) → Hoboken (njt-rail:63) | $16.40 | $21.60 | PRINCETON → PRINCETON JCT. (PRIN); PRINCETON JCT. → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 7990: 3b47435e1a235d4b862303b711b42fa8b38a7020760f5780f87d90eb46b2ab73 / p13 / 0 |
| Full planner diagnostic | Princeton Junction (njt-rail:132) → Hoboken (njt-rail:63) | $14.30 | $19.50 | PRINCETON JCT. → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 8155: 446aae83e69aba42e856510984c16f1a1ab7594ebe4cbd44e8e0c20ceabc3cfc / p15 / 0 |
| Full planner diagnostic | Radburn (njt-rail:133) → Newark Penn Station (njt-rail:112) | $7.85 | $9.40 | RADBURN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 8209: c49aa988fe9d734a7e6d7a6de4b0ea64762ec9bce9dedd74fb4909b201a781cd / p1 / 0 |
| Full planner diagnostic | Rahway (njt-rail:134) → Hoboken (njt-rail:63) | $6.05 | $11.20 | RAHWAY → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 8484: 444ef96ae61a4f7e622c629eec2344d100278fd491745bb31dfdbcc350d195e5 / p3 / 0 |
| Full planner diagnostic | Ramsey (njt-rail:135) → Newark Penn Station (njt-rail:112) | $11.00 | $14.80 | RAMSEY → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 8535: 6324df30926e2f7cbcc2aaef67886b538515a9cc5b1fc1a8da46ccf9cb1648fb / p5 / 0 |
| Full planner diagnostic | Route 17 Station (njt-rail:136) → Newark Penn Station (njt-rail:112) | $11.00 | $14.80 | RAMSEY ROUTE 17 STATION → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 8694: 18bde7eb7c09e85e83bf3cae47ad3e9295e9be34ba19f822c92dbd6c9225d101 / p7 / 0 |
| Full planner diagnostic | Raritan (njt-rail:137) → Hoboken (njt-rail:63) | $13.35 | $18.50 | RARITAN → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 8956: 267ffcf379171d84599fe2f208b0c52b86e20a9f547677f3e37a3ab2a35f8507 / p9 / 0 |
| Full planner diagnostic | Red Bank (njt-rail:138) → Hoboken (njt-rail:63) | $14.30 | $19.50 | RED BANK → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 9122: 646994e49a7ada4a6a7b23bd1a35715d3a2b48dcd1e19d3bf2cf7a270fd56360 / p11 / 0 |
| Full planner diagnostic | Ridgewood (njt-rail:139) → Newark Penn Station (njt-rail:112) | $10.95 | $11.80 | RIDGEWOOD → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 9175: fb4e5020c27a11f95074f940605f3b32bf218fdc72fc1c3ed665d7f87d35280d / p13 / 0 |
| Full planner diagnostic | River Edge (njt-rail:140) → Newark Penn Station (njt-rail:112) | $7.85 | $9.40 | RIVER EDGE → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 9334: 27b8e861080854cb8003995ff75d57d07852de793d21ff365abd3940f37e5bc9 / p1 / 0 |
| Full planner diagnostic | Roselle Park (njt-rail:141) → Hoboken (njt-rail:63) | $4.20 | $9.40 | ROSELLE PARK → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 9598: 37a6370432ad203990277a62ad0d5e3e448eb474688263c6053c6b1e33b3682f / p3 / 0 |
| Full planner diagnostic | Rutherford (njt-rail:142) → Newark Penn Station (njt-rail:112) | $5.05 | $6.60 | RUTHERFORD → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 9643: 0be9243dc0f9acd20c2b2885aa5f7617e747824c2db2e342dcfcfc1330903c46 / p21 / 0 |
| Full planner diagnostic | Rutherford (njt-rail:142) → Hoboken (njt-rail:63) | $5.05 | $3.65 | RUTHERFORD → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 9750: 79a003e48f09e0c83c8628f316e0af7e9aff7dc3f04faabfbe93396f6a8c8e61 / p5 / 2 |
| Full planner diagnostic | Secaucus Upper Level (njt-rail:145) → Hoboken (njt-rail:63) | $5.05 | $3.65 | SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 10022: 7378b2f552372b7b562c6a319c1bb3fc71c22e304a6f940b515fbc5d92a1f4aa / p9 / 0 |
| Full planner diagnostic | Short Hills (njt-rail:146) → New York Penn Station (njt-rail:109) | $10.30 | $9.10 | SHORT HILLS → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 10097: 49818c712cd2cab30fb146e2736abe37069b7aa485fa4fc4195474564961fa12 / p24 / 1 |
| Full planner diagnostic | Short Hills (njt-rail:146) → Hoboken (njt-rail:63) | $9.10 | $10.95 | SHORT HILLS → SUMMIT (MNEG); SUMMIT → HOBOKEN (MNE) | 10222: c21b695be4e82c006e4fdeccd16ae5138fe6ce2af02062c69a5857a73f73eb20 / p11 / 1 |
| Full planner diagnostic | Somerville (njt-rail:148) → Hoboken (njt-rail:63) | $13.35 | $18.50 | SOMERVILLE → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 10385: d9b47abed4b30b37ff56d33de8544db58636e68fba862870afd9b44eef08bb69 / p15 / 0 |
| Full planner diagnostic | South Amboy (njt-rail:149) → Hoboken (njt-rail:63) | $10.95 | $16.10 | SOUTH AMBOY → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 10553: 8a1ebfdb6c32141be01e45a6c0cb4b6891c67d2ab458078d4d7e707fff3135c3 / p17 / 0 |
| Full planner diagnostic | Bay Street (Montclair) (njt-rail:15) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | BAY STREET → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 10602: b8fe13e1d1e4502d69e6d4ebf8982275c0f02e206d3d39f3e32e29a6def05771 / p0 / 1 |
| Full planner diagnostic | South Orange (njt-rail:150) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | SOUTH ORANGE → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 10778: 2f23398260cd947b3b34a8dfe087355be49d4eb3f3b50c4da286b326f5f2fb1c / p2 / 1 |
| Full planner diagnostic | Spring Lake (njt-rail:151) → Hoboken (njt-rail:63) | $15.15 | $20.35 | SPRING LAKE → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 11082: 7333e67899ed473e5a6950f40505672dc27e364c0912a1c790e725ac88ac9a07 / p23 / 0 |
| Full planner diagnostic | Stirling (njt-rail:153) → New York Penn Station (njt-rail:109) | $17.00 | $13.35 | STIRLING → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 11284: 0a033470230646aa6d98f1f6e0c23b6cf1421f8796c336df8933ca6b6203fc03 / p8 / 1 |
| Full planner diagnostic | Suffern (njt-rail:154) → Newark Penn Station (njt-rail:112) | $11.00 | $14.80 | SUFFERN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 11474: 15f76b1f8bf2d3ab8f14490f380c45fe78a89b96a8a32d223e657780ab25e328 / p13 / 0 |
| Full planner diagnostic | Teterboro (njt-rail:156) → Newark Penn Station (njt-rail:112) | $6.05 | $8.15 | TETERBORO → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 11800: c10f09aecefb4d6fc3fee155d460444762824f9e0384816abec731c90c0a7bb5 / p17 / 0 |
| Full planner diagnostic | Towaco (njt-rail:157) → Newark Penn Station (njt-rail:112) | $12.75 | $14.30 | TOWACO → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 11958: 27a380ecfc72985cf58572edc7943b11df9fe280de4f4aabf0123ef2a585cfcc / p19 / 2 |
| Full planner diagnostic | Towaco (njt-rail:157) → Hoboken (njt-rail:63) | $12.75 | $14.30 | TOWACO → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 12066: 1054d49a16386e3b7adc01173b86a6a319b4e94ed04acd9db187d91494af9c63 / p3 / 0 |
| Full planner diagnostic | Trenton Station (njt-rail:158) → Hoboken (njt-rail:63) | $15.15 | $20.35 | TRENTON TRANSIT CENTER → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 12233: 674c91408f23848213cd3457906304441eaa1c8c4b08e45584ac4fef2329b6ef / p5 / 0 |
| Full planner diagnostic | Belmar (njt-rail:16) → Hoboken (njt-rail:63) | $15.15 | $20.35 | BELMAR → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 12408: cbe676766396fbb6f0ef3db116f8b598edad727f3d159cbaab8a26669f601d27 / p9 / 0 |
| Full planner diagnostic | Union Station (njt-rail:160) → Hoboken (njt-rail:63) | $3.65 | $8.75 | UNION → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 12565: 831ccaf09f07f386886a127ec9ee5146fa4fadba1fc7cc8e235afb1f57090bc6 / p11 / 0 |
| Full planner diagnostic | Upper Montclair (njt-rail:161) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | UPPER MONTCLAIR → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 12611: 3fc41b1202418d6bb7f97847cc1526f951afca72a1f8d6c28f5bb711f1245ce5 / p26 / 1 |
| Full planner diagnostic | Waldwick (njt-rail:162) → Newark Penn Station (njt-rail:112) | $11.00 | $13.05 | WALDWICK → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 12788: 1f5d8c5dbedc8d016d5c0e000833eea3ad62dada550465a3589bf82ba165e599 / p31 / 0 |
| Full planner diagnostic | Walnut Street (Montclair) (njt-rail:163) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | WALNUT STREET → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 12948: 0ddde93f7cd2baf720855390c4b6218559ee4b1a30c2aec45ce1a6b05308845d / p30 / 1 |
| Full planner diagnostic | Watchung Avenue (njt-rail:165) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | WATCHUNG AVENUE → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 13123: 019b0fe79029cac756c4fcf6b995b3c6aabe8ccd1df4fa7c7a7f0db6d2d2721b / p0 / 1 |
| Full planner diagnostic | Watsessing Avenue (Bloomfield) (njt-rail:166) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | WATSESSING AVENUE → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 13298: 84c67fae90d686ea4508b64e80928b7ec4acc822c928d6347d9ceb977152cbe1 / p2 / 1 |
| Full planner diagnostic | Route 23 (njt-rail:167) → New York Penn Station (njt-rail:109) | $11.80 | $14.30 | WAYNE/ROUTE 23 TRANSIT CENTER [RR] → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 13466: 164d63064837c4f70352fc1e0b6df4df22995716ed1d2b59686d83dc1ab19512 / p4 / 2 |
| Full planner diagnostic | Route 23 (njt-rail:167) → Newark Penn Station (njt-rail:112) | $10.95 | $14.30 | WAYNE/ROUTE 23 TRANSIT CENTER [RR] → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 13469: 164d63064837c4f70352fc1e0b6df4df22995716ed1d2b59686d83dc1ab19512 / p7 / 2 |
| Full planner diagnostic | Route 23 (njt-rail:167) → Hoboken (njt-rail:63) | $10.95 | $14.30 | WAYNE/ROUTE 23 TRANSIT CENTER [RR] → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 13576: cd93f5ac5701a5f5064a267c37070517f1dd2853e5ec17a62872c73542e4380b / p23 / 0 |
| Full planner diagnostic | Wesmont (njt-rail:168) → Newark Penn Station (njt-rail:112) | $6.05 | $8.15 | WESMONT → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 13629: 4162df807ace09fc398d976560edf368ae920fb86aa57384414c53b3bbf12510 / p9 / 0 |
| Full planner diagnostic | Westfield (njt-rail:169) → Hoboken (njt-rail:63) | $6.05 | $11.20 | WESTFIELD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 13895: 2bc360abdcd718726757122f4ee12a934ec115aa6aa40c967bf83dfeb6fd8292 / p27 / 0 |
| Full planner diagnostic | Berkeley Heights (njt-rail:17) → New York Penn Station (njt-rail:109) | $14.30 | $12.75 | BERKELEY HEIGHTS → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 13941: fff4a80c8621d7d2d170ab1be2fd151f2b0311a3924798224088f12af33b579a / p10 / 1 |
| Full planner diagnostic | Westwood (njt-rail:170) → Newark Penn Station (njt-rail:112) | $9.75 | $11.55 | WESTWOOD → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 14131: 6e2e590020ee72ba588a71134120a53328cd2d3b5c745f86c0de251266590b74 / p15 / 0 |
| Full planner diagnostic | White House (njt-rail:171) → Hoboken (njt-rail:63) | $14.30 | $19.50 | WHITE HOUSE → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 14398: 3accda6baea378e50f9adb9689f74fe34c25fdba122edbd3b8f80ee5b4f0695b / p1 / 0 |
| Full planner diagnostic | Woodbridge (njt-rail:174) → Hoboken (njt-rail:63) | $7.85 | $13.05 | WOODBRIDGE → NEWARK PENN STATION (NJCL); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 14565: e9045e841716130a195a1d58a7c1c8ab37795dc35b6ff4c1715dc5712e639f47 / p3 / 0 |
| Full planner diagnostic | Woodcliff Lake (njt-rail:175) → Newark Penn Station (njt-rail:112) | $9.75 | $11.55 | WOODCLIFF LAKE → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 14616: 19caf126fcd4e776a5c2e7d7fa202e765390d0d5382e75130dadada73f81835f / p21 / 0 |
| Full planner diagnostic | Wood-Ridge (njt-rail:176) → Newark Penn Station (njt-rail:112) | $5.05 | $6.60 | WOOD-RIDGE → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 14776: 02a6a1a1f54df8cdb6042806eb37075b26b9011cad92a0eb68adb449332a4c11 / p23 / 0 |
| Full planner diagnostic | Bernardsville (njt-rail:18) → New York Penn Station (njt-rail:109) | $18.25 | $14.30 | BERNARDSVILLE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 14935: 4d92f337e7d219ff1e6778a626c406cdc5b3cce969ba2b97b66e75ecaa134d7d / p22 / 1 |
| Full planner diagnostic | Bloomfield (njt-rail:19) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | BLOOMFIELD → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 15122: c7daea1f0cb0913c42165495c4e71203bdb8bf996f1f4dc0d404c1a4b2057ffe / p24 / 1 |
| Full planner diagnostic | Boonton (njt-rail:20) → New York Penn Station (njt-rail:109) | $17.00 | $14.30 | BOONTON → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 15293: 2206798c05d4a10bb4462e9f67dbbddaf1af1cae5e6bc31eae294322192aca00 / p28 / 2 |
| Full planner diagnostic | Boonton (njt-rail:20) → Newark Penn Station (njt-rail:112) | $13.35 | $14.30 | BOONTON → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 15296: 2206798c05d4a10bb4462e9f67dbbddaf1af1cae5e6bc31eae294322192aca00 / p31 / 2 |
| Full planner diagnostic | Boonton (njt-rail:20) → Hoboken (njt-rail:63) | $13.35 | $14.30 | BOONTON → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 15405: 7f3d73c7373843c9991dd9a19caf2b9487a7239afd30ca5523e0f29cbf0bc424 / p15 / 0 |
| Full planner diagnostic | Bound Brook (njt-rail:21) → Hoboken (njt-rail:63) | $11.80 | $17.00 | BOUND BROOK → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 15561: 45e974688f4e478374224c9647e1b2e78e325cbaef0c5b51556557dd95013331 / p17 / 0 |
| Full planner diagnostic | Bradley Beach (njt-rail:22) → Hoboken (njt-rail:63) | $14.60 | $19.75 | BRADLEY BEACH → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 15724: 7aaaa8647c97e030b30275443960749f7250874379a8834d9982681e70acb2f8 / p19 / 0 |
| Full planner diagnostic | Brick Church (njt-rail:23) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | BRICK CHURCH → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 15774: e94073f42bc2c8c849b4d0a63f5dfc0f2feff292e3368ae04af48ef73b44602f / p2 / 1 |
| Full planner diagnostic | Bridgewater (njt-rail:24) → Hoboken (njt-rail:63) | $12.75 | $17.95 | BRIDGEWATER → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 16047: b8b49cf737c23279722ce0a51c057a27ac1fb72402c8a94960e5956e3fcb8e80 / p23 / 0 |
| Full planner diagnostic | Broadway (njt-rail:25) → Newark Penn Station (njt-rail:112) | $7.85 | $9.40 | BROADWAY → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 16093: 10359467a9e9afa77e120f578dd3500da41861363fefbf00331a58003a831d2e / p9 / 0 |
| Full planner diagnostic | Chatham (njt-rail:27) → New York Penn Station (njt-rail:109) | $13.05 | $11.80 | CHATHAM → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 16258: b2abe16977afac758ee0f34d839e27f02b846c52aec5079b4f53ebc494175235 / p10 / 1 |
| Full planner diagnostic | Cherry Hill (njt-rail:28) → Hammonton (njt-rail:56) | $5.75 | $7.85 | CHERRY HILL → EGG HARBOR (ATLC); EGG HARBOR → HAMMONTON (ATLC) | 16433: 6621c1ea3a4cb97bd895628f4589fbf1ea8a633524780b6954d156a03f20f352 / p23 / 2 |
| Full planner diagnostic | Cherry Hill (njt-rail:28) → Atco (njt-rail:8) | $4.20 | $7.85 | CHERRY HILL → EGG HARBOR (ATLC); EGG HARBOR → ATCO (ATLC) | 16436: acb7b3418078f9a7ea1b208ffd8814a845223cd443288a0c9c3c2316b2f6cfac / p16 / 2 |
| Full planner diagnostic | Clifton (njt-rail:29) → Newark Penn Station (njt-rail:112) | $6.60 | $8.75 | CLIFTON → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 16451: 7d6686404d62f15406aa74670c8066120222266a026495015ba492343deda1cc / p17 / 0 |
| Full planner diagnostic | Allendale (njt-rail:3) → Newark Penn Station (njt-rail:112) | $11.00 | $14.30 | ALLENDALE → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 16609: f63dac8f6246721c7ef8423d34d9719136566f4b76081a34645bae3b8447c4a2 / p19 / 0 |
| Full planner diagnostic | Convent (njt-rail:30) → New York Penn Station (njt-rail:109) | $14.85 | $13.05 | CONVENT → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 16769: 0c10ea04f42fa5f88ee8056693e6e918e1a8f82f7356440ce9c8a6dd497b2192 / p18 / 1 |
| Full planner diagnostic | Cranford (njt-rail:31) → Hoboken (njt-rail:63) | $5.05 | $10.30 | CRANFORD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 17055: a9ca66256e5180dddb80622107426ee180845f556127d55238a8d76def40caff / p7 / 0 |
| Full planner diagnostic | Delawanna (njt-rail:32) → Newark Penn Station (njt-rail:112) | $5.05 | $6.60 | DELAWANNA → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 17102: 48ddd8873b5c58290f10aad4fa43d4268cbb786d5bb0376f12e8c3cc77f381cd / p25 / 0 |
| Full planner diagnostic | Denville (njt-rail:33) → New York Penn Station (njt-rail:109) | $18.25 | $14.30 | DENVILLE → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 17262: 32040095cf3d32fbe7f541830a6bee6e6797e7576ed38d9b7894dc4d176b6dc8 / p24 / 1 |
| Full planner diagnostic | Dover (njt-rail:34) → New York Penn Station (njt-rail:109) | $18.50 | $14.30 | DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 17446: 0cbb49cc68dab6fb9cddfb8b91e56827d9f4223e23f2ec019788d8667c9fc5ac / p26 / 1 |
| Full planner diagnostic | Dunellen (njt-rail:35) → Hoboken (njt-rail:63) | $9.70 | $14.85 | DUNELLEN → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 17730: 25dbab8502979a40616f6a6a79bcb06961d492f4e05213c47159bec77cdb7b2d / p15 / 0 |
| Full planner diagnostic | East Orange (njt-rail:36) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | EAST ORANGE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 17773: 714a14fb3a53ffaef30160cf6f6855bcebc199846fd48f7be696e218fb3f5274 / p30 / 0 |
| Full planner diagnostic | Edison (njt-rail:37) → Newark Penn Station (njt-rail:112) | $10.95 | $6.05 | EDISON STATION → RAHWAY (NEC); RAHWAY → NEWARK PENN STATION (NJCL) | 17948: b52923d5252854f7c2e98f5a7d5c7034a2d03d7febf3352589bf3a4aed8d2193 / p3 / 2 |
| Full planner diagnostic | Edison (njt-rail:37) → Hoboken (njt-rail:63) | $10.95 | $16.10 | EDISON STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 18072: 14b695e9d7fac9645fe3793b4811273ce2c0a5fda5ea5f5087fc8aa61b348a11 / p19 / 0 |
| Full planner diagnostic | Elberon (njt-rail:39) → Hoboken (njt-rail:63) | $14.60 | $19.75 | ELBERON → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 18245: 54551caca0dc601367ce4a95f12e5523e013b0cf46bca57ab9015df787929010 / p23 / 0 |
| Full planner diagnostic | Allenhurst (njt-rail:4) → Hoboken (njt-rail:63) | $14.60 | $19.75 | ALLENHURST → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 18404: ce1f669dd8f1541362779b5d38ceb4b4a55537ecd72b9a758d866983f7e935c6 / p25 / 0 |
| Full planner diagnostic | Elizabeth (njt-rail:40) → Hoboken (njt-rail:63) | $3.65 | $8.75 | ELIZABETH → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 18561: 5d64da5bb0903e8add18fec555c034b1752c0a48042332361a44a4ee875abdaf / p27 / 0 |
| Full planner diagnostic | Emerson (njt-rail:41) → Newark Penn Station (njt-rail:112) | $9.70 | $11.20 | EMERSON → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 18612: 3d01bda33c2639085d827005121dee7035492f529a1afce0586b31eb8074e0fe / p13 / 0 |
| Full planner diagnostic | Fanwood (njt-rail:43) → Hoboken (njt-rail:63) | $6.60 | $11.80 | FANWOOD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 18875: 223afe1a89b75cac66aed3e8447039511c9e6f877aa22fa841b3d290d61438bc / p1 / 0 |
| Full planner diagnostic | Far Hills (njt-rail:44) → New York Penn Station (njt-rail:109) | $18.50 | $14.30 | FAR HILLS → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 18921: 863741f0d96575f73e8d09116a4ed991e981a642c477d774d5e99f9ba179e53c / p16 / 1 |
| Full planner diagnostic | Garfield (njt-rail:46) → Newark Penn Station (njt-rail:112) | $6.05 | $8.15 | GARFIELD → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 19097: f8b4af0634b320a8889cb90582a23caf84748555d911cdd8f29d132552643d05 / p21 / 0 |
| Full planner diagnostic | Garwood (njt-rail:47) → Hoboken (njt-rail:63) | $6.05 | $11.20 | GARWOOD → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 19364: 35ff4647b72559687bf327f4e6ebd9ba20391f32bcb5c48f255219b4df2710eb / p7 / 0 |
| Full planner diagnostic | Gillette (njt-rail:48) → New York Penn Station (njt-rail:109) | $14.85 | $13.05 | GILLETTE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 19409: 6dbd4a855111293f06d54354dd7cb0502fd28a359a98c7eb86fc68e73a1d1c16 / p22 / 1 |
| Full planner diagnostic | Gladstone (njt-rail:49) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | GLADSTONE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 19598: 6bea092ab4ab339b289fd292c5418ffbdb6fd61d8d8ab4399d7b8c19ab3222f3 / p24 / 1 |
| Full planner diagnostic | Anderson Street (njt-rail:5) → Newark Penn Station (njt-rail:112) | $6.60 | $8.75 | ANDERSON STREET → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 19787: 2e2450f906231c06ff1f97437f235a125255e4a606519067a5af782f8f97cb78 / p29 / 0 |
| Full planner diagnostic | Glen Ridge (njt-rail:50) → New York Penn Station (njt-rail:109) | $8.15 | $6.05 | GLEN RIDGE → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 19946: 2df3dbf13d0a29c77751fdb8a7edffb4f20e72f133e192955e97c69edf10b62d / p28 / 1 |
| Full planner diagnostic | Glen Rock (Main Line) (njt-rail:52) → Newark Penn Station (njt-rail:112) | $9.70 | $11.20 | GLEN ROCK MAIN LINE → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 20113: 5ab00257eab48e13a32d448dc3d0394426ed8b1ca3eb90b544757e846486536b / p3 / 0 |
| Full planner diagnostic | Hackettstown (njt-rail:54) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | HACKETTSTOWN → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 20144: 15e8efa0c5bbd2ed41bbc1672e4c8428287bd0bef9e93bbb1fd2c08bd2a0a900 / p2 / 1 |
| Full planner diagnostic | Hamilton (njt-rail:55) → Hoboken (njt-rail:63) | $14.60 | $19.75 | HAMILTON → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 20403: 09003e1eda4365c3fb9d2c390c28f7b2bfa75bcd1c17043952e149b2ea0db7ef / p23 / 0 |
| Full planner diagnostic | Hawthorne (njt-rail:58) → Newark Penn Station (njt-rail:112) | $9.10 | $10.30 | HAWTHORNE → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 20468: e7c61bdfbfed70eb60dc88ae82e07b1c8178fb5dc1d03d9f96f57bdebe37e38b / p13 / 0 |
| Full planner diagnostic | Hazlet (njt-rail:59) → Hoboken (njt-rail:63) | $13.05 | $18.25 | HAZLET → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 20738: 0ff3bdd0daead5d54c80bad664935ca808e0c82f9815233d7f38dc32450a1043 / p31 / 0 |
| Full planner diagnostic | Annandale (njt-rail:6) → Hoboken (njt-rail:63) | $14.60 | $19.75 | ANNANDALE → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 20890: e3f97c484af0e7e360e792e6d5d1b16ec0859c9e10756cb4ab32bf5d6b285082 / p1 / 1 |
| Full planner diagnostic | High Bridge (njt-rail:60) → Hoboken (njt-rail:63) | $14.60 | $19.75 | HIGH BRIDGE → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 21038: cc06186c5bb1b5930b75252ac0c8465be2f40cf1556540e801e44cc8c34f9a82 / p3 / 1 |
| Full planner diagnostic | Highland Ave (njt-rail:61) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | HIGHLAND AVENUE → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 21082: 6ef0bf9218996066610acbe551defce78da6192029333ab3f6ae7b90e59eb283 / p18 / 1 |
| Full planner diagnostic | Highland Ave (njt-rail:61) → Hoboken (njt-rail:63) | $6.60 | $10.95 | HIGHLAND AVENUE → SUMMIT (MNEG); SUMMIT → HOBOKEN (MNE) | 21201: ac80622b0126a4b4a916202a87aad091819081934b0ec4e7d54e745568c8d641 / p5 / 1 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Netherwood (njt-rail:104) | $7.85 | $13.05 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL); NEWARK PENN STATION → NETHERWOOD (RARV) | 21270: 0e7e5374eeacc790b7d872095c23b3ada1a46b753368d65718051999a35db739 / p18 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Plainfield (njt-rail:127) | $9.10 | $14.30 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL); NEWARK PENN STATION → PLAINFIELD (RARV) | 21271: a144d136ad231c0f2e85c388f3314d404ff10dcc09ff7a9d49ee25aa29108539 / p7 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Spring Lake (njt-rail:151) | $15.15 | $20.35 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → LONG BRANCH (NJCL); LONG BRANCH → SPRING LAKE (NJCLL) | 21273: a32ff60f321042d90a7b68e4aa137bb4270a71ab970cfc22400d1c901cbb83dc / p1 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Woodbridge (njt-rail:174) | $7.85 | $13.05 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → WOODBRIDGE (NJCL) | 21275: a32ff60f321042d90a7b68e4aa137bb4270a71ab970cfc22400d1c901cbb83dc / p23 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Edison (njt-rail:37) | $10.95 | $16.10 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → EDISON STATION (NEC) | 21279: 0ec3a4aecaf4c414c46ab46bc840345e12bf9f52c30d11aeb5c5c6ef270c101c / p15 / 1 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Allenhurst (njt-rail:4) | $14.60 | $19.75 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → LONG BRANCH (NJCL); LONG BRANCH → ALLENHURST (NJCLL) | 21280: 0ec3a4aecaf4c414c46ab46bc840345e12bf9f52c30d11aeb5c5c6ef270c101c / p18 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Hazlet (njt-rail:59) | $13.05 | $18.25 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → HAZLET (NJCL) | 21281: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p5 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Linden (njt-rail:70) | $5.05 | $10.30 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → LINDEN (NJCL) | 21283: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p16 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Long Branch (njt-rail:74) | $14.60 | $19.75 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → LONG BRANCH (NJCL) | 21284: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p20 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Manasquan (njt-rail:79) | $15.15 | $20.35 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → LONG BRANCH (NJCL); LONG BRANCH → MANASQUAN (NJCLL) | 21285: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p25 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Metropark (njt-rail:82) | $7.85 | $13.05 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → METROPARK (NEC) | 21286: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p28 / 1 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Middletown (njt-rail:84) | $13.35 | $18.50 | HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → MIDDLETOWN NJ (NJCL) | 21287: bdf2cdcf568a96abe3abd293d98b222d556c9101ca1f585a174ebef70da424fd / p30 / 0 |
| Full planner diagnostic | Hoboken (njt-rail:63) → Mountain Sta (njt-rail:99) | $6.60 | $6.05 | HOBOKEN → BRICK CHURCH (MNE); BRICK CHURCH → MOUNTAIN STATION (MNEG) | 21301: 781a5aac00d3deee1a2150abc3f7288d0241843cd8d2c04651d379730d976b40 / p13 / 2 |
| Full planner diagnostic | Ho-Ho-Kus (njt-rail:64) → Newark Penn Station (njt-rail:112) | $11.00 | $13.05 | HOHOKUS → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 21316: 781a5aac00d3deee1a2150abc3f7288d0241843cd8d2c04651d379730d976b40 / p27 / 0 |
| Full planner diagnostic | Jersey Avenue (njt-rail:65) → Hoboken (njt-rail:63) | $11.80 | $17.00 | JERSEY AVE. → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 21580: 295772aeb2079f2113c0ae9d7102c9fba941da75b6fb0768bd0b21af925d5954 / p14 / 0 |
| Full planner diagnostic | Lake Hopatcong (njt-rail:67) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | LAKE HOPATCONG → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 21622: f4dc4c69be0cd5fbb9c645dcdfb159f2b78d535a8762f0cad9db29c1a909eabf / p28 / 1 |
| Full planner diagnostic | Lebanon (njt-rail:68) → Hoboken (njt-rail:63) | $14.60 | $19.75 | LEBANON → NEWARK PENN STATION (RARV); NEWARK PENN STATION → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 21883: a8c4ecaaa7a5da8a89e80b499775d2f9d8da5aabc960f0d2b80b281f97f4de88 / p18 / 1 |
| Full planner diagnostic | Lincoln Park (njt-rail:69) → New York Penn Station (njt-rail:109) | $13.05 | $14.30 | LINCOLN PARK → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 21930: 8985759429f4dff4eb6088982a861a74858688dfb7e460225fd217393038ba75 / p0 / 2 |
| Full planner diagnostic | Lincoln Park (njt-rail:69) → Newark Penn Station (njt-rail:112) | $11.80 | $14.30 | LINCOLN PARK → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 21933: 8985759429f4dff4eb6088982a861a74858688dfb7e460225fd217393038ba75 / p3 / 2 |
| Full planner diagnostic | Lincoln Park (njt-rail:69) → Hoboken (njt-rail:63) | $11.80 | $14.30 | LINCOLN PARK → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 22041: b53f6da71f79bd1006e02435ab41b0571db4a3a65eb5691a6ea51de911c82bce / p20 / 0 |
| Full planner diagnostic | Asbury Park (njt-rail:7) → Hoboken (njt-rail:63) | $14.60 | $19.75 | ASBURY PARK → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 22203: 94a1790f971509b93867a9920b5adace9f3556cb82f2d126fa024fefb899bafb / p22 / 0 |
| Full planner diagnostic | Linden (njt-rail:70) → Hoboken (njt-rail:63) | $5.05 | $10.30 | LINDEN → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (PASC) | 22363: aac63aaa3b95110b51a6a19e9ea1af9bac011a9ebf4be39b36449f12659a6cfa / p24 / 0 |
| Full planner diagnostic | Lindenwold (njt-rail:71) → Hammonton (njt-rail:56) | $3.65 | $5.05 | LINDENWOLD → EGG HARBOR (ATLC); EGG HARBOR → HAMMONTON (ATLC) | 22406: 28ca58ecfb014a4b1d97da768617be688fd35ec5921fee5d5d9d48fd5085c7c0 / p18 / 2 |
| Full planner diagnostic | Little Falls (njt-rail:72) → New York Penn Station (njt-rail:109) | $11.20 | $14.30 | LITTLE FALLS → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 22422: 502c663da22714d8557f7d766c4b0faa5b514613e5aa0194764317bd811c0398 / p8 / 2 |
| Full planner diagnostic | Little Falls (njt-rail:72) → Newark Penn Station (njt-rail:112) | $9.70 | $14.30 | LITTLE FALLS → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 22425: 502c663da22714d8557f7d766c4b0faa5b514613e5aa0194764317bd811c0398 / p11 / 2 |
| Full planner diagnostic | Little Silver (njt-rail:73) → Hoboken (njt-rail:63) | $14.30 | $19.50 | LITTLE SILVER → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 22503: 49fd03606b55c72c1e8b637ac56f4b7e020f8ab49075f5205fc7cae2e1728fe7 / p30 / 0 |
| Full planner diagnostic | Long Branch (njt-rail:74) → Hoboken (njt-rail:63) | $14.60 | $19.75 | LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 22615: 2a009cc163196f028972075b1da5b2d05e41f8c135581c34c94e697882ff5b21 / p0 / 0 |
| Full planner diagnostic | Lyndhurst (njt-rail:75) → Newark Penn Station (njt-rail:112) | $4.20 | $6.30 | LYNDHURST → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 22667: a9bb5bf2d5714e65f5e502751fec40320f394ce5c091da5aec5e4bdc8ee1a72c / p17 / 0 |
| Full planner diagnostic | Lyons (njt-rail:76) → New York Penn Station (njt-rail:109) | $17.00 | $13.35 | LYONS → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 22825: c8741a84397e26955246409e7a89bf1c5de08ecb50af6297e32c28b5cfec0b7a / p16 / 1 |
| Full planner diagnostic | Madison (njt-rail:77) → New York Penn Station (njt-rail:109) | $14.30 | $12.75 | MADISON → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 23014: 6683b65d9dbe41d9e0e2088f5494539a63ec97d2900fc316d9abaf40c70fd58b / p18 / 1 |
| Full planner diagnostic | Mahwah (njt-rail:78) → Newark Penn Station (njt-rail:112) | $11.00 | $14.80 | MAHWAH → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 23198: 09142ba6721505844789f1368af27125113c88204c80afea10f17d5bfc9f23e7 / p23 / 0 |
| Full planner diagnostic | Manasquan (njt-rail:79) → Hoboken (njt-rail:63) | $15.15 | $20.35 | MANASQUAN → LONG BRANCH (NJCLL); LONG BRANCH → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 23471: 1846981bea5bff84289bc9f840748d98c08cb94982ce0340f2c03a5d2db58531 / p10 / 0 |
| Full planner diagnostic | Maplewood (njt-rail:80) → New York Penn Station (njt-rail:109) | $9.40 | $7.85 | MAPLEWOOD → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 23529: d4ce6a153d50a3d2e564eda8f7c479d52c7fd3014a0fb36088b87ef73ff34b83 / p26 / 1 |
| Full planner diagnostic | Metropark (njt-rail:82) → Newark Penn Station (njt-rail:112) | $7.85 | $6.05 | METROPARK → RAHWAY (NEC); RAHWAY → NEWARK PENN STATION (NJCL) | 23720: 1462e916ed05079c5832c959b4fb503541bae961e3fd8de2ca3dc247249409ff / p31 / 2 |
| Full planner diagnostic | Metropark (njt-rail:82) → Hoboken (njt-rail:63) | $7.85 | $13.05 | METROPARK → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 23847: 8001068f4bb2bc18afc6a00b4f88a23a7d81c410cc819cfed2a6cc6a9ec540ff / p16 / 0 |
| Full planner diagnostic | Metuchen (njt-rail:83) → Newark Penn Station (njt-rail:112) | $9.10 | $6.05 | METUCHEN → RAHWAY (NEC); RAHWAY → NEWARK PENN STATION (NJCL) | 23903: dca02ad015b65cdac97c89ef37222b840ebaffe82df10b657ff412e865c78274 / p1 / 2 |
| Full planner diagnostic | Metuchen (njt-rail:83) → Hoboken (njt-rail:63) | $9.10 | $14.30 | METUCHEN → SECAUCUS UPPER LEVEL (NEC); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 24030: f5080d7d6f1008ae4a6af95d75c0c811d91319e3905daa6b2470d29b95e8e6d1 / p18 / 0 |
| Full planner diagnostic | Middletown (njt-rail:84) → Hoboken (njt-rail:63) | $13.35 | $18.50 | MIDDLETOWN NJ → SECAUCUS UPPER LEVEL (NJCL); SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 24205: e554e36abb62ecb1cae460127683796d01b4af1e74ea7d8fda28b333f989c0fb / p20 / 0 |
| Full planner diagnostic | Millburn (njt-rail:86) → New York Penn Station (njt-rail:109) | $10.30 | $9.10 | MILLBURN → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 24256: f1aa26f26e064a6997a5b2faf3e5d0edb1925b14e47b4bedc9c4e09d3006d300 / p4 / 1 |
| Full planner diagnostic | Millburn (njt-rail:86) → Hoboken (njt-rail:63) | $9.10 | $10.95 | MILLBURN → SUMMIT (MNEG); SUMMIT → HOBOKEN (MNE) | 24382: ee4fc6412ec92a509f3c5f481c4581ea5a8fb286477b8c4dee26ccdf0e1ab0dc / p24 / 1 |
| Full planner diagnostic | Millington (njt-rail:87) → New York Penn Station (njt-rail:109) | $17.00 | $13.35 | MILLINGTON → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 24433: 91ad6c0656b98731a34f67ae963bfac684f6142dc75e64b1d97b03635691b74f / p6 / 1 |
| Full planner diagnostic | Montclair Heights (njt-rail:89) → New York Penn Station (njt-rail:109) | $9.40 | $7.85 | MONTCLAIR HEIGHTS → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 24622: 08836ef364cec8839e53a3d3ae5b05cc8e6436552469be51e003d77bd5a8f306 / p8 / 1 |
| Full planner diagnostic | Montclair State University (njt-rail:90) → New York Penn Station (njt-rail:109) | $9.40 | $7.85 | MSU → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 24806: 0d07b0cdd277b21f5364859bb183f201963ce88c2096e559bfa14261e9dc3121 / p12 / 1 |
| Full planner diagnostic | Montvale (njt-rail:91) → Newark Penn Station (njt-rail:112) | $9.75 | $11.55 | MONTVALE → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NJCL) | 24983: 9364ccc2355035b753af03bb2d12ec82d711f1c757aca057a71262a1880d6169 / p17 / 0 |
| Full planner diagnostic | Morris Plains (njt-rail:92) → New York Penn Station (njt-rail:109) | $18.25 | $14.30 | MORRIS PLAINS → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 25143: 871dabb664f0e04f8767383220efebc54444bd52863648f58b118557bb8b6b15 / p16 / 1 |
| Full planner diagnostic | Morristown (njt-rail:93) → New York Penn Station (njt-rail:109) | $17.00 | $13.35 | MORRISTOWN → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 25329: a24ae8135d98b11991bbb379a2fbf0127d7dec396bc91ec798c3aebad920bcaf / p18 / 1 |
| Full planner diagnostic | Mount Arlington (njt-rail:94) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | MOUNT ARLINGTON → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 25511: 7493643e9320fdc5ef90f9604b9060a1618845b358acb7ff47adfbbf9d8db9d1 / p20 / 1 |
| Full planner diagnostic | Mount Olive (njt-rail:95) → New York Penn Station (njt-rail:109) | $19.50 | $14.60 | MOUNT OLIVE → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 25667: de4cbc392b50c5f882412fa2697afffaafb2a965e649ce016ef635de757fae5c / p22 / 1 |
| Full planner diagnostic | Mount Tabor (njt-rail:96) → New York Penn Station (njt-rail:109) | $18.25 | $14.30 | MOUNT TABOR → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NEC) | 25830: 69d283c2c07ae354aefdc163bb5501ec4268703db3d2cb882f78a3c8e5dcdc4e / p24 / 1 |
| Full planner diagnostic | Mountain Ave (njt-rail:97) → New York Penn Station (njt-rail:109) | $9.40 | $7.85 | MOUNTAIN AVENUE → HOBOKEN (BNTNM); HOBOKEN → SECAUCUS LOWER LEVEL (PASC); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 26022: bec5659cce465b870835aec82af747cc7aaa13b1aa23fd8b2080ab4bb1705a5f / p26 / 1 |
| Full planner diagnostic | Mountain Lakes (njt-rail:98) → New York Penn Station (njt-rail:109) | $17.00 | $14.30 | MOUNTAIN LAKES → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 26206: b02850bf1edcb028139b21e30df539a64143485781e1cb0cf5f566e64a517579 / p28 / 2 |
| Full planner diagnostic | Mountain Lakes (njt-rail:98) → Newark Penn Station (njt-rail:112) | $13.35 | $14.30 | MOUNTAIN LAKES → DOVER (BNTN); DOVER → HOBOKEN (MNE); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEWARK PENN STATION (NEC) | 26209: b02850bf1edcb028139b21e30df539a64143485781e1cb0cf5f566e64a517579 / p31 / 2 |
| Full planner diagnostic | Mountain Lakes (njt-rail:98) → Hoboken (njt-rail:63) | $13.35 | $14.30 | MOUNTAIN LAKES → DOVER (BNTN); DOVER → HOBOKEN (MNE) | 26322: 59026244e3290597a533a6de390e603b9b2e5825f17847d76c4aa1c66c8650d8 / p16 / 0 |
| Full planner diagnostic | Mountain Sta (njt-rail:99) → New York Penn Station (njt-rail:109) | $8.75 | $6.60 | MOUNTAIN STATION → HOBOKEN (MNEG); HOBOKEN → SECAUCUS LOWER LEVEL (MNBN); SECAUCUS UPPER LEVEL → NEW YORK PENN STATION (NJCL) | 26373: e7cf47afc58e20206eafbfa14d88630304f6c0d30b64df6a152a5520c8c8fcfd / p30 / 1 |
| Full planner diagnostic | Mountain Sta (njt-rail:99) → Hoboken (njt-rail:63) | $6.60 | $10.95 | MOUNTAIN STATION → SUMMIT (MNEG); SUMMIT → HOBOKEN (MNE) | 26492: cd703c1cafb01fdccade4a01e16ad24698b2214a2394860b3755b062a6a10f46 / p18 / 1 |
| Direct (conditional overlap) | Secaucus Upper Level (njt-rail:145) → Newark Int'l Airport (njt-rail:110) | $17.50 | $17.25 | SECAUCUS UPPER LEVEL → NEWARK AIRPORT RAILROAD STATION (NJCL) | 27359: e4c3d73c32dfe782c8ab390a1580b96a160b9c4ed2d9a06ad5d1ecfddaec7936 / p23 / 0 |
| Direct (conditional overlap) | Secaucus Upper Level (njt-rail:145) → Hoboken (njt-rail:63) | $5.05 | $3.65 | SECAUCUS LOWER LEVEL → HOBOKEN (MNBN) | 27463: 7378b2f552372b7b562c6a319c1bb3fc71c22e304a6f940b515fbc5d92a1f4aa / p9 / 0 |

## Validation

- `corepack pnpm typecheck`: passed October 12, 2026.
- Separate Node checks: existing parser/mapping/guard checks, supplemental price/rail/endpoints checks, source-gate regressions and final-artifact provenance/complement checks. Commands and counts are in the README; these are not a Vitest pass.
- Source gate: direct 343/343 (100%) unconditional and 369/371 (99.46%) all official overlaps; guides 350/350. Full-planner/schedule diagnostics remain rejected. Every final price has accepted evidence with identical cents; the 23,175-pair JSON is the exhaustive sorted complement of 164 × 163.
- Offline regeneration from the request manifest is verified; no network during review. Limitations: unknown prices remain unknown, scalar schedule survey is partial, and the raw fields cannot settle ticket issuance/count or peak/off-peak semantics.
