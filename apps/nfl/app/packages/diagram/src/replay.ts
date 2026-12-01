import { clamp, lerp } from './path';
import { HZ } from './compile';
import type { Pt } from './types';

/**
 * Draws one real play from what is recorded about it. Real: the spot, yards, throw depth, third of the field, gap,
 * backfield set, box count, rush count and who handled the ball. Everything else is placed to fill the picture and is
 * marked real: false, so the page can draw it faint. Defenders who did not rush stay where they stand, because
 * nothing open says where they went.
 */
export type ReplayKind = 'run' | 'pass' | 'scramble' | 'sack' | 'kneel' | 'spike' | 'punt' | 'kickoff' | 'fg' | 'xp' | 'dead' | 'note';
export interface Who { n: number | null; name: string; pos: string }
export interface ReplayFacts {
  kind: ReplayKind;
  /** Yards to the goal line being attacked. */
  yl: number | null; down: number | null; togo: number | null; yds: number | null;
  ay: number | null; side: 'left' | 'middle' | 'right' | null; gap: 'end' | 'tackle' | 'guard' | null;
  kick: number | null; ret: number | null;
  complete: boolean; intercepted: boolean; good: boolean; touchback: boolean; blocked: boolean; miss: 'left' | 'right' | 'short' | 'post' | null;
  loc: 'U' | 'S' | 'P' | null; backs: number | null; box: number | null; rushers: number | null;
  passer: Who | null; target: Who | null; runner: Who | null; kicker: Who | null; returner: Who | null;
}
export interface ReplayTrack { id: string; side: 'off' | 'def'; real: boolean; label: string; name: string; xs: number[]; ys: number[] }
export interface ReplayScene {
  duration: number; tracks: ReplayTrack[]; ball: { xs: number[]; ys: number[] };
  /** Ball in the air, drawn dashed. */ air: Pt[];
  /** Ball carried, drawn solid. */ carry: Pt[];
  /** Where a throw arrived or a kick came down. */ spot: Pt | null;
  end: Pt; moments: { t: number; label: string }[]; kicking: boolean;
}

/** Half the width of a football field, in yards. */
export const HALF = 160 / 6;
const OL: [string, Pt][] = [['LT', [-3.2, -0.6]], ['LG', [-1.6, -0.5]], ['C', [0, -0.4]], ['RG', [1.6, -0.5]], ['RT', [3.2, -0.6]]];
const BACKS = new Set(['RB', 'FB', 'HB']);

export function replayLineup(loc: ReplayFacts['loc'], backs: number | null): Record<string, Pt> {
  const set = loc ?? 'S', nb = clamp(backs ?? 1, 0, 4);
  const at: Record<string, Pt> = Object.fromEntries(OL);
  at['Q'] = set === 'U' ? [0, -1.9] : set === 'P' ? [0, -4] : [0, -5];
  const spots: Record<'U' | 'S' | 'P', Pt[]> = {
    S: [[-2.4, -5], [2.4, -5], [0, -8], [-5, -4.6]],
    P: [[0, -7], [2.4, -4.3], [-2.4, -4.3], [5, -4.3]],
    U: [[0, -7.2], [0, -4.6], [-2.8, -5.2], [2.8, -5.2]],
  };
  // One back in a shotgun stands beside the quarterback; under center he is deep behind him.
  ['R', 'FB', 'B3', 'B4'].slice(0, nb).forEach((k, i) => { at[k] = spots[set][i] as Pt; });
  const wide: [string, Pt][] = set === 'U'
    ? [['X', [-16.5, -0.5]], ['Z', [16.5, -1.6]], ['Y', [5.3, -0.5]], ['H', [-5.3, -0.5]], ['W', [9.5, -1.6]]]
    : [['X', [-18, -0.5]], ['Z', [17, -1.6]], ['Y', [5.3, -0.5]], ['H', [-10.5, -1.6]], ['W', [11, -1.6]]];
  for (const [k, p] of wide.slice(0, 5 - nb)) at[k] = p;
  return at;
}

export function replayDefense(box: number | null, yl: number, off: Record<string, Pt>): Record<string, Pt> {
  const b = clamp(box ?? 6, 2, 11), at: Record<string, Pt> = {};
  const line: Pt[] = [[-1.3, 1.2], [1.9, 1.2], [-4.6, 1.2], [4.9, 1.2]];
  const front = Math.min(4, b);
  for (let i = 0; i < front; i++) at[`D${i + 1}`] = line[i] as Pt;
  const second = b - front, across = Math.min(second, 4);
  for (let i = 0; i < across; i++) at[`L${i + 1}`] = [(i - (across - 1) / 2) * 3.3, 4.4];
  for (let i = across; i < second; i++) at[`L${i + 1}`] = [(i % 2 ? 1 : -1) * (7 + Math.floor((i - across) / 2) * 1.8), 2.2];
  const x = off['X']?.[0] ?? -16, z = off['Z']?.[0] ?? 16, h = off['H']?.[0] ?? -9;
  const deep: Pt[] = [[x, 6.4], [z, 6.4], [-5.6, 13], [6.4, 12.6], [Math.abs(h) > 8 ? h : 9.4, 5.4], [12, 6], [-13, 9], [0, 16], [13, 10]];
  for (let i = 0; i < 11 - b; i++) {
    const p = deep[i] as Pt;
    // Backed up to the goal line, nobody stands past the end line.
    at[`S${i + 1}`] = [p[0], Math.min(p[1], Math.max(2, yl + 8 - i * 0.2))];
  }
  return at;
}

const laneX = (side: ReplayFacts['side'], gap: ReplayFacts['gap']): number => {
  const s = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  return s * (gap === 'end' ? 8.2 : gap === 'tackle' ? 4.1 : gap === 'guard' ? 2.2 : s ? 4.1 : 0);
};

type Key = [number, Pt];
const along = (keys: Key[], t: number): Pt => {
  const first = keys[0] as Key, last = keys[keys.length - 1] as Key;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1] as Key, b = keys[i] as Key;
    if (t <= b[0]) { const u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); return [lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u)]; }
  }
  return last[1];
};
const len = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Time keys for running a path at a steady speed, starting at t0. */
const run = (pts: Pt[], t0: number, v: number): Key[] => {
  let t = t0;
  return pts.map((p, i) => { if (i) t += Math.max(0.12, len(pts[i - 1] as Pt, p) / v); return [t, p]; });
};

export function replay(f: ReplayFacts): ReplayScene {
  const yl = f.yl ?? 50;
  const kicking = f.kind === 'punt' || f.kind === 'kickoff' || f.kind === 'fg' || f.kind === 'xp';
  return kicking ? kick(f, yl) : scrimmage(f, yl);
}

function scrimmage(f: ReplayFacts, yl: number): ReplayScene {
  const off = replayLineup(f.loc, f.backs), def = replayDefense(f.box, yl, off);
  const far = yl + 9.4, near = -(100 - yl) - 9.4;
  const Y = (y: number): number => clamp(y, near, far);
  const yds = f.yds ?? 0;
  const keys: Record<string, Key[]> = {};
  const real: Record<string, Who> = {};
  const Q = off['Q'] as Pt;
  const setQ: Pt = [0, f.loc === 'U' ? -7.2 : f.loc === 'P' ? -6.8 : -7];
  const ballKeys: Key[] = [[0, [0, 0]]];
  let duration = 1.6, air: Pt[] = [], carry: Pt[] = [], spot: Pt | null = null, end: Pt = [0, 0];
  const moments: { t: number; label: string }[] = [{ t: 0, label: 'Snap' }];
  const has = (...ids: string[]): string => ids.find((i) => off[i]) ?? 'Y';
  if (f.passer) real['Q'] = f.passer;

  if (f.kind === 'pass') {
    const ay = f.ay ?? 0, w = f.target;
    const s = f.side === 'left' ? -1 : f.side === 'right' ? 1 : 0;
    const id = w && BACKS.has(w.pos) ? has('R', 'FB', 'H', 'X') : w?.pos === 'TE' ? 'Y' : s < 0 ? 'X' : s > 0 ? 'Z' : has('H', 'W', 'X');
    const who = off[id] ? id : has('X', 'Y');
    const from = off[who] as Pt;
    const catchAt: Pt = [s * (ay < 0 ? 10 : 14.5), Y(ay)];
    const throwT = f.loc === 'U' ? 2.1 : 1.8;
    const tThrow = throwT + clamp(ay, 0, 40) * 0.022;
    const tCatch = tThrow + Math.max(0.4, len(setQ, catchAt) / 24);
    keys['Q'] = [[0, Q], [1.4, setQ]];
    if (w) {
      real[who] = w;
      const stem: Pt = ay > 6 ? [from[0], lerp(from[1], catchAt[1], 0.62)] : [lerp(from[0], catchAt[0], 0.5), lerp(from[1], catchAt[1], 0.5)];
      keys[who] = [[0.1, from], [0.1 + (tCatch - 0.1) * 0.62, stem], [tCatch, catchAt]];
    }
    ballKeys.push([0.35, Q], [1.4, setQ], [tThrow, setQ], [tCatch, catchAt]);
    air = [setQ, catchAt]; spot = catchAt; end = catchAt; duration = tCatch + 0.5;
    moments.push({ t: tThrow, label: 'Throw' }, { t: tCatch, label: f.complete ? 'Catch' : f.intercepted ? 'Intercepted' : 'Incomplete' });
    if (f.complete) {
      end = [clamp(catchAt[0] * 0.94, -HALF + 1, HALF - 1), Y(yds)];
      const k = run([catchAt, end], tCatch, 7.2);
      if (w) keys[who] = [...(keys[who] as Key[]), ...k.slice(1)];
      ballKeys.push(...k.slice(1)); carry = [catchAt, end]; duration = (k[k.length - 1] as Key)[0] + 0.4;
      moments.push({ t: duration, label: 'Down' });
    }
  } else if (f.kind === 'run') {
    const w = f.runner, qb = !!w && (w.pos === 'QB' || (!!f.passer && f.passer.name === w.name));
    const id = qb ? 'Q' : w && !BACKS.has(w.pos) && w.pos !== '' ? has('H', 'W', 'X') : w?.pos === 'FB' ? has('FB', 'R', 'H') : has('R', 'FB', 'H', 'X');
    const from = off[id] as Pt, x = laneX(f.side, f.gap);
    end = [clamp(x * 1.12, -HALF + 1, HALF - 1), Y(yds)];
    const mesh: Pt = id === 'Q' ? Q : [clamp(from[0] * 0.2, -1, 1), Math.min(-1.6, (Q[1] + from[1]) / 2 + 0.4)];
    const hole: Pt = yds > 0.6 ? [x, 0.4] : [x * 0.8, Math.min(-0.8, yds - 0.4 < -1 ? (mesh[1] + yds) / 2 : -0.8)];
    const give = id === 'Q' ? 0.4 : 0.95;
    const tail = run([mesh, hole, end], give, 6.4);
    keys[id] = id === 'Q' ? tail : [[0.1, from], ...tail];
    if (w) real[id] = w;
    if (id !== 'Q') { if (f.loc === 'U') keys['Q'] = [[0.1, Q], [give, [mesh[0] * 0.5, mesh[1] + 0.8]]]; }
    ballKeys.push([0.35, Q], [give, mesh], ...tail.slice(1));
    carry = [mesh, hole, end]; duration = (tail[tail.length - 1] as Key)[0] + 0.4;
    if (id !== 'Q') moments.push({ t: give, label: 'Handoff' });
    moments.push({ t: (tail[1] as Key)[0], label: 'Hole' }, { t: duration, label: 'Down' });
  } else if (f.kind === 'scramble' || f.kind === 'sack') {
    const x = f.kind === 'scramble' ? laneX(f.side, f.gap ?? 'tackle') : 0;
    end = [x, Y(yds)];
    // A sack can end above the drop point, so he settles only as deep as the yards say.
    const drop: Pt = f.kind === 'sack' ? [0, Math.max(setQ[1], Math.min(yds, Q[1]))] : setQ;
    const tail = run(f.kind === 'scramble' ? [drop, [x * 0.9, -0.5], end] : [drop, end], 2.2, 6);
    keys['Q'] = [[0, Q], [1.4, drop], ...tail];
    if (f.runner) real['Q'] = f.runner;
    ballKeys.push([0.35, Q], [1.4, drop], ...tail);
    carry = f.kind === 'scramble' ? [drop, [x * 0.9, -0.5], end] : [drop, end]; duration = (tail[tail.length - 1] as Key)[0] + 0.4;
    moments.push({ t: 2.2, label: f.kind === 'sack' ? 'Pressure' : 'Takes off' }, { t: duration, label: f.kind === 'sack' ? 'Sacked' : 'Down' });
  } else if (f.kind === 'kneel') {
    end = [0, Y(Math.min(0, yds))]; keys['Q'] = [[0.3, Q], [1, end]]; ballKeys.push([0.35, Q], [1, end]); carry = [Q, end]; duration = 1.4; moments.push({ t: 1.4, label: 'Down' });
    if (f.runner) real['Q'] = f.runner;
  } else if (f.kind === 'spike') {
    ballKeys.push([0.35, Q], [0.8, [0, Q[1] + 0.6]]); end = [0, 0]; duration = 1.2; moments.push({ t: 1.2, label: 'Spiked' });
  } else { duration = 0.4; }

  // Only the charted number of rushers moves, closest first.
  if ((f.kind === 'pass' || f.kind === 'sack' || f.kind === 'scramble') && f.rushers) {
    const order = Object.entries(def).sort((a, b) => rank(a[0]) - rank(b[0]) || Math.abs(a[1][0]) - Math.abs(b[1][0])).slice(0, f.rushers);
    const qEnd = f.kind === 'pass' ? setQ : ((keys['Q'] ?? [[0, Q]])[1] as Key | undefined)?.[1] ?? Q;
    for (const [id, p] of order) {
      const a = Math.abs(p[0]) > 3.5 ? 1.9 : 1.2, to: Pt = [clamp(p[0] * 0.42, -4, 4), qEnd[1] + a];
      keys[id] = [[0.15, p], [Math.max(1.9, duration * 0.6), to]];
    }
  }
  // Linemen give ground on a pass and lean forward on a run.
  for (const [id, p] of OL) keys[id] = [[0.1, p], [0.9, [p[0], p[1] + (f.kind === 'run' && yds > 0 ? 0.8 : f.kind === 'pass' || f.kind === 'sack' || f.kind === 'scramble' ? -1.3 : 0)]]];

  duration = Math.max(1.2, duration);
  const frames = Math.round(duration * HZ);
  const track = (id: string, side: 'off' | 'def', p: Pt): ReplayTrack => {
    const xs: number[] = [], ys: number[] = [], k = keys[id];
    for (let i = 0; i <= frames; i++) { const q = k ? along(k, i / HZ) : p; xs.push(q[0]); ys.push(q[1]); }
    const w = real[id];
    return { id, side, real: !!w, label: w ? (w.n === null ? '' : String(w.n)) : '', name: w?.name ?? '', xs, ys };
  };
  const tracks = [...Object.entries(def).map(([id, p]) => track(id, 'def', p)), ...Object.entries(off).map(([id, p]) => track(id, 'off', p))];
  return { duration, tracks, ball: ballOf(ballKeys, frames), air, carry, spot, end, moments, kicking: false };
}

const rank = (id: string): number => (id[0] === 'D' ? 0 : id[0] === 'L' ? 1 : 2);
const ballOf = (keys: Key[], frames: number): { xs: number[]; ys: number[] } => {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= frames; i++) { const p = along(keys, i / HZ); xs.push(p[0]); ys.push(p[1]); }
  return { xs, ys };
};

function kick(f: ReplayFacts, yl: number): ReplayScene {
  // Kickoffs are listed from the kicking spot toward the far goal line, so y runs the way the ball flies.
  const place = f.kind === 'fg' || f.kind === 'xp';
  const from: Pt = f.kind === 'punt' ? [0, -14] : place ? [0, -7.5] : [0, 0];
  const uprights = yl + 10;
  let to: Pt;
  if (f.blocked) to = [0, f.kind === 'punt' ? -8 : 0.6];
  else if (place) to = f.good ? [0, uprights] : [f.miss === 'left' ? -6 : f.miss === 'right' ? 6 : f.miss === 'post' ? 3.1 : 0, f.miss === 'short' ? uprights - 6 : uprights];
  else to = [0, Math.min(f.kick ?? 40, yl + 9.5)];
  const flight = f.blocked ? 0.5 : place ? 0.9 + len(from, to) / 40 : 1.2 + len(from, to) / 26;
  const t0 = f.kind === 'kickoff' ? 0.5 : 1;
  const keys: Key[] = f.kind === 'kickoff' ? [[0, from], [t0, from], [t0 + flight, to]] : [[0, [0, 0]], [0.6, from], [t0, from], [t0 + flight, to]];
  const moments = [{ t: 0, label: f.kind === 'kickoff' ? 'Ready' : 'Snap' }, { t: t0, label: 'Kick' }, { t: t0 + flight, label: f.blocked ? 'Blocked' : place ? (f.good ? 'Good' : 'No good') : f.touchback ? 'Touchback' : 'Comes down' }];
  let end = to, carry: Pt[] = [], duration = t0 + flight + 0.5;
  if (!place && !f.blocked && !f.touchback && f.ret) {
    end = [to[0] + 2, Math.max(-(100 - yl), to[1] - f.ret)];
    const k = run([to, end], t0 + flight, 7);
    keys.push(...k.slice(1)); carry = [to, end]; duration = (k[k.length - 1] as Key)[0] + 0.4; moments.push({ t: duration, label: 'Down' });
  }
  const frames = Math.round(duration * HZ);
  const still = (id: string, w: Who | null, p: Pt, side: 'off' | 'def', k?: Key[]): ReplayTrack[] => {
    if (!w) return [];
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i <= frames; i++) { const q = k ? along(k, i / HZ) : p; xs.push(q[0]); ys.push(q[1]); }
    return [{ id, side, real: true, label: w.n === null ? '' : String(w.n), name: w.name, xs, ys }];
  };
  const tracks = [...still('K', f.kicker, [from[0] - 1.6, from[1] - 1.6], 'off'), ...(f.touchback || f.blocked ? [] : still('RET', f.returner, to, 'def', carry.length ? [[0, to], ...run([to, end], t0 + flight, 7)] : undefined))];
  return { duration, tracks, ball: ballOf(keys, frames), air: [from, to], carry, spot: to, end, moments, kicking: true };
}

export function replayAt(s: ReplayScene, t: number): { players: Record<string, Pt>; ball: Pt } {
  const f = clamp((Number.isFinite(t) ? t : 0) * HZ, 0, s.ball.xs.length - 1), i = Math.floor(f), u = f - i;
  const at = (xs: number[], ys: number[]): Pt => [lerp(xs[i] ?? 0, xs[Math.min(i + 1, xs.length - 1)] ?? 0, u), lerp(ys[i] ?? 0, ys[Math.min(i + 1, ys.length - 1)] ?? 0, u)];
  return { players: Object.fromEntries(s.tracks.map((k) => [k.id, at(k.xs, k.ys)])), ball: at(s.ball.xs, s.ball.ys) };
}
