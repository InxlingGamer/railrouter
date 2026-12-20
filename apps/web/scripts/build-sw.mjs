import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const out = resolve("out");
const entry = fileURLToPath(new URL("../src/sw/sw.ts", import.meta.url));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function walk(dir, prefix = "") {
  const files = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = `${prefix}${item.name}`;
    if (item.isDirectory()) files.push(...await walk(join(dir, item.name), `${path}/`));
    else if (item.isFile()) files.push(path);
  }
  return files;
}

try {
  if (!(await stat(join(out, "index.html"))).isFile()) throw new Error("out/index.html is missing");
  // Pages served offline: "/" and the About page ("/about"; Pages serves about.html there).
  const files = ["index.html"];
  try { if ((await stat(join(out, "about.html"))).isFile()) files.push("about.html"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const dir of ["_next/static", "icons"]) {
    try { files.push(...await walk(join(out, dir), `${dir}/`)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  for (const file of ["manifest.webmanifest", "icon.svg"]) {
    try { if ((await stat(join(out, file))).isFile()) files.push(file); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const entries = await Promise.all(files.filter((file) => !file.endsWith(".txt") &&
    !file.split("/").some((part) => part.startsWith("_not-found") || part === "404.html" || part === "sw.js"))
    .map(async (file) => {
      const bytes = await readFile(join(out, file));
      return { path: file === "index.html" ? "/" : file === "about.html" ? "/about" : `/${file}`, hash: digest(bytes), bytes: bytes.length };
    }));
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const buildId = digest(entries.map((e) => `${e.path} ${e.hash}`).join("\n")).slice(0, 12);
  await build({
    entryPoints: [entry], outfile: join(out, "sw.js"), bundle: true, format: "iife", target: "es2022", minify: true,
    define: { __BUILD_ID__: JSON.stringify(buildId), __PRECACHE__: JSON.stringify(entries.map((e) => e.path)) },
  });
  console.log(`service worker ${buildId}: ${entries.length} files, ${entries.reduce((sum, e) => sum + e.bytes, 0)} bytes`);
} catch (error) {
  console.error(`build-sw: ${error.message}`);
  process.exitCode = 1;
}
