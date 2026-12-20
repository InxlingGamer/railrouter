import type { FeedMessage } from "./model.ts";

/** Bounded protobuf reader. int32 is two's complement; sint32 is zigzag (not GTFS delay). */
export class ProtoReader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}
  get done(): boolean { return this.pos === this.bytes.length; }
  private take(n: number): Uint8Array {
    if (!Number.isSafeInteger(n) || n < 0 || this.pos + n > this.bytes.length) throw new RangeError("Truncated protobuf input");
    const b = this.bytes.subarray(this.pos, this.pos + n); this.pos += n; return b;
  }
  varint(): bigint {
    let n = 0n;
    for (let i = 0; i < 10; i++) {
      const b = this.take(1)[0]!;
      if (i === 9 && b > 1) throw new RangeError("Invalid 64-bit varint");
      n |= BigInt(b & 127) << BigInt(i * 7);
      if (b < 128) return n;
    }
    throw new RangeError("Invalid varint");
  }
  uint(): number { const n = this.varint(); if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Unsafe protobuf integer"); return Number(n); }
  int32(): number { return Number(BigInt.asIntN(32, this.varint())); }
  int64(): number { const n = Number(BigInt.asIntN(64, this.varint())); if (!Number.isSafeInteger(n)) throw new RangeError("Unsafe protobuf integer"); return n; }
  sint(): number { const n = this.varint(); const v = Number((n >> 1n) ^ -(n & 1n)); if (!Number.isSafeInteger(v)) throw new RangeError("Unsafe zigzag integer"); return v; }
  bytesValue(): Uint8Array { return this.take(this.uint()); }
  string(): string { return new TextDecoder("utf-8", { fatal: true }).decode(this.bytesValue()); }
  fixed(w: number): number { const b = this.take(w === 5 ? 4 : 8); const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return w === 5 ? d.getFloat32(0, true) : d.getFloat64(0, true); }
  tag(): [number, number] { const n = this.uint(); const f = Math.floor(n / 8), w = n % 8; if (f === 0 || f > 0x1fffffff || w > 5) throw new Error("Invalid protobuf tag"); return [f, w]; }
  skip(w: number, field: number, depth = 0): void {
    if (depth > 64) throw new Error("Protobuf nesting too deep");
    if (w === 0) { this.varint(); return; }
    if (w === 1 || w === 5) { this.take(w === 1 ? 8 : 4); return; }
    if (w === 2) { this.bytesValue(); return; }
    if (w === 3) { while (!this.done) { const [f, wire] = this.tag(); if (wire === 4) { if (f !== field) throw new Error("Mismatched group"); return; } this.skip(wire, f, depth + 1); } throw new Error("Truncated group"); }
    throw new Error("Unexpected end group");
  }
}
type Kind = "string" | "uint" | "int32" | "int64" | "bool" | "float" | "double" | Schema;
type Field = [name: string, kind: Kind, repeated?: boolean];
type Schema = { fields: Record<number, Field>; defaults?: Record<string, unknown>; required?: string[] };
const schema = (fields: Schema["fields"], defaults?: Schema["defaults"], required?: string[]): Schema => ({ fields, ...(defaults ? { defaults } : {}), ...(required ? { required } : {}) });
const nyctTrip = schema({ 1: ["trainId", "string"], 2: ["isAssigned", "bool"], 3: ["direction", "uint"] });
const trip = schema({ 1: ["tripId", "string"], 2: ["startTime", "string"], 3: ["startDate", "string"], 4: ["scheduleRelationship", "uint"], 5: ["routeId", "string"], 6: ["directionId", "uint"], 1001: ["nyct", nyctTrip] });
const event = schema({ 1: ["delay", "int32"], 2: ["time", "int64"], 3: ["uncertainty", "int32"] });
const stop = schema({ 1: ["stopSequence", "uint"], 2: ["arrival", event], 3: ["departure", event], 4: ["stopId", "string"], 5: ["scheduleRelationship", "uint"], 1001: ["nyct", schema({ 1: ["scheduledTrack", "string"], 2: ["actualTrack", "string"] })], 1005: ["railroad", schema({ 1: ["track", "string"], 2: ["trainStatus", "string"] })] });
const vehicle = schema({ 1: ["id", "string"], 2: ["label", "string"], 3: ["licensePlate", "string"] });
const update = schema({ 1: ["trip", trip], 2: ["stopTimeUpdate", stop, true], 3: ["vehicle", vehicle], 4: ["timestamp", "uint"], 5: ["delay", "int32"] }, { stopTimeUpdate: [] }, ["trip"]);
const position = schema({ 1: ["latitude", "float"], 2: ["longitude", "float"], 3: ["bearing", "float"], 4: ["odometer", "double"], 5: ["speed", "float"] }, undefined, ["latitude", "longitude"]);
const vp = schema({ 1: ["trip", trip], 2: ["position", position], 3: ["currentStopSequence", "uint"], 4: ["currentStatus", "uint"], 5: ["timestamp", "uint"], 6: ["congestionLevel", "uint"], 7: ["stopId", "string"], 8: ["vehicle", vehicle], 9: ["occupancyStatus", "uint"], 10: ["occupancyPercentage", "uint"] });
const translated = schema({ 1: ["translation", schema({ 1: ["text", "string"], 2: ["language", "string"] }, undefined, ["text"]), true] }, { translation: [] });
const alert = schema({ 1: ["activePeriod", schema({ 1: ["start", "uint"], 2: ["end", "uint"] }), true], 5: ["informedEntity", schema({ 1: ["agencyId", "string"], 2: ["routeId", "string"], 3: ["routeType", "int32"], 4: ["trip", trip], 5: ["stopId", "string"], 6: ["directionId", "uint"] }), true], 6: ["cause", "uint"], 7: ["effect", "uint"], 8: ["url", translated], 10: ["headerText", translated], 11: ["descriptionText", translated], 14: ["severityLevel", "uint"] }, { activePeriod: [], informedEntity: [] });
const feedSchema = schema({ 1: ["header", schema({ 1: ["gtfsRealtimeVersion", "string"], 2: ["incrementality", "uint"], 3: ["timestamp", "uint"] }, undefined, ["gtfsRealtimeVersion"])], 2: ["entity", schema({ 1: ["id", "string"], 2: ["isDeleted", "bool"], 3: ["tripUpdate", update], 4: ["vehicle", vp], 5: ["alert", alert] }, undefined, ["id"]), true] }, { entity: [] }, ["header"]);
function decode(bytes: Uint8Array, s: Schema, depth = 0): Record<string, unknown> {
  if (depth > 64) throw new Error("Protobuf nesting too deep");
  const out = structuredClone(s.defaults ?? {}), r = new ProtoReader(bytes);
  while (!r.done) {
    const [f, w] = r.tag(), field = s.fields[f];
    if (!field) { r.skip(w, f); continue; }
    const [name, kind, repeated] = field;
    const wire = typeof kind === "object" || kind === "string" ? 2 : kind === "float" ? 5 : kind === "double" ? 1 : 0;
    if (w !== wire) throw new Error(`Wrong wire type for field ${f}`);
    const value = typeof kind === "object" ? decode(r.bytesValue(), kind, depth + 1) : kind === "string" ? r.string() : kind === "bool" ? r.uint() !== 0 : kind === "float" || kind === "double" ? r.fixed(w) : kind === "int32" ? r.int32() : kind === "int64" ? r.int64() : r.uint();
    if (repeated) { const arr = (out[name] ??= []) as unknown[]; arr.push(value); } else out[name] = value;
  }
  for (const key of s.required ?? []) if (out[key] === undefined) throw new Error(`Missing required protobuf field ${key}`);
  return out;
}
export function decodeFeedMessage(bytes: Uint8Array): FeedMessage { return decode(bytes, feedSchema) as unknown as FeedMessage; }
