// Copy the latest data generation (built by `pnpm data:build`) into public/data for the static site.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const build = join(repo, "data/build");
const out = join(here, "../public/data");
if (!existsSync(join(build, "manifest.json"))) {
  console.error("No data build found. Run `corepack pnpm data:build` at the repo root first.");
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(build, "manifest.json"), "utf8"));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(build, manifest.generation), join(out, manifest.generation), { recursive: true });
cpSync(join(repo, "config/rules.json"), join(out, "rules.json"));
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest));
console.log(`synced data generation ${manifest.generation} → public/data`);
