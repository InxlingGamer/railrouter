import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

describe("geometry download retries", () => {
  it.each(["network", "http", "json"])("retries a rejected %s manifest on the next open", async (failure) => {
    vi.resetModules();
    const fetcher = vi.fn();
    if (failure === "network") fetcher.mockRejectedValueOnce(new Error("offline"));
    else if (failure === "http") fetcher.mockResolvedValueOnce(new Response("", { status: 503 }));
    else fetcher.mockResolvedValueOnce(new Response("{broken"));
    fetcher.mockResolvedValue(new Response('{"geometry":{}}'));
    vi.stubGlobal("fetch", fetcher);
    const { loadGeometry } = await import("./geometry.ts");
    await expect(loadGeometry("test")).rejects.toThrow();
    await expect(loadGeometry("test")).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("retries failed geometry downloads without refetching the successful manifest", async () => {
    vi.resetModules();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('{"geometry":{"test":{"file":"test.json.gz"}}}'))
      .mockResolvedValueOnce(new Response("", { status: 502 }))
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    const { loadGeometry } = await import("./geometry.ts");
    await expect(loadGeometry("test")).rejects.toThrow("HTTP 502");
    await expect(loadGeometry("test")).rejects.toThrow("HTTP 503");
    expect(fetcher.mock.calls.map((call) => call[0])).toEqual(["/data/manifest.json", "/data/test.json.gz", "/data/test.json.gz"]);
  });

  it("shares pending downloads and caches genuinely unpublished geometry", async () => {
    vi.resetModules();
    const fetcher = vi.fn().mockResolvedValue(new Response('{"geometry":{}}'));
    vi.stubGlobal("fetch", fetcher);
    const { loadGeometry } = await import("./geometry.ts");
    const first = loadGeometry("test");
    expect(loadGeometry("test")).toBe(first);
    await expect(first).resolves.toBeUndefined();
    await expect(loadGeometry("test")).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
