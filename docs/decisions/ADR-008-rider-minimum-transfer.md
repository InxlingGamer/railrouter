# ADR-008 — Transfer times: walk + rider's extra time; 5 min at the same stop; 33rd St ↔ Penn walk + 5

**Status:** accepted (2026-10-12, final version) 

## History (same evening)
1. A "minimum transfer time" setting of 1–20 min (floor 60 s) was deployed briefly and withdrawn.
2. An "extra time on walks" setting with a 5-minute floor on every change was deployed briefly and replaced by this version.

## Decision
| Change | Minimum |
|---|---|
| Same stop (no walk) | **5 min** (`floorSec` = 300; the rider setting doesn't change it) |
| Walk to another platform or station | **walk + rider's extra time**, no 5-minute floor. The extra is a trip setting of 0–15 min, default **+2** (`walkSlackSec` = 120) |
| PATH 33rd St ↔ NY Penn | **walk + 5 min**, or walk + the rider's extra if larger (pair rule `walkPlusSec` = 300; previously a fixed 10 min) |
| Agency-published minimum (`min_transfer_time`) | still honoured |
| Getting off early to walk to a station the train still reaches | the extra +4 min rule (ADR-005 `earlyAlightSlackSec`) is **dropped**; it is a walk like any other |

## Implementation
- Compiler: `Transfer.requiredSec` = the floor for same-stop changes, otherwise the bare walk, plus pair rules (`minSec` and/or `walk + walkPlusSec`) and feed minimums. The network carries `walkSlackSec` (the default extra).
- Engine: `transferRequiredSec()` (`walk-extra.ts`) applies the floor to same-stop changes and `walk + walkExtraSec` otherwise, per search (search timetable, so RAPTOR, live overrides and re-indexing; itinerary polishing; `toItinerary`). `PlanQuery.walkExtraSec` (omitted = network default).
- Validator and reference solver recompute the same rule independently from `rules.json` and the query (rule 5).
- Web: "Extra time on walks" (`walkExtraMin`, link `wx`, 0–15, default 2); the withdrawn `bufferMin`/`buf` values are ignored.

## Consequences
- With a low setting, a short in-station walk can yield a 1–3 minute connection. That is the rider's choice; the Comfortable/OK/Tight label still shows how tight it is.
- Compared with before 2026-10-12, the defaults now allow walks under 3 minutes to connect in walk + 2 (previously at least 5 min), and 33rd St ↔ Penn in walk + 5 (previously 10 min).
