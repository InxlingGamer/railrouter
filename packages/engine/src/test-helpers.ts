import { mergeTimetables, type Network, type PlanQuery, type PlanResult, type ServiceDayTimetable } from "@railrouter/core";
import { validateItinerary, type ValidationContext } from "@railrouter/verify";
import { plan } from "./plan.ts";
import type { TripOverride } from "./overlay.ts";

/**
 * Fold pair rules into transfer requirements, as the pipeline's compiler does, so synthetic
 * fixtures (which keep rules separate) present the engine with compiled-network semantics.
 */
export function foldRules(ctx: ValidationContext): Network {
  const net = structuredClone(ctx.network);
  for (const t of net.transfers) {
    const from = net.stops[t.from]!.id;
    const to = net.stops[t.to]!.id;
    for (const r of ctx.rules.pairRules) {
      if ((r.a.includes(from) && r.b.includes(to)) || (r.bidirectional && r.b.includes(from) && r.a.includes(to))) {
        t.requiredSec = Math.max(t.requiredSec, r.minSec ?? 0, r.walkPlusSec !== undefined ? t.walkSec + r.walkPlusSec : 0);
      }
    }
    // The floor is for same-stop changes; walks get walk + the rider extra per search (ADR-008).
    if (t.from === t.to) t.requiredSec = Math.max(t.requiredSec, ctx.rules.floorSec);
  }
  net.floorSec = ctx.rules.floorSec;
  net.walkSlackSec = ctx.rules.walkSlackSec ?? 0;
  return net;
}

/** Run the production planner on a synthetic context, validating every itinerary independently. */
export function planOn(ctx: ValidationContext, overrides: Partial<PlanQuery> = {}, live: TripOverride[] = []): PlanResult {
  const network = foldRules(ctx);
  const byDate = new Map<string, ServiceDayTimetable[]>();
  for (const d of ctx.days) byDate.set(d.date, [...(byDate.get(d.date) ?? []), d]);
  const days = new Map([...byDate].map(([date, parts]) => [date, mergeTimetables(parts)]));
  const query = { ...ctx.query, ...overrides };
  return plan(
    { network, days, missing: [], overrides: live, validate: (it, used) => validateItinerary(it, { ...ctx, days: used, query }) },
    query,
  );
}
