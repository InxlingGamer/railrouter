import assert from "node:assert/strict";
import { it } from "vitest";
import { parseFrame } from "./relay-frame";

it("rejects invalid magic, version, count, names, lengths, metadata and trailing bytes before consuming feeds", () => {
  const frame = new Uint8Array(23);
  frame.set(new TextEncoder().encode("RRRT"));
  frame[4] = 1; frame[5] = 1; frame[6] = 1; frame[7] = 120;
  const view = new DataView(frame.buffer);
  view.setUint16(8, 200, true); view.setFloat64(10, 1234, true); view.setUint32(18, 1, true); frame[22] = 42;
  assert.deepEqual(parseFrame(frame), [{ name: "x", status: 200, fetchedAt: 1234, body: Uint8Array.of(42) }]);
  for (let end = 0; end < frame.length; end++) assert.throws(() => parseFrame(frame.subarray(0, end)));
  for (const [offset, value] of [[0, 0], [4, 2], [5, 2], [6, 0], [6, 255], [7, 255]] as const) {
    const corrupt = frame.slice(); corrupt[offset] = value;
    assert.throws(() => parseFrame(corrupt));
  }
  const tooLong = frame.slice(); new DataView(tooLong.buffer).setUint32(18, 2, true);
  assert.throws(() => parseFrame(tooLong));
  const badClock = frame.slice(); new DataView(badClock.buffer).setFloat64(10, NaN, true);
  assert.throws(() => parseFrame(badClock));
  assert.throws(() => parseFrame(Uint8Array.from([...frame, 0])));
  const duplicate = Uint8Array.from([...frame, ...frame.subarray(6)]); duplicate[5] = 2;
  assert.throws(() => parseFrame(duplicate));
});
