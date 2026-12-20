export interface RelayPart { name: string; status: number; fetchedAt: number; body: Uint8Array }

/** Decode the whole frame before applying any feed, so partial/malformed responses fail closed. */
export function parseFrame(bytes: Uint8Array): RelayPart[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder("utf-8", { fatal: true });
  if (bytes.length < 6 || dec.decode(bytes.subarray(0, 4)) !== "RRRT" || bytes[4] !== 1) throw new Error("Bad relay frame");
  let o = 6;
  const count = bytes[5]!;
  const out: RelayPart[] = [];
  const names = new Set<string>();
  const requireBytes = (n: number) => { if (n > bytes.length - o) throw new Error("Truncated relay frame"); };
  for (let i = 0; i < count; i++) {
    requireBytes(1);
    const n = view.getUint8(o++);
    requireBytes(n + 14);
    const name = dec.decode(bytes.subarray(o, o + n));
    if (!name || names.has(name)) throw new Error("Invalid relay feed name");
    names.add(name);
    o += n;
    const status = view.getUint16(o, true);
    o += 2;
    const fetchedAt = view.getFloat64(o, true);
    o += 8;
    if (status < 100 || status > 599 || !Number.isFinite(fetchedAt) || fetchedAt < 0) throw new Error("Invalid relay feed metadata");
    const len = view.getUint32(o, true);
    o += 4;
    requireBytes(len);
    out.push({ name, status, fetchedAt, body: bytes.subarray(o, o + len) });
    o += len;
  }
  if (o !== bytes.length) throw new Error("Trailing relay frame bytes");
  return out;
}
