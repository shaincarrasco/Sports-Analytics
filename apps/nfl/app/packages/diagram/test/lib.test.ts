import { describe, expect, it } from 'vitest';
import { COVERAGES, compile, coverage, dist, FORMATIONS, HZ, LINE, passLook, PASSES, placeReads, RUNS, runLook, sampleAt, validateFormation, validateLook, type Formation, type Look, type Play } from '../src';

const FS = Object.values(FORMATIONS);
const CS = Object.keys(COVERAGES);

describe('every drawing has 22 men', () => { it.each(FS)('$name', (f) => { for (const c of CS) { const s = compile(f, { id: 'x', name: '', formation: f.id, jobs: {}, looks: [] }, { id: c, name: '', verdict: 'even', summary: '', defenders: coverage(f, c), ball: [{ t: 0, ev: 'snap', to: 'Q' }], moments: [], duration: 1, alt: '' }); expect(Object.keys(s.tracks)).toHaveLength(22); } }); });
describe('formations', () => { it.each(FS)('$name is legal', (f) => expect(validateFormation(f)).toEqual([])); });

describe.each(CS)('coverage %s against every formation', (c) => {
  it.each(FS)('$name', (f) => {
    const d = coverage(f, c);
    expect(Object.keys(d)).toHaveLength(11);
    const ids = Object.entries(d);
    for (const [id, x] of ids) expect(x.p[1], id).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 11; i++) for (let j = i + 1; j < 11; j++) expect(dist(ids[i]![1].p, ids[j]![1].p), `${ids[i]![0]} on ${ids[j]![0]}`).toBeGreaterThan(1.25);
    const info = COVERAGES[c]!;
    const man = ids.filter(([, x]) => x.duty.k === 'man').map(([, x]) => (x.duty.k === 'man' ? x.duty.target : ''));
    expect(new Set(man).size, 'nobody double-covered by accident').toBe(man.length);
    if (info.kind === 'man') expect(man.sort()).toEqual(Object.entries(f.align).filter(([k, s]) => s.eligible && k !== 'Q').map(([k]) => k).sort());
    expect(ids.filter(([, x]) => x.duty.k === 'rush').length, 'rushers').toBe(info.rush);
    expect(ids.filter(([, x]) => x.duty.k === 'zone' && x.duty.to[1] > 12.5).length, 'deep defenders').toBe(c === 'tampa2' ? 3 : info.deep);
  });
});

const physical = (f: Formation, p: Play, l: Look) => {
  const s = compile(f, p, l);
  for (let i = 1; i <= l.duration * HZ; i++) {
    const a = sampleAt(s, (i - 1) / HZ), b = sampleAt(s, i / HZ);
    for (const id of Object.keys(a.players)) expect(dist(a.players[id]!, b.players[id]!) * HZ, `${id} at ${(i / HZ).toFixed(2)}`).toBeLessThan(11.2);
  }
  return s;
};

describe.each(PASSES)('$title', (def) => {
  it.each(CS)('against %s', (c) => {
    for (const v of [undefined, 'wins', 'struggles'] as const) {
      const { formation, play, look } = passLook(def, c, v);
      expect(validateLook(formation, look)).toEqual([]);
      const s = physical(formation, play, look);
      expect(look.ball.some((b) => b.ev === 'throw') && v !== 'wins').toBe(false);
      const reads = placeReads(s, { x0: -22.5, x1: 22.5, y0: -8.5, y1: 20 });
      expect(reads).toHaveLength(def.reads.length);
      for (const r of reads) for (const o of reads) if (o !== r) expect(dist(r.p, o.p)).toBeGreaterThan(1.2);
    }
  });
});

describe.each(RUNS)('$title', (def) => {
  const { formation, play, look } = runLook(def);
  it('is drawable and human', () => {
    const errs = validateLook(formation, look).filter((e) => !/rushers/.test(e));
    expect(errs).toEqual([]);
    physical(formation, play, look);
  });
  it('carrier gets through a hole: nobody within a yard of him between the handoff and four yards downfield', () => {
    const s = compile(formation, play, look);
    for (let t = def.give + 0.3; t < look.duration; t += 0.05) {
      const f = sampleAt(s, t), c = f.players[def.carrier]!;
      if (c[1] > 4) break;
      for (const id of Object.keys(f.players)) if (id !== def.carrier && id !== 'Q') expect(dist(c, f.players[id]!), `${id} at ${t.toFixed(2)} carrier ${c.map((v) => v.toFixed(1))}`).toBeGreaterThan(1);
    }
  });
  it('ends with the carrier at least five yards downfield', () => expect(sampleAt(compile(formation, play, look), look.duration).players[def.carrier]![1]).toBeGreaterThan(5));
  it('blocks have five linemen working', () => expect(LINE.every((k) => play.jobs[k])).toBe(true));
});
