import { clamp, cumulative, densify, distanceAt, lerp, pointAt, smooth } from './path';
import type { Defender, Formation, Job, Look, Play, Pt, Scene, Track } from './types';

export const HZ = 60;
const HELD: Pt = [0.95, 0.35];

const val = (arr: number[], i: number): number => arr[clamp(i, 0, arr.length - 1)] ?? 0;

const readTrack = (tr: Track, t: number): Pt => {
  const f = clamp(t * HZ, 0, tr.xs.length - 1);
  const i = Math.floor(f);
  return [lerp(val(tr.xs, i), val(tr.xs, i + 1), f - i), lerp(val(tr.ys, i), val(tr.ys, i + 1), f - i)];
};

function offenseTrack(id: string, start: Pt, job: Job | undefined, frames: number): Track {
  const pts = densify(start, job?.segs ?? []);
  const acc = cumulative(pts);
  const total = acc[acc.length - 1] ?? 0;
  const settle = job?.segs.some((s) => s.k === 'settle') ?? false;
  const v = job?.v ?? 6.4;
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= frames; i++) {
    const p = pointAt(pts, acc, distanceAt(i / HZ, v, total, settle || job?.k === 'drop'));
    xs.push(p[0]); ys.push(p[1]);
  }
  // The fullback is drawn F but keeps his own id, because the free safety is F too.
  return { id, side: 'off', label: id === 'FB' ? 'F' : id, xs, ys };
}

function defenderTrack(id: string, d: Defender, off: Record<string, Track>, frames: number): Track {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= frames; i++) {
    const t = i / HZ;
    let p: Pt = d.p;
    const { duty } = d;
    if (duty.k === 'man') {
      const target = off[duty.target];
      if (!target) throw new Error(`${id} covers unknown player ${duty.target}`);
      const lag = duty.lag + (duty.slow ? duty.slow.by * smooth((t - duty.slow.at) / 0.6) : 0);
      const raw = readTrack(target, t - lag);
      const q: Pt = [raw[0], Math.max(raw[1], (duty.floor ?? -99) - duty.off[1])];
      // Closing time scales with the gap, so a far-off defender is late rather than superhuman.
      const q0 = readTrack(target, 0);
      const gap = Math.hypot(q0[0] + duty.off[0] - d.p[0], Math.max(q0[1] + duty.off[1], duty.floor ?? -99) - d.p[1]);
      const u = smooth(t / Math.max(1.1, gap / 4.2));
      p = [lerp(d.p[0], q[0] + duty.off[0], u), lerp(d.p[1], q[1] + duty.off[1], u)];
    } else if (duty.k === 'zone' || duty.k === 'rush') {
      const u = smooth(t / duty.by);
      p = [lerp(d.p[0], duty.to[0], u), lerp(d.p[1], duty.to[1], u)];
    } else {
      const keys: [number, number, number][] = [[0, d.p[0], d.p[1]], ...duty.keys];
      const last = keys[keys.length - 1] ?? [0, d.p[0], d.p[1]];
      p = [last[1], last[2]];
      for (let k = 1; k < keys.length; k++) {
        const a = keys[k - 1], b = keys[k];
        if (a && b && t <= b[0]) {
          const u = smooth((t - a[0]) / (b[0] - a[0]));
          p = [lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
          break;
        }
      }
    }
    xs.push(p[0]); ys.push(p[1]);
  }
  return { id, side: 'def', label: d.label, xs, ys };
}

/** Formation + play + one defensive look. Pure: same input, same scene. */
export function compile(formation: Formation, play: Play, look: Look, opts: { flip?: boolean } = {}): Scene {
  const frames = Math.round(look.duration * HZ);
  const jobs: Record<string, Job> = { ...play.jobs, ...look.jobs };
  const tracks: Record<string, Track> = {};
  const routes: Scene['routes'] = [];
  for (const [id, spot] of Object.entries(formation.align)) {
    const job = jobs[id];
    tracks[id] = offenseTrack(id, spot.p, job, frames);
    if (job && job.segs.some((s) => s.k === 'line')) {
      const settle = job.segs.some((s) => s.k === 'settle');
      routes.push({
        id, k: job.k, pts: densify(spot.p, job.segs),
        end: job.k === 'block' ? 'block' : settle ? 'settle' : 'arrow',
        ...(job.read !== undefined ? { read: job.read } : {}),
        ...(job.alert ? { alert: true } : {}),
      });
    }
  }
  const off = { ...tracks };
  const zones: Scene['zones'] = [], man: Scene['man'] = [];
  for (const [id, d] of Object.entries(look.defenders)) {
    if (tracks[id]) throw new Error(`two players share the id ${id}`);
    tracks[id] = defenderTrack(id, d, off, frames);
    if (d.duty.k === 'zone') zones.push({ id, c: d.duty.to, r: d.duty.r });
    if (d.duty.k === 'man') man.push({ from: id, to: d.duty.target });
  }
  const ball = ballTrack(look, off, frames);
  const scene: Scene = { duration: look.duration, tracks, ball, routes, zones, man, moments: look.moments };
  return opts.flip ? flipScene(scene) : scene;
}

function ballTrack(look: Look, off: Record<string, Track>, frames: number): Scene['ball'] {
  const xs: number[] = [], ys: number[] = [];
  const need = (id: string): Track => {
    const tr = off[id];
    if (!tr) throw new Error(`ball goes to unknown player ${id}`);
    return tr;
  };
  const snap = look.ball.find((b) => b.ev === 'snap');
  const thr = look.ball.find((b) => b.ev === 'throw');
  const cat = look.ball.find((b) => b.ev === 'catch');
  const holder = snap?.to ?? 'Q';
  for (let i = 0; i <= frames; i++) {
    const t = i / HZ;
    let p: Pt;
    if (thr && cat && t >= cat.t) { const c = readTrack(need(cat.to), t); p = [c[0] + HELD[0], c[1] + HELD[1]]; }
    else if (thr && cat && t > thr.t) {
      const h = readTrack(need(holder), thr.t), c = readTrack(need(cat.to), cat.t);
      const b: Pt = [c[0] + HELD[0], c[1] + HELD[1]];
      const a: Pt = [h[0] + HELD[0], h[1] + HELD[1]];
      const u = (t - thr.t) / (cat.t - thr.t);
      p = [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
    } else {
      const q = readTrack(need(holder), t);
      const u = smooth(t / 0.4);
      // Held beside the quarterback so it never covers his letter.
      p = [lerp(0, q[0] + HELD[0], u), lerp(0, q[1] + HELD[1], u)];
    }
    xs.push(p[0]); ys.push(p[1]);
  }
  return { xs, ys };
}

export interface Frame { players: Record<string, Pt>; ball: Pt }

/** Positions at time t. Times outside the play hold the first or last frame. */
export function sampleAt(scene: Scene, t: number): Frame {
  const time = Number.isFinite(t) ? clamp(t, 0, scene.duration) : 0;
  const players: Record<string, Pt> = {};
  for (const [id, tr] of Object.entries(scene.tracks)) players[id] = readTrack(tr, time);
  return { players, ball: readTrack({ id: 'ball', side: 'off', label: '', ...scene.ball }, time) };
}

/** Mirrors geometry. Labels are untouched. */
export function flipScene(s: Scene): Scene {
  const neg = (xs: number[]): number[] => xs.map((x) => 0 - x);
  const m = (p: Pt): Pt => [0 - p[0], p[1]];
  return {
    ...s,
    tracks: Object.fromEntries(Object.entries(s.tracks).map(([id, tr]) => [id, { ...tr, xs: neg(tr.xs) }])),
    ball: { xs: neg(s.ball.xs), ys: s.ball.ys },
    routes: s.routes.map((r) => ({ ...r, pts: r.pts.map(m) })),
    zones: s.zones.map((z) => ({ ...z, c: m(z.c) })),
  };
}
