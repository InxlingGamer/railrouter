import type { Network, PlanQuery, ServiceDayTimetable } from "@railrouter/core";

export interface TransferRules {
  /** Minimum for a change at the same stop (walks between stops use walk + extra instead; ADR-008). */
  floorSec: number;
  /** Added to the walking time of any walk between two different stops. */
  walkSlackSec?: number;
  /** Added to the walk when the arriving train itself continues to the walk's destination station. */
  earlyAlightSlackSec?: number;
  /** minSec: fixed minimum; walkPlusSec: at least walk + this. */
  pairRules: { id: string; minSec?: number; walkPlusSec?: number; bidirectional: boolean; a: string[]; b: string[] }[];
}

export interface ReferenceContext {
  network: Network;
  days: ServiceDayTimetable[];
  rules: TransferRules;
}

export interface ValidationContext extends ReferenceContext {
  query: PlanQuery;
}
