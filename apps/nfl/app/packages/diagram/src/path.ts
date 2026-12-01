import type { Pt, Seg } from './types';

export const dist = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (u: number): number => { const c = clamp(u, 0, 1); return c * c * (3 - 2 * c); };

const at = (pts: Pt[], i: number): Pt => {
  const p = pts[i];
  if (!p) throw new Error(`path index ${i} out of range`);
  return p;
};

/** Dense polyline with rounded breaks. One path feeds both the drawing and the animation. */
export function densify(start: Pt, segs: Seg[], radius = 0.9, step = 0.12): Pt[] {
  const corners: Pt[] = [start];
  for (const s of segs) if (s.k === 'line') corners.push(s.to);
  if (corners.length === 1) return [start];
  const out: Pt[] = [start];
  const push = (from: Pt, to: Pt) => {
    const n = Math.max(1, Math.ceil(dist(from, to) / step));
    for (let i = 1; i <= n; i++) out.push([lerp(from[0], to[0], i / n), lerp(from[1], to[1], i / n)]);
  };
  let cur = start;
  for (let i = 1; i < corners.length; i++) {
    const corner = at(corners, i);
    const next = corners[i + 1];
    if (!next) { push(cur, corner); break; }
    const inLen = dist(cur, corner);
    const outLen = dist(corner, next);
    const r = Math.min(radius, inLen * 0.45, outLen * 0.45);
    const a: Pt = [lerp(corner[0], cur[0], r / inLen), lerp(corner[1], cur[1], r / inLen)];
    const b: Pt = [lerp(corner[0], next[0], r / outLen), lerp(corner[1], next[1], r / outLen)];
    push(cur, a);
    const n = Math.max(3, Math.ceil((r * 1.6) / step));
    for (let j = 1; j <= n; j++) {
      const u = j / n, w = 1 - u;
      out.push([
        w * w * a[0] + 2 * w * u * corner[0] + u * u * b[0],
        w * w * a[1] + 2 * w * u * corner[1] + u * u * b[1],
      ]);
    }
    cur = b;
  }
  return out;
}

export function cumulative(pts: Pt[]): number[] {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push((acc[i - 1] ?? 0) + dist(at(pts, i - 1), at(pts, i)));
  return acc;
}

/** Point at arc length s, held at both ends. */
export function pointAt(pts: Pt[], acc: number[], s: number): Pt {
  const total = acc[acc.length - 1] ?? 0;
  if (s <= 0 || total === 0) return at(pts, 0);
  if (s >= total) return at(pts, pts.length - 1);
  let lo = 0, hi = acc.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if ((acc[m] ?? 0) <= s) lo = m; else hi = m; }
  const a = acc[lo] ?? 0, b = acc[hi] ?? a;
  const u = b > a ? (s - a) / (b - a) : 0;
  const p = at(pts, lo), q = at(pts, hi);
  return [lerp(p[0], q[0], u), lerp(p[1], q[1], u)];
}

/** Distance covered t seconds after the snap: half a second to full speed, easing in to a settle. */
export function distanceAt(t: number, v: number, total: number, settle: boolean): number {
  if (t <= 0) return 0;
  const ramp = 0.5;
  const s = t < ramp ? (v * t * t) / (2 * ramp) : v * (t - ramp / 2);
  if (!settle) return Math.min(s, total);
  const brake = Math.min(2.4, total * 0.5);
  if (s <= total - brake) return s;
  return total - brake + brake * (1 - Math.exp(-(s - (total - brake)) / brake));
}
