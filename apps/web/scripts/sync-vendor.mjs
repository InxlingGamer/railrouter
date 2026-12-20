// Copy MapLibre's browser files into public/vendor so the map can load them on demand.
// They are served unbundled on purpose: MapLibre 6 resolves its worker relative to its own URL,
// and the main module and the worker must share one copy of maplibre-gl-shared.
// Files are renamed .mjs → .js so every static host serves them as JavaScript.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve("maplibre-gl/package.json"));
const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const outRoot = join(here, "../public/vendor");
const out = join(outRoot, `maplibre-gl-${version}`);
rmSync(outRoot, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of ["maplibre-gl", "maplibre-gl-shared", "maplibre-gl-worker"]) {
  const src = readFileSync(join(pkgDir, "dist", `${name}.mjs`), "utf8")
    .replaceAll("./maplibre-gl-shared.mjs", "./maplibre-gl-shared.js")
    .replace(/\n?\/\/# sourceMappingURL=.*$/, "");
  writeFileSync(join(out, `${name}.js`), src);
}
writeFileSync(join(out, "maplibre-gl.css"), readFileSync(join(pkgDir, "dist/maplibre-gl.css")));
console.log(`synced maplibre-gl ${version} → public/vendor`);
