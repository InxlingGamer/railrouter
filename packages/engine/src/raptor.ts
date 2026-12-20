import { canAlight, canBoard } from "@railrouter/core";
import type { SearchTimetable } from "./search-timetable.ts";

const INF = 0x3fffffff;

export interface RaptorLeg {
  /** Index into SearchTimetable.patterns. */
  pattern: number;
  /** Trip position within the pattern. */
  tripPos: number;
  boardPos: number;
  alightPos: number;
  /** Index into Network.transfers used before boarding this leg; -1 for the first leg. */
  transferBefore: number;
}

export interface RaptorJourney {
  legs: RaptorLeg[];
  departureSec: number;
  arrivalSec: number;
}

export interface RangeQuery {
  origins: number[];
  destinations: number[];
  /** Earliest departure (inclusive) and latest departure (inclusive), anchor-relative seconds. */
  fromSec: number;
  toSec: number;
  /** Maximum number of vehicles (= maxTransfers + 1). */
  maxLegs: number;
  /** User buffer; transfers use max(requiredSec, bufferSec). */
  bufferSec: number;
  /** Optional arrive-by bound: labels later than this are pruned. */
  latestArrivalSec?: number;
}

/**
 * Range RAPTOR with two labels per round (ADR-003 #2):
 *  - veh[k][p]   earliest arrival at p *by vehicle* using k vehicles,
 *  - board[k][p] earliest time a (k+1)-th vehicle may be boarded at p.
 * board[k] is only ever set by transfer relaxation (including the same-stop self transfer, whose
 * requiredSec ≥ floor), except board[0] at the origins. So every change of vehicle — same stop,
 * same agency or not — waits at least the transfer's requiredSec. Transfers are single-hop edges
 * from alighting stop to boarding stop (ADR-003 #3); footpaths are never chained.
 */
export class Raptor {
  private readonly n: number;
  private veh!: Int32Array;
  private vehPattern!: Int32Array;
  private vehTrip!: Int32Array;
  private vehBoardPos!: Int32Array;
  private vehAlightPos!: Int32Array;
  private board!: Int32Array;
  private boardFrom!: Int32Array;
  private boardTransfer!: Int32Array;
  private bestVeh!: Int32Array;
  private bestBoard!: Int32Array;
  private readonly patternStart: Int32Array;
  private rounds = 0;

  constructor(private readonly tt: SearchTimetable, stopCount: number) {
    this.n = stopCount;
    this.patternStart = new Int32Array(tt.patterns.length).fill(-1);
  }

  private reset(rounds: number) {
    const size = (rounds + 1) * this.n;
    this.rounds = rounds;
    this.veh = new Int32Array(size).fill(INF);
    this.vehPattern = new Int32Array(size).fill(-1);
    this.vehTrip = new Int32Array(size);
    this.vehBoardPos = new Int32Array(size);
    this.vehAlightPos = new Int32Array(size);
    this.board = new Int32Array(size).fill(INF);
    this.boardFrom = new Int32Array(size).fill(-1);
    this.boardTransfer = new Int32Array(size).fill(-1);
    this.bestVeh = new Int32Array(this.n).fill(INF);
    this.bestBoard = new Int32Array(this.n).fill(INF);
  }

  /** Distinct boardable departure times at the origins within [fromSec, toSec], descending. */
  departureTimes(origins: number[], fromSec: number, toSec: number): number[] {
    const tt = this.tt;
    const times = new Set<number>();
    for (const o of origins) {
      for (let k = tt.stopPatternStart[o]!; k < tt.stopPatternStart[o + 1]!; k++) {
        const p = tt.patterns[tt.stopPatternIdx[k]!]!;
        const pos = tt.stopPatternPos[k]!;
        if (!canBoard(p.flags[pos]!) || pos === p.stops.length - 1) continue;
        const n = p.stops.length;
        const trips = p.departures.length / n;
        for (let t = 0; t < trips; t++) {
          const d = p.departures[t * n + pos]!;
          if (d >= fromSec && d <= toSec) times.add(d);
        }
      }
    }
    // Always run from the window start too: that iteration may board any later trip, so the
    // overall earliest arrival is found even when it departs after the window.
    times.add(fromSec);
    return [...times].sort((a, b) => b - a);
  }

  /** Run a range query and return every journey that was Pareto-optimal for some departure time. */
  range(q: RangeQuery): RaptorJourney[] {
    const K = q.maxLegs;
    this.reset(K);
    const isDest = new Uint8Array(this.n);
    for (const d of q.destinations) isDest[d] = 1;
    const journeys: RaptorJourney[] = [];
    const recorded = new Int32Array(K + 1).fill(INF);
    const departures = this.departureTimes(q.origins, q.fromSec, q.toSec);

    for (const tau of departures) {
      this.runOnce(q, tau, isDest);
      let bestFewer = INF;
      for (let k = 1; k <= K; k++) {
        let best = INF;
        let bestStop = -1;
        for (const d of q.destinations) {
          const a = this.veh[k * this.n + d]!;
          if (a < best) {
            best = a;
            bestStop = d;
          }
        }
        if (best < bestFewer && best !== recorded[k]) {
          recorded[k] = best;
          const j = this.reconstruct(k, bestStop);
          if (j) journeys.push(j);
        }
        bestFewer = Math.min(bestFewer, best);
      }
    }
    return journeys;
  }

  private runOnce(q: RangeQuery, tau: number, isDest: Uint8Array) {
    const tt = this.tt;
    const n = this.n;
    let markedBoard: number[] = [];
    for (const o of q.origins) {
      if (tau < this.board[o]!) {
        this.board[o] = tau;
        this.boardTransfer[o] = -1;
        this.boardFrom[o] = -1;
      }
      if (tau < this.bestBoard[o]!) this.bestBoard[o] = tau;
      markedBoard.push(o);
    }
    let targetBound = q.latestArrivalSec !== undefined ? q.latestArrivalSec + 1 : INF;
    for (const d of q.destinations) targetBound = Math.min(targetBound, this.bestVeh[d]!);

    for (let k = 1; k <= this.rounds && markedBoard.length > 0; k++) {
      // Collect patterns serving stops whose boarding label improved, with the earliest such position.
      const startPos = this.patternStart;
      const markedPatterns: number[] = [];
      for (const s of markedBoard) {
        for (let x = tt.stopPatternStart[s]!; x < tt.stopPatternStart[s + 1]!; x++) {
          const pi = tt.stopPatternIdx[x]!;
          const pos = tt.stopPatternPos[x]!;
          const first = startPos[pi]!;
          // Keep the Map's first-insertion order: equal arrivals retain the first scanned trip.
          // This only replaces the lookup storage; every previously scanned pattern still runs.
          if (first === -1) markedPatterns.push(pi);
          if (first === -1 || pos < first) startPos[pi] = pos;
        }
      }
      const prev = (k - 1) * n;
      const cur = k * n;
      const markedVeh: number[] = [];
      for (const pi of markedPatterns) {
        const start = startPos[pi]!;
        startPos[pi] = -1;
        const p = tt.patterns[pi]!;
        const len = p.stops.length;
        const nTrips = p.departures.length / len;
        let t = -1;
        let boardPos = -1;
        for (let i = start; i < len; i++) {
          const s = p.stops[i]!;
          if (t >= 0 && canAlight(p.flags[i]!)) {
            const a = p.arrivals[t * len + i]!;
            if (a < this.bestVeh[s]! && a < targetBound) {
              this.veh[cur + s] = a;
              this.vehPattern[cur + s] = pi;
              this.vehTrip[cur + s] = t;
              this.vehBoardPos[cur + s] = boardPos;
              this.vehAlightPos[cur + s] = i;
              this.bestVeh[s] = a;
              markedVeh.push(s);
              if (isDest[s]) targetBound = Math.min(targetBound, a);
            }
          }
          const b = this.board[prev + s]!;
          if (b < INF && canBoard(p.flags[i]!) && i < len - 1) {
            // First trip departing at or after b at this position (departures are non-decreasing across trips).
            let lo = 0;
            let hi = t >= 0 ? t : nTrips;
            // Non-overtaking patterns have non-decreasing departures at every position.
            // If even the last candidate leaves before b, the binary search cannot find one.
            // Excluding that empty candidate set changes no trip choice or tie order.
            if (hi === 0 || p.departures[(hi - 1) * len + i]! < b) continue;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (p.departures[mid * len + i]! >= b) hi = mid;
              else lo = mid + 1;
            }
            if (lo < (t >= 0 ? t : nTrips)) {
              t = lo;
              boardPos = i;
            }
          }
        }
      }

      // Transfer relaxation: the only way to obtain a boarding label in round k.
      const nextMarked: number[] = [];
      for (const s of new Set(markedVeh)) {
        const a = this.veh[cur + s]!;
        if (a >= INF) continue;
        for (let e = tt.transferStart[s]!; e < tt.transferStart[s + 1]!; e++) {
          const to = tt.transferTo[e]!;
          const bq = a + Math.max(tt.transferRequired[e]!, q.bufferSec);
          if (bq < this.bestBoard[to]! && bq < targetBound) {
            this.board[cur + to] = bq;
            this.boardFrom[cur + to] = s;
            this.boardTransfer[cur + to] = tt.transferIndex[e]!;
            this.bestBoard[to] = bq;
            nextMarked.push(to);
          }
        }
      }
      markedBoard = nextMarked;
    }
  }

  /**
   * Prefer staying on a vehicle to walking: for each transfer, if the arriving trip continues to a
   * stop with a shorter walk to the next boarding stop and the connection still meets its
   * requirement, alight there instead. Arrival time and feasibility are unchanged by construction
   * (e.g. ride HBLR to Exchange Place rather than alighting at Harborside and walking).
   */
  polish(j: RaptorJourney, bufferSec: number, transferWalk: (from: number, to: number) => { index: number; walkSec: number; requiredSec: number } | undefined): RaptorJourney {
    const tt = this.tt;
    const legs = j.legs.map((l) => ({ ...l }));
    for (let x = 1; x < legs.length; x++) {
      const prev = legs[x - 1]!;
      const next = legs[x]!;
      const pp = tt.patterns[prev.pattern]!;
      const np = tt.patterns[next.pattern]!;
      const pn = pp.stops.length;
      const boardStop = np.stops[next.boardPos]!;
      const depart = np.departures[next.tripPos * np.stops.length + next.boardPos]!;
      const current = transferWalk(pp.stops[prev.alightPos]!, boardStop);
      if (!current) continue;
      let best = { pos: prev.alightPos, ...current };
      for (let i = prev.alightPos + 1; i < pn; i++) {
        if (!canAlight(pp.flags[i]!)) continue;
        const arrive = pp.arrivals[prev.tripPos * pn + i]!;
        if (arrive > depart) break;
        const cand = transferWalk(pp.stops[i]!, boardStop);
        if (!cand || arrive + Math.max(cand.requiredSec, bufferSec) > depart) continue;
        if (cand.walkSec < best.walkSec) best = { pos: i, ...cand };
      }
      if (best.pos !== prev.alightPos) {
        prev.alightPos = best.pos;
        next.transferBefore = best.index;
      }
    }
    return { ...j, legs };
  }

  private reconstruct(k: number, dest: number): RaptorJourney | null {
    const tt = this.tt;
    const n = this.n;
    const legs: RaptorLeg[] = [];
    let stop = dest;
    for (let r = k; r >= 1; r--) {
      const at = r * n + stop;
      const pi = this.vehPattern[at]!;
      if (pi < 0) return null;
      const p = tt.patterns[pi]!;
      const boardPos = this.vehBoardPos[at]!;
      const boardStop = p.stops[boardPos]!;
      const bAt = (r - 1) * n + boardStop;
      const transferBefore = r === 1 ? -1 : this.boardTransfer[bAt]!;
      legs.unshift({ pattern: pi, tripPos: this.vehTrip[at]!, boardPos, alightPos: this.vehAlightPos[at]!, transferBefore });
      if (r > 1) {
        stop = this.boardFrom[bAt]!;
        if (stop < 0) return null;
      }
    }
    const first = legs[0]!;
    const fp = tt.patterns[first.pattern]!;
    const last = legs.at(-1)!;
    const lp = tt.patterns[last.pattern]!;
    return {
      legs,
      departureSec: fp.departures[first.tripPos * fp.stops.length + first.boardPos]!,
      arrivalSec: lp.arrivals[last.tripPos * lp.stops.length + last.alightPos]!,
    };
  }
}
