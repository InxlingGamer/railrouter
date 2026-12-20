import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** MapLibre is served unbundled from public/vendor (see scripts/sync-vendor.mjs). */
const maplibreVersion = (JSON.parse(readFileSync(new URL("./node_modules/maplibre-gl/package.json", import.meta.url), "utf8")) as { version: string }).version;

const config: NextConfig = {
  output: "export",
  // `next dev` would otherwise write its own apps/web/AGENTS.md.
  agentRules: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  transpilePackages: ["@railrouter/core", "@railrouter/engine", "@railrouter/verify"],
  env: { NEXT_PUBLIC_MAPLIBRE_BASE: `/vendor/maplibre-gl-${maplibreVersion}/` },
};

export default config;
