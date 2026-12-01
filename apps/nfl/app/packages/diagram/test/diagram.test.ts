import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import formationJson from '../../../content/formations/gun-doubles-tight.json';
import playJson from '../../../content/plays/mesh.json';
import { compile, dist, flipScene, HZ, placeReads, sampleAt, validateFormation, validateLook, type Formation, type Play } from '../src';

const formation = formationJson as unknown as Formation;
const play = playJson as unknown as Play;
const scenes = play.looks.map((look) => ({ look, scene: compile(formation, play, look) }));
const look = (id: string) => {
  const s = scenes.find((x) => x.look.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('formation legality', () => {
  it('accepts the mesh formation', () => expect(validateFormation(formation)).toEqual([]));
  it('rejects six on the line', () => {
    const bad = structuredClone(formation);
    bad.align['X'] = { p: [-12, -1.6], onLOS: false, eligible: true };
    expect(validateFormation(bad).join()).toMatch(/6 on the line/);
  });
  it('rejects a covered tight end', () => {
    const bad = structuredClone(formation);
    bad.align['Z'] = { p: [15.5, -0.5], onLOS: true, eligible: true };
    expect(validateFormation(bad).join()).toMatch(/Y is eligible but covered/);
  });
  it('rejects overlapping players', () => {
    const bad = structuredClone(formation);
    bad.align['R'] = { p: [0.5, -5], onLOS: false, eligible: true };
    expect(validateFormation(bad).join()).toMatch(/Q and R overlap/);
  });
});

describe.each(scenes)('$look.name', ({ look: l, scene }) => {
  it('is a valid look', () => expect(validateLook(formation, l)).toEqual([]));
  it('puts everyone at their alignment at the snap', () => {
    const f = sampleAt(scene, 0);
    for (const [id, s] of Object.entries(formation.align)) expect(dist(f.players[id]!, s.p)).toBeLessThan(1e-9);
    for (const [id, d] of Object.entries(l.defenders)) expect(dist(f.players[id]!, d.p)).toBeLessThan(1e-9);
  });
  it('never teleports: nobody exceeds 11 yards per second', () => {
    for (let i = 1; i <= l.duration * HZ; i++) {
      const a = sampleAt(scene, (i - 1) / HZ), b = sampleAt(scene, i / HZ);
      for (const id of Object.keys(a.players)) expect(dist(a.players[id]!, b.players[id]!) * HZ, `${id} at ${i / HZ}s`).toBeLessThan(11);
    }
  });
  it('flipping twice changes nothing', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: l.duration, noNaN: true }), (t) => {
      const a = sampleAt(scene, t), b = sampleAt(flipScene(flipScene(scene)), t);
      for (const id of Object.keys(a.players)) if (dist(a.players[id]!, b.players[id]!) > 1e-9) return false;
      return true;
    }));
  });
  it('holds the ends for any time, including nonsense', () => {
    expect(sampleAt(scene, 999)).toEqual(sampleAt(scene, l.duration));
    expect(sampleAt(scene, -5)).toEqual(sampleAt(scene, 0));
    expect(sampleAt(scene, NaN)).toEqual(sampleAt(scene, 0));
  });
  it('rushers meet blockers instead of standing on them', () => {
    for (let t = 0; t <= l.duration; t += 0.05) {
      const f = sampleAt(scene, t);
      for (const [id, d] of Object.entries(l.defenders)) if (d.duty.k === 'rush')
        for (const ol of ['LT', 'LG', 'C', 'RG', 'RT']) expect(dist(f.players[id]!, f.players[ol]!), `${id} on ${ol} at ${t.toFixed(2)}`).toBeGreaterThan(1.1);
    }
  });
  it('progression numbers clear routes, players, each other and the edges', () => {
    const b = { x0: -21, x1: 21, y0: -8, y1: 16 };
    const reads = placeReads(scene, b);
    expect(reads.map((r) => r.text).sort()).toEqual(['1', '2', '3', '4', 'alert']);
    expect(placeReads(scene, b)).toEqual(reads);
    for (const r of reads) {
      for (const route of scene.routes) for (const p of route.pts) expect(dist(r.p, p), `${r.text} on ${route.id}`).toBeGreaterThan(0.85);
      for (const t of Object.values(scene.tracks)) expect(dist(r.p, [t.xs[0]!, t.ys[0]!]), `${r.text} on ${t.id}`).toBeGreaterThan(1.3);
      const halfW = r.text.length > 1 ? 1.7 : 0.5;
      for (const z of scene.zones) expect(Math.abs(r.p[0] - z.c[0]) > halfW + 0.7 || Math.abs(r.p[1] - z.c[1]) > 1.5, `${r.text} on zone ${z.id}`).toBe(true);
      for (const o of reads) if (o !== r) expect(dist(r.p, o.p)).toBeGreaterThan(1.6);
    }
  });
  it('crossers pass close enough to be a mesh', () => {
    let min = Infinity;
    for (let t = 0; t <= l.duration; t += 0.02) {
      const f = sampleAt(scene, t);
      min = Math.min(min, dist(f.players['X']!, f.players['Y']!));
    }
    expect(min).toBeLessThan(1.5);
    expect(min).toBeGreaterThan(0.8);
  });
});

describe('the ball', () => {
  it.each(scenes)('moves continuously in $look.name', ({ scene, look: l }) => {
    for (let i = 1; i <= l.duration * HZ; i++)
      expect(dist(sampleAt(scene, (i - 1) / HZ).ball, sampleAt(scene, i / HZ).ball)).toBeLessThan(0.7);
  });
  it('is snapped from the center', () => expect(look('c3').scene.ball.xs[0]).toBe(0));
});

describe('the pictures teach what the text says', () => {
  const sep = (id: string, t: number, a: string, b: string) => {
    const f = sampleAt(look(id).scene, t);
    return dist(f.players[a]!, f.players[b]!);
  };
  it('blitz look: at the catch X is two yards clear of everyone and his own man trails by three or so', () => {
    const f = sampleAt(look('c1-blitz').scene, 3.1);
    expect(dist(f.players['X']!, f.players['C1']!)).toBeGreaterThan(2.5);
    expect(dist(f.players['X']!, f.players['C1']!)).toBeLessThan(4);
    for (const id of Object.keys(look('c1-blitz').look.defenders)) expect(dist(f.players['X']!, f.players[id]!), id).toBeGreaterThan(2);
  });
  it('linebackers never chase a back behind the line of scrimmage', () => {
    for (const id of ['c1-blitz', 'c1-rat'])
      for (let t = 0; t <= 3.2; t += 0.1) expect(sampleAt(look(id).scene, t).players['W']![1]).toBeGreaterThan(3);
  });
  it('zone look: H is at least three yards from both linebackers at the throw', () => {
    expect(sep('c3', 2.55, 'H', 'W')).toBeGreaterThan(3);
    expect(sep('c3', 2.55, 'H', 'M')).toBeGreaterThan(3);
  });
  it('rat look: the Mike is on X and the ball is never thrown', () => {
    expect(sep('c1-rat', 2.6, 'X', 'M')).toBeLessThan(2);
    const { scene, look: l } = look('c1-rat');
    const f = sampleAt(scene, l.duration);
    expect(dist(f.ball, f.players['Q']!)).toBeLessThan(1.2);
  });
});
