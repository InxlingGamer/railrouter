import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import type { FeedRules } from "./load-feed.ts";

const config = JSON.parse(await readFile(new URL("../../../config/agencies.json", import.meta.url), "utf8")) as {
  feeds: Record<string, FeedRules & { expectRouteNames?: Record<string, string>; routeNames?: Record<string, string> }>;
};

/** Every route-keyed setting of a feed config. */
const routeKeys = (rules: (typeof config.feeds)[string]) => [
  ...rules.allowRoutes,
  ...Object.keys(rules.knownExcluded ?? {}),
  ...Object.keys(rules.routeNames ?? {}),
  ...Object.keys(rules.expectRouteNames ?? {}),
];

describe("config/agencies.json", () => {
  // NJ TRANSIT numbers routes by their position in the file, so a numeric route_id names a different
  // line as soon as a line before it comes or goes (ADR-012: njt-rail 2026-11-05, njt-hblr 2026-11-27).
  it("never keys an NJT feed by its positional route ids", () => {
    const njt = Object.entries(config.feeds).filter(([, rules]) => rules.defaultAgency.startsWith("njt-"));
    expect(njt.length).toBeGreaterThan(0);
    for (const [feed, rules] of njt) {
      const numeric = routeKeys(rules).filter((key) => /^\d+$/.test(key));
      expect(numeric, `${feed}: key routes by line code ("routeKey": "route_short_name")`).toEqual([]);
    }
  });

  // The short-notice HBLR feed is rebased onto the public file by stop code, and the build stops on any
  // stop the public file lacks. HBLR's track junctions are timing points in its trips (2026-12-19) but
  // not stations in the public file, so both HBLR sources must drop them before rebasing.
  it("drops HBLR's track junctions from the short-notice HBLR feed", () => {
    expect(config.feeds["njt-hblr-api"]!.nonPassengerStops).toEqual(expect.arrayContaining(["30848", "30849"]));
  });

  it("guards every allowed NJT line against its code being reused for another line", () => {
    for (const [feed, rules] of Object.entries(config.feeds)) {
      if (rules.routeKey !== "route_short_name") continue;
      expect(Object.keys(rules.expectRouteNames ?? {}).sort(), feed).toEqual([...rules.allowRoutes].sort());
    }
  });
});
