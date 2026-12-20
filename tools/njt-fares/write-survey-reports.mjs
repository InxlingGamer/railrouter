// Offline reporting from the final gated database, never from API coverage.
import { readFile, writeFile } from 'node:fs/promises';
import { DIRECT_PLANNER_SOURCE } from './source-acceptance.mjs';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const summary = await json('tools/njt-fares/survey-summary.json');
const inventory = await json('tools/njt-fares/station-mapping.json');
const catalog = await json('tools/njt-fares/catalog-mapping.json');
const db = await json('config/fares/njt-rail.json');
const missing = await json('docs/reports/njt-fares-gaps-2026-10.json');
const evidence = await json('tools/njt-fares/quote-evidence.json');
const validation = await json('tools/njt-fares/source-validation.json');
const audit = await json('tools/njt-fares/cache-audit.json');
const sourceSurvey = await json('tools/njt-fares/source-survey.json');
const baselineSummary = await json('tools/njt-fares/result-summary.json');
const directGate = validation.sources[DIRECT_PLANNER_SOURCE];
const directAdded = summary.selectedBySource[DIRECT_PLANNER_SOURCE];
const allDisagreements = Object.entries(validation.sources).flatMap(([kind, v]) =>
  [...v.disagreements, ...(v.conditionedOverlap?.disagreements ?? [])].map(d => ({ kind, ...d })));
const names = new Map(inventory.stations.map(s => [s.id, s.name]));
const money = n => '$' + (n / 100).toFixed(2);
const count = n => n.toLocaleString('en-US');
const byDocument = {};
for (const row of Object.values(db.pairSources)) for (const index of Object.values(row)) {
  const source = evidence.records[index].source; byDocument[source] = (byDocument[source] ?? 0) + 1;
}
// Preserve the previous URL/date/status inventory; recompute accepted outcomes.
for (const item of sourceSurvey.ledger) {
  item.selectedPairs = Object.entries(evidence.sourceDocuments).filter(([, d]) => d.url === item.url)
    .reduce((n, [id]) => n + (byDocument[id] ?? 0), 0);
  if (/api\/graphql/.test(item.url)) item.outcome = `${directAdded} accepted direct single-train pairs; ${directGate.agreeingPairs}/${directGate.comparedPairs} unconditional official overlaps agree (100%). Official PDFs/guides win. Multi-leg totals rejected; full-planner diagnostic 511/768 and schedule 4/6 fail 99%. Introspection refused (400), no retry/bypass.`;
  else if (/RiderGuides/.test(item.url)) item.outcome = `${item.selectedPairs} selected ordered pairs; dated July 2026 adult one-way printed cells. Eight-guide set: 350/350 overlapping PDF pairs agree. Route/platform/airport conditions retained; no reverse inference.`;
  else if (/\/Fares\//.test(item.url) && item.requests) item.outcome = `${item.selectedPairs} selected ordered pairs; authorized current hub/ACRL chart. Named-table checks passed; Waterfront alternatives retained separately.`;
}
Object.assign(sourceSurvey, { responses: audit.allCachedRequests.responseRecords,
  amendment2Responses: audit.amendment2Requests.responseRecords,
  minimumStartIntervalSeconds: audit.amendment2Requests.minimumStartIntervalSeconds,
  requestAudit: 'tools/njt-fares/cache-audit.json', newRequestsThisReview: 0 });
await writeFile('tools/njt-fares/source-survey.json', JSON.stringify(sourceSurvey, null, 2) + '\n');
const sourceTable = sourceSurvey.ledger.map(s => `| [${decodeURIComponent(s.url.split('/').at(-1) || s.url).replaceAll('|', '/').slice(0, 90)}](${s.url}) | ${s.firstRequestedAt.slice(0, 10)} | ${s.statuses.join('/') || 'link only'} | ${s.outcome} |`).join('\n');
const selectedTable = Object.entries(summary.selectedBySource).map(([s, n]) => `| ${s} | ${count(n)} |`).join('\n');
const acceptanceTable = Object.entries(validation.sources).map(([s, v]) => `| ${s} | ${v.agreeingPairs}/${v.comparedPairs} | ${v.agreementPercent.toFixed(2)}% | ${v.accepted ? 'Accepted' : 'Evidence only'} |`).join('\n');
const pace = audit.amendment2Requests;
const hosts = Object.entries(pace.byHost).map(([h, n]) => `${h}: ${count(n)}`).join('; ');
const collectionNote = `The earlier run was interrupted once and resumed from cache. This review made **zero new requests**. The cache contains ${count(audit.allCachedRequests.responseRecords)} HTTP response records overall, including the original four PDFs, initial discovery and the historical webtickets 403. Amendment 2 contains **${count(pace.responseRecords)}** response records (${hosts}), from ${pace.firstRequestedAt} to ${pace.lastRequestedAt}: ${pace.startSpanSeconds.toFixed(3)} seconds (${(pace.startSpanSeconds / 60).toFixed(2)} minutes). The planner completed **${count(audit.planner.lookups)}/${count(audit.planner.expected)}** distinct ordered station-code lookups in ${count(audit.planner.responseKeys)} cached requests. The schedule source has **${count(audit.schedule.lookups)}/${count(audit.schedule.expected)}** lookups in ${count(audit.schedule.responseKeys)} requests; it was not exhaustively completed after failing validation. Alias lookups are not HTTP requests. Counts are cached response identities; failures with no response cannot be counted from this ledger.`;
const safeguards = `Sequential Node fetch used the honest User-Agent \`RailRouter fare survey (personal, non-commercial)\`, credentials omitted and manual redirects. Bulk requests held 16, later 32, supported GraphQL aliases. Median Amendment 2 request-start spacing: **${pace.medianStartIntervalSeconds.toFixed(3)} s**; p90 **${pace.p90StartIntervalSeconds.toFixed(3)} s**. Two early separate probe processes started **${pace.minimumStartIntervalSeconds.toFixed(3)} s** apart, violating the 1-second limit; the earlier run added a shared persistent post-response pace guard before bulk collection. Start timestamps alone do not prove finish-time pacing. Run one network collector at a time; the retained client waits at least one second after each response. All collection now defaults to cache-only. Never request webtickets, log in, purchase, enter payment flows, solve challenges, spoof credentials or rotate identities. Historical STOP.json and actual block guards remain. Amendment 2 HTTP statuses: ${Object.entries(pace.byStatus).map(([s, n]) => `${s}: ${n}`).join(', ')}; no actual access blocks in that pass. Schema introspection returned 400 and was not retried/bypassed. A Socrata HTTP 200 catalogue script label caused a documented false challenge detection; its original detector evidence remains cached.`;
const acrl = new Set(['njt-rail:9','njt-rail:2','njt-rail:38','njt-rail:56','njt-rail:8','njt-rail:71','njt-rail:28','njt-rail:124','njt-rail:126']);
const metro = new Set(['njt-rail:102','njt-rail:118','njt-rail:123','njt-rail:130','njt-rail:143','njt-rail:147','njt-rail:152','njt-rail:159','njt-rail:26','njt-rail:57','njt-rail:85']);
const hubs = summary.hubs.map(h => {
  const ids = [...new Set([...h.missingFromHub.map(r => r[1]), ...h.missingToHub.map(r => r[0])])].sort();
  return `### ${h.name}\n\n${h.missingFromHub.length} missing from this hub; ${h.missingToHub.length} missing to this hub.\n\n| Station | From hub missing? | To hub missing? | Reason |\n|---|---|---|---|\n` + ids.map(id => {
    const reason = acrl.has(id) ? 'The printed ACRL fares do not connect to this northern hub; mixed-agency planner totals are not one NJT ticket.' :
      metro.has(id) ? 'Hub PDFs refer to Metro-North tables without an amount. Guides and cached direct quotes do not cover this direction; connecting-trip totals are per-leg amounts. No reverse inferred.' :
      id === 'njt-rail:110' ? 'No printed fare or consistent direct single-train quote for this direction in the cache. Connecting-trip amounts are per leg; no reverse inferred.' :
      'No printed fare or consistent direct single-train quote for this direction in the cache. Trips needing a train change are priced per leg, not as one ticket; no reverse inferred.';
    return `| ${names.get(id)} | ${h.missingFromHub.some(r => r[1] === id) ? 'Yes' : 'No'} | ${h.missingToHub.some(r => r[0] === id) ? 'Yes' : 'No'} | ${reason} |`;
  }).join('\n');
}).join('\n\n');
const missingByOrigin = [...inventory.stations].sort((a, b) => a.name.localeCompare(b.name)).map(s => {
  const rows = missing.filter(r => r[0] === s.id); if (!rows.length) return null;
  const present = inventory.stations.filter(d => d.id !== s.id && db.fares[s.id]?.[d.id] !== undefined).map(d => d.name).sort();
  const destinations = rows.length > 60 && present.length < rows.length ?
    present.length ? `all other stations except ${present.join(', ')}` : 'all other stations' : rows.map(r => r[3]).sort().join(', ');
  return `- **${s.name}** → ${destinations}. (${count(rows.length)} missing ordered pairs.)`;
}).filter(Boolean).join('\n');
const gaps = `# NJ TRANSIT rail fares that remain unknown — October 12, 2026

For **164 compiled rail stops** (163 public station codes), there are **26,732 ordered station pairs**. The final accepted database has **${count(summary.found)} prices**; **${count(summary.missing)} remain unknown**. A → B and B → A count separately. Every unknown pair is listed once, sorted by origin ID and destination ID, in the [complete JSON list](njt-fares-gaps-2026-10.json).

“Unfindable” means a usable current adult one-way ticket price could not be established from the permitted public sources in this survey. NJT may sell a ticket for such a journey. Missing prices stay absent; no fare was guessed from zones, distance, another station, an old price or the reverse direction.

| Accepted source (overlaps counted once) | Ordered pairs |
|---|---:|
${selectedTable}
| Multi-leg planner totals and schedule scalars | 0 |

The four hub/Atlantic City PDFs supply 916 pairs. Eight dated rider guides add 113 pairs; their 350 overlapping PDF pairs agree exactly. The newly accepted direct single-train planner source adds **${count(directAdded)} pairs** and matches **${directGate.agreeingPairs}/${directGate.comparedPairs} (100%)** unconditional official PDF/guide fares. All ${count(summary.directPlanner.responsesWithDirect)} responses containing positive direct options give one consistent direct price. Official fares always win; direct quotes are stored only in the direction requested. Conditional overlaps and disagreements are listed in the [technical report](njt-fares-2026-10.md).

The main remaining gap is journeys between stations where neither end is a published hub and a change of trains is needed. NJT's planner prices these trips **per leg, not as one station-to-station ticket**, so those totals cannot fill the missing fare. For example, New Brunswick to Newark Penn returns $6.05 for a connecting itinerary ($0.00 on the first leg and $6.05 on the second), while the official ticket is $11.80. NJT's ticketing site sells point-to-point tickets but **blocks automated access with HTTP 403**; it was not requested again. Some gaps involve separate northern/Atlantic City networks, missing quoted directions in the cached search, or Secaucus's two levels sharing one station code. These are gaps in the permitted cached evidence, not a claim that NJT never sells the journey.

The supplied build is generation ${inventory.generation}. Kingsland, Monmouth Park and public-only Meadowlands have no compiled IDs; they are disclosed in the mapping/source files without invented keys. Amtrak-only stations are excluded; Philadelphia 30th St is retained for the officially priced Atlantic City line.

## Hub gaps

${hubs}

## Unfindable pairs grouped by origin

The origin itself is always excluded. Each line gives all missing destinations, or the complete list of exceptions when shorter. Secaucus's two compiled levels share one public station code; their level-to-level pairs remain unknown, not zero. All groups use the final accepted set.

${missingByOrigin}

## Sources tried

${collectionNote}

| Source (exact URL) | Checked | HTTP | Outcome |
|---|---|---|---|
${sourceTable}

The earlier discovery log notes an Exa index result followed by its free-service limit; those requests stopped. Web-index results were discovery only; no third-party price was used. Old hearing/proposal fares, undated conflicting airport webpage prices, bus/light-rail fares and UI defaults were excluded.

## What would close the gaps

- Ask NJ TRANSIT for the current adult one-way rail origin/destination tariff, effective July 1, 2026, including routing, Secaucus terminal changes, Waterfront Connection, airport access fees, and Metro-North stations. An OPRA request is one possible route; none was submitted.
- Obtain an official through-ticket fare source for journeys requiring a change of trains; planner per-leg totals cannot supply it. The blocked ticketing site was not retried.
- Obtain explicit printed fares for the missing directions; do not mirror one-direction guide tables.

${safeguards}

Independent Node parser/filter/gate and final-artifact checks are documented in the technical report.
`;
await writeFile('docs/reports/njt-fares-gaps-2026-10.md', gaps);
const rawExamples = audit.examples.map(e => `### ${e.label}\n\n${e.origin} → ${e.destination}; response \`${e.responseKey}\`, alias \`${e.alias}\`, itinerary ${e.itineraryIndex}, fetched ${e.requestedAt}. Trimmed original fields (null trailing endpoint marker omitted):\n\n\`\`\`json\n${JSON.stringify(e.raw, null, 2)}\n\`\`\``).join('\n\n');
const mismatchRows = allDisagreements.map(d => {
  const kind = d.kind;
  const record = evidence.records[d.evidence];
  const route = record.route?.map(l => `${l.from} → ${l.to} (${l.line})`).join('; ') ?? 'No route fields in cached scalar';
  return `| ${kind === 'public schedule API' ? 'Schedule' : kind === DIRECT_PLANNER_SOURCE ? 'Direct (conditional overlap)' : 'Full planner diagnostic'} | ${names.get(d.from)} (${d.from}) → ${names.get(d.to)} (${d.to}) | ${d.expectedCents.map(money).join('/')} | ${money(d.candidateCents)} | ${route} | ${d.evidence}: ${d.source} / ${d.alias} / ${d.itineraryIndex ?? '-'} |`;
}).join('\n');
const mapped = inventory.stations.map(s => {
  const c = catalog.mappings.find(c => c.id === s.id);
  return `| ${s.id} | ${s.name} | ${c.stationCode} | ${c.title} | ${s.publicStopId ?? '-'} | ${s.distanceMetres ?? '-'} | ${c.method}; ${s.reason ?? s.method} |`;
}).join('\n');
const report = `# NJ TRANSIT rail fare database — October 2026

The final database accepts **${count(summary.found)}/${count(summary.expected)} ordered pairs** from official current PDFs/guides and direct single-train planner itineraries. **${count(summary.missing)} pairs remain unknown**. Direct planner quotes add **${count(directAdded)} pairs**; multi-leg planner totals and schedule scalars remain rejected evidence only. The [gap report](njt-fares-gaps-2026-10.md) lists every missing destination by origin; its [JSON](njt-fares-gaps-2026-10.json) is the exact complement of the accepted map.

## Acceptance decision

| Source category | Agreeing / overlapping ordered official reference pairs | Exact agreement | Decision |
|---|---:|---:|---|
${acceptanceTable}

The direct source is defined by **exactly one route segment**, a positive literal price, and one shared price across every positive direct option in each response. It does not take options[0] and is never selected by matching an official price. All ${count(summary.directPlanner.responsesWithDirect)} responses with direct options are consistent; none were rejected for ambiguous prices or endpoint mapping. The existing station-code catalogue maps them to ${count(summary.sourceEvidenceCounts[DIRECT_PLANNER_SOURCE])} ordered compiled-stop pairs. The independent gate finds **${directGate.agreeingPairs}/${directGate.comparedPairs} unconditional official PDF/guide overlaps (100.00%)**, above the required 99%.

The ${directGate.conditionedOverlap.comparedPairs} overlaps with route/fee-conditioned official prices are compared separately: **${directGate.conditionedOverlap.agreeingPairs}/${directGate.conditionedOverlap.comparedPairs} agree**. Across all official overlaps, including those conditions, **${directGate.allOfficialOverlap.agreeingPairs}/${directGate.allOfficialOverlap.comparedPairs} (${directGate.allOfficialOverlap.agreementPercent.toFixed(2)}%) agree**, also above 99%. Two disagreements remain: Secaucus Upper → Newark Airport is planner $17.25 versus guide $17.50; Secaucus Upper → Hoboken is direct planner $3.65 versus the printed $5.05 Waterfront route. Both official prices and conditions remain selected; the planner never overwrites them. Every disagreement and response reference is listed below and in [source-validation.json](../../tools/njt-fares/source-validation.json).

Other gate rows compare unique ordered pairs against the original four-PDF floor. The full-planner row is a diagnostic of all returned options, retaining its 511/768 rejection; direct options are accepted only through the separate structural source. Every different candidate value counts, and duplicate trips cannot inflate agreement. Multi-leg quotes and schedule scalars remain rejected. Guides have zero PDF disagreements.

The previous 2,603/3,777 disagreement count compared canonical selections to other sources/routes, including candidate-versus-candidate differences. It was not an acceptance test. The rebuilt evidence-only comparison audit now has ${summary.discrepancies}/${summary.comparisons} differences after correcting the guide transcription/platform mapping and retaining previously excluded cross-system scalars as evidence. [source-disagreements.json](../../tools/njt-fares/source-disagreements.json) explicitly labels these ungated comparisons; its selected values are **not** the final accepted database. The independent PDF gate above controls acceptance. No value was altered to force source agreement.

## What the cached APIs actually price

The cached schedule frontend \`icDq1n9c.js\` labels \`fare.regularFare\` **One Way / Regular**, alongside Reduced and weekly/monthly/pass products. Thus it is intended as the regular/adult one-way display value, not a reduced fare or monthly pass. The selected \`getSchedule\` response is a scalar \`{regularFare,reducedFare,showMessage}\` for the requested station titles and date; it contains no route, ticket SKU or ticket-count contract. \`showMessage:false\` is not evidence of a single ticket. The UI also warns about SEPTA fare exclusions for Philadelphia journeys.

The planner frontend \`BPmRT0aT.js\` displays overall \`fare.regularFare\` and route-component \`fareDetails[].legregularfare\`. The former is the itinerary-level displayed amount; the latter is per-route fare accounting. The returned itinerary specifies actual rail boarding/alighting points and hubs. A zero component does not prove a separately issued free ticket, and one positive component does not prove a through ticket. Among ${count(audit.planner.eligibleRailItineraries)} rail-only returned itineraries, ${count(audit.planner.multiLegRailItineraries)} have multiple rail legs: ${count(audit.planner.multiLegWithOnePositiveComponent)} have one positive component and ${audit.planner.multiLegWithMultiplePositiveComponents} have several. Diagnostic component totals equal the displayed total in ${count(audit.planner.componentTotalsAgree)} cases and differ in ${count(audit.planner.componentTotalsDisagree)}; this arithmetic is **never used to generate a fare**.

For multi-leg journeys, the displayed total is **not a reliable station-to-station ticket price**: it may equal only one leg because another leg has $0.00. Those amounts remain rejected, with their raw fareDetails intact. Direct single-train itineraries avoid that connecting-leg accounting problem and pass the separate official-overlap gate. No peak/off-peak flag was requested or returned; October 12, 2026 at 10:00 AM is a trip-search input. No fare is calculated from component arithmetic.

### Schedule request shape

Anonymous POST \`https://www.njtransit.com/api/graphql/graphql\`, JSON \`{"query":"..."}\`:

\`\`\`graphql
{ getSchedule(origin: "Red Bank Station", destination: "Newark Penn Station",
  date: "10/12/2026") { fare { regularFare reducedFare showMessage } } }
\`\`\`

The cache returns \`{"fare":{"regularFare":"$14.30","reducedFare":"$6.20","showMessage":false}}\`. This documents the shape only, not acceptance. The planner uses \`getTripPlannerSchedule\`, \`travelMode:"CTR"\` (the published Rail Only option), \`timeOption:"D"\`, \`time:"10:00 AM"\`, \`accessible:false\`, \`maxWalkingDistance:"0.25"\`, \`minimizeTime:"T"\`; exact query functions and request-hash reconstruction are in collect-quotes.mjs and the README. No new query was made during this review.

## Four concrete raw planner examples

${rawExamples}

**New Brunswick → Newark Penn:** the raw fareDetails above gives an NEC legregularfare of **"0.00"** and NJCL legregularfare of **"6.05"**; regularFare is **"$6.05"**, versus the accepted official **$11.80** station-to-station ticket. This multi-leg quote stays rejected. Direct options for that pair quote $11.80 and do not overwrite the official fare.

The direct Secaucus response is $5.05 to Upper Level and is eligible for the separate direct source; the existing official price wins. Aberdeen–Secaucus–Hoboken–Newark Broad puts $17.95 on one component and zero on the others; Princeton Junction–New Brunswick–Jersey Avenue has two positive components ($6.60/$2.65). Both multi-leg examples stay rejected. Exact URL, requestedAt, SHA-256, alias and original fields are in [cache-audit.json](../../tools/njt-fares/cache-audit.json); body files stay ignored.

## Accepted printed fares and route conditions

The four original PDFs linked from [Adjusted Fares](https://www.njtransit.com/adjustedfares), effective July 1, 2026, contribute 916 pairs (844 hub + 72 ACRL). The existing ${baselineSummary.primaryChecks} named-table/ACRL checks have zero mismatches. Printed exception rows supersede the main grid within their own source; both originals remain in result-summary.json. The baseline trend audit checks ${baselineSummary.trends.patternChecks} GTFS patterns and changes no prices. Airport prices are absent from those four PDFs; dated guides and direct planner quotes supply them.

Eight rider guides have page-2 **Fares Effective July 1, 2026** adult one-way tables. All eight cached panels were visually rechecked. The previous NEC transcription used $7.85 for Elizabeth/North Elizabeth to New York; the actual printed cell is **$8.75**, also matching the hub PDF. It was corrected from the image, not scaled or forced. Secaucus in the NEC guide means **Upper Level**; the Main/Bergen guide means **Lower Level**, not both compiled platforms. Corrected guide total: 484 directed quotes, 350 unique overlapping floor pairs, 113 new pairs. The Montclair/Morris “Newark” column is Newark Broad Street, not Newark Penn. Merged chart cells are read directly; no zone arithmetic or reverse inference.

Waterfront fares in \`fareConditions\` explicitly require travel between Newark Penn and Hoboken on the Waterfront Connection rather than a Secaucus transfer. Hoboken-bound guide permission to use Secaucus at the same Hoboken fare is retained only in its printed direction, with the faregate-attendant requirement. Newark Penn ↔ Secaucus Lower has primary **$5.05 via Upper Level** and separate **$3.65 via Hoboken/Waterfront**. Hoboken ↔ Secaucus Lower has primary **$3.65 direct** and separate **$5.05 via Newark Penn/Waterfront using Upper Level**. Both directions retain their respective alternatives in \`conditionalFareAlternatives\`, with explicit route descriptions in \`fareConditions\`. Never choose a cheaper alternative without matching that route. Airport guide amounts include the printed $8.50 access fee; do not add it twice. Undated conflicting airport webpage prices ($17.25/$12.30) remain excluded.

There are ${summary.conditionalPairs} primary pairs with plain conditions, including the direct quote's boarding/alighting stations and line. Secaucus code 10 maps to both compiled levels; each direct condition preserves the actual quoted level. C18 must preserve/apply these conditions; this task does not edit consumers or routing. \`symmetric:false\`: the four PDFs explicitly say to/from; guides and planner quotes are stored only in their quoted direction, never mirrored. Self-fares are absent.

| Accepted source (disjoint) | Ordered pairs |
|---|---:|
${selectedTable}

## Collection, hosts and pacing

${collectionNote}

${safeguards}

All 59 printable-page PDF links, current combined/weekend timetable documents, dated guides, board/hearing/fare-change materials, tickets/legal/OPRA pages and NJ open-data searches were inventoried in the earlier survey. [source-survey.json](../../tools/njt-fares/source-survey.json) and the gap report preserve every exact URL, retrieval/link-inspection date and outcome. No current full station-pair tariff was found there; old fare-change documents were not scaled. The review used cached bytes exclusively.

## Provenance, reproduction and mapping

\`pairSources[from][to]\` indexes quote-evidence.json (committed gzipped as [evidence/quote-evidence.json.gz](../../tools/njt-fares/evidence/quote-evidence.json.gz)). Selected direct records contain sourceId \`njt-planner-direct\`, response source key, sha256, requestedAt, alias, itinerary index(es), quoted station codes, route and raw fareDetails. \`sourceDocuments\` also stores exact URL, request timestamp and body hash. All selected prices have accepted evidence with identical cents. Full-planner diagnostic and schedule records have \`accepted:false\`; multi-leg totals never enter \`fares\` or alternatives. \`fareAlternatives\` still references printed route permissions only. The accepted retrieval date is ${summary.retrievedAt}; survey completion is recorded separately in cache-audit.json.

The committed request manifest allows both ignored collected indexes to be reconstructed from raw cached responses with no network. Every query identity, response hash, alias and candidate amount is verified by the offline builder. Missing cache bytes fail rather than refetch. See the [README pipeline](../../tools/njt-fares/README.md). Probe/inspection/fallback scratch scripts were removed; reusable fetch/cache, extraction, parsers, mapping, source gate, audit and reporting remain. No new dependencies, package/core/web/pipeline changes or commit.

All **164/164 compiled stops** map to 163 public station codes. NY Penn remains njt-rail:109, Newark Penn njt-rail:112 and Hoboken njt-rail:63. The two Secaucus levels share code 10, but printed platform-specific fares remain separate. Public-only Kingsland/Monmouth Park/Meadowlands and aliases/null codes are disclosed in station-mapping/catalog-mapping/guide-fares rather than invented IDs. Original station matching uses documented name aliases and coordinates; original public-ZIP IDs are not substituted for the compiled API IDs. Table distances below are the recorded mapping coordinate checks, not fare inputs.

| Compiled ID | Station | Public code | Public title | ZIP stop ID | Coordinate difference (m) | Mapping |
|---|---|---|---|---|---:|---|
${mapped}

### Every unmapped printed PDF row

These four priced hub-chart rows are absent from the supplied compiled station set. Their printed values remain evidence only; no station ID is invented. The guide omissions are Kingsland (Main/Bergen) and Monmouth Park (NJ Coast Line), listed separately in guide-fares.json. No compiled NJT stop is unmatched.

| PDF | Printed label | Adult one-way | Reason |
|---|---|---:|---|
${baselineSummary.unmatched.map(r => `| ${r.chart} | ${r.label} | ${money(r.cents)} | No matching compiled station |`).join('\n')}

## Every remaining API-versus-PDF disagreement

The accepted guides and unconditional direct-source gate have none. Below are all ${allDisagreements.length} failing comparisons: 259 full-planner/schedule diagnostic records plus the two conditioned direct overlaps. The official value is retained, never used to repair the quote. Routes and evidence IDs make differences inspectable; complete originals are in source-validation.json and quote-evidence.json. Printed Secaucus route alternatives remain separate.

| Source | Ordered pair | PDF | API | Returned route | Evidence index / response key / alias / itinerary |
|---|---|---:|---:|---|---|
${mismatchRows}

## Validation

- \`corepack pnpm typecheck\`: passed October 12, 2026.
- Separate Node checks: existing parser/mapping/guard checks, supplemental price/rail/endpoints checks, source-gate regressions and final-artifact provenance/complement checks. Commands and counts are in the README; these are not a Vitest pass.
- Source gate: direct ${directGate.agreeingPairs}/${directGate.comparedPairs} (100%) unconditional and ${directGate.allOfficialOverlap.agreeingPairs}/${directGate.allOfficialOverlap.comparedPairs} (${directGate.allOfficialOverlap.agreementPercent.toFixed(2)}%) all official overlaps; guides 350/350. Full-planner/schedule diagnostics remain rejected. Every final price has accepted evidence with identical cents; the ${count(summary.missing)}-pair JSON is the exhaustive sorted complement of 164 × 163.
- Offline regeneration from the request manifest is verified; no network during review. Limitations: unknown prices remain unknown, scalar schedule survey is partial, and the raw fields cannot settle ticket issuance/count or peak/off-peak semantics.
`;
await writeFile('docs/reports/njt-fares-2026-10.md', report);
console.log(JSON.stringify({ coverage: summary.found, gaps: missing.length, listedApiPdfDisagreements: allDisagreements.length, sourceUrls: sourceSurvey.ledger.length }));
