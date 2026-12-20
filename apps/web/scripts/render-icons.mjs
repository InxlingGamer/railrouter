// Renders the site's mark (public/icon.svg, the single source) into the install icons and the
// 1200×630 social card. Run after a site build (the card uses the built CSS for the Geist font):
//   node apps/web/scripts/render-icons.mjs --card            social card only
//   node apps/web/scripts/render-icons.mjs --icons --card    also the PNG install icons
// A new logo is a design decision: change public/icon.svg (and `Logo` in
// src/components/icons.tsx) only after they approve it.
import { chromium } from "@playwright/test";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
const pub = `${web}public`;
const args = new Set(process.argv.slice(2));
if (!args.has("--icons") && !args.has("--card")) throw new Error("Pass --icons and/or --card");

/** Tile colour behind the mark on full-bleed icons (maskable, Apple), matching icon.svg's tile. */
const BRAND = "#10141c";
const mark = await readFile(`${pub}/icon.svg`, "utf8");
const sized = (size) => mark.replace("<svg ", `<svg width="${size}" height="${size}" `);

const browser = await chromium.launch();
const page = await browser.newPage();

if (args.has("--icons")) {
  async function png(html, size, file) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
    await page.screenshot({ path: `${pub}/icons/${file}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  // Full-bleed square with the tile scaled about the centre: maskable keeps the mark inside the 80 %
  // safe circle; iOS rounds the Apple icon's corners itself.
  const bleed = (size, scale) => `<div style="width:${size}px;height:${size}px;background:${BRAND};display:grid;place-items:center">${sized(Math.round(size * scale))}</div>`;
  await png(sized(192), 192, "icon-192.png");
  await png(sized(512), 512, "icon-512.png");
  await png(bleed(192, 0.8), 192, "icon-maskable-192.png");
  await png(bleed(512, 0.8), 512, "icon-maskable-512.png");
  await png(bleed(180, 0.94), 180, "apple-touch-icon.png");
}

if (args.has("--card")) {
  // The built stylesheet supplies Geist (next/font), so the card matches the site.
  const css = (await readdir(`${web}out/_next/static/chunks`)).filter((f) => f.endsWith(".css"));
  if (css.length === 0) throw new Error("Build the site first (out/_next/static/chunks/*.css not found)");
  const card = `${web}out/__social-card.html`;
  await writeFile(card, `<!doctype html><html><head>${css.map((f) => `<link rel="stylesheet" href="_next/static/chunks/${f}">`).join("")}
<style>
  body { margin: 0; width: 1200px; height: 630px; font-family: Geist, system-ui, sans-serif; background: #0a0c10; color: #f2f4f8;
    background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
    background-size: 32px 32px; display: flex; flex-direction: column; justify-content: center; padding: 0 96px; box-sizing: border-box; }
  .brand { display: flex; align-items: center; gap: 28px; }
  .brand b { font-size: 64px; font-weight: 650; letter-spacing: -0.03em; }
  h1 { margin: 56px 0 0; font-size: 72px; line-height: 1.05; font-weight: 650; letter-spacing: -0.035em; }
  h1 span { color: #7a94ff; }
  p { margin: 28px 0 0; font-size: 30px; color: #aab2c0; letter-spacing: -0.01em; }
</style></head><body>
  <div class="brand">${sized(112)}<b>RailRouter</b></div>
  <h1>Every connection, <span>exact to the minute.</span></h1>
  <p>NJ Transit · PATH · LIRR · Subway · Light Rail</p>
</body></html>`);
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(`file:///${card.replace(/\\/g, "/")}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${pub}/og.png`, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await rm(card);
}
await browser.close();
console.log("done");
