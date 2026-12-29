import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastText, milesAway } from "./format.ts";

const rgb = (hex: string) => hex.replace(/^#/, "").match(/../g)!.map((v) => parseInt(v, 16));
const luminance = (color: number[]) => color.reduce((sum, c, i) => {
  const s = c / 255;
  return sum + (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i]!;
}, 0);
const ratio = (a: number[], b: number[]) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const over = (rgba: string, bg: number[]) => {
  const [r, g, b, alpha] = rgba.match(/[\d.]+/g)!.map(Number);
  return [r!, g!, b!].map((v, i) => v * alpha! + bg[i]! * (1 - alpha!));
};

describe("near-me distance", () => {
  it.each([
    [0, "under 0.1 mi away"],
    [0.16, "under 0.1 mi away"],
    [0.161, "0.1 mi away"],
    [0.35, "0.2 mi away"],
    [1.609344, "1.0 mi away"],
    [2, "1.2 mi away"],
    [30, "18.6 mi away"],
  ])("shows %s km in miles", (km, text) => {
    expect(milesAway(km)).toBe(text);
  });
});

describe("route pill contrast", () => {
  it.each([
    ["PATH green", "6CBE45"], ["green", "009B5A"], ["NJCL light blue", "03A3DF"], ["Subway yellow", "FCCC0A"],
    ["Subway red", "EE352E"], ["HBLR teal", "008080"], ["white", "FFFFFF"], ["black", "000000"],
    ["near the crossover", "777777"],
  ])("keeps white at 4.5:1 or better, otherwise the stronger contrast, for %s", (_, bg) => {
    const white = ratio(rgb(bg), rgb("ffffff"));
    const best = Math.max(white, ratio(rgb(bg), rgb("0d1117")));
    const chosen = ratio(rgb(bg), rgb(contrastText(bg)));
    expect(chosen).toBeCloseTo(white >= 4.5 ? white : best, 10);
    expect(chosen).toBeGreaterThanOrEqual(Math.min(4.5, best));
  });

  it("keeps white where it meets AA and uses dark text elsewhere", () => {
    expect(contrastText("03A3DF")).toBe("#0d1117"); // NJCL light blue, white 2.9:1
    expect(contrastText("65C100")).toBe("#0d1117"); // PATH green, white 2.3:1
    expect(contrastText("EE352E")).toBe("#0d1117"); // subway red, white 3.9:1
    expect(contrastText("009952")).toBe("#0d1117"); // subway green, white 3.7:1
    expect(contrastText("EB6800")).toBe("#0d1117"); // subway orange, white 3.2:1
    expect(contrastText("DD3439")).toBe("#ffffff"); // NJT NEC red, white 4.5:1
    expect(contrastText("008080")).toBe("#ffffff");
    expect(contrastText("#FCCC0A")).toBe("#0d1117");
  });
});

describe("theme text contrast", () => {
  const css = readFileSync(new URL("../styles/globals.css", import.meta.url), "utf8");
  const themes = [css.match(/:root \{([^}]+)\}/)![1]!, css.match(/:root\[data-theme="dark"\] \{([^}]+)\}/)![1]!];
  it.each(themes)("keeps small text at AA on its actual surfaces", (theme) => {
    const token = Object.fromEntries([...theme.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
    const page = rgb(token.bg!);
    // The page's 1 px background grid lines are decoration, not a reading surface.
    const bases = [page, rgb(token.surface!), rgb(token["surface-2"]!), over(token["surface-glass"]!, page)];
    const tints = ["accent", "ok", "warn", "danger"].flatMap((t) => bases.map((bg) => over(token[`${t}-soft`]!, bg)));
    for (const text of ["text", "text-2", "text-3"]) {
      for (const bg of [...bases, ...tints]) expect(ratio(rgb(token[text]!), bg)).toBeGreaterThanOrEqual(4.5);
    }
    for (const text of ["accent", "ok", "warn", "danger", "live"]) {
      for (const bg of bases) expect(ratio(rgb(token[text]!), bg)).toBeGreaterThanOrEqual(4.5);
      const soft = text === "live" ? "ok" : text;
      for (const bg of bases) expect(ratio(rgb(token[text]!), over(token[`${soft}-soft`]!, bg))).toBeGreaterThanOrEqual(4.5);
    }
    // Agency alert links use the accent token inside a warning surface.
    for (const bg of bases) expect(ratio(rgb(token.accent!), over(token["warn-soft"]!, bg))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(token["accent-text"]!), rgb(token.accent!))).toBeGreaterThanOrEqual(4.5);
  });
});
