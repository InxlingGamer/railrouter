import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { readFeedBody } from "./fetch.ts";

function response(chunks: number[], length?: string) {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const n = chunks.shift();
      if (n === undefined) controller.close();
      else controller.enqueue(new Uint8Array(n));
    },
    cancel() { cancelled = true; },
  });
  return { res: new Response(body, { headers: length === undefined ? {} : { "content-length": length } }), cancelled: () => cancelled };
}

describe("bounded feed downloads", () => {
  it("accepts the exact size ceiling without Content-Length", async () => {
    const r = response([2, 3]);
    assert.equal((await readFeedBody(r.res, 5)).length, 5);
    assert.equal(r.res.body!.locked, false);
  });
  it("rejects a declared oversized body and cancels it before reading", async () => {
    const r = response([1, 1], "6");
    await assert.rejects(readFeedBody(r.res, 5), /exceeds 5 byte limit/);
    assert.equal(r.cancelled(), true);
    assert.equal(r.res.body!.locked, false);
  });
  it("counts streamed bytes with absent or misleading Content-Length", async () => {
    for (const length of [undefined, "1"]) {
      const r = response([3, 3, 3, 3], length);
      await assert.rejects(readFeedBody(r.res, 5), /exceeds 5 byte limit/);
      assert.equal(r.cancelled(), true);
      assert.equal(r.res.body!.locked, false);
    }
  });
  it("propagates a failed response stream", async () => {
    const res = new Response(new ReadableStream({ start(c) { c.error(new Error("download interrupted")); } }));
    await assert.rejects(readFeedBody(res, 5), /download interrupted/);
    assert.equal(res.body!.locked, false);
  });
  it("rejects a response without a body", async () => {
    await assert.rejects(readFeedBody(new Response(null), 5), /no body/);
  });
});
