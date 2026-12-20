# Local OTP cross-check (C15)

This tool prepares five rail-only GTFS inputs, builds a local OpenTripPlanner graph, and compares walking durations and earliest arrivals with the current RailRouter bundle. It never changes configuration, contacts NJT APIs, deploys anything, or imports fixtures into reports. All downloads, graphs, response caches and reports are ignored under `data/otp/`.

## Setup and run

Run from the repository root. Use Node 22+, Java 25, and the copied `data/raw/*.zip` and `data/build/manifest.json`. Install dependencies first:

```powershell
corepack pnpm install
# Only if esbuild postinstall is blocked by spawn EPERM:
corepack pnpm install --ignore-scripts

corepack pnpm exec tsx tools/otp-check/setup.ts --download
corepack pnpm exec tsx tools/otp-check/setup.ts --prepare --date 20261013
corepack pnpm exec tsx tools/otp-check/setup.ts --build --date 20261013
corepack pnpm exec tsx tools/otp-check/setup.ts --serve
```

Leave the last command running. In another terminal:

```powershell
corepack pnpm exec tsx tools/otp-check/walks.ts
corepack pnpm exec tsx tools/otp-check/arrivals.ts
corepack pnpm typecheck
corepack pnpm test
```

Stop the local server with Ctrl+C when finished. `--date YYYYMMDD` is optional: reports reuse the prepared graph's date; first preparation chooses a weekday in the bundle with complete D-1/D/D+1 coverage. The example date is Tuesday in the supplied October 2026 generation; change it for another bundle. All clock resolution uses the core New York wall-clock helpers, and agency GTFS times above 24h are preserved. Rerun prepare/build after changing the bundle or date. Do not start a second server on the same port.

### Fallback when esbuild can't spawn

If `tsx` itself fails because esbuild cannot spawn, the supplied in-process TypeScript loader uses the already installed TypeScript dependency. It reads package files without changing or compiling them to disk:

```powershell
node tools/otp-check/run.mjs setup --download --prepare --date 20261013
node tools/otp-check/run.mjs setup --build --date 20261013
node tools/otp-check/run.mjs setup --serve
# In another terminal:
node tools/otp-check/run.mjs walks
node tools/otp-check/run.mjs arrivals
node tools/otp-check/run.mjs self-test
```

`self-test` runs 12 Node assertion checks for ZIP/CSV round-trip, thresholds, sampling, endpoints, walking caps and the memory guard. They also run as Vitest tests when the environment permits it. A Vitest `spawn EPERM` before collection is a blocked check, not a pass. On some Windows setups both the normal worker pool and `--pool=threads --maxWorkers=1 --minWorkers=1` were blocked; run the full suite outside it.

If Java spawning is blocked, run the prepared graph commands directly from a normal terminal (the memory guard still must pass; do not bypass a low-memory refusal):

```powershell
node -e "const n=require('os').freemem()/2**30; console.log(n.toFixed(2)+' GiB free'); if(n<6) process.exit(1)"
# Prefer setup --build: it writes success fingerprints only after a successful build.
node tools/otp-check/run.mjs setup --build --date 20261013
# Equivalent Java invocation after setup has written build/router/OTP configs:
java -Xmx4G -XX:ActiveProcessorCount=2 -jar data/otp/otp-shaded-2.10.0.jar --build --save data/otp/graph
java -Xmx4G -XX:ActiveProcessorCount=2 -jar data/otp/otp-shaded-2.10.0.jar --load --serve --bindAddress 127.0.0.1 data/otp/graph
```

Use the jar filename recorded in `data/otp/release.json` if a newer stable 2.x release is downloaded. A manual Java build does not create `built.json`; rerun `setup --build` in a normal terminal to establish the verified fingerprints before running reports. The supported GraphQL request shape was verified with stable **2.10.0**, selected from GitHub's release API. Later versions may require adapting the client; failures are reported explicitly.

## Memory and downloads

`--build` checks `os.freemem()` immediately before starting Java and refuses below **6 GiB**. Java always uses **`-Xmx4G`**, with two active processors to bound parallel work. Downloading/preparing does not build a graph. Java native memory adds to its heap: avoid running a build alongside another OTP server. This physical-memory check does not measure Windows commit headroom.

Node `fetch` downloads the latest stable 2.x shaded jar and the **BBBike NewYork metro PBF**, not a state extract. The observed PBF was 153,208,110 bytes (146.1 MiB), within a hard 150 MiB streaming cap; an enlarged future download is refused. Its published rectangle is longitude −74.36…−73.67, latitude 40.48…40.96, covering the curated walking complexes. Outer NJ/Long Island stations can still be used as exact transit-stop endpoints, but their street transfers may be missing. Existing files are reused; delete only the particular ignored download if refreshing it. Release and PBF hashes/provenance are recorded in `release.json` and `osm.json`. No PowerShell HTTPS or curl is used.

The graph imports only the three service dates used by the engine for the chosen query date. This keeps the build small. The supplied graph built in about 73 seconds, with 1,330 transit stops and 906 patterns. Build time and memory needs can change with newer inputs.

## Feed fidelity

Preparation imports the pipeline's `loadFeed`, `tripsOn`, `rebaseFeed` and ZIP reader. It applies allow-lists from `agencies.json` and narrows types to **0/1/2/113**. NJT type 113 is exported as OTP type 2. Sources come from each day's manifest, including the rebased HBLR developer feed or subway fallback if selected. Raw ZIP hashes must match the network's feed hashes; stale copied feeds cause a refusal.

Every exported trip instance, stop occurrence, time and pickup/dropoff flag is compared with both the selected raw source and decoded bundle. The bundle can omit occurrences; the export follows those same omissions. Dates become explicit calendar exceptions; OTP trip IDs have a `~YYYYMMDD` suffix and `prepared.json` maps them back to the original identities. Source fetch timestamps and hashes are retained there. ZIPs are deterministic and written using Node's zlib, without adding dependencies.

Shapes, pathways, frequencies, raw transfer shortcuts and block interlining are omitted. OTP derives physical transfer routes independently from OSM. The current pipeline's normalized trips/bundles do not route frequency service or block continuations; exporting raw block IDs, sometimes NJT train numbers, could introduce stay-seated connections absent from our engine. These exports compare the compiled service, not an unfiltered GTFS union. Full independent feed-import validation is a separate task.

Reports check GTFS input, OSM, graph and preparation fingerprints; the local API must expose exactly the five expected rail namespaces. Start the server using the supplied setup command so the served graph matches those fingerprints. `--endpoint http://127.0.0.1:PORT/otp/gtfs/v1` can select another local port. External endpoints are rejected. Responses are cached by graph/config/query identity with fetch timestamps; `--refresh` reruns queries.

Restart the server after any graph or router configuration change; disk fingerprints alone cannot identify a different graph already loaded by another process on the same port.

## Reading the reports

**`data/otp/walks-report.md`** expands every curated definition into all platform combinations, both directions. The supplied config has **20** definitions, not the brief's 21. A second table checks the 30 longest inferred undirected links in Penn/Herald Sq/Times Sq/Fulton/WTC/Newark Penn/Secaucus/Hoboken, both ways. The compiler calls inferred sources `estimate`; the report labels them inferred.

There are only seven inferred undirected links entirely within these named complexes; most internal links have source `feed`. The top-30 table therefore includes inferred street links incident to them and shows both complex names.

Durations/distances come from OTP walking-only requests at its default **1.35 m/s**, explicitly set for reproducibility. A walk is too optimistic if OTP is **more than 20% OR more than 60 seconds longer**; shorter uses symmetric thresholds. Candidate increases are rounded up to 30 seconds and proposed for manual review only. OSM often lacks mezzanines, fare gates, stairs, deep platforms and correct entrances. OTP may snap to a street or route outside. A shorter OTP walk is never sufficient evidence to reduce an interior walk. Coincident or trivial endpoint coordinates can return `WALKING_BETTER_THAN_TRANSIT` with no route; those remain unavailable, never fabricated as a zero-second walk.

**`data/otp/arrivals-report.md`** uses 60 directed OD pairs × three weekday clocks. Four priority pairs lead the sample; the other 56 come from a seeded xorshift generator (`15015`) over complexes with active service. Disconnected rail networks and sparse service are intentionally retained. The sample is saved in `arrival-sample.json`.

The engine runs in Node and independently validates every returned itinerary. Both planners get a 2h departure window, max 4 transfers, and 15m per transfer walk. OTP precomputes transfers to 15m; returned walk durations are checked again. OTP access/egress is disabled by `accessEgress.maxDuration: 0s` and every combination of exact platform endpoints is queried, matching the engine's free choice within a complex. Any remaining access/egress, off-complex endpoint or over-cap walking alternative is discarded and counted. This avoids comparing a street origin with a station origin. Deprecated `maxWalkDistance` is not used because OTP 2.x ignores it.

OTP's **300-second transfer slack is added to walking**. RailRouter's floor is a maximum with its walk+120/240 and pair rules, so OTP can be later even when RailRouter is valid. Every earlier engine result remains flagged, as the brief requests. Later differences above 2 minutes are exempted only when a stricter rule demonstrably prevents OTP's path and an independently validated diagnostic reroute reproduces its earlier arrival after relaxing only those edges. This handles missed-train headways rather than subtracting a misleading sum of reserved seconds.

Agreement is **within ±120 seconds among searches with two compatible routes**. Earlier arrivals below that tolerance still receive flags. Both-no-route and unavailable/incomparable rows are excluded from the agreement denominator. All differences above 2 minutes, earlier flags, missing-route flags and unavailable cases include both itinerary summaries. Debug itinerary filtering retains candidates inside the window; this oracle comparison is not proof of optimality or a clean engine-bug count. Outer street coverage, transfer topology, OTP pruning and slack semantics can explain disagreements.

Raw results are in `walks-results.json`/`arrivals-results.json`, and raw queries/responses under `responses/`. Reports return exit code 1 if comparisons are unavailable/incomparable; detected disagreements alone do not fail this investigative task. Report generation remains complete and its limitations visible.

## References

- [OTP 2.10 build configuration](https://docs.opentripplanner.org/en/v2.10.0/BuildConfiguration/)
- [OTP 2.10 route defaults and slack semantics](https://docs.opentripplanner.org/en/v2.10.0/RouteRequest/)
- [OTP 2.10 GTFS GraphQL schema](https://github.com/opentripplanner/OpenTripPlanner/blob/v2.10.0/application/src/main/resources/org/opentripplanner/apis/gtfs/schema.graphqls)
- [BBBike NewYork metro extract](https://download.bbbike.org/osm/bbbike/NewYork/) and [published bounds](https://download.bbbike.org/osm/bbbike/NewYork/NewYork.poly)
