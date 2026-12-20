import type { AgencyId } from "@railrouter/core";
import { contrastText } from "@/lib/format";

/**
 * Our own neutral line badge (not agency trademarks): a rounded pill in the GTFS route color.
 * Subway lines get circles like a map legend; rail branches get a compact pill.
 */
export function LinePill({ name, color, agency, size = "sm" }: { name: string; color: string; agency: AgencyId; size?: "sm" | "md" }) {
  const bg = `#${color}`;
  const fg = contrastText(color);
  const label = agency === "lirr" ? name.replace(/ Branch$/, "") : agency === "njt-hblr" ? "HBLR" : name;
  const round = agency === "subway" && label.length <= 2;
  const dims = size === "md" ? "h-6 min-w-6 text-[12px]" : "h-5 min-w-5 text-[11px]";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-semibold leading-none tracking-tight ${dims} ${round ? "rounded-full px-0" : "rounded-md px-1.5"}`}
      style={{ background: bg, color: fg }}
      title={name}
    >
      {label}
    </span>
  );
}

export function AgencyTag({ agency }: { agency: AgencyId }) {
  const label: Record<AgencyId, string> = { "njt-rail": "NJT", "njt-hblr": "HBLR", path: "PATH", lirr: "LIRR", subway: "Subway" };
  return <span className="rounded border border-line px-1 text-[10px] font-semibold uppercase tracking-wider text-ink-3">{label[agency]}</span>;
}
