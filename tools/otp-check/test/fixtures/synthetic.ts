import type { Network, StationComplex } from '../../../../packages/core/src/index.ts';
import type { OtpItinerary } from '../../src/otp.ts';
export const syntheticNetwork = {
  stops: [{ id: 'subway:128N', agency: 'subway' }, { id: 'subway:128S', agency: 'subway' }, { id: 'path:p', agency: 'path' }],
} as Network;
export const syntheticComplexes: StationComplex[] = ['ninth-st-congress', 'bellmore', 'union-nj', 'njt-ez', 'subway-127', ...Array.from({ length: 15 }, (_, i) => `synthetic-${i}`)].map((id, i) => ({
  id, name: id, locality: 'synthetic', aliases: [], agencies: ['subway'], lat: 40, lon: -74, stops: [i],
}));
export const syntheticOtp: OtpItinerary = { startTime: 1000, endTime: 100000, walkTime: 0, walkDistance: 0, numberOfTransfers: 0,
  legs: [{ mode: 'RAIL', transitLeg: true, startTime: 1000, endTime: 100000, duration: 99, distance: 500,
    from: { name: 'synthetic origin', stop: { gtfsId: 'njt-rail:a' } }, to: { name: 'synthetic destination', stop: { gtfsId: 'njt-rail:b' } },
    trip: { gtfsId: 'njt-rail:synthetic-trip' }, route: { gtfsId: 'njt-rail:r', shortName: 'test', longName: 'synthetic test route' } }] };
