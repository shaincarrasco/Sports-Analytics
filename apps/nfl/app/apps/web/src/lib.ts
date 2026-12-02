import { useEffect, useState, useSyncExternalStore } from 'react';

// ---------- router ----------
const path = (): string[] => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
export function useRoute(): string[] {
  const h = useSyncExternalStore((cb) => { addEventListener('hashchange', cb); return () => removeEventListener('hashchange', cb); }, () => location.hash);
  void h;
  return path();
}
export const go = (p: string): void => { location.hash = `/${p}`; };

// ---------- data ----------
const cache = new Map<string, Promise<unknown>>();
const ready = new Map<string, unknown>();
export function load<T>(file: string): Promise<T> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(`data/${file}`).then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json() as Promise<unknown>; }).then((d) => { ready.set(file, d); return d; });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p as Promise<T>;
}
export function useData<T>(file: string | null): T | undefined {
  const [d, set] = useState<{ f: string | null; v: T | undefined }>({ f: file, v: file ? (ready.get(file) as T | undefined) : undefined });
  useEffect(() => {
    if (!file) return;
    let live = true;
    void load<T>(file).then((v) => { if (live) set({ f: file, v }); }, () => undefined);
    return () => { live = false; };
  }, [file]);
  return d.f === file ? d.v : file ? (ready.get(file) as T | undefined) : undefined;
}

export interface TeamRow { t: string; name: string; nick: string; div: string; c1: string; c2: string; w: number; l: number; tie: number; coach: string; pf: number; pa: number; next: Game | null }
export interface Game { id: string; w: number; gt: string; d: string; opp: string; home: boolean; us: number | null; them: number | null; div: number; st: string }
export interface Player { n: number | null; name: string; pos: string; grp: string; st: string; born: string; ht: string | null; wt: number | null; col: string | null; exp: number | null; dy: number | null; rd: number | null; pk: number | null; dt: string | null; id: string }
export interface Team { team: string; roster: Player[]; depth: Record<string, [string, number, number, string][]>; numbers: Record<string, [string, string, number, number, number][]>; schedule: Game[]; seasons: Record<string, { w: number; l: number; t: number; coach: string; post: string | null; pf: number; pa: number }>; draft: [number, number, number, string, string, string, number, number, number, number][] }
export type Metric = Record<string, [number, number, number, number]>;
export type PlayRow = [number, string, number, number, string, number, number, number, number, string, number, number, string, string, number];
export interface Charting { team: string; off: Record<string, Metric>; def: Record<string, Metric>; sheet: Record<string, Record<string, number[]>>; plays: Record<string, PlayRow[]>; lanes: [number, number | null, number | null][]; throws: [number, number | null][][]; routes: Record<string, number> }
export interface League { fams: string[]; sits: string[]; sheet: Record<string, Record<string, number[]>>; offDefs: [string, string, 'pct' | 'num'][]; defDefs: [string, string, 'pct' | 'num'][]; lanes: Charting['lanes']; throws: Charting['throws']; routes: Record<string, number>; leaders: Record<string, Record<string, [string, number][]>> }
export interface RoleMan { name: string; n: number | null; pos: string; stat: string; out: boolean }
export interface Role { id: string; side: 'off' | 'def' | 'st'; title: string; job: string; who: RoleMan[]; next: RoleMan[]; link: string | null }
export interface Sig { label: string; n: number; p: number; lg: number; epa: number | null; suc: number | null; firm: boolean; lib: string[]; kind: 'run' | 'pass' | 'coverage'; who: [string, number][]; ex: [number, string, number, number, number, number, number, string, string, number][] }
export interface Use { team: string; roles: Role[]; sig: Sig[]; sig25: Sig[]; dsig: Sig[]; dsig25: Sig[]; never: { label: string; n: number; exp: number }[]; sameCoach: boolean }
export interface Manifest { built: string; season: number; week: number; coverageSeason: number }
export const SIT: Record<string, string> = { '1st': 'First down', '2s': '2nd and 1 to 3', '2m': '2nd and 4 to 6', '2l': '2nd and 7 or more', '3s': '3rd and 1 to 3', '3m': '3rd and 4 to 6', '3l': '3rd and 7 or more', '4th': 'Fourth down', red: 'Red zone', goal: 'Inside the 5' };

// ---------- saved state ----------
export interface Card { due: number; s: string; r: number; w: number }
interface Saved { team: string; night: boolean | null; cards: Record<string, unknown>; log: Record<string, number>; seen: Record<string, number>; best: Record<string, number>; skill: Record<string, [number, number]> }
const KEY = 'install.v1';
const fresh: Saved = { team: 'CHI', night: null, cards: {}, log: {}, seen: {}, best: {}, skill: {} };
let saved: Saved = (() => { try { return { ...fresh, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) }; } catch { return fresh; } })();
const subs = new Set<() => void>();
// Ask the browser to keep progress when storage runs low.
if (typeof navigator !== 'undefined') void navigator.storage?.persist?.().catch(() => undefined);
export const getSaved = (): Saved => saved;
export function save(patch: Partial<Saved>): void {
  saved = { ...saved, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private window: keep going in memory */ }
  subs.forEach((f) => f());
}
export const useSaved = (): Saved => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, getSaved);
export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function streak(log: Record<string, number>): number {
  let n = 0; const d = new Date();
  if (!log[today()]) d.setDate(d.getDate() - 1);
  for (;;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (!log[k]) return n; n++; d.setDate(d.getDate() - 1); }
}

// ---------- colour ----------
const rgb = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c: number[]): string => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
export const lum = (h: string): number => { const [r, g, b] = rgb(h).map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };
const mix = (a: string, b: string, u: number): string => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + ((q[i] ?? 0) - v) * u)); };
const chroma = (h: string): number => { const c = rgb(h); return Math.max(...c) - Math.min(...c); };
/** Nudges a colour toward white or black until it reads on the given ground. */
const ensure = (c: string, on: string, ratio: number): string => { const to = lum(on) > 0.4 ? '#000000' : '#ffffff'; for (let u = 0; u <= 1; u += 0.04) { const m = mix(c, to, u); if (contrast(m, on) >= ratio) return m; } return to; };
/** The field is the same dark turf in both themes, so a play always looks like a play. */
export const TURF = '#17221B';
export function theme(c1: string, c2: string, night: boolean): Record<string, string> {
  const paper = night ? '#18181A' : '#FFFFFF';
  const [dark, other] = lum(c1) <= lum(c2) ? [c1, c2] : [c2, c1];
  const flood = TURF;
  const loud = chroma(other) > 50 ? other : chroma(dark) > 50 ? dark : '#C83803';
  return { '--flood': flood, '--chalk': '#F2F2F5', '--hot': ensure(loud, flood, 4.2), '--spot': ensure(loud, paper, 3.1), '--spot-text': ensure(loud, paper, 4.8), '--on-spot': contrast('#ffffff', ensure(loud, paper, 3.1)) > 4.4 ? '#ffffff' : '#0B1220' };
}
/** The louder team colour, nudged until it shows on a card. */
export const accent = (c1: string, c2: string): string => theme(c1, c2, true)['--spot'] as string;
export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const ord = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
export const spot = (yl: number): string => (yl === 50 ? 'midfield' : yl > 50 ? `own ${100 - yl}` : `opponent ${yl}`);
export const shuffle = <T,>(a: T[], r: () => number = Math.random): T[] => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j] as T, b[i] as T]; } return b; };
export const pick = <T,>(a: T[], r: () => number = Math.random): T | undefined => a[Math.floor(r() * a.length)];
