# ADR-005 — Walk slack and the "getting off early" rule

> **2026-10-12 (ADR-008):** the walk slack became a rider setting (0–15 min, default 2), applied per search; the early-alight slack was dropped (no `earlyAlightSlackSec` in rules.json). The text below describes the original decision.

**Status:** accepted (2026-10-11)

## Context
For 9th St–Congress → Union on Mon 2026-10-12 at 4:50 PM the planner told the rider to leave the
HBLR at Harborside and walk 6 minutes to Exchange Place PATH with **0 minutes spare**, because
staying on to Exchange Place HBLR and changing there (5-minute floor) missed the 5:08 PATH by a
minute. The rules allowed it: required time was `max(300, walkSec, …)`, so a walk had no slack.
This was convoluted: when the train goes to the transfer station, you ride there.

## Decision
1. Any walk between two different stops needs **walk + 120 s** (`walkSlackSec`); same-stop changes
   keep the 300 s floor.
2. A walk from stop A to station X needs **walk + 240 s** (`earlyAlightSlackSec`, rule id
   `early-alight`) when some train serving A continues (with drop-off allowed) to X — getting off
   early to walk where the train is going is only suggested with real spare time.
3. The rule is decided **per stop pair at network build time** (any train serving A), not per
   arriving trip. That keeps RAPTOR's single-label search exact and the brute-force reference
   identical; it may cost an extra 2 minutes for a rider arriving at A on a different line, which
   is an acceptable, conservative error. The independent validator re-derives both terms from the
   raw walk time and the actual trip (`packages/verify/src/validate.ts`).
4. The UI no longer explains rules ("5-min minimum", "10-min PATH rule", "reserved"); transfer
   boxes show walk, time to connect and a Comfortable/OK/Tight label.

Values live in `config/rules.json`. Result for the motivating trip: ride to Exchange Place, 5:13
PATH, same 5:40 Raritan Valley, same 5:48 arrival.
