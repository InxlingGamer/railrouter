# Performance reports

Run from the repository root after installing dependencies:

- `corepack pnpm --filter @railrouter/web build`
- `corepack pnpm js-budget` — gating initial script/preload gzip budget, 127 KiB.
- `corepack pnpm bench` — current `data/build` generation, tomorrow's New York service day,
  nine fixed OD pairs, three times, depart and arrive-by, three measured repetitions after warmup.
  Reports p50/p95/max including independent validation, excluding bundle loading. Empty results
  are counted, not treated as speed successes without disclosure. No performance threshold.
- `corepack pnpm --filter @railrouter/web lighthouse` — mobile Lighthouse report against a
  temporary local static server and the installed Playwright Chromium. Reports scores,
  LCP, TBT, and transferred JS; always exits successfully, including setup/audit failures.

Both performance reports append Markdown to `GITHUB_STEP_SUMMARY` when set.
They never request the production realtime relay or NJ Transit. Engine data comes from disk;
the browser server sends `connect-src 'self'` even on worker scripts.

## Exact results and CPU profiling

Before changing engine code, capture full canonical `PlanResult` objects (including legs, time
provenance, labels, rejections and status). Pick available dates from `data/build/manifest.json`:

```sh
corepack pnpm bench --dates=20261013,20261017 --snapshot=tools/bench/artifacts/before.json --profile=tools/bench/artifacts/before.cpuprofile --report=tools/bench/artifacts/before.md --repetitions=5
# After each engine change, using the same bundles, config and dates:
corepack pnpm bench --dates=20261013,20261017 --check=tools/bench/artifacts/before.json --profile=tools/bench/artifacts/after.cpuprofile --report=tools/bench/artifacts/after.md --repetitions=5
node tools/bench/profile-report.mjs tools/bench/artifacts/before.cpuprofile
node tools/bench/profile-report.mjs tools/bench/artifacts/after.cpuprofile
```

`--snapshot` / `--check` require at least two distinct dates including a weekend. All nine OD
pairs, both modes and all three clocks run for every date (108 queries for two dates). Array
order is preserved; object keys are sorted; non-finite margins retain their numeric identities.
Equality is a byte comparison, with a SHA-256 digest for auditing. A mismatch fails the command;
revert the engine change. Snapshots record the unmeasured run's full result per query. Timing
includes independent validation; loading and JSON serialization are excluded. Profiling uses
Node's inspector at 1 ms intervals for warmups and measured planning only. Reports show sampled
self CPU by file and function; they do not measure inclusive time or phone performance.

`artifacts/` is ignored. Preserve the original snapshot for the reviewer's comparison; only
generate a new baseline before an optimization, never to make a failed check pass.

If Windows sandboxing blocks tsx/esbuild with `spawn EPERM`, replace `corepack pnpm bench` with
`node --experimental-transform-types tools/bench/engine-bench.ts` (Node 22.22+, same options).

## Browser gates

`corepack pnpm --filter @railrouter/web exec playwright install chromium` then
`corepack pnpm e2e` (or `corepack pnpm --filter @railrouter/web e2e`) runs the real static export.
Desktop is 1280×800; mobile is 390×844 with touch. Both run light and dark; the larger offline
cache test runs once per viewport in light. All tests use actual compiled timetables, runtime
New York dates and accessible role/text locators. Relay requests and all external origins are
aborted before navigation; the server's CSP backs this up for service worker requests.
There are no fabricated live payloads or exact journey-time assertions.

E2E names end in `.e2e.ts` so Vitest does not collect them. Axe scans the start page, results,
timeline and other states in each viewport/theme and fails on any finding, whatever its impact. HTML reports, traces,
screenshots and complete axe JSON are saved under `apps/web/e2e/` in ignored report folders.
Tests use isolated contexts and two workers, a ten-minute overall deadline and one retry
in CI only. The offline test waits for SW saved-date status before disconnecting; it chooses
a published but unsaved day from the real manifest rather than bypassing the date bounds.
