// Write out/_headers (Cloudflare Pages) after `next build`: security headers for every response and
// long-lived caching for content-addressed files. Next's static export inlines a few scripts (the
// theme script from _document.tsx and any inline runtime) whose bytes change per
// build, so the CSP allows exactly those scripts by SHA-256 hash instead of 'unsafe-inline'.
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const out = resolve("out");

async function htmlFiles(dir) {
  const files = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) files.push(...await htmlFiles(path));
    else if (item.name.endsWith(".html")) files.push(path);
  }
  return files;
}

/** Hashes of every executable inline <script> (no src) in the exported pages. */
async function inlineScriptHashes() {
  const hashes = new Set();
  for (const file of await htmlFiles(out)) {
    const html = await readFile(file, "utf8");
    for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\bsrc\s*=/i.test(attrs)) continue;
      const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      // Pages Router's __NEXT_DATA__ is data, not executable inline JavaScript.
      if ((type?.[1] ?? type?.[2] ?? type?.[3] ?? "").trim().toLowerCase() === "application/json") continue;
      hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
    }
  }
  return [...hashes].sort();
}

/** Origin of the realtime relay the app was built against (see src/lib/planner.ts). */
function relayOrigin() {
  const url = process.env.NEXT_PUBLIC_RT_URL;
  if (url) return new URL(url).origin;
  return "http://localhost:8787"; // local builds only; planner.ts uses it on localhost
}

try {
  const scripts = await inlineScriptHashes();
  if (scripts.length === 0) throw new Error("no inline scripts found; is out/ a Next export?");
  const { generation } = JSON.parse(await readFile(join(out, "data/manifest.json"), "utf8"));
  const vendor = (await readdir(join(out, "vendor"), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);

  const csp = [
    "default-src 'self'",
    `script-src 'self' ${scripts.join(" ")}`,
    // React style attributes and MapLibre's inline element styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    // Relay (live data) and the OpenFreeMap basemap (style, tiles, glyphs, sprites).
    `connect-src 'self' ${relayOrigin()} https://tiles.openfreemap.org`,
    // Planner worker (same origin) and MapLibre's blob: worker.
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");

  const immutable = "public, max-age=31536000, immutable";
  const rules = [
    ["/*", {
      "Strict-Transport-Security": "max-age=31536000",
      "Content-Security-Policy": csp,
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "geolocation=(self), camera=(), microphone=(), payment=(), usb=(), browsing-topics=()",
      "Cross-Origin-Opener-Policy": "same-origin",
    }],
    // Content-addressed: file names (Next chunks), the data generation id and the MapLibre version change with content.
    ["/_next/static/*", { "Cache-Control": immutable }],
    [`/data/${generation}/*`, { "Cache-Control": immutable }],
    ...vendor.map((dir) => [`/vendor/${dir}/*`, { "Cache-Control": immutable }]),
    // The service worker must be revalidated on every update check.
    ["/sw.js", { "Cache-Control": "no-cache" }],
  ];
  const text = rules.map(([path, headers]) => [path, ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)].join("\n")).join("\n\n") + "\n";
  await writeFile(join(out, "_headers"), text);
  console.log(`_headers: ${scripts.length} inline script hashes, relay ${relayOrigin()}, generation ${generation}`);
} catch (error) {
  console.error(`build-headers: ${error.message}`);
  process.exitCode = 1;
}
