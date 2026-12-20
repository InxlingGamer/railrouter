// This module is imported only by harness tests, never by production/report entrypoints.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GtfsZip } from '../../../packages/pipeline/src/gtfs-zip.ts';
import { syntheticNetwork, syntheticComplexes, syntheticOtp } from '../test/fixtures/synthetic.ts';
import { zipFiles, csv, crc32 } from './zip.ts';
import { compare, endpointCompatible, samplePairs } from './arrivals.ts';
import { expandMember, walkFlag } from './walks.ts';
import { requireMemory } from './setup.ts';
import { work } from './common.ts';
export const checks: [string, () => unknown | Promise<unknown>][] = [
  ['walk percentage threshold is strict', () => { assert.equal(walkFlag(200, 240), 'OK'); assert.equal(walkFlag(200, 241), 'TOO OPTIMISTIC'); }],
  ['walk absolute threshold uses OR', () => { assert.equal(walkFlag(1000, 1060), 'OK'); assert.equal(walkFlag(1000, 1061), 'TOO OPTIMISTIC'); }],
  ['shorter and zero-estimate walks', () => { assert.equal(walkFlag(200, 159), 'MUCH SHORTER (interiors?)'); assert.equal(walkFlag(0, 0), 'OK'); assert.equal(walkFlag(0, 61), 'TOO OPTIMISTIC'); }],
  ['parent expands to both directional platforms; missing stays missing', () => { assert.deepEqual(expandMember(syntheticNetwork, 'subway:128'), [0, 1]); assert.deepEqual(expandMember(syntheticNetwork, 'path:p'), [2]); assert.deepEqual(expandMember(syntheticNetwork, 'subway:missing'), []); }],
  ['60 deterministic distinct OD pairs retain four priority pairs', () => {
    const active = new Set(syntheticComplexes.flatMap((c) => c.stops));
    const a = samplePairs(syntheticComplexes, active), b = samplePairs(syntheticComplexes, active);
    assert.deepEqual(a, b); assert.equal(a.length, 60); assert.equal(new Set(a.map(([x, y]) => `${x.id}>${y.id}`)).size, 60);
    assert.deepEqual(a.slice(0, 4).map(([, y]) => y.id), ['bellmore', 'union-nj', 'njt-ez', 'subway-127']);
  }],
  ['an earlier result is flagged even inside agreement tolerance', () => { assert.deepEqual(compare(999000, 1000000), { delta: -1, agreement: true, earlier: true, later: false }); }],
  ['agreement boundary and later threshold', () => { assert.equal(compare(1120000, 1000000).agreement, true); assert.equal(compare(1121000, 1000000).later, true); }],
  ['memory floor stops below 6 GiB and accepts equality', () => { assert.throws(() => requireMemory(6 * 1024 ** 3 - 1), /at least 6 GiB/); assert.doesNotThrow(() => requireMemory(6 * 1024 ** 3)); }],
  ['ZIP CRC known vector', () => assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926)],
  ['CSV/ZIP round-trip supports quoted commas, Unicode, and repaired >24h times', async () => {
    const dir = join(work, 'test/fixtures'); await mkdir(dir, { recursive: true });
    const path = join(dir, 'synthetic.gtfs.zip');
    await writeFile(path, zipFiles({ 'stops.txt': csv([{ stop_id: 'x', stop_name: 'Synthetic “platform”, α', note: '"quoted"' }], ['stop_id', 'stop_name', 'note']),
      'stop_times.txt': csv([{ arrival_time: '25:02:00' }], ['arrival_time']) }));
    const z = await GtfsZip.open(path);
    try { assert.deepEqual(await z.readAll('stops.txt'), [{ stop_id: 'x', stop_name: 'Synthetic “platform”, α', note: '"quoted"' }]); assert.deepEqual(await z.readAll('stop_times.txt'), [{ arrival_time: '25:02:00' }]); } finally { z.close(); }
  }],
  ['exact endpoints accept rail and reject buses or late starts', () => {
    const a = new Set(['njt-rail:a']), b = new Set(['njt-rail:b']);
    assert.equal(endpointCompatible(syntheticOtp, a, b, 1000), true);
    assert.equal(endpointCompatible({ ...syntheticOtp, legs: [{ ...syntheticOtp.legs[0]!, mode: 'BUS' }] }, a, b, 1000), false);
    assert.equal(endpointCompatible(syntheticOtp, a, b, 2000), false);
  }],
  ['endpoint and transfer walking caps reject unsuitable OTP alternatives', () => {
    const a = new Set(['njt-rail:a']), b = new Set(['njt-rail:b']), walk = { ...syntheticOtp.legs[0]!, mode: 'WALK', transitLeg: false, trip: null, route: null, duration: 901 };
    assert.equal(endpointCompatible(syntheticOtp, new Set(['elsewhere']), b, 1000), false);
    assert.equal(endpointCompatible({ ...syntheticOtp, legs: [walk, ...syntheticOtp.legs] }, a, b, 1000), false);
    assert.equal(endpointCompatible({ ...syntheticOtp, legs: [...syntheticOtp.legs, walk, ...syntheticOtp.legs] }, a, b, 1000), false);
    assert.equal(endpointCompatible({ ...syntheticOtp, numberOfTransfers: 5 }, a, b, 1000), false);
  }],
];
