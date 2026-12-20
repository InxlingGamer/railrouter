"use client";
import type { GeometryFile } from "@railrouter/core";
import { dataManifest } from "./data";

const GEOMETRY_TIMEOUT_MS = 30_000;
const files = new Map<string, Promise<GeometryFile | undefined>>();

/**
 * Track geometry for one id namespace, fetched once per session. Resolves undefined when the data
 * build has no geometry for it; the map then draws straight lines between stations.
 */
export function loadGeometry(ns: string): Promise<GeometryFile | undefined> {
  let p = files.get(ns);
  if (!p) {
    p = (async () => {
      const entry = (await dataManifest()).geometry?.[ns];
      if (!entry) return undefined;
      const res = await fetch(`/data/${entry.file}`, { signal: AbortSignal.timeout(GEOMETRY_TIMEOUT_MS) });
      if (!res.ok || !res.body) throw new Error(`geometry ${ns}: HTTP ${res.status}`);
      const json = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
      return JSON.parse(json) as GeometryFile;
    })();
    p.catch(() => files.delete(ns));
    files.set(ns, p);
  }
  return p;
}
