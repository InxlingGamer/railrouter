"use client";
import * as Comlink from "comlink";
import type { PlannerApi } from "../worker/planner.worker";
import { dataManifest } from "./data";
import type { Itinerary, PlanResult, TimeSource } from "@railrouter/core";
export { searchTimeMs } from "./search-input.ts";

export type PinPreview =
  | { state: "loading" }
  | { state: "ready"; it?: Itinerary; status: PlanResult["status"]; missingTimetables: PlanResult["missingTimetables"]; source: TimeSource }
  | { state: "error" };

/** Preserve coverage and provenance rather than treating every empty result as no service. */
export function pinPreview(result: PlanResult): PinPreview {
  const it = result.itineraries[0];
  const sources = it?.legs.flatMap((leg) => leg.kind === "transit" ? [leg.board.time.source, leg.alight.time.source] : []) ?? [];
  const source = sources.includes("live-estimate") ? "live-estimate" : sources.includes("live") ? "live" : "scheduled";
  return { state: "ready", ...(it ? { it } : {}), status: result.status, missingTimetables: result.missingTimetables, source };
}

let remote: Comlink.Remote<PlannerApi> | undefined;
let ready: Promise<Awaited<ReturnType<PlannerApi["init"]>>> | undefined;

/** Lazily start the routing worker; the engine and timetables never touch the main thread. */
export function planner() {
  if (!remote) {
    const worker = new Worker(new URL("../worker/planner.worker.ts", import.meta.url), { type: "module", name: "railrouter-planner" });
    remote = Comlink.wrap<PlannerApi>(worker);
    // Realtime relay: the Cloudflare Worker in production, the local dev relay on localhost.
    const relay = process.env.NEXT_PUBLIC_RT_URL ?? (location.hostname === "localhost" ? "http://localhost:8787" : "");
    // A failed start (offline, deploy in progress) must not stick: drop the worker so the next call retries.
    const r = remote;
    ready = dataManifest()
      .then((m) => r.init("/data/", relay, m as Parameters<PlannerApi["init"]>[2]))
      .catch((e: unknown) => {
        worker.terminate();
        remote = undefined;
        ready = undefined;
        throw e;
      });
  }
  return { api: remote, ready: ready! };
}
