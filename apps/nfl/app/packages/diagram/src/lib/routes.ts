import { clamp } from '../path';
import type { Job, Pt, Seg } from '../types';

const EDGE = 21;
const L = (x: number, y: number): Seg => ({ k: 'line', to: [clamp(x, -EDGE, EDGE), y] });
const STOP: Seg = { k: 'settle' };
type Draw = (x: number, o: number, y: number) => Seg[];

/** x start, o = outside direction (+1 right side, -1 left side), y start. Depths are from the line of scrimmage. */
const DRAW: Record<string, Draw> = {
  hitch: (x, o) => [L(x, 6.2), L(x - o * 0.7, 5), STOP],
  flat: (x, o) => [L(x + o, 1.4), L(x + o * 8, 4)],
  slant: (x, o) => [L(x, 2.6), L(x - o * 8, 8.6)],
  comeback: (x, o) => [L(x, 15), L(x + o * 2.6, 12.6), STOP],
  curl: (x, o) => [L(x, 12.6), L(x - o * 1.8, 10.8), STOP],
  out: (x, o) => [L(x, 10), L(x + o * 7, 10)],
  'quick-out': (x, o) => [L(x, 5), L(x + o * 6, 5.2)],
  dig: (x, o) => [L(x, 12.4), L(x - o * 15, 12.4)],
  corner: (x, o) => [L(x, 10.6), L(x + o * 7, 18.4)],
  post: (x, o) => [L(x, 11.4), L(x - o * 7.5, 19.2)],
  go: (x) => [L(x, 19.2)],
  seam: (x, o) => [L(x, 8), L(x - o * 0.6, 19.2)],
  stick: (x, o) => [L(x, 5.6), L(x + o * 1.8, 5.5), STOP],
  snag: (x, o) => [L(x, 1.2), L(x - o * 5.6, 5.4), STOP],
  drag: (x, o) => [L(x - o * 1.2, 2.6), L(x - o * 4, 5), L(x - o * 27, 5.4)],
  over: (x, o) => [L(x, 4), L(x - o * 5, 9), L(x - o * 24, 15)],
  sail: (x, o) => [L(x, 11), L(x + o * 8.5, 13.4)],
  sit: (x, o) => [L(x - o * 1.6, 5), L(x * 0.15, 8.6), STOP],
  wheel: (x, o, y) => [L(x + o * 8, y + 1.8), L(x + o * 11.5, y + 5.5), L(x + o * 13, 15)],
  swing: (x, o, y) => [L(x + o * 6, y + 0.2), L(x + o * 11, y + 3)],
  angle: (x, o) => [L(x + o * 4, 1.8), L(x - o * 2.5, 6.8)],
  check: (x, o, y) => [L(x + o * 3.2, y + 1.6), L(x + o * 5.4, 2.6), STOP],
  screen: (x, o, y) => [L(x + o * 1.2, y + 1.2), L(x + o * 5.2, y + 0.6), STOP],
  block: () => [],
};
export const ROUTE_NAMES = Object.keys(DRAW).filter((r) => r !== 'block');
export const ROUTE_TITLE: Record<string, string> = {
  hitch: 'Hitch', flat: 'Flat', slant: 'Slant', comeback: 'Comeback', curl: 'Curl', out: 'Out', 'quick-out': 'Quick out', dig: 'Dig', corner: 'Corner',
  post: 'Post', go: 'Go', seam: 'Seam', stick: 'Stick', snag: 'Snag', drag: 'Drag', over: 'Deep over', sail: 'Sail', sit: 'Sit', wheel: 'Wheel', swing: 'Swing',
  angle: 'Angle', check: 'Check release', screen: 'Screen', block: 'Block',
};

export function route(name: string, p: Pt, side?: 1 | -1): Job {
  const draw = DRAW[name];
  if (!draw) throw new Error(`unknown route ${name}`);
  const o = side ?? (p[0] >= 0 ? 1 : -1);
  return { k: name === 'block' ? 'block' : 'route', segs: draw(p[0], o, p[1]), name };
}
