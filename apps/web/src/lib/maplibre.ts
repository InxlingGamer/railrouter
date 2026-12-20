"use client";
import type * as MapLibre from "maplibre-gl";

export type MapLibreModule = typeof MapLibre;

let loading: Promise<MapLibreModule> | undefined;

/**
 * Load MapLibre on first use from public/vendor (see scripts/sync-vendor.mjs). Nothing map-related
 * is downloaded until a map is opened.
 */
export function loadMapLibre(): Promise<MapLibreModule> {
  if (!loading) {
    loading = (async () => {
      const base = new URL(process.env.NEXT_PUBLIC_MAPLIBRE_BASE ?? "/vendor/", location.href).href;
      if (!document.querySelector("link[data-maplibre]")) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = `${base}maplibre-gl.css`;
        link.dataset.maplibre = "";
        document.head.append(link);
      }
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${base}maplibre-gl.js`)) as MapLibreModule;
      mod.setWorkerUrl(`${base}maplibre-gl-worker.js`);
      return mod;
    })();
    loading.catch(() => (loading = undefined));
  }
  return loading;
}

/** Free OpenFreeMap basemaps, muted so route lines stand out. */
export const BASEMAP: Record<"light" | "dark", string> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};
