import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { HALF, replay, replayAt, replayDefense, replayLineup, type ReplayFacts } from '../src/replay';

const base: ReplayFacts = { kind: 'run', yl: 60, down: 1, togo: 10, yds: 5, ay: null, side: 'left', gap: 'end', kick: null, ret: null, complete: false, intercepted: false, good: false, touchback: false, blocked: false, miss: null, loc: 'S', backs: 1, box: 6, rushers: null, passer: null, target: null, runner: { n: 4, name: 'D.Swift', pos: 'RB' }, kicker: null, returner: null };
const QB = { n: 18, name: 'C.Williams', pos: 'QB' }, WR = { n: 10, name: 'L.Burden', pos: 'WR' };
const lastBall = (f: ReplayFacts) => { const s = replay(f); return replayAt(s, s.duration).ball; };

const facts = fc.record({
  kind: fc.constantFrom('run', 'pass', 'scramble', 'sack', 'kneel', 'spike', 'dead'), yl: fc.integer({ min: 1, max: 99 }), yds: fc.integer({ min: -20, max: 99 }), ay: fc.option(fc.integer({ min: -10, max: 60 })), side: fc.constantFrom('left', 'middle', 'right', null), gap: fc.constantFrom('end', 'tackle', 'guard', null),
  loc: fc.constantFrom('U', 'S', 'P', null), backs: fc.option(fc.integer({ min: 0, max: 4 })), box: fc.option(fc.integer({ min: 2, max: 11 })), rushers: fc.option(fc.integer({ min: 0, max: 10 })), complete: fc.boolean(), tpos: fc.constantFrom('WR', 'TE', 'RB', 'FB', 'T', ''), rpos: fc.constantFrom('RB', 'QB', 'WR', 'FB', 'TE', ''),
}).map((x) => ({ ...base, ...x, yds: Math.min(x.yds, x.yl), passer: QB, target: { ...WR, pos: x.tpos }, runner: { n: 4, name: 'R', pos: x.rpos } }) as unknown as ReplayFacts);

describe('replay', () => {
  it('ends where the yards say', () => {
    for (const yds of [-6, -1, 0, 3, 12, 60]) expect(lastBall({ ...base, yds })[1]).toBeCloseTo(yds, 1);
    expect(lastBall({ ...base, kind: 'pass', ay: 8, yds: 23, complete: true, passer: QB, target: WR })[1]).toBeCloseTo(23, 1);
    expect(lastBall({ ...base, kind: 'sack', yds: -8, passer: QB })[1]).toBeCloseTo(-8, 1);
    expect(lastBall({ ...base, kind: 'scramble', yds: 11, runner: QB })[1]).toBeCloseTo(11, 1);
  });
  it('throws to the recorded depth and third of the field', () => {
    for (const [side, sign] of [['left', -1], ['middle', 0], ['right', 1]] as const) {
      const s = replay({ ...base, kind: 'pass', ay: 17, side, yds: 17, complete: true, passer: QB, target: WR });
      expect(s.spot![1]).toBeCloseTo(17, 5); expect(Math.sign(s.spot![0])).toBe(sign);
    }
    const inc = replay({ ...base, kind: 'pass', ay: 30, yds: 0, passer: QB, target: WR });
    expect(inc.carry).toHaveLength(0); expect(inc.moments.at(-1)!.label).toBe('Incomplete'); expect(replayAt(inc, inc.duration).ball[1]).toBeCloseTo(30, 1);
  });
  it('puts the recorded number in the backfield, the box and the rush', () => {
    for (const loc of ['U', 'S', 'P'] as const) for (let b = 0; b <= 4; b++) {
      const l = replayLineup(loc, b);
      expect(Object.keys(l)).toHaveLength(11);
      expect(Object.entries(l).filter(([k, p]) => k !== 'Q' && p[1] < -3 && Math.abs(p[0]) < 5.5)).toHaveLength(b);
    }
    for (let b = 2; b <= 11; b++) { const d = replayDefense(b, 50, replayLineup('S', 1)); expect(Object.keys(d)).toHaveLength(11); expect(Object.keys(d).filter((k) => !k.startsWith('S'))).toHaveLength(b); }
    for (const rushers of [2, 3, 4, 5, 6, 7, 8]) {
      const s = replay({ ...base, kind: 'pass', ay: 5, yds: 5, complete: true, passer: QB, target: WR, rushers });
      expect(s.tracks.filter((t) => t.side === 'def' && Math.abs(t.ys.at(-1)! - t.ys[0]!) > 0.01)).toHaveLength(rushers);
    }
  });
  it('marks only men named in the play as real', () => {
    const s = replay({ ...base, kind: 'pass', ay: 5, yds: 5, complete: true, passer: QB, target: WR });
    expect(s.tracks.filter((t) => t.real).map((t) => t.label).sort()).toEqual(['10', '18']);
    expect(replay(base).tracks.filter((t) => t.real).map((t) => t.label)).toEqual(['4']);
  });
  it('kicks: distance, return and uprights', () => {
    const punt = replay({ ...base, kind: 'punt', yl: 70, kick: 45, ret: 12, returner: WR, kicker: QB });
    expect(punt.spot![1]).toBe(45); expect(replayAt(punt, punt.duration).ball[1]).toBeCloseTo(33, 1);
    const fg = replay({ ...base, kind: 'fg', yl: 30, good: true, kicker: QB });
    expect(fg.spot).toEqual([0, 40]);
    expect(replay({ ...base, kind: 'fg', yl: 30, good: false, miss: 'left' }).spot![0]).toBeLessThan(-3.1);
  });
  it('never breaks: finite, on the field, eleven a side, one id each', () => {
    fc.assert(fc.property(facts, (f) => {
      const s = replay(f);
      expect(s.tracks.filter((t) => t.side === 'off')).toHaveLength(11); expect(s.tracks.filter((t) => t.side === 'def')).toHaveLength(11);
      expect(new Set(s.tracks.map((t) => t.id)).size).toBe(22);
      for (const t of [...s.tracks, { ...s.ball, id: 'ball' }]) {
        expect(t.xs).toHaveLength(s.ball.xs.length);
        expect(t.xs.every((x) => Number.isFinite(x) && Math.abs(x) <= HALF) && t.ys.every(Number.isFinite), t.id).toBe(true);
      }
      for (let i = 1; i < s.moments.length; i++) expect(s.moments[i]!.t).toBeGreaterThanOrEqual(s.moments[i - 1]!.t);
      expect(s.moments.at(-1)!.t).toBeLessThanOrEqual(s.duration + 1e-9);
    }), { numRuns: 3000 });
  });
});
