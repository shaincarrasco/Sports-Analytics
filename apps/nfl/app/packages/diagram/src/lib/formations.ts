import type { Formation, Pt, Spot } from '../types';

const OL: Record<string, Pt> = { LT: [-3.2, -0.6], LG: [-1.6, -0.5], C: [0, -0.4], RG: [1.6, -0.5], RT: [3.2, -0.6] };
export const LINE = Object.keys(OL);
/** [x, y] off the line; [x] on the line. */
type Skill = Record<string, [number] | [number, number]>;

function make(id: string, name: string, personnel: string, skill: Skill): Formation {
  const align: Record<string, Spot> = {};
  for (const [k, p] of Object.entries(OL)) align[k] = { p, onLOS: true, eligible: false };
  for (const [k, s] of Object.entries(skill)) align[k] = { p: s.length === 1 ? [s[0], -0.5] : [s[0], s[1]], onLOS: s.length === 1, eligible: true };
  return { id, name, personnel, align };
}

const GUN: Skill = { Q: [0, -5], R: [-2.4, -5] };
export const FORMATIONS: Record<string, Formation> = Object.fromEntries([
  make('doubles', 'Doubles', '11', { X: [-18], H: [-10.5, -1.6], Y: [5.3], Z: [17, -1.6], ...GUN }),
  make('trips', 'Trips', '11', { X: [-18], Y: [5.3], H: [10.8, -1.6], Z: [17.5, -1.6], ...GUN }),
  make('bunch', 'Bunch', '11', { X: [-17], Y: [9], H: [7.2, -1.8], Z: [10.9, -1.8], ...GUN }),
  make('empty', 'Empty', '11', { X: [-18], R: [-10.5, -1.6], Y: [6.6], H: [11.8, -1.6], Z: [18, -1.6], Q: [0, -5] }),
  make('tight', 'Tight splits', '11', { X: [-12], H: [-7.4, -1.6], Y: [5.3], Z: [15.5, -1.6], ...GUN }),
  make('stack', 'Stacks', '11', { X: [-14], H: [-14.6, -2.4], Y: [13.6], Z: [14.2, -2.4], Q: [0, -5], R: [2.4, -5] }),
  make('pistol', 'Pistol', '11', { X: [-18], H: [-10.5, -1.6], Y: [5.3], Z: [17, -1.6], Q: [0, -4], R: [0, -7] }),
  make('ace', 'Ace', '12', { U: [-5.3], Y: [5.3], X: [-16.5, -1.6], Z: [16.5, -1.6], Q: [0, -1.9], R: [0, -7] }),
  make('wing', 'Wing', '12', { X: [-16.5], Y: [5.3], U: [7.1, -1.8], Z: [16.5, -1.8], Q: [0, -1.9], R: [0, -7] }),
  make('i-form', 'I formation', '21', { X: [-16.5], Y: [5.3], Z: [16.5, -1.6], Q: [0, -1.9], FB: [0, -4.6], R: [0, -7.2] }),
  make('goal-line', 'Goal line', '13', { U: [-5.3], Y: [5.3], J: [7.1, -1.8], X: [-13, -1.6], Q: [0, -1.9], R: [0, -6.4] }),
  make('t-form', 'T formation', 'T', { L: [-5.3], Y: [5.3], H: [-3.2, -5.4], FB: [0, -5.4], R: [3.2, -5.4], Q: [0, -1.9] }),
].map((f) => [f.id, f]));

export const isBack = (s: Spot): boolean => Math.abs(s.p[0]) < 4.5 && s.p[1] < -2.5;

/** Receivers numbered from the outside in on each side, backs apart. */
export function numbered(f: Formation): { left: string[]; right: string[]; backs: string[] } {
  const el = Object.entries(f.align).filter(([id, s]) => s.eligible && id !== 'Q');
  const out = el.filter(([, s]) => !isBack(s));
  return {
    left: out.filter(([, s]) => s.p[0] < 0).sort((a, b) => a[1].p[0] - b[1].p[0]).map(([id]) => id),
    right: out.filter(([, s]) => s.p[0] > 0).sort((a, b) => b[1].p[0] - a[1].p[0]).map(([id]) => id),
    backs: el.filter(([, s]) => isBack(s)).map(([id]) => id),
  };
}
