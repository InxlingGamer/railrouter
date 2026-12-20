"use client";

/** The parts of data/build/manifest.json the main thread uses. */
export interface DataManifest {
  generation: string;
  builtAt: string;
  stations?: string;
  rules?: string;
  geometry?: Record<string, { file: string }>;
}

export const MANIFEST_TIMEOUT_MS = 10_000;

let manifest: Promise<DataManifest> | undefined;

/**
 * The data generation this tab uses, fetched once and shared by the station index, the map and the
 * routing worker, so a deploy mid-session cannot mix generations (C7 M5). A failed fetch is retried.
 */
export function dataManifest(): Promise<DataManifest> {
  if (!manifest) {
    manifest = fetch("/data/manifest.json", { cache: "no-cache", signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS) }).then((r) => {
      if (!r.ok) throw new Error(`manifest: HTTP ${r.status}`);
      return r.json() as Promise<DataManifest>;
    });
    manifest.catch(() => (manifest = undefined));
  }
  return manifest;
}

/** Thrown (by message prefix) when a deploy replaced this tab's data generation. */
export const DATA_UPDATED = "DATA_UPDATED";
export const isDataUpdated = (e: unknown) => String(e instanceof Error ? e.message : e).includes(DATA_UPDATED);
