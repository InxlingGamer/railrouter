import type { AgencyId } from "@railrouter/core";

export interface FareSource {
  effectiveFrom: string;
  source: string;
  retrievedAt?: string;
  sources?: Record<string, string>;
  notes?: string[];
}
export interface ZoneFare { peak: number; offPeak: number }
export type FlatPrice = FareSource & { single: number };
/** A flat fare; `next` is an announced price for boardings on or after its later effectiveFrom. */
export type FlatFare = FlatPrice & { next?: FlatPrice };
/**
 * NJT route conditions: "waterfront" = passes Newark Penn without changing at Secaucus (the
 * Waterfront Connection to/from Hoboken); "secaucus" = changes trains at Secaucus Junction;
 * "direct" = one train, no change.
 */
export type NjtRoute = "waterfront" | "secaucus" | "direct";
/** Compiled money is always integer cents. JSON arrays keep the bundle portable and deterministic. */
export interface FareTables {
  version: 1;
  currency: "USD";
  flat: Partial<Record<"path" | "subway", FlatFare>>;
  lirr?: FareSource & {
    terminals: string[];
    zones: Record<string, string>;
    fares: Record<string, ZoneFare>;
    peakTrips: string[];
    offPeakHolidays: string[];
    gaps: string[];
  };
  njtRail?: FareSource & {
    symmetric: boolean;
    stations: Record<string, string>;
    /** Collected fares (hub PDFs, rider guides, direct-train quotes); used where the tariff has none. */
    fares: Record<string, Record<string, number>>;
    /** Route a fare is only valid for (NJT prints these next to the price); absent = any route. */
    conditions?: Record<string, Record<string, NjtRoute>>;
    /** NJT's own rail tariff (ADR-013). Checked before the collected fares. */
    tariff?: NjtTariff;
  };
}
/** One printed price for a station pair; `route` limits it to itineraries that take that route. */
export interface NjtTariffOption { cents: number; route?: NjtRoute }
/**
 * NJ TRANSIT's rail tariff, compiled: every printed fare applies both ways. A pair's printed
 * options (exception rows, then hub tables) come first; otherwise both stations' zones give the
 * intermediate fare (Table 4).
 */
export interface NjtTariff {
  effectiveFrom: string;
  source: string;
  /** Stop id → tariff zone ("1"–"23", or "P" for Princeton). */
  zones: Record<string, string>;
  /** Intermediate zone fares keyed by `tariffZonePair(a, b)`. */
  zoneFares: Record<string, number>;
  /** Printed pair fares keyed by the lower stop id, then the higher (`a < b`), in precedence order. */
  pairs: Record<string, Record<string, NjtTariffOption[]>>;
}
export interface FarePart {
  agency: AgencyId;
  /** Original itinerary indices of the transit legs covered by this ticket. */
  legs: number[];
  fromStopId: string;
  toStopId: string;
  cents: number | null;
  peak?: boolean;
  reason?: "not-listed" | "no-zone" | "unknown-agency" | "other-route";
}
export interface FareEstimate {
  currency: "USD";
  parts: FarePart[];
  knownCents: number;
  totalCents: number | null;
  complete: boolean;
  excluded: AgencyId[];
  asOf: Record<string, string>;
}
