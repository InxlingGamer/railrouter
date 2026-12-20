# ADR-010: Frosted Rim visual system and motion

- **Status:** accepted, 2026-10-20 (three prototype rounds).
- **Reference prototype:** `docs/design/frosted-rim-prototype.html` (open in a browser). Approved settings: **Frost = Light (3 px band), Speed = Normal, Current step = Line glow.**

## Context
The goal was a premium, Apple Liquid Glass–inspired refinement with much better motion. It had to keep RailRouter's identity, readability and performance budget, and it was not to apply glass to everything. The audit (2026-10-20) found:
- Long service alerts flooding the timeline.
- Abrupt card open/close, with several cards open at once.
- Instant screen swaps.
- Endlessly blinking live dots.
- Flat elevation, where every card, button and chip has the same shadow.
- Glass that doesn't read: only the search card was blurred, over a flat grid.
- The Search button wrapping at 390 px.
- Results starting halfway down the phone screen.
- Competing colours in the journey Now card.

## Options considered
1. **A, Frosted rim:** solid cards with light-catching edges; blur only on floating chrome.
2. **B, Liquid glass:** translucent cards over an ambient wash of line colours.
3. **C, Quiet precision:** flat, motion only.

User feedback:
- Round 1: A was not frosted enough. B looked good in dark but ugly in light ("blue and green come out of nowhere").
- Round 2: prefer Frosted Rim, keep the grid.
- Round 3: light frost, line-glow current step, solid-frost buttons, no journey bottom bar.

## Decision
### Three surface materials (and only these)
| Material | Recipe | Used for |
|---|---|---|
| **Frosted rim** | A 3 px band of frosted glass around a **solid** inner surface. Band = translucent cool fill + backdrop `blur(14px) saturate(1.6)` + fine grain + top sheen + light-catching 1 px rim (masked gradient). Everything readable sits on the solid inner surface. | Result cards, the search card (home) and the compact search summary (phones), the journey Now card, the "All steps" card, pinned-commute cards, the journey bar, the map panel, the empty and no-result cards |
| **Solid frost** | Opaque surface with the same grain, a bright top edge, a 1 px edge and a small shadow. **No transparency, no blur.** | Pin, Refresh, live and board status chips, card actions (Start journey, Show on map), journey actions (Undo, Find another way, Show on map, End journey, each with an icon), "I missed it", recent-trip chips, the swap button |
| **Clear frosted glass** | Translucent chrome + `blur(20px) saturate(1.8)` + grain. | The **sticky header only**, once content scrolls under it |

- The grid background stays.
- No ambient colour washes, no route-colour glow behind cards, no Liquid Glass translucency on content cards.
- Colour on glass comes only from the app's accent, and only for selection: a selected card's band turns accent-tinted and gets an accent rim. The Now card's band is accent-tinted too.

### Layout and interaction decisions
1. **One result card open at a time**, with the first one open by default. Opening a card closes the others. The tapped card stays still while a card above it closes.
2. **Long service alerts** show 2 lines plus "Read more" / "Show less". The full text stays in the DOM for screen readers.
3. **Compact search on phones after a search:** the hero hides and the search card becomes a one-line summary ("Red Bank → Bellmore", "Leave now · Tue, Oct 20, 2:39 PM") with **Edit**. Edit expands the full search inline.
4. **Sticky header:** it becomes clear frosted glass while content scrolls under it.
5. **Live indicator:** a steady dot. It shows one ring when that feed's data refreshes. No infinite pulsing anywhere.
6. **Journey "I'm on this train"** stays in the Now card only. **No bottom action bar.**
7. **Current step = Line glow.**
   - No blue box.
   - The current ride's rail is 6 px and glows in **its own line colour**. Its node is larger, with a line-colour halo.
   - A small accent "Now" tag follows the boarding stop.
   - Other steps' stop names and times are one shade dimmer (`--text-2`). Live times stay in the live colour, and done steps keep their check.
   - The same treatment replaces the map-focus highlight in results.
8. **Now card:** the big time is in ink when on time, and keeps the warn colour plus the struck-through timetable time when late. The provenance line carries the live colour, and the countdown is in the accent.
9. **Motion** follows the prototype:
   - Spring easings as CSS `linear()` (snappy 480 ms with ~2 % overshoot for small things; smooth 647 ms with no overshoot for heights).
   - Cards expand by animating `grid-template-rows` from 0fr to 1fr, then a staggered reveal of steps and a downward rail draw.
   - Press scale, a sliding segmented-control indicator and a chevron spring.
   - Slide-and-fade between results and the journey view.
   - `prefers-reduced-motion` makes every change instant.

### Constraints kept
- Brand: logo, accent colours, Geist and the hero line are unchanged.
- No new dependencies. The animation is CSS plus a few lines of React.
- First-load JS ≤ 150 KB gz. Motion logic lives in the lazy chunks: ItineraryCard, Journey and MapPanel.
- Every hard rule in the README is unchanged, especially rule 4: provenance wording and colours stay truthful, and only "I'm on this train" may say "On this train" / "On board".
- WCAG 2.2 AA:
  - All text sits on solid surfaces.
  - The axe gate stays at any impact.
  - Focus rings stay visible.
  - Targets ≥ 24 px, with ≥ 44 px journey buttons.
- Fallbacks:
  - `@supports not (backdrop-filter)` and `prefers-reduced-transparency: reduce` turn the bands solid (`--sf`).
  - Without `linear()` support, the springs fall back to cubic-bezier.

## Consequences
- Every surface in `apps/web` moves to the three materials. The tokens and utilities live in `apps/web/src/app/globals.css` (moved to `src/styles/globals.css` with the Pages Router, C39) (`.rr-rim`, `.rr-rim-inner`, `.rr-sfrost`, `.rr-chrome`, motion tokens). Components use these, not ad-hoc shadows or blurs.
- Backdrop blur costs GPU time on each result card. The blur radius is kept small (14 px), the band thin, and the number of blurred layers bounded (≤ ~8 on screen). Smoothness on real phones is checked by hand before deploy.
- E2E selectors that depend on `<details>` alerts or on several cards being open at once must be updated.

## Implementation (2026-10-20, deployed: `main` `bf9f2c7`, CI 39502177967 green)
- Built in phases P0–P6: groundwork, then C33 (search/results/home) and C34 (cards/journey/map) in parallel, C35 (E2E), C36 (read-only adversarial review, 6 findings, all fixed with regression tests).
- Gates: typecheck ✓, Vitest 736/736, E2E 170 + 8 intended skips (all-impact axe in the new states), first-load JS 149.70 KB (+0.89), no engine/realtime/fares/relay/dependency changes.
- Deviations from this ADR's text, all following the prototype or found in review: the compact search toggle reads "Close" while open (accessible name "Close search", WCAG 2.5.3); the results header shows "N options" with the route kept as screen-reader text; the map-focused step in results shows "On map" but is not marked `aria-current`; under reduced motion the header glass is always on and the accordion still keeps the tapped card in place (scroll correction only).
- Note: Chromium follows the OS "reduce transparency" setting (e.g. Windows with transparency effects off) and shows the solid fallback; that's intended.

## Amendment 2026-10-20 (evening): iPhone PWA polish and motion performance
Goal: restore the edge-to-edge look under the Dynamic Island in the installed iPhone app, fix the hard-clipped pills in the map header, and make motion feel native. The visual identity stays; these change only how the materials are produced and how long motion lasts.
- **Status bar:** `apple-mobile-web-app-status-bar-style: black-translucent`. The page draws under the status bar; the sticky header pads by `env(safe-area-inset-top)` and its glass fills the status-bar area once the page scrolls. iOS shows white status icons in this mode; since iOS 26.1 it adds its own dark shade behind them, which pages can't turn off (accepted; dark mode is the main target). `theme-color` now follows the in-app theme. Side gutters clear the landscape notch (`.rr-gutter`). Existing installs keep the old style until the app is removed and re-added to the Home Screen.
- **Frosted rim is static:** the 3 px band is painted with opaque tokens equal to the old glass composited over `--bg` (`--glass-solid`, `--glass-open-solid`), with no `backdrop-filter`. Over the page background it looks the same; it no longer creates one filtered layer per card. The **clear glass header stays the only real blur.**
- **Map callouts and attribution are solid frost** (they are buttons; a blur over WebGL is re-rendered on every map frame).
- **Selected state:** the card's halo and lift shadow cross-fade by opacity on a pre-painted layer (`.rr-card-shadow`), not a `box-shadow` transition.
- **Springs:** snappy k=400 c=32 (370 ms, 1.5 % overshoot), smooth k=380 c=40 (410 ms, no overshoot), sampled to within 0.5 % of rest (generator in `globals.css`). Was 480/647 ms with long imperceptible tails that kept layout running. Reveal stagger capped (≤ 160 ms delay + 240 ms).
- **Map sheet:** collapses by `transform` (no height animation, so MapLibre never resizes mid-motion); the map is created after the slide-in; MapLibre renders at ≤ 2× pixel ratio; callouts are placed from the projection (no layout reads per camera frame). Map header pills fade out over their last 24 px when they don't fit (never under the buttons).
- **Other:** `contain: layout style` on cards, memoised result cards, one layout read + one scroll write per frame in the accordion anchoring, fixed grid as a `body::before` layer (no `background-attachment: fixed` repaints).
- **Evidence:** `apps/web/e2e/motion-perf.mjs` (Chromium stand-in: 390×844 @3×, 4× CPU, dark, frost forced; not iOS).

## Amendment 2 (2026-10-20, night): header scrolls, original motion restored (feedback from iPhone screenshots)
- **Header no longer sticky; clear glass removed.** Seen on an iPhone in Safari and in the installed app: a solid dark strip above the frosted header. iOS 26 tints the status-bar area with a solid colour whenever a sticky or fixed full-width element touches the top edge. Without one, it shows the page behind the status bar / Dynamic Island, as the pre-C33 build did (the reference screenshot). So the header scrolls with the page, the scroll-linked glass and `.rr-chrome` are gone, and the grid is back on the body background instead of a fixed layer. `scroll-padding-top` is 12 px + the top inset. An E2E test asserts no fixed/sticky element at the top edge. This replaces decision #4's "sticky frosted header".
- **Status bar back to `default`.** An older installed app (`default`, never reinstalled) drew behind the island once nothing was sticky. So `black-translucent` (amendment 1) wasn't needed, and it would force white icons plus iOS 26.1+'s dark shade. Reverted.
- **Motion timings restored exactly** (user: "I liked the old animations, they were just a little laggy"): springs 480/647 ms with the original `linear()` curves and cubic-bezier fallbacks, stagger `90ms + i × 45ms` (uncapped), reveal durations `260ms, --dur-snappy`, rail draw `--dur-smooth` from `120ms + i × 45ms`, band colour fade 320 ms. The smoothness work from amendment 1 stays: no per-card blur, opacity cross-fade for the selected shadow, map sheet by transform, map after the slide-in, memoised cards, cheaper anchoring. **Don't shorten these timings without asking.**
