"use client";
import { LinePill } from "./LinePill";
import { CloseIcon, PinIcon, SwapIcon } from "./icons";
import { arrClock, countdown, depClock, duration } from "@/lib/format";
import { laterDayLabel } from "@/lib/day";
import type { StationIndex } from "@/lib/stations";
import type { PinnedTrip } from "@/lib/storage";
import type { PinPreview } from "@/lib/planner";
import { AGENCY_LABEL } from "@/lib/stations";

export const pinKey = (p: PinnedTrip) => `${p.fromId}>${p.toId}`;

interface Props {
  pins: PinnedTrip[];
  index: StationIndex;
  previews: Map<string, PinPreview>;
  nowMs: number;
  onOpen: (pin: PinnedTrip) => void;
  onUnpin: (pin: PinnedTrip) => void;
}

export function PinnedCommutes({ pins, index, previews, nowMs, onOpen, onUnpin }: Props) {
  if (pins.length === 0) {
    return (
      <p className="mt-4 flex items-center gap-2 text-[13px] text-ink-3">
        <PinIcon width={14} height={14} /> Pin a trip from its results to open it here in one tap.
      </p>
    );
  }
  return (
    <section className="mt-6" aria-labelledby="pinned-heading">
      <h2 id="pinned-heading" className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3">
        <PinIcon width={13} height={13} filled /> Pinned commutes
      </h2>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {pins.map((pin) => {
          const f = index.byId.get(pin.fromId);
          const t = index.byId.get(pin.toId);
          if (!f || !t) return null;
          const preview = previews.get(pinKey(pin));
          const back = { fromId: pin.toId, toId: pin.fromId };
          return (
            <li key={pinKey(pin)} className="rr-rim">
              <div className="rr-rim-inner">
                <button
                  type="button"
                  onClick={() => onOpen(pin)}
                  className="block w-full rounded-[inherit] p-4 text-left focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <div className="break-words pr-16 text-[15px] font-semibold tracking-tight">{t.name}</div>
                  <div className="break-words pr-16 text-[12px] text-ink-3">from {f.name}</div>
                  <PreviewLine preview={preview} nowMs={nowMs} />
                </button>
                <div className="absolute right-2 top-2 flex gap-0.5">
                  <button
                    type="button"
                    onClick={() => onOpen(back)}
                    className="rr-sfrost rounded-lg p-2 text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                    aria-label={`Return trip: ${t.name} to ${f.name}, leave now`}
                    title="Return trip, leave now"
                  >
                    <SwapIcon width={16} height={16} className="rotate-90" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUnpin(pin)}
                    className="rr-sfrost rounded-lg p-2 text-ink-3 hover:text-danger focus-visible:outline-2 focus-visible:outline-accent"
                    aria-label={`Unpin ${f.name} to ${t.name}`}
                    title="Unpin"
                  >
                    <CloseIcon width={16} height={16} />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PreviewLine({ preview, nowMs }: { preview: PinPreview | undefined; nowMs: number }) {
  if (!preview || preview.state === "loading") {
    return <div className="mt-2 h-[38px] rounded-md bg-surface-2" aria-label="Loading next departure" />;
  }
  if (preview.state === "error") return <div className="rr-preview-ready mt-2 text-[13px] text-ink-3">Couldn't check right now</div>;
  const it = preview.it;
  if (!it) return <div className="rr-preview-ready mt-2 text-[13px] text-ink-3">{preview.status.kind === "timetable-unavailable" ? "Timetable unavailable" : preview.status.kind === "no-service" ? "No connection found from now" : "Couldn't check right now"}</div>;
  const lines = it.legs.flatMap((l) => (l.kind === "transit" ? [l] : []));
  const missing = [...new Set(preview.missingTimetables.map((m) => AGENCY_LABEL[m.agency]))];
  return (
    <div className="rr-preview-ready mt-1.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="tabular whitespace-nowrap text-[20px] font-semibold tracking-tight">
          {laterDayLabel(it.departureMs, nowMs) && <span className="mr-1 text-[12px] font-semibold text-ink-2">{laterDayLabel(it.departureMs, nowMs)}</span>}
          {depClock(it.departureMs)} → {arrClock(it.arrivalMs)}
        </span>
        <span className="tabular whitespace-nowrap text-[13px] font-medium text-accent">{countdown(it.departureMs, nowMs)}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
        {lines.map((l, i) => (
          <LinePill key={i} name={l.routeName} color={l.routeColor} agency={l.agency} />
        ))}
        <span>
          {duration((it.arrivalMs - it.departureMs) / 1000)} · {preview.source === "scheduled" ? "scheduled" : <span className="text-live">{preview.source === "live-estimate" ? "estimated" : "live"}</span>}
        </span>
      </div>
      {missing.length > 0 && <div className="mt-1 text-[11px] text-warn">Timetable unavailable: {missing.join(", ")}</div>}
    </div>
  );
}
