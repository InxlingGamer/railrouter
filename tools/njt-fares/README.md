# NJ TRANSIT rail fares

## Tariff (since 2026-12, ADR-013)

NJ TRANSIT's own rail tariff now prices NJT rail. The tariff is **"Rail Fares effective 7-1-2026"**, released on 2026-12-02 in answer to a public-records (OPRA) request. It sits at `sources/njt-rail-tariff-2026-07-01.pdf` (SHA-256 `3258faffcf6ff6d97bc887df540d2d013a234d8bddc2c0663ca885c2abad1dac`; author metadata blanked, text unchanged). The response letter is not committed.

- `tariff/make-tariff.py` writes `config/fares/njt-tariff.json` from the PDF. It needs Python 3 and Poppler's `pdftotext`; there is no network access.

  ```bash
  python3 -I tools/njt-fares/tariff/make-tariff.py tools/njt-fares/sources/njt-rail-tariff-2026-07-01.pdf config/fares/njt-tariff.json
  ```

  It reads:
  - the hub tables (pages 1–3, adult one-way by zone);
  - Table 4 (page 4, matched to columns by word position, including the Princeton row and column).

  The exception, Atlantic City and NJT–MTA rows (pages 6–19) and the **station zones** are written in the script itself:
  - the rows are copied from the page text;
  - the zones were read by eye from pages 1 and 3.

  Re-running it must reproduce the committed config byte for byte.
- Stations are named `njt-rail@<RailData code>`, so NJT's renumbering doesn't matter (ADR-012).
- Every fare in the tariff applies both ways. A row with a fourth element (`"waterfront"`, `"secaucus"`) applies only on that route.
- `data:build` (`packages/pipeline/src/compile/fares.ts`) compiles the tariff into `fares.json` (`njtRail.tariff`). It **fails** if any collected fare in `config/fares/njt-rail.json` differs from the tariff's price for that pair and route. At adoption all 3,491 comparable pairs agree.
- `src/tariff-gaps.ts` writes the coverage and gap report (`docs/reports/njt-fares-gaps-<YYYY-MM>.{md,json}`):

  ```bash
  corepack pnpm exec tsx tools/njt-fares/src/tariff-gaps.ts [network.json.gz] [YYYY-MM]
  ```

  Without arguments it reads `data/build`.

**Refresh (every July 1, +3 %):** file a records request in May for the tables effective July 1, "in the same form as the 2026 release". Then:
1. Commit the new PDF next to the old one.
2. Point the script at it and re-check the zones against pages 1 and 3.
3. Bump `effectiveFrom`.
4. Run `data:build`.

The gate then compares the new tariff with the collected fares. Those are the July 2026 prices, so a new tariff will disagree with all of them: replace or retire `njt-rail.json` in the same change, and record that in the ADR.

## Collected fares (C17, 2026-10)

These were the only NJT fares before the tariff. They now fill pairs the tariff doesn't price (e.g. Newark Airport) and serve as the build gate.

The final database has **3,557 / 26,732 ordered compiled-stop pairs**: 916 from official hub/ACRL PDFs, 113 additional dated-guide pairs and **2,528 direct single-train planner pairs**. **23,175 pairs remain unknown.** Multi-leg planner totals and schedule scalars stay rejected evidence. See [technical report](../../docs/reports/njt-fares-2026-10.md), [gap report](../../docs/reports/njt-fares-gaps-2026-10.md) and its exhaustive JSON.

## Acceptance rule

A source must establish adult one-way prices and standard or explicitly recorded routing. Its candidate set must agree to the cent on at least **99% of unique overlapping ordered official reference pairs**. Every different candidate value counts; duplicate trips cannot inflate agreement.

**NJT trip planner — direct single-train itineraries** is a separate structural source: inspect every option with exactly one route segment and a positive price, require all such options in a response to share one price, then verify requested endpoints and map station codes using the existing catalogue. A conflicting response contributes no direct fare. This subset is defined without looking at official prices. Legacy cache `cents`/`options[0]` is diagnostic only; the builder reparses all hashed raw itineraries. Official PDFs/guides always win; direct prices only fill missing ordered pairs. No reverse is inferred.

| Source | Exact official reference agreement | Accepted? |
|---|---:|---|
| Eight current rider guides | 350/350 (100%) | Yes, printed directions/conditions only |
| Direct single-train planner subset | 343/343 (100%) unconditional; 369/371 (99.46%) including conditions | Yes, only where an official fare is absent |
| Public schedule API | 4/6 (66.67%) | No |
| Full Rail Only planner (all-option diagnostic) | 511/768 (66.54%) | No; direct subset assessed separately |

`source-acceptance.mjs` implements structural selection and the 99% gate. All 2,769 responses with direct options give one price, mapping to 2,899 compiled-stop pairs. Of those, 371 already have official prices. The unconditional 343/343 overlap matches; conditioned overlap matches 26/28. Secaucus Upper → Newark Airport is $17.25 versus guide $17.50; Secaucus Upper → Hoboken is $3.65 versus printed $5.05 via Waterfront. Official fares and conditions stay selected. `source-validation.json` lists these two disagreements and the 259 rejected all-option/schedule diagnostic comparisons. The guide set has zero remaining PDF disagreements after its image-confirmed transcription/platform correction.

## Clear offline pipeline

Run from the repo root. Dependencies are already present; no new package or runtime dependency is needed. These commands have **no network fallback**. They require the ignored original `.bin`/`.json` responses, eight guide `.txt` extracts, `data/build` and its per-route timetable files. Do not refetch missing cache entries; report missing inputs.

```powershell
# Map the cached anonymous catalogue to the supplied compiled build.
node tools/njt-fares/map-catalog.mjs

# Hash-check/reparse four original PDFs; create their source-check summary only.
node --loader ./tools/njt-fares/loader.mjs tools/njt-fares/src/parse-cached-pdfs.ts
node --loader ./tools/njt-fares/loader.mjs tools/njt-fares/src/build-pdf-result.ts

# Read dated, visually checked guide-cell transcriptions and validate hashes/text.
node --loader ./tools/njt-fares/loader.mjs tools/njt-fares/src/parse-guides.ts

# Restore ignored pair-response indexes from committed request identities + cache.
node tools/njt-fares/recover-quote-cache.mjs

# Gate sources, write accepted fares, complete evidence and exact missing complement.
node --loader ./tools/njt-fares/loader.mjs tools/njt-fares/build-survey-result.mjs

# Audit all request metadata and raw fare components, then regenerate both reports.
node tools/njt-fares/audit-cache.mjs
node tools/njt-fares/write-survey-reports.mjs
node tools/njt-fares/verify-result.mjs
```

`request-manifest.json` records ordered code pairs for every cached HTTP quote request. `recover-quote-cache.mjs` reconstructs the exact query/hash, validates response bytes, and recreates both `data/njt-fares/collected-*.json` indexes without fetching. The builder checks that manifest/build/station identities match. Parser output and accepted config regeneration are deterministic; reported measured runtimes can vary.

`src/build-pdf-result.ts` now writes **only result-summary.json**, not the final config/report. The final writer is `build-survey-result.mjs`; final report writer is `write-survey-reports.mjs`. Do not reuse an older PDF-only writer over the final deliverables. One-off probe/inspection/fallback scripts and the retired blocked-result writer have been removed.

For guide text extraction, use `pdftotext -layout` on the already cached `.bin` files (Poppler; never a network fetch). `src/guide-tables.ts` records direct printed cells and merged station groups; amount presence checks alone cannot prove the column association. Recheck cached images if changing a transcription:

```powershell
powershell -NoProfile -File tools/njt-fares/render-cached.ps1 -UrlPattern RiderGuides -PageNumber 2 -Width 3000
```

All eight full guide fare panels were visually rechecked in this review. Four original PDFs use the existing built-in FlateDecode/ToUnicode/grid parser, explicit Adult OW and printed exception rows. `src/extract-cached-pdfs.ts` emits original PDF layout/text for inspection. `src/inventory.ts` can recheck the original public ZIP mapping using existing cached feed files; it never treats numeric IDs shared between feeds as identity proof.

## Delivered schema and route restrictions

- `fares[fromId][toId]`: dollars, literal published adult one-way value from an official PDF/guide or direct single-train response. No diagonal, inferred reverse, zone arithmetic, percentage scaling or neighbour interpolation.
- `pairSources[fromId][toId]`: zero-based record index in **quote-evidence.json**. Every selected record is accepted evidence with identical integer cents. Direct records include sourceId `njt-planner-direct`, response source key, `sha256`, `requestedAt`, station codes, alias, selected itinerary index and all consistent direct itinerary indexes.
- `quote-evidence.json.sourceDocuments[sourceId]`: exact URL, requestedAt/retrievedAt, SHA-256, printed document/direction or API query kind. Records retain printed cell or GraphQL itinerary, raw fareDetails and route. Only separate direct-source API records can have `accepted:true`; full-planner/schedule diagnostics and multi-leg records stay false.
- `fareConditions[fromId][toId]`: plain route/fee requirements. Waterfront fares require the rail connection between Newark Penn and Hoboken, rather than a Secaucus transfer. Guide permission for the same Hoboken price via Secaucus applies **toward Hoboken only**, with the printed faregate-attendant requirement. Guide airport amounts include the $8.50 access fee. Direct conditions preserve the actual quoted endpoints and line; use the quoted total without adding leg fares or airport fees. Both Secaucus compiled levels map to public code 10, so the quoted level must be respected when applying a direct price.
- `conditionalFareAlternatives[fromId][toId]`: explicit differently priced PDF route variants, each `{fare,condition,pairSource}`. Newark Penn ↔ Secaucus Lower has primary $5.05 via Upper Level and separate $3.65 via Hoboken/Waterfront. Hoboken ↔ Secaucus Lower has primary $3.65 direct and separate $5.05 via Newark Penn/Waterfront using Upper Level. The relevant `fareConditions` names both routes; apply only the matching one. These are separate published prices, never “take the cheapest.”
- `fareAlternatives`: printed evidence indexes for differing route prices or same-price route permissions. **No API records** appear here. Accepted overlapping guide records need not be selected to document another valid route.
- `source-disagreements.json`: evidence-only comparisons reproducing ungated canonical selection, including API-vs-API/route differences. These `selected` values are **not accepted config prices**. Use `source-validation.json` for the authoritative PDF agreement gate.
- `symmetric:false`: four PDF sets explicitly say to/from; guides without reciprocal wording contribute station → terminal only. Planner quotes are independently requested directions only, never mirrored.
- `coverage:"hubs"`: original floor tag; `pairCoverage` states the final 3,557 found / 23,175 missing / 26,732 expected and PDF/guide/direct-source scope.
- `gap-reasons.json` and the report JSON are generated from the **final accepted set**. Every absent ordered pair appears once, sorted by origin ID then destination ID, with actual names and a reason.

**C18 must preserve route and airport-fee semantics before applying a fare to an itinerary.** This work changes no consumer, core model or routing code. All 164 compiled stops map to 163 public codes; both Secaucus levels use code 10 but printed platform fares stay distinct. NY Penn is njt-rail:109, Newark Penn njt-rail:112, Hoboken njt-rail:63. No IDs are invented for public-only Kingsland, Monmouth Park or Meadowlands; exclusions/aliases are in the mapping/source artifacts.

## What API fields mean (and do not establish)

Anonymous POST `https://www.njtransit.com/api/graphql/graphql`, Content-Type application/json, body `{"query":"<query>"}`. Cached frontend assets publish the supported station-title and MM/DD/YYYY conventions; numeric catalogue codes are not schedule-origin strings.

```graphql
{ getSchedule(origin: "Red Bank Station", destination: "Newark Penn Station",
  date: "10/12/2026") { fare { regularFare reducedFare showMessage } } }
```

Cached response: `{"data":{"getSchedule":{"fare":{"regularFare":"$14.30","reducedFare":"$6.20","showMessage":false}}}}`. The frontend labels regularFare “One Way / Regular.” This identifies display intent, not an applicable route or a one-ticket contract.

```graphql
{ getTripPlannerSchedule(origin: "Aberdeen Matawan Station",
  destination: "Newark Broad Street Station", timeOption: "D",
  date: "10/12/2026", time: "10:00 AM", accessible: false,
  travelMode: "CTR", maxWalkingDistance: "0.25", minimizeTime: "T") {
    fare { regularFare fareDetails { route routeType sign legregularfare } }
    legs { routeType route onStopDescription offStopDescription sign }
  } }
```

`regularFare` is the displayed itinerary amount; `legregularfare` is a route-component amount. Multi-leg totals are not station-to-station ticket prices. **New Brunswick → Newark Penn** has NEC `legregularfare:"0.00"` plus NJCL `legregularfare:"6.05"`, and `regularFare:"$6.05"`, while the official fare is **$11.80**. This quote is rejected. Some other trips have several positive components. No component arithmetic creates a stored fare. Four raw examples and frontend snippets/hashes are in cache-audit.json and the technical report. Direct single-train options avoid connecting-leg accounting and pass their separate source gate. Search time/date are inputs, not peak/off-peak fare conditions.

`plannerQuotes` is an evidence filter, **not acceptance**: positive literal cents, all legs and components type C and in the NJT rail allow-list, no Bus headsign, no PATH/SEPTA/subway/light rail. Exact boarding/alighting endpoint checks follow. A mixed itinerary scalar cannot prove a complete NJT ticket; schedule cross-system exclusions are marked even though original amounts remain as evidence.

## Request history and safety

This review made **0 new requests**. The earlier run was interrupted once, then resumed using cache. cache-audit.json counts **1,416 total cached HTTP response identities**, including the historical webtickets 403; **1,410 belong to Amendment 2** (www.njtransit.com 1,318; content.njtransit.com 89; data.nj.gov 3). Amendment 2 start span 5,841.109 s, median start interval 3.359 s, p90 5.427 s. Two early separate probes started 0.726 s apart: this violated the requested pace and was fixed before bulk collection with the shared pace guard. Do not claim that probe pair complied or that start timestamps prove response-finish intervals. Planner: 26,406 distinct directed code pairs / 1,045 HTTP requests; schedule: 6,094 / 203, partial and failed validation. Counts exclude unrecorded failures with no response.

All raw response bodies are ignored under data/njt-fares. GET key = SHA-256 of `JSON.stringify({url})`; POST key = SHA-256 of `JSON.stringify({url,body:JSON.stringify({query})})`. `.json` metadata records method, URL, actual request time, status, content type, location, byte count, body SHA-256 and blocked flag. Tokens/cookies/credentials/environment files are never read or stored. Cache hits hash-check and do not refetch.

The reusable survey client defaults to **cache-only**; missing cache fails. Historical STOP.json stays intact and webtickets is always forbidden. Actual 401/403/429/challenge/login/payment redirections create SURVEY-STOP.json and stop subsequent uncached requests. A refused introspection operation was not retried. The retained original PDF client permits only the four exact PDF URLs around the historical ticketing stop and has its own PDF stop guard; do not run its downloader during offline reproduction.

No further collection is needed to reproduce this result. For a separately authorized public-source survey, `NJT_FARES_ALLOW_NETWORK=1` enables the retained survey client; run **one collector process at a time**, at least 1 s after every response, same honest User-Agent, no login/cart/payment/identity/proxy/challenge workaround. `discover-documents.mjs`, `discover-endpoints.mjs`, `discover-more.mjs` are reusable source inventories; `collect-quotes.mjs` retains the exact supported query functions. Never refetch cached responses or change batching/identity to evade a refusal. New source quotes remain subject to the same semantic/99% gate, not automatic merge acceptance.

## Validation

```powershell
node --loader ./tools/njt-fares/loader.mjs tools/njt-fares/src/self-test.ts
node tools/njt-fares/test/self-test-quotes.mjs
node tools/njt-fares/test/source-acceptance-checks.mjs
node tools/njt-fares/verify-result.mjs
corepack pnpm typecheck
corepack pnpm exec vitest run tools/njt-fares/src/checks.test.ts tools/njt-fares/test/fare-parser.test.ts tools/njt-fares/test/source-acceptance.test.ts
```

Independent Node checks: **22 parser/mapping/guard + 25 price/rail/endpoints + 10 source-gate + 10 final-artifact = 67 passed**. Source tests exercise direct options after a misleading first multi-leg itinerary, ambiguous direct prices, positivity, the 99% boundary, duplicates and direction. Final checks independently hash/reinspect every selected direct response, verify ordered provenance and official priority, reject multi-leg/schedule diagnostics, and verify route variants and the exhaustive gap complement. Synthetic fixtures stay under test/fixtures, never imported by production.

## Committed evidence
`quote-evidence.json` (~23 MB) and `gap-reasons.json` (~9 MB) are regenerated by the pipeline from the local cache and are gitignored. Gzipped snapshots matching this database are committed in `evidence/`; to inspect them, `gunzip -k tools/njt-fares/evidence/*.gz` and move the files up one level.
