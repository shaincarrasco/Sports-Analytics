import { dist } from './path';
import type { Pt, Scene } from './types';

export interface Placed { id: string; p: Pt; text: string }
export interface Bounds { x0: number; x1: number; y0: number; y1: number }

/** Puts each progression number near the end of its route, in the emptiest spot. Deterministic. */
export function placeReads(scene: Scene, bounds: Bounds): Placed[] {
  const ink: Pt[] = [];
  for (const r of scene.routes) r.pts.forEach((p, i) => { if (i % 3 === 0 || i === r.pts.length - 1) ink.push(p); });
  const glyphs: Pt[] = [];
  for (const t of Object.values(scene.tracks)) glyphs.push([t.xs[0] ?? 0, t.ys[0] ?? 0]);
  for (const z of scene.zones) glyphs.push(z.c);
  const out: Placed[] = [];
  for (const r of scene.routes) {
    if (r.read === undefined && !r.alert) continue;
    const end = r.pts[r.pts.length - 1];
    if (!end) continue;
    const text = r.alert ? 'alert' : String(r.read);
    const halfW = text.length > 1 ? 1.9 : 0.6;
    let best: Pt = end, bestScore = -Infinity;
    for (const radius of [1.5, 1.9, 2.4])
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const c: Pt = [end[0] + Math.cos(a) * (radius + halfW - 0.6), end[1] + Math.sin(a) * radius];
        if (c[0] - halfW < bounds.x0 + 0.3 || c[0] + halfW > bounds.x1 - 0.3 || c[1] < bounds.y0 + 1 || c[1] > bounds.y1 - 1) continue;
        // Wide labels are tested as a row of points so they clear things on both sides.
        const body: Pt[] = halfW > 1 ? [-1.3, -0.65, 0, 0.65, 1.3].map((dx) => [c[0] + dx, c[1]] as Pt) : [c];
        const near = (pts: Pt[]): number => Math.min(...pts.map((q) => Math.min(...body.map((b) => dist(b, q)))));
        const clear = Math.min(near(ink) / 1.1, near(glyphs) / 1.7, out.length ? near(out.map((o) => o.p)) / 2 : 9);
        const score = Math.min(clear, 1) * 10 + Math.min(clear, 1.6) - radius;
        if (score > bestScore) { bestScore = score; best = c; }
      }
    out.push({ id: r.id, p: best, text });
  }
  return out;
}
