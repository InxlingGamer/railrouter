"use client";
import type { AgencyId, Itinerary, TransitLeg } from "@railrouter/core";
import type { FareEstimate, FarePart } from "@railrouter/fares";
import { AgencyTag } from "./LinePill";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const usd = (cents: number) => money.format(cents / 100);

const SHORT: Record<AgencyId, string> = { "njt-rail": "NJT", "njt-hblr": "HBLR", path: "PATH", lirr: "LIRR", subway: "Subway" };
const LONG: Record<AgencyId, string> = { "njt-rail": "NJ Transit", "njt-hblr": "Light rail", path: "PATH", lirr: "LIRR", subway: "Subway" };

const unlisted = (fare: FareEstimate) => [...new Set(fare.parts.filter((p) => p.cents === null).map((p) => p.agency))];

/** The card's price column: the total, or the known part plus the agencies whose fare is not listed. */
export function FareTotal({ fare }: { fare: FareEstimate }) {
  if (fare.parts.length === 0) return null; // light rail only: nothing to pay that we count
  const missing = unlisted(fare);
  const label = fare.totalCents !== null
    ? `Estimated fare ${usd(fare.totalCents)}`
    : `Estimated fare ${fare.knownCents ? `${usd(fare.knownCents)} plus ` : ""}${missing.map((a) => LONG[a]).join(" and ")} fare, not listed`;
  return (
    <span className="tabular ml-auto pl-2 text-[14px] font-semibold" aria-label={label} title={label}>
      {fare.totalCents !== null ? (
        usd(fare.totalCents)
      ) : fare.knownCents === 0 ? (
        <span className="text-[13px] font-medium text-ink-3">Fare not listed</span>
      ) : (
        <>
          {fare.knownCents > 0 && `${usd(fare.knownCents)} + `}
          <span className="font-medium text-ink-3">{missing.map((a) => SHORT[a]).join(" + ")}</span>
        </>
      )}
    </span>
  );
}

/** Per-ticket breakdown at the end of the expanded itinerary. */
export function FareBreakdown({ fare, it, label = "Fare estimate" }: { fare: FareEstimate; it: Itinerary; label?: string }) {
  if (fare.parts.length === 0 && fare.excluded.length === 0) return null;
  const leg = (i: number) => it.legs[i] as TransitLeg;
  return (
    <section aria-label={label} className="mt-3 border-t border-line pt-3">
      <div className="flex items-baseline justify-between gap-3 text-[13px] font-semibold">
        <span>Fare estimate</span>
        <span className="tabular">{fare.totalCents !== null ? usd(fare.totalCents) : fare.knownCents > 0 ? `${usd(fare.knownCents)} + not listed` : "Not listed"}</span>
      </div>
      {fare.parts.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-[13px]">
          {fare.parts.map((p) => (
            <FareRow key={p.legs.join(",")} part={p} from={leg(p.legs[0]!).board.stopName} to={leg(p.legs.at(-1)!).alight.stopName} />
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] leading-snug text-ink-3">
        Adult one-way, bought before boarding.
        {fare.excluded.includes("njt-hblr") && " Light rail isn't counted."}
        {fare.parts.some((p) => p.cents === null) && " Fares we don't have are left out, not guessed."}
      </p>
    </section>
  );
}

function FareRow({ part, from, to }: { part: FarePart; from: string; to: string }) {
  return (
    <li className="flex items-baseline gap-2">
      <AgencyTag agency={part.agency} />
      <span className="min-w-0 flex-1 break-words leading-snug text-ink-2">
        {from} → {to}
        {part.peak !== undefined && (
          <span className={`ml-2 inline-block whitespace-nowrap rounded-full px-1.5 py-px align-[1px] text-[10px] font-semibold leading-normal ${part.peak ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2"}`}>{part.peak ? "Peak" : "Off-peak"}</span>
        )}
      </span>
      <span className={`tabular ml-auto shrink-0 ${part.cents === null ? "text-[12px] text-ink-3" : "font-medium"}`}>{part.cents === null ? "Not listed" : usd(part.cents)}</span>
    </li>
  );
}
