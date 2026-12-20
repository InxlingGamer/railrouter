import { addDays } from "@railrouter/core";

export interface ServiceCoverage {
  first?: string;
  last?: string;
}

export interface CoveredSource {
  feedId: string;
  coverage: ServiceCoverage;
}

/** Keep the outgoing schedule only when a replacement starts after today (ET). */
export function keepPredecessor(incoming: ServiceCoverage, current: ServiceCoverage, today: string, predecessor?: ServiceCoverage): boolean {
  if (!incoming.first || incoming.first <= today || !current.last || current.last < today) return false;
  // Repeated refreshes of a future schedule must not overwrite the outgoing schedule.
  if (current.first && current.first > today && predecessor?.first && predecessor.first < current.first && predecessor.last && predecessor.last >= today) return false;
  return true;
}

/** Yesterday is retained for trains that run after midnight; earlier files are stale. */
export function stalePredecessor(coverage: ServiceCoverage, today: string): boolean {
  return !!coverage.last && coverage.last < addDays(today, -1);
}

/** Current wins throughout its range; a predecessor can only supply earlier dates. */
export function sourceForDate<T extends CoveredSource>(date: string, current: T, predecessor?: T): T | undefined {
  const covers = (source: T) => !!source.coverage.first && !!source.coverage.last && source.coverage.first <= date && date <= source.coverage.last;
  if (covers(current)) return current;
  if (current.coverage.first && date < current.coverage.first && predecessor && covers(predecessor)) return predecessor;
  return undefined;
}

/** Public feed handovers, with the base subway schedule only beyond supplemented coverage. */
export function publicSourcesFor(date: string, sources: readonly CoveredSource[]): string[] {
  const choose = (id: string) => {
    const current = sources.find((s) => s.feedId === id);
    return current && sourceForDate(date, current, sources.find((s) => s.feedId === `${id}-prev`));
  };
  const out = ["njt-rail", "path", "lirr"].map(choose).filter((s) => s !== undefined).map((s) => s.feedId);
  const supplemented = choose("subway");
  if (supplemented) out.push(supplemented.feedId);
  else {
    const last = sources.find((s) => s.feedId === "subway")?.coverage.last;
    if (!last || date > last) {
      const base = choose("subway-base");
      if (base) out.push(base.feedId);
    }
  }
  return out;
}
