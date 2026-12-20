import type { SVGProps } from "react";

const base = (p: SVGProps<SVGSVGElement>) => ({ width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, ...p });

export const SwapIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
  </svg>
);
export const StarIcon = ({ filled, ...p }: SVGProps<SVGSVGElement> & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? "currentColor" : "none"}>
    <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
  </svg>
);
export const WalkIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="13" cy="4.5" r="1.6" />
    <path d="m9.5 21 2-6.5 2.6 2.5V21M11.5 14.5 12.5 9l-3 1.5-1 3M12.5 9l2.5 2.5 2.5 1" />
  </svg>
);
export const ClockIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const ChevronIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const SlidersIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
export const MoonIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
  </svg>
);
export const SunIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </svg>
);
export const RefreshIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </svg>
);
export const AlertIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1" />
  </svg>
);
export const OfflineIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M2 8.8a15 15 0 0 1 4.2-2.6M10 5.1a15 15 0 0 1 12 3.7M5 12.6a10 10 0 0 1 4.3-2.3M15 10.6a10 10 0 0 1 4 2M8.5 16.1a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" />
  </svg>
);
export const LocateIcon =(p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    <circle cx="12" cy="12" r="7.5" />
  </svg>
);
export const PinIcon = ({ filled, ...p }: SVGProps<SVGSVGElement> & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? "currentColor" : "none"}>
    <path d="M9 3.5h6l-1 5.5 3.5 3.5v1.5h-11v-1.5L10 9z" />
    <path d="M12 14v6.5" fill="none" />
  </svg>
);
export const MapIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="m3.5 6.5 5.5-2.5 6 2.5 5.5-2.5v13.5l-5.5 2.5-6-2.5-5.5 2.5z" />
    <path d="M9 4v13.5M15 6.5V20" />
  </svg>
);
export const PlayIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M8 5.5v13l10-6.5z" />
  </svg>
);
export const CheckIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const UndoIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M8.25 5.25 3.75 9.75l4.5 4.5" />
    <path d="M3.75 9.75h10.5a6 6 0 0 1 0 12H10.5" />
  </svg>
);
export const StopIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <rect x="5.25" y="5.25" width="13.5" height="13.5" rx="3" />
  </svg>
);
export const CloseIcon =(p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
  </svg>
);

/** The RailRouter mark: an R drawn as a transit map, one line over the
 * top, round the bowl and out the leg, a second line through the interchange into the stem. Same
 * drawing as public/icon.svg (favicon, install icons, social card); keep them in sync. */
export const Logo = (p: SVGProps<SVGSVGElement>) => (
  <svg width={28} height={28} viewBox="0 0 64 64" fill="none" aria-hidden {...p}>
    <rect x="0.5" y="0.5" width="63" height="63" rx="15" fill="#10141c" stroke="var(--border)" />
    <g transform="translate(11.5 9) scale(0.71875)" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 25H16.5C21 25 24.5 27.5 27 30.5" stroke="#e9ecf2" strokeWidth="6.2" />
      <path d="M27.5 36.5C21 40 9 40.5 7 48.5V58" stroke="#e9ecf2" strokeWidth="6.2" strokeLinecap="butt" />
      <path d="M8.5 9.5H41A12 12 0 0 1 41 33.5H31M31 33.5L52.5 53" stroke="#5b7bff" strokeWidth="6.2" />
      <g fill="#10141c" stroke="#5b7bff" strokeWidth="3.6">
        <circle cx="8.5" cy="9.5" r="4.4" />
        <circle cx="31" cy="33.5" r="4.4" />
        <circle cx="52.5" cy="53" r="4.4" />
      </g>
    </g>
  </svg>
);
