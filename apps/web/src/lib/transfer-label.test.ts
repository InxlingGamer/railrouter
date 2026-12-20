import { describe, expect, it } from "vitest";
import { transferLabel } from "./transfer-label.ts";

const leg = (from: string, to: string, fromName: string, toName: string, walkSec: number) => ({ fromStopId: from, toStopId: to, fromStopName: fromName, toStopName: toName, walkSec });

describe("transfer label", () => {
  it("keeps a same-stop change short", () => {
    expect(transferLabel(leg("njt-rail:107", "njt-rail:107", "Newark Penn Station", "Newark Penn Station", 0), "njt-rail", "njt-rail")).toBe("Change trains here");
  });

  it("calls a walk between platforms of one station a platform change", () => {
    expect(transferLabel(leg("path:a", "path:b", "Journal Square", "Journal Square", 60), "path", "path")).toBe("Walk ~1 min to another platform");
    expect(transferLabel(leg("path:a", "path:b", "Journal Square", "Journal Square", 0), "path", "path")).toBe("Change to another platform");
  });

  it("names the system when the agency changes", () => {
    expect(transferLabel(leg("njt-rail:105", "lirr:237", "New York Penn Station", "Penn Station", 300), "njt-rail", "lirr")).toBe("Walk ~5 min to Penn Station (LIRR)");
    expect(transferLabel(leg("njt-rail:107", "path:26733", "Newark Penn Station", "Newark", 180), "njt-rail", "path")).toBe("Walk ~3 min to Newark (PATH)");
    expect(transferLabel(leg("path:hob", "njt-rail:63", "Hoboken", "Hoboken", 180), "path", "njt-rail")).toBe("Walk ~3 min to Hoboken (NJ Transit)");
  });

  it("leaves a walk within one system as it was", () => {
    expect(transferLabel(leg("subway:L03", "subway:635", "14 St", "14 St-Union Sq", 240), "subway", "subway")).toBe("Walk ~4 min to 14 St-Union Sq");
  });
});
