import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, MAX_PINS, storage } from "./storage.ts";

describe("device storage validation", () => {
  let values: Map<string, string>;
  beforeEach(() => {
    values = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("drops null recents and can still save a recent trip", () => {
    values.set("rr-recents", "[null]");
    expect(storage.recents()).toEqual([]);
    const trip = { fromId: "from", toId: "to", at: 123 };
    storage.pushRecent(trip);
    expect(storage.recents()).toEqual([trip]);
  });

  it("defaults invalid settings and discards unknown keys", () => {
    values.set("rr-settings", JSON.stringify({ walkExtraMin: "20", maxTransfers: null, maxWalkMin: {}, defaultOriginId: 9, extra: true }));
    expect(storage.settings()).toEqual(DEFAULT_SETTINGS);
    for (const raw of ["null", "[]", '"garbage"', "false"]) {
      values.set("rr-settings", raw);
      expect(storage.settings()).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("clamps numeric settings to the sliders; the old bufferMin setting is ignored", () => {
    values.set("rr-settings", JSON.stringify({ walkExtraMin: 99, maxTransfers: -1, maxWalkMin: 1, defaultOriginId: "origin" }));
    expect(storage.settings()).toEqual({ walkExtraMin: 15, maxTransfers: 0, maxWalkMin: 3, defaultOriginId: "origin" });
    values.set("rr-settings", JSON.stringify({ bufferMin: 10, maxTransfers: 99, maxWalkMin: 99 }));
    expect(storage.settings()).toEqual({ ...DEFAULT_SETTINGS, walkExtraMin: 2, maxTransfers: 4, maxWalkMin: 15 });
    values.set("rr-settings", JSON.stringify({ walkExtraMin: 0 }));
    expect(storage.settings().walkExtraMin).toBe(0);
    storage.saveSettings(DEFAULT_SETTINGS);
    expect(storage.settings()).toEqual(DEFAULT_SETTINGS);
  });

  it("defaults non-finite numbers and rounds valid slider steps", () => {
    values.set("rr-settings", '{"bufferMin":1e999,"maxTransfers":2.4,"maxWalkMin":1e999}');
    expect(storage.settings()).toEqual({ ...DEFAULT_SETTINGS, maxTransfers: 2 });
  });

  it("deduplicates pins, validates endpoints and caps at six", () => {
    const pin = { fromId: "from", toId: "to" };
    const more = Array.from({ length: 12 }, (_, i) => ({ fromId: `from-${i}`, toId: "to" }));
    values.set("rr-pins", JSON.stringify([null, [], { fromId: 1, toId: "to" }, { fromId: "from" }, pin, pin, ...more]));
    expect(storage.pins()).toEqual([pin, ...more.slice(0, MAX_PINS - 1)]);
  });

  it("validates recent timestamps, deduplicates pairs and caps at eight", () => {
    const trips = Array.from({ length: 12 }, (_, i) => ({ fromId: `from-${i}`, toId: "to", at: i }));
    values.set("rr-recents", JSON.stringify([null, { fromId: "x", toId: "y" }, { fromId: "x", toId: "y", at: "123" }, trips[0], trips[0], ...trips.slice(1)]));
    expect(storage.recents()).toEqual(trips.slice(0, 8));
    values.set("rr-recents", '[{"fromId":"x","toId":"y","at":1e999}]');
    expect(storage.recents()).toEqual([]);
  });

  it("keeps only unique string favorites and caps the list", () => {
    const ids = Array.from({ length: 80 }, (_, i) => `station-${i}`);
    values.set("rr-favorites", JSON.stringify([null, 1, {}, "", " ", ids[0], ...ids]));
    expect(storage.favorites()).toEqual(ids.slice(0, 50));
  });

  it("returns defaults for corrupt JSON and non-array collections", () => {
    for (const key of ["rr-settings", "rr-favorites", "rr-recents", "rr-pins"]) values.set(key, "{broken");
    expect(storage.settings()).toEqual(DEFAULT_SETTINGS);
    expect(storage.favorites()).toEqual([]);
    expect(storage.recents()).toEqual([]);
    expect(storage.pins()).toEqual([]);
    for (const key of ["rr-favorites", "rr-recents", "rr-pins"]) values.set(key, '{"fromId":"x","toId":"y"}');
    expect(storage.favorites()).toEqual([]);
    expect(storage.recents()).toEqual([]);
    expect(storage.pins()).toEqual([]);
  });

  it("returns defaults and tolerates writes when storage is blocked", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(storage.settings()).toEqual(DEFAULT_SETTINGS);
    expect(storage.recents()).toEqual([]);
    expect(storage.favorites()).toEqual([]);
    expect(storage.pins()).toEqual([]);
    expect(() => storage.pushRecent({ fromId: "x", toId: "y", at: 1 })).not.toThrow();
    expect(() => storage.savePins([])).not.toThrow();
  });
});
