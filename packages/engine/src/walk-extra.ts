import type { Network, Transfer } from "@railrouter/core";

/**
 * Minimum time for a change (ADR-008): at the same stop, the floor (5 min); between different stops,
 * the walk + the rider's extra time. The compiled `requiredSec` adds station rules (PATH 33rd St <->
 * Penn: walk + 5 min) and agency minimums.
 */
export function transferRequiredSec(t: Pick<Transfer, "from" | "to" | "walkSec" | "requiredSec">, network: Pick<Network, "floorSec">, walkExtraSec: number): number {
  return t.from === t.to ? Math.max(t.requiredSec, network.floorSec) : Math.max(t.requiredSec, t.walkSec + walkExtraSec);
}
