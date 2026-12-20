import type { AgencyId, TransferLeg } from "@railrouter/core";
import { AGENCY_LABEL } from "./stations";

/**
 * What the rider does between two trains. Stop names alone can mislead: NJ Transit's "New York Penn
 * Station" and the LIRR's "Penn Station" are one complex, and a PATH change at Journal Square is a
 * walk between platforms of the same station. So: same stop → "Change trains here"; a different
 * system → name it ("Hoboken (NJ Transit)" after PATH); same name, same system → another platform.
 */
export function transferLabel(leg: Pick<TransferLeg, "fromStopId" | "toStopId" | "fromStopName" | "toStopName" | "walkSec">, from?: AgencyId, to?: AgencyId): string {
  if (leg.fromStopId === leg.toStopId) return "Change trains here";
  const minutes = Math.max(1, Math.round(leg.walkSec / 60));
  const otherSystem = !!to && !!from && to !== from;
  if (!otherSystem && leg.fromStopName === leg.toStopName) return leg.walkSec > 0 ? `Walk ~${minutes} min to another platform` : "Change to another platform";
  const place = otherSystem ? `${leg.toStopName} (${AGENCY_LABEL[to]})` : leg.toStopName;
  return leg.walkSec > 0 ? `Walk ~${minutes} min to ${place}` : `Change to ${place}`;
}
