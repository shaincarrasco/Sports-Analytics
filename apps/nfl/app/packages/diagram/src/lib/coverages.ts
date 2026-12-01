import { dist } from '../path';
import type { Defender, Duty, Formation, Pt } from '../types';
import { numbered } from './formations';

export interface CoverageInfo { id: string; name: string; shell: 'zero' | 'one' | 'two' | 'four'; kind: 'man' | 'zone'; deep: number; rush: number }
export const COVERAGES: Record<string, CoverageInfo> = Object.fromEntries(([
  ['c0', 'Cover 0', 'zero', 'man', 0, 6], ['c1', 'Cover 1, five rush', 'one', 'man', 1, 5], ['c1rat', 'Cover 1 rat', 'one', 'man', 1, 4],
  ['c2', 'Cover 2', 'two', 'zone', 2, 4], ['tampa2', 'Tampa 2', 'two', 'zone', 2, 4], ['c2man', '2-man', 'two', 'man', 2, 4],
  ['c3', 'Cover 3', 'one', 'zone', 3, 4], ['c4', 'Quarters', 'two', 'zone', 4, 4], ['c6', 'Cover 6', 'two', 'zone', 3, 4], ['firezone', 'Fire zone', 'one', 'zone', 3, 5],
] as const).map(([id, name, shell, kind, deep, rush]) => [id, { id, name, shell, kind, deep, rush }]));

const RUSH: Record<string, Pt> = { E1: [-5.5, -3.3], T1: [-1.6, -0.4], T2: [2.3, -0.4], E2: [5.5, -3.3], M: [0.4, -0.2], W: [-3.3, -0.1], N: [-6.6, -2.4], S: [6.9, -1.8] };
const LABEL: Record<string, string> = { E1: 'E', E2: 'E', T1: 'T', T2: 'T', W: 'W', M: 'M', N: 'N', S: 'S', C1: 'C', C2: 'C', F: 'F', SS: '$' };
export const DEF_NAME: Record<string, string> = { E1: 'Left end', E2: 'Right end', T1: 'Left tackle', T2: 'Right tackle', W: 'Will linebacker', M: 'Mike linebacker', N: 'Nickel', S: 'Sam linebacker', C1: 'Left corner', C2: 'Right corner', F: 'Free safety', SS: 'Strong safety' };

/** Lines a defense up against any formation in the library, then hands out duties for one coverage. */
export function coverage(f: Formation, id: string): Record<string, Defender> {
  const info = COVERAGES[id];
  if (!info) throw new Error(`unknown coverage ${id}`);
  const n = numbered(f);
  const pos = (r: string | undefined): Pt | undefined => (r ? f.align[r]?.p : undefined);
  const nickel = f.personnel === '11' || f.personnel === '10';
  const extra = nickel ? 'N' : 'S';
  const at: Record<string, Pt> = { E1: [-4.9, 1.2], T1: [-1.2, 1.2], T2: [2, 1.2], E2: [4.1, 1.2], W: [-2.8, 4.7], M: [2.2, 4.7] };

  const depth = id === 'c0' || id === 'c2man' ? 2.4 : id === 'c2' || id === 'tampa2' ? 5 : 7;
  const corner = (side: -1 | 1): Pt => {
    const one = pos(side < 0 ? n.left[0] : n.right[0]);
    const x = one ? one[0] + (Math.abs(one[0]) < 9 ? side * 1.8 : 0) : side * 9;
    return [Math.abs(x) < 6.4 ? side * 6.8 : x, Math.abs(one?.[0] ?? 9) < 9 ? Math.max(depth, 4.4) : depth];
  };
  at['C1'] = corner(-1); at['C2'] = corner(1);

  // Nickel goes to the bigger side's slot; the down safety takes the other inside receiver.
  const inside = (side: string[]): string[] => side.slice(1);
  const strong = n.right.length >= 3 ? 1 : n.left.length >= 3 ? -1 : inside(n.left).some((r) => Math.abs(pos(r)?.[0] ?? 0) > 6) ? -1 : 1;
  const [a, b] = strong < 0 ? [n.left, n.right] : [n.right, n.left];
  const slot = inside(a)[0] ?? inside(b)[0];
  const second = inside(a)[1] ?? inside(b).find((r) => r !== slot) ?? (slot && inside(a)[0] === slot ? inside(b)[0] : undefined);
  const sp = pos(slot), qp = pos(second);
  if (nickel) at['N'] = sp ? [sp[0] + (sp[0] < 0 ? 0.4 : -0.4), 5.2] : [-7, 5];
  else at['S'] = [6.9, 2.6];
  if (info.shell === 'two') { at['F'] = [-7.6, 13]; at['SS'] = [7.6, 13]; }
  else {
    at['F'] = id === 'c0' ? [0, 6.6] : [0, 13.2];
    const tx = nickel ? (qp ? qp[0] : strong < 0 ? 7 : -7) : -7.4;
    at['SS'] = [Math.abs(tx) < 5 ? (tx < 0 ? -6.4 : 6.6) : tx, 7];
    if (at['N'] && dist(at['N'], at['SS']) < 2) at['SS'] = [at['SS'][0] + 2.4, 7.4];
  }
  for (const k of ['C1', 'C2']) for (const o of ['N', 'S', 'SS']) {
    const p = at[k], z = at[o];
    if (p && z && dist(p, z) < 1.7) at[o] = [z[0] - Math.sign(p[0]) * 1.6, z[1] + 1.2];
  }

  const ids = ['E1', 'T1', 'T2', 'E2', 'W', 'M', extra, 'C1', 'C2', 'F', 'SS'];
  const duty: Record<string, Duty> = {};
  const rush = (k: string): void => { duty[k] = { k: 'rush', to: RUSH[k] ?? [0, 0], by: k.startsWith('E') || k === 'N' || k === 'S' ? 2.9 : 2.2 }; };
  for (const k of ['E1', 'T1', 'T2', 'E2']) rush(k);

  if (info.kind === 'man') {
    const trail = id === 'c2man';
    const cover = (k: string, r: string): void => {
      const p = pos(r) ?? [0, 0];
      const back = n.backs.includes(r);
      const inward = p[0] < 0 ? 1 : -1;
      duty[k] = back
        ? { k: 'man', target: r, lag: 0.2, off: [inward * 0.4, 1.6], floor: 3.4 }
        : { k: 'man', target: r, lag: trail ? 0.16 : 0.2, off: trail ? [inward * 1.1, -0.4] : [inward * 0.9, 1.1] };
    };
    const left = n.left[0], right = n.right[0];
    const open = [...n.left, ...n.right, ...n.backs].filter((r) => r !== left && r !== right);
    // Exactly the men needed, best cover men first, so the leftover is a linebacker who can rush or sit in the hole.
    const crew = (trail ? [extra, 'W', 'M'] : id === 'c0' ? [extra, 'SS', 'F', 'W', 'M'] : [extra, 'SS', 'W', 'M']).slice(0, open.length);
    if (left) cover('C1', left); else crew.push('C1');
    if (right) cover('C2', right); else crew.push('C2');
    // Nearest available defender takes each remaining receiver, widest receiver first.
    const free = new Set(crew);
    for (const r of open.sort((u, v) => Math.abs(pos(v)?.[0] ?? 0) - Math.abs(pos(u)?.[0] ?? 0))) {
      const p = pos(r) ?? [0, 0];
      const best = [...free].sort((u, v) => dist([at[u]?.[0] ?? 0, 4], [p[0], 4]) - dist([at[v]?.[0] ?? 0, 4], [p[0], 4]))[0];
      if (best) { cover(best, r); free.delete(best); }
    }
    if (id === 'c2man') { duty['F'] = { k: 'zone', to: [-10.5, 16.2], by: 2.4, r: [7, 2.4] }; duty['SS'] = { k: 'zone', to: [10.5, 16.2], by: 2.4, r: [7, 2.4] }; }
    else if (id !== 'c0') duty['F'] = { k: 'zone', to: [0, 16], by: 2.4, r: [6, 2.2] };
    let blitz = id === 'c0' ? 2 : id === 'c1' ? 1 : 0;
    for (const k of ['M', 'W', extra, 'SS', 'F', 'C1', 'C2']) {
      if (duty[k]) continue;
      if (blitz > 0 && RUSH[k]) { rush(k); blitz--; } else duty[k] = { k: 'zone', to: [0, 6.4], by: 1.4, r: [3.2, 1.8] };
    }
  } else {
    const Z = (k: string, x: number, y: number, rx: number, ry = 1.9, by = 1.9): void => { duty[k] = { k: 'zone', to: [x, y], by: Math.max(by, dist(at[k] ?? [x, y], [x, y]) / 5), r: [rx, ry] }; };
    const under = (names: string[], spots: Pt[], rx: number): void => {
      const s = [...names].sort((u, v) => (at[u]?.[0] ?? 0) - (at[v]?.[0] ?? 0));
      spots.forEach((p, i) => { const k = s[i]; if (k) Z(k, p[0], p[1], rx); });
    };
    if (id === 'c2' || id === 'tampa2') {
      Z('F', -10.5, 16.2, 8, 2.4, 2.4); Z('SS', 10.5, 16.2, 8, 2.4, 2.4); Z('C1', -17, 5.4, 3.6); Z('C2', 17, 5.4, 3.6);
      if (id === 'c2') under([extra, 'W', 'M'], [[-8, 7.8], [0, 8.6], [8, 7.8]], 3.2);
      else { Z('M', 0, 13.6, 3.4, 2, 2.6); under([extra, 'W'], [[-6.4, 7.4], [6.4, 7.4]], 4); }
    } else if (id === 'c3') {
      Z('C1', -15, 15.8, 5.6, 2.4, 2.6); Z('F', 0, 16.4, 6, 2.2, 2.4); Z('C2', 15, 15.8, 5.6, 2.4, 2.6);
      under([extra, 'W', 'M', 'SS'], [[-12.6, 6.4], [-4.2, 7.8], [4.2, 7.8], [12.6, 6.4]], 3.2);
    } else if (id === 'c4') {
      Z('C1', -16.4, 14.8, 4, 2.4, 2.6); Z('F', -5.8, 14.4, 4, 2.4, 2); Z('SS', 5.8, 14.4, 4, 2.4, 2); Z('C2', 16.4, 14.8, 4, 2.4, 2.6);
      under([extra, 'W', 'M'], [[-9.6, 6.4], [0, 7.8], [9.6, 6.4]], 3.8);
    } else if (id === 'c6') {
      Z('C1', -16.4, 14.8, 4, 2.4, 2.6); Z('F', -6, 14.6, 4.4, 2.4, 2); Z('SS', 11, 16.2, 7.4, 2.4, 2.4); Z('C2', 17, 5.4, 3.6);
      under([extra, 'W', 'M'], [[-10.4, 6.4], [-1.4, 7.8], [7.4, 7.8]], 3.4);
    } else {
      Z('C1', -15, 15.8, 5.6, 2.4, 2.6); Z('F', 0, 16.4, 6, 2.2, 2.4); Z('C2', 15, 15.8, 5.6, 2.4, 2.6);
      rush('W'); Z('M', 0, 7.6, 3.6); Z('SS', 10.4, 6.6, 3.8); Z(extra, -10.4, 6.6, 3.8);
      if ((at['SS']?.[0] ?? 0) < (at[extra]?.[0] ?? 0)) { Z('SS', -10.4, 6.6, 3.8); Z(extra, 10.4, 6.6, 3.8); }
    }
  }
  return Object.fromEntries(ids.map((k) => [k, { p: at[k] ?? [0, 5], label: LABEL[k] ?? k, duty: duty[k] ?? { k: 'zone', to: at[k] ?? [0, 5], by: 2, r: [2, 2] } }]));
}
