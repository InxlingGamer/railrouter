/** Static GTFS sources. Order of `urls` is preference order; later entries are mirrors. */
export interface FeedSource {
  id: FeedId;
  label: string;
  urls: string[];
  /** Which agency ids in our model this feed contributes to. */
  agencies: string[];
}

export type FeedId = "njt-rail" | "path" | "lirr" | "subway" | "subway-base";

export const FEEDS: readonly FeedSource[] = [
  {
    id: "njt-rail",
    label: "NJ Transit Rail",
    urls: ["https://www.njtransit.com/rail_data.zip"],
    // Also carries Hudson-Bergen Light Rail (route 4, route_type 0) — verified 2026-10-09.
    agencies: ["njt-rail", "njt-hblr"],
  },
  {
    id: "path",
    label: "PATH",
    // The former Trillium mirror was plain HTTP and last updated June 2025 (C19 S1): no mirror.
    urls: ["https://rapid.nationalrtap.org/GTFSFileManagement/UserUploadFiles/14843/PATHGTFS.zip"],
    agencies: ["path"],
  },
  {
    id: "lirr",
    label: "Long Island Rail Road",
    urls: ["https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip"],
    agencies: ["lirr"],
  },
  {
    id: "subway",
    label: "NYC Subway (supplemented)",
    urls: ["https://rrgtfsfeeds.s3.amazonaws.com/gtfs_supplemented.zip"],
    agencies: ["subway"],
  },
  {
    // Regular schedule without planned changes; used only for dates beyond the supplemented feed's coverage (ADR-003 #7).
    id: "subway-base",
    label: "NYC Subway (regular schedule)",
    urls: ["https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip"],
    agencies: ["subway"],
  },
];
