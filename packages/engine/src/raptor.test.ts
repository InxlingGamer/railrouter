import { describe, expect, it } from 'vitest';
import { addTrip, network, timetable } from '../../verify/test/fixtures/networks.ts';
import { Raptor, type RangeQuery } from './raptor.ts';
import { buildSearchTimetable } from './search-timetable.ts';

describe('RAPTOR scan order and boarding boundaries (synthetic fixtures)', () => {
  it('retains first-discovered pattern order on ties, including a second range on the same router', () => {
    const net = network();
    const day = timetable();
    addTrip(day, [0, 2], [100, 200]);
    addTrip(day, [1, 2], [100, 200]);
    const raptor = new Raptor(buildSearchTimetable(net, [day], day.date), 3);
    const q: RangeQuery = { origins: [1, 0], destinations: [2], fromSec: 100, toSec: 100, maxLegs: 1, bufferSec: 0 };
    expect(raptor.range(q)[0]!.legs[0]!.pattern).toBe(1);
    expect(raptor.range({ ...q, origins: [0, 1] })[0]!.legs[0]!.pattern).toBe(0);
    expect(raptor.range(q)[0]!.legs[0]!.pattern).toBe(1);
  });

  it('moves the scan start earlier when a later-discovered origin precedes it on the pattern', () => {
    const net = network();
    const day = timetable();
    addTrip(day, [0, 1, 2], [100, 200, 300]);
    const raptor = new Raptor(buildSearchTimetable(net, [day], day.date), 3);
    const [journey] = raptor.range({ origins: [1, 0], destinations: [2], fromSec: 100, toSec: 100, maxLegs: 1, bufferSec: 0 });
    expect(journey!.legs[0]!.boardPos).toBe(0);
    expect(journey!.arrivalSec).toBe(300);
  });

  it('boards at the inclusive last-departure boundary, retaining the first trip when departures tie', () => {
    const net = network();
    const day = timetable();
    const pattern = addTrip(day, [0, 2], [100, 200]);
    addTrip(day, [0, 2], [100, 250]);
    day.patterns.pop();
    pattern.trips = Int32Array.from([0, 1]);
    pattern.arrivals = Int32Array.from([100, 200, 100, 250]);
    pattern.departures = pattern.arrivals.slice();
    const raptor = new Raptor(buildSearchTimetable(net, [day], day.date), 3);
    const q: RangeQuery = { origins: [0], destinations: [2], fromSec: 100, toSec: 100, maxLegs: 1, bufferSec: 0 };
    expect(raptor.range(q)[0]!.legs[0]!.tripPos).toBe(0);
    expect(raptor.range({ ...q, fromSec: 101, toSec: 101 })).toEqual([]);
  });

  it('can switch to an earlier trip at a later origin stop while scanning an already-boarded trip', () => {
    const net = network();
    const day = timetable();
    const pattern = addTrip(day, [0, 1, 2], [100, 200, 300]);
    addTrip(day, [0, 1, 2], [150, 250, 350]);
    day.patterns.pop();
    pattern.trips = Int32Array.from([0, 1]);
    pattern.arrivals = Int32Array.from([100, 200, 300, 150, 250, 350]);
    pattern.departures = pattern.arrivals.slice();
    const raptor = new Raptor(buildSearchTimetable(net, [day], day.date), 3);
    const [journey] = raptor.range({ origins: [0, 1], destinations: [2], fromSec: 150, toSec: 150, maxLegs: 1, bufferSec: 0 });
    expect(journey!.legs[0]).toMatchObject({ tripPos: 0, boardPos: 1, alightPos: 2 });
    expect(journey!.arrivalSec).toBe(300);
  });
});
