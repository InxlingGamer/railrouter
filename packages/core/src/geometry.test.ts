import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline, lookupSegment, segmentKey, type GeometryFile } from "./geometry.ts";

describe("encoded polylines", () => {
  it("matches Google's reference example", () => {
    const pts: [number, number][] = [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]];
    expect(encodePolyline(pts)).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual(pts);
  });

  it("round-trips NJ/NY coordinates to ~1 m", () => {
    const pts: [number, number][] = [[40.73550122, -74.02870942], [40.735401, -74.030884], [40.7486, -73.98846]];
    for (const [[a, b], [c, d]] of decodePolyline(encodePolyline(pts)).map((p, i) => [p, pts[i]!] as const)) {
      expect(Math.abs(a - c)).toBeLessThanOrEqual(5e-6);
      expect(Math.abs(b - d)).toBeLessThanOrEqual(5e-6);
    }
  });

  it("rejects truncated input", () => {
    expect(() => decodePolyline("_p~iF~ps|U_")).toThrow(/truncated/);
  });
});

describe("segments", () => {
  it("stores each pair once and reverses for the other direction", () => {
    expect(segmentKey("path:2", "path:1")).toBe(segmentKey("path:1", "path:2"));
    const file: GeometryFile = { version: 1, ns: "path", generation: "g", segments: { [segmentKey("path:1", "path:2")]: encodePolyline([[40.1, -74.1], [40.2, -74.2]]) } };
    expect(lookupSegment(file, "path:1", "path:2")).toEqual([[40.1, -74.1], [40.2, -74.2]]);
    expect(lookupSegment(file, "path:2", "path:1")).toEqual([[40.2, -74.2], [40.1, -74.1]]);
    expect(lookupSegment(file, "path:1", "path:3")).toBeUndefined();
  });
});
