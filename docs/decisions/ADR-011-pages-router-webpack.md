# ADR-011: Pages Router and webpack build for the web app (first-load JS)

**Status:** accepted (2026-10-20) · **Supersedes:** the "Next.js App Router" line in `docs/ARCHITECTURE.md` §2

## Context
First-load JavaScript was 149.70 / 150 KB gz, with no headroom for any first-load change. The goal was to cut it as far as possible without losing performance or reliability. Measured with empty apps on the same versions (Next 16.4, React 19.3, gzip -9, the `js-budget` method):

| Setup | First-load JS |
|---|---|
| Next App Router (Turbopack) | 132.0 KB |
| Next App Router (webpack) | 129.5 KB |
| Next Pages Router (Turbopack) | 110.0 KB |
| Next Pages Router (webpack) | 108.1 KB |
| Plain React + React DOM (esbuild) | 67.6 KB |

Our own first-load code was ~18 KB. The app uses no App Router features: every component is a client component, there are no server components, route handlers or `next/navigation`, only `metadata`/`viewport` exports.

## Options
1. **Pages Router** (chosen): same build output (`out/`, `/_next/static`, prerendered HTML), service worker, headers and deploy. Moderate, low-risk change, about −22 KB.
2. Drop Next.js (plain React, esbuild, build-time prerender): about −65 KB, but it rewrites the build (fonts, Tailwind, workers, service worker, CSP hashes, E2E server). More risk.
3. Trim app code only: −3 to −6 KB.

## Decision
- Pages Router: `src/pages/{_document,_app,index,about}.tsx`; `globals.css` moves to `src/styles/`. Head tags are kept identical to the App Router build, diffed tag by tag. The theme script stays the first script in `<head>`. The font variables are set on `:root` by a prerendered style (`next/font` can't run in `_document`). `build-headers.mjs` hashes executable inline scripts only (`__NEXT_DATA__` is JSON).
- **webpack** for `next build` and `next dev` (`--webpack`): −2.5 KB versus Turbopack on the real app, and no inline bundler runtime (one inline script left: the theme script). Dev uses the same bundler so dev and prod match.
- The results view (`Results.tsx`: header, live status, coverage, no-service wording, footer) loads lazily with the cards: −1.8 KB.
- Budget ratchet lowered to **127 KB** (`apps/web/scripts/js-budget.mjs`); long-term target 120 KB unchanged.

## Consequences
- First-load JS **149.70 → 124.62 KB** (−25.1 KB, −17 %). Service-worker precache 1.13 → 0.97 MB (no RSC payloads). Local Lighthouse (mobile, simulated, 3 runs each): performance 84 → 86, LCP ~4.57 → ~4.24 s on the uncompressed local server, TBT 15–20 → 0 ms, JS transferred 547 → 452 KB.
- Gates on the final build: typecheck, Vitest 736/736, E2E 170 + 8 intended skips, head-tag diff (only Next's `data-next-head` attribute differs, plus the dropped `next-size-adjust`), fonts identical, home screenshot identical, motion unchanged (`motion-perf.mjs`), dev server serves `/` and `/about`.
- E2E caught a latent race: focus returning to the lazy journey bar after leaving the journey view. App now retries for up to 60 frames, and only while focus is on `<body>`.
- Next's Pages Router listens to `popstate`: our `#journey` hash entries (state `null`) make it `replaceState` the current URL, which is harmless (E2E: start, Back, browser back).
- A later move to plain React stays possible if more is needed (option 2); this ADR keeps the measurements.
