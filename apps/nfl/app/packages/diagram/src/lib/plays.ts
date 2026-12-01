import type { Formation, Job, Look, Play, Pt, Seg } from '../types';
import { compile, sampleAt } from '../compile';
import { dist } from '../path';
import { COVERAGES, coverage } from './coverages';
import { FORMATIONS, LINE } from './formations';
import { route } from './routes';

const PASS_SET: Record<string, Pt> = { LT: [-3.7, -2.2], LG: [-1.7, -1.9], C: [0, -1.8], RG: [1.7, -1.9], RT: [3.7, -2.2] };
const seg = (...pts: Pt[]): Seg[] => pts.map((to) => ({ k: 'line', to }));

export interface PassDef { id: string; title: string; formation: string; routes: Record<string, string | { r: string; side: 1 | -1 }>; reads: string[]; boot?: boolean; screen?: boolean }
const P = (id: string, title: string, formation: string, routes: PassDef['routes'], reads: string[], more: Partial<PassDef> = {}): PassDef => ({ id, title, formation, routes, reads, ...more });

export const PASSES: PassDef[] = [
  P('slant-flat', 'Slant flat', 'doubles', { X: 'slant', H: 'flat', Z: 'slant', Y: 'flat', R: 'check' }, ['H', 'X']),
  P('stick', 'Stick', 'trips', { X: 'slant', Y: 'stick', H: 'flat', Z: 'go', R: 'check' }, ['H', 'Y']),
  P('snag', 'Snag', 'bunch', { X: 'dig', Y: 'corner', H: 'flat', Z: 'snag', R: 'check' }, ['Y', 'Z', 'H']),
  P('mesh', 'Mesh', 'tight', { X: 'drag', Y: 'drag', H: 'sit', Z: 'corner', R: 'wheel' }, ['R', 'X', 'H', 'Y']),
  P('smash', 'Smash', 'doubles', { X: 'hitch', H: 'corner', Z: 'hitch', Y: 'corner', R: 'check' }, ['H', 'X']),
  P('curl-flat', 'Curl flat', 'doubles', { X: 'curl', H: 'flat', Z: 'curl', Y: 'flat', R: 'check' }, ['X', 'H']),
  P('levels', 'Levels', 'doubles', { X: 'drag', H: 'dig', Z: 'go', Y: 'seam', R: 'check' }, ['X', 'H']),
  P('shallow', 'Shallow cross', 'doubles', { X: 'post', H: 'drag', Z: 'comeback', Y: 'dig', R: 'swing' }, ['H', 'Y']),
  P('dagger', 'Dagger', 'trips', { X: 'post', H: 'seam', Z: 'dig', Y: 'drag', R: 'check' }, ['H', 'Z', 'Y']),
  P('flood', 'Flood', 'trips', { X: 'dig', Z: 'go', H: 'sail', Y: 'flat', R: 'check' }, ['Z', 'H', 'Y']),
  P('y-cross', 'Y-cross', 'doubles', { X: 'dig', H: 'flat', Y: 'over', Z: 'go', R: 'swing' }, ['Z', 'Y', 'X']),
  P('mills', 'Mills', 'doubles', { X: 'comeback', H: 'drag', Z: 'post', Y: 'dig', R: 'check' }, ['Z', 'Y', 'H']),
  P('four-verts', 'Four verticals', 'doubles', { X: 'go', H: 'seam', Y: 'seam', Z: 'go', R: 'check' }, ['H', 'Y', 'R']),
  P('boot', 'Bootleg', 'ace', { X: 'post', U: 'over', Y: 'flat', Z: 'comeback', R: 'block' }, ['Y', 'U', 'Z'], { boot: true }),
  P('rb-screen', 'Back screen', 'doubles', { X: 'go', H: 'seam', Y: 'go', Z: 'go', R: 'screen' }, ['R'], { screen: true }),
];

export function passPlay(def: PassDef): { formation: Formation; play: Play } {
  const formation = FORMATIONS[def.formation];
  if (!formation) throw new Error(def.formation);
  const jobs: Record<string, Job> = {};
  for (const [id, r] of Object.entries(def.routes)) {
    const spot = formation.align[id];
    if (!spot) throw new Error(`${def.id}: no ${id} in ${def.formation}`);
    const job = typeof r === 'string' ? route(r, spot.p) : route(r.r, spot.p, r.side);
    const i = def.reads.indexOf(id);
    jobs[id] = i >= 0 ? { ...job, read: i + 1 } : job;
  }
  for (const k of LINE) {
    const to = PASS_SET[k] ?? [0, 0];
    jobs[k] = def.screen && ['LG', 'C', 'RG'].includes(k)
      ? { k: 'block', v: 3.2, segs: seg([to[0], -2], k === 'LG' ? [-11, 1.2] : k === 'C' ? [-8, 2.6] : [-5.4, 2.2]) }
      : def.boot ? { k: 'block', v: 3, segs: seg([to[0] - 2.6, -0.9]) } : { k: 'block', v: 1.6, segs: seg(to) };
  }
  const under = (formation.align['Q']?.p[1] ?? -5) > -3;
  jobs['Q'] = def.boot ? { k: 'drop', v: 5.4, segs: seg([-0.8, -5.2], [4, -7], [10, -5.4]) } : { k: 'drop', v: 3.6, segs: seg([0, under ? -7 : -6.8]) };
  if (def.boot) jobs['R'] = { k: 'carry', v: 5, segs: seg([-2, -4.2], [-5.6, -1.6]) };
  return { formation, play: { id: def.id, name: def.title, formation: formation.id, jobs, looks: [] } };
}

const gapTo = (frame: ReturnType<typeof sampleAt>, who: string, defs: string[]): number => {
  const p = frame.players[who];
  if (!p) return 0;
  return Math.min(...defs.map((d) => { const q = frame.players[d]; return q ? dist(p, q) : 99; }));
};

/** Space around every receiver at one moment of one drawing, in yards. */
export function spaceAt(scene: ReturnType<typeof compile>, t: number): Record<string, number> {
  const f = sampleAt(scene, t);
  const defs = Object.values(scene.tracks).filter((x) => x.side === 'def').map((x) => x.id);
  return Object.fromEntries(Object.values(scene.tracks).filter((x) => x.side === 'off' && x.id !== 'Q' && !LINE.includes(x.id)).map((x) => [x.id, Math.round(gapTo(f, x.id, defs) * 10) / 10]));
}

/** A pass play drawn against one coverage. The ball is only thrown when a source says the concept wins. */
export function passLook(def: PassDef, cov: string, verdict?: 'wins' | 'struggles'): { formation: Formation; play: Play; look: Look } {
  const { formation, play } = passPlay(def);
  const info = COVERAGES[cov];
  if (!info) throw new Error(cov);
  const defenders = coverage(formation, cov);
  const look: Look = {
    id: cov, name: info.name, verdict: verdict ?? 'even', summary: '', defenders, duration: 4,
    ball: [{ t: 0, ev: 'snap', to: 'Q' }], moments: [{ t: 0, label: 'Snap', note: '' }, { t: 1.6, label: 'Stems', note: '' }, { t: 2.6, label: 'Breaks', note: '' }, { t: 4, label: 'End', note: '' }],
    alt: `${def.title} from ${formation.name.toLowerCase()} against ${info.name}.`,
  };
  // Crossers and other shallow routes stop in space against zone.
  if (info.kind === 'zone') {
    look.jobs = {};
    for (const [id, job] of Object.entries(play.jobs)) if (job.name === 'drag') {
      const start = formation.align[id]?.p ?? [0, 0];
      const o = start[0] >= 0 ? 1 : -1;
      look.jobs[id] = { ...job, segs: [{ k: 'line', to: [start[0] - o * 1.2, 2.6] }, { k: 'line', to: [start[0] - o * 4, 5] }, { k: 'line', to: [-o * 7.2, 5.2] }, { k: 'settle' }] };
    }
  }
  if (verdict === 'wins') {
    const scene = compile(formation, play, look);
    let best: { id: string; t: number; s: number } | undefined;
    for (const id of def.reads) for (const t of def.screen ? [1.5] : [1.5, 1.8, 2.1, 2.4, 2.7, 3]) {
      const s = spaceAt(scene, t + 0.55)[id] ?? 0;
      const score = s - def.reads.indexOf(id) * 0.35;
      if (s >= 2.2 && (!best || score > best.s)) best = { id, t, s: score };
    }
    if (best) {
      look.ball.push({ t: best.t, ev: 'throw', to: best.id }, { t: best.t + 0.55, ev: 'catch', to: best.id });
      look.moments = [{ t: 0, label: 'Snap', note: '' }, { t: best.t, label: 'Throw', note: '' }, { t: best.t + 0.55, label: 'Catch', note: '' }, { t: 4, label: 'End', note: '' }];
    }
  }
  return { formation, play, look };
}

// ---------------------------------------------------------------- runs
type Block = { d: string; push: Pt; via?: Pt[]; side?: number };
export interface RunDef { id: string; title: string; formation: string; carrier: string; path: Pt[]; give: number; blocks: Record<string, Block>; delay?: number; v?: number; duration?: number }
const B = (d: string, dx: number, dy: number, via?: Pt[], side?: number): Block => ({ d, push: [dx, dy], ...(via ? { via } : {}), ...(side !== undefined ? { side } : {}) });

export const RUNS: RunDef[] = [
  { id: 'inside-zone', title: 'Inside zone', formation: 'doubles', carrier: 'R', give: 0.5, path: [[-0.4, -4], [0.6, -1], [0.9, 2.4], [2, 10]],
    blocks: { LT: B('E1', -0.6, 0.3), LG: B('T1', -0.7, 0.5), C: B('W', -0.9, 0.8), RG: B('T2', 1, 0.6), RT: B('M', 1.6, 0.8), Y: B('E2', 1, 0.5) } },
  { id: 'outside-zone', title: 'Outside zone', formation: 'ace', carrier: 'R', give: 0.75, path: [[3.4, -5.2], [6.2, -2.2], [7, 1.4], [7.6, 10]],
    blocks: { U: B('E1', 0.6, 0.4), LT: B('W', 1.2, 0.6), LG: B('T1', 1, 0.4), C: B('M', 1, 0.8), RG: B('T2', 1.2, 0.4), RT: B('E2', 0.7, 0.6), Y: B('S', 3, 0.6) } },
  { id: 'split-zone', title: 'Split zone', formation: 'wing', carrier: 'R', give: 0.75, path: [[0.6, -4.6], [-1.2, -2.2], [-2.6, 1], [-3, 10]],
    blocks: { LT: B('W', -1.6, 0.6), LG: B('T1', 1, 0.5), C: B('M', 1.2, 0.8), RG: B('T2', 1, 0.5), RT: B('E2', 0.7, 0.5), Y: B('S', 1, 0.5), U: B('E1', -1.4, -0.2, [[4.6, -2.3], [-1.4, -2.1]]) } },
  { id: 'duo', title: 'Duo', formation: 'wing', carrier: 'R', give: 0.75, path: [[2, -4.6], [4.1, -1.2], [4.25, 1], [4.3, 10]],
    blocks: { LT: B('E1', -0.6, 0.3), LG: B('T1', -0.8, 1, undefined, -0.8), C: B('T1', -0.8, 1, undefined, 0.8), RG: B('T2', -0.4, 1.4, undefined, -0.8), RT: B('T2', -0.4, 1.4, undefined, 0.9), Y: B('E2', 1.6, 0.8), U: B('S', 1.8, 0.4) } },
  { id: 'power', title: 'Power', formation: 'i-form', carrier: 'R', give: 0.8, v: 5, duration: 3.6, path: [[1.4, -6], [4.4, -3.9], [6, 0.4], [6.3, 10]],
    blocks: { LT: B('E1', -0.4, 0.2), C: B('T1', -0.9, 0.5), RG: B('T2', -1, 0.9, undefined, -0.8), RT: B('T2', -1, 0.9, undefined, 0.8), Y: B('E2', -0.5, 0.8), FB: B('S', 1.6, -0.3), LG: B('M', -0.2, 0.9, [[-0.6, -2.2], [4.2, -2]]) } },
  { id: 'counter', title: 'Counter', formation: 'ace', carrier: 'R', give: 0.95, v: 5.2, duration: 3.6, path: [[-2, -6], [0.4, -5], [5.2, -2.6], [6, 1.6], [6.2, 10]],
    blocks: { LT: B('E1', -0.5, 0.2), C: B('T1', -1, 0.5), RG: B('T2', -1, 0.9, undefined, -0.8), RT: B('T2', -1, 0.9, undefined, 0.8), Y: B('E2', -0.6, 0.8), LG: B('S', 1.6, -0.3, [[-0.8, -2.2], [4.4, -1.8]]), U: B('M', -0.2, 0.9, [[-3.6, -2.8], [3.8, -2.6]]) } },
  { id: 'trap', title: 'Trap', formation: 'doubles', carrier: 'R', give: 0.5, path: [[-0.6, -3.8], [0.4, -1.2], [0.5, 2.4], [0.8, 10]],
    blocks: { LT: B('E1', -0.5, 0.2), C: B('T1', -1, 0.6), RG: B('W', -0.4, 1), RT: B('M', 1.4, 0.8), Y: B('E2', 0.8, 0.4), LG: B('T2', 1, -0.2, [[-0.6, -1.9]]) } },
  { id: 'iso', title: 'Iso', formation: 'i-form', carrier: 'R', give: 0.8, path: [[1.2, -4.8], [2.6, -1.6], [3.2, 1.4], [4.3, 4.8], [4.6, 10]],
    blocks: { LT: B('E1', -0.5, 0.2), LG: B('T1', -0.8, 0.5), C: B('W', -0.6, 0.6), RG: B('T2', -1, 0.5), RT: B('E2', 1.2, 0.5), Y: B('S', 1, 0.4), FB: B('M', -0.6, 0.8, [[2, -2]]) } },
  { id: 'toss-sweep', title: 'Toss sweep', duration: 4.4, formation: 'i-form', carrier: 'R', give: 0.55, path: [[5, -7.4], [10, -5.2], [12.4, -0.6], [13, 10]],
    blocks: { LT: B('T1', 0.8, 0.4), LG: B('W', 1.4, 0.6), C: B('T2', 0.8, 0.3), RG: B('M', 1.6, 0.8), RT: B('E2', 0.6, 0.4), Y: B('S', 1, 0.6), FB: B('C2', 1.6, 0.6, [[8, -4.4]]) } },
  { id: 'draw', title: 'Draw', formation: 'doubles', carrier: 'R', give: 1.2, delay: 0.5, path: [[-1.6, -5.2], [-0.2, -3.2], [0.5, 1.4], [1, 10]],
    blocks: { LT: B('E1', -0.9, -1.2), LG: B('T1', -0.9, -0.4), C: B('W', -0.4, 1.4), RG: B('T2', 0.9, -0.4), RT: B('E2', 1.2, -1.4), Y: B('M', 1.6, 1.4) } },
];

export function runLook(def: RunDef): { formation: Formation; play: Play; look: Look } {
  const formation = FORMATIONS[def.formation];
  if (!formation) throw new Error(def.formation);
  const defenders = coverage(formation, 'c3');
  const jobs: Record<string, Job> = {};
  const ends: Record<string, Pt> = {};
  for (const b of Object.values(def.blocks)) {
    const d = defenders[b.d];
    if (!d) throw new Error(`${def.id}: no ${b.d}`);
    ends[b.d] = [d.p[0] + b.push[0], d.p[1] + b.push[1]];
  }
  for (const [id, b] of Object.entries(def.blocks)) {
    const s = formation.align[id], e = ends[b.d];
    if (!s || !e) throw new Error(`${def.id}: ${id}`);
    const from = b.via?.[b.via.length - 1] ?? s.p;
    const dx = from[0] - e[0], dy = from[1] - e[1], n = Math.hypot(dx, dy) || 1;
    const to: Pt = [e[0] + (dx / n) * 1.5 + (b.side ?? 0), e[1] + (dy / n) * 1.5];
    jobs[id] = { k: 'block', v: b.via ? 6 : 3, segs: seg(...(b.via ?? []), to) };
  }
  for (const id of Object.keys(formation.align)) {
    if (jobs[id] || id === 'Q' || id === def.carrier) continue;
    const p = formation.align[id]?.p ?? [0, 0];
    jobs[id] = LINE.includes(id) ? { k: 'block', v: 2, segs: seg([p[0], 0.6]) } : { k: 'block', v: 4, segs: seg([p[0] * 0.94, 4.6]) };
  }
  const car = formation.align[def.carrier]?.p ?? [0, -5];
  jobs[def.carrier] = { k: 'carry', v: def.v ?? 6, segs: seg(...def.path) };
  const under = (formation.align['Q']?.p[1] ?? -5) > -3;
  jobs['Q'] = { k: 'drop', v: 3, segs: seg(under ? [car[0] > 1 ? 1 : 0.6, -3.6] : [0.9, -5.6]) };
  const last = def.path[def.path.length - 1] ?? [0, 8];
  for (const [id, d] of Object.entries(defenders)) {
    const e = ends[id];
    if (e) d.duty = { k: 'keys', keys: def.delay ? [[def.delay, d.p[0], d.p[1] + (d.label === 'W' || d.label === 'M' ? 1.4 : -0.6)], [1.9, e[0], e[1]]] : [[1.5, e[0], e[1]]] };
    else {
      // Unblocked defenders chase, and stay a step short so the drawing never claims a tackle.
      const reach = d.p[1] > 10 ? 0.62 : 0.45;
      const to: Pt = [d.p[0] + (last[0] - d.p[0]) * reach, d.p[1] + (Math.max(last[1] - 1, 5) - d.p[1]) * reach];
      d.duty = { k: 'keys', keys: [[0.8, d.p[0], d.p[1]], [3, to[0], to[1]]] };
    }
  }
  const look: Look = {
    id: 'front', name: formation.personnel === '11' ? 'Nickel front' : 'Base front', verdict: 'even', summary: '', defenders, duration: def.duration ?? 3.2,
    ball: [{ t: 0, ev: 'snap', to: 'Q' }, { t: def.give, ev: 'throw', to: def.carrier }, { t: def.give + 0.22, ev: 'catch', to: def.carrier }],
    moments: [{ t: 0, label: 'Snap', note: '' }, { t: def.give, label: 'Handoff', note: '' }, { t: 1.6, label: 'Hole', note: '' }, { t: def.duration ?? 3.2, label: 'End', note: '' }],
    alt: `${def.title} from ${formation.name.toLowerCase()}.`,
  };
  return { formation, play: { id: def.id, name: def.title, formation: formation.id, jobs, looks: [look] }, look };
}

// ---------------------------------------------------------------- fronts
export interface FrontDef { id: string; title: string; formation: string; men: Record<string, { p: Pt; label: string; tech?: string }> }
const FR = (id: string, title: string, men: [string, number, number, string, string?][]): FrontDef => ({ id, title, formation: 'ace', men: Object.fromEntries(men.map(([k, x, y, label, tech]) => [k, { p: [x, y], label, ...(tech ? { tech } : {}) }])) });
export const FRONTS: FrontDef[] = [
  FR('over', '4-3 over', [['E1', -4.2, 1.2, 'E', '5'], ['T1', -0.7, 1.2, 'N', '1'], ['T2', 2.3, 1.2, 'T', '3'], ['E2', 6, 1.2, 'E', '7'], ['W', -3, 4.6, 'W'], ['M', 0.6, 4.6, 'M'], ['S', 5, 4.6, 'S']]),
  FR('under', '4-3 under', [['E1', -4.4, 1.2, 'E', '5'], ['T1', -2.3, 1.2, 'T', '3'], ['T2', 0.7, 1.2, 'N', '1'], ['E2', 4, 1.2, 'E', '5'], ['S', 6.3, 1.3, 'S', '9'], ['W', -2.4, 4.6, 'W'], ['M', 2.2, 4.6, 'M']]),
  FR('bear46', 'Bear, or 46', [['E1', -6.4, 1.2, 'E', '9'], ['T1', -2.2, 1.2, 'T', '3'], ['N', 0, 1.2, 'N', '0'], ['T2', 2.2, 1.2, 'T', '3'], ['J', 5, 1.2, 'J', '6'], ['S', 6.9, 1.4, 'S', '9'], ['M', -1.2, 4.6, 'M'], ['SS', 2.6, 4.8, '$']]),
  FR('odd34', '3-4', [['E1', -3.9, 1.2, 'E', '5'], ['N', 0, 1.2, 'N', '0'], ['E2', 3.9, 1.2, 'E', '5'], ['J', -6.6, 1.4, 'J', '9'], ['S', 6.6, 1.4, 'S', '9'], ['W', -1.8, 4.6, 'W'], ['M', 1.8, 4.6, 'M']]),
  FR('wide9', 'Wide 9', [['E1', -6.9, 1.2, 'E', '9'], ['T1', -0.7, 1.2, 'T', '1'], ['T2', 2.3, 1.2, 'T', '3'], ['E2', 6.9, 1.2, 'E', '9'], ['W', -3, 4.6, 'W'], ['M', 0, 4.6, 'M'], ['S', 3.4, 4.6, 'S']]),
];
export const GAPS: { id: string; name: string; x: number }[] = [
  { id: 'lA', name: 'A', x: -0.8 }, { id: 'rA', name: 'A', x: 0.8 }, { id: 'lB', name: 'B', x: -2.4 }, { id: 'rB', name: 'B', x: 2.4 },
  { id: 'lC', name: 'C', x: -4.25 }, { id: 'rC', name: 'C', x: 4.25 }, { id: 'lD', name: 'D', x: -6.4 }, { id: 'rD', name: 'D', x: 6.4 },
];
