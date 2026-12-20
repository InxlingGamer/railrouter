import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { it } from "vitest";
import type { DataManifest } from "./data";
import type { GeometryFile } from "@railrouter/core";

it.each(["data", "geometry"])("bounds hanging %s fetches and retries after timeout", async (module) => {
  const deadlines: number[] = [];
  let calls = 0;
  const manifest: DataManifest = { generation: "test", builtAt: "", geometry: { path: { file: "test/geo/path.gz" } } };
  const geometry: GeometryFile = { version: 1, ns: "path", generation: "test", segments: {} };
  const fetchMemory = async (_url: string, init?: RequestInit): Promise<Response> => {
    calls++;
    if (calls === 1) return new Promise<Response>((_, reject) => {
      assert.ok(init?.signal);
      init.signal.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    });
    return module === "data" ? Response.json(manifest) : new Response(gzipSync(JSON.stringify(geometry)));
  };
  const source = readFileSync(new URL(`./${module}.ts`, import.meta.url), "utf8");
  const js = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2023 } }).outputText;
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", "fetch", "AbortSignal", js)(() => ({ dataManifest: async () => manifest }), exports, fetchMemory, {
    timeout: (ms: number) => { deadlines.push(ms); return AbortSignal.timeout(5); },
  });
  const load = module === "data" ? exports.dataManifest as () => Promise<DataManifest> : () => (exports.loadGeometry as (ns: string) => Promise<GeometryFile>)("path");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await assert.rejects(Promise.race([load(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("no deadline")), 1000); })]), (error: unknown) => error instanceof Error && error.name === "TimeoutError");
  } finally { clearTimeout(timer); }
  assert.deepEqual(await load(), module === "data" ? manifest : geometry);
  await load();
  assert.equal(calls, 2);
  assert.deepEqual(deadlines, [module === "data" ? 10_000 : 30_000, module === "data" ? 10_000 : 30_000]);
});
