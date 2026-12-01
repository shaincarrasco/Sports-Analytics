import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { replay, replayAt } from '@install/diagram';
import type { TeamRow } from '../src/lib';
import { BOARDS, done, drawn, facts, fmt, FILTERS, headline, is, keep, people, percentile, play, rating, situation, snap, standings, type FormFile, type FtnGame, type GameFile, type GameRow, type Injury, type PlayerLog, type StatsFile, type TeamStats } from '../src/stats';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8')) as T;
const games = read<GameRow[]>('games.json'), teams = read<TeamRow[]>('teams.json'), fin = games.filter((g) => done(g) && g.pl);
const files = fin.map((g) => ({ g, f: read<GameFile>(`game/${g.id}.json`), c: read<FtnGame>(`ftn/game/${g.id}.json`) }));

describe('every finished game', () => {
  it('has a file whose score, quarters and last play agree with the final', () => {
    for (const { g, f } of files) {
      const sum = (l: number[]): number => l.reduce((a, b) => a + b, 0);
      expect([sum(f.line[0]), sum(f.line[1])], g.id).toEqual([g.as, g.hs]);
      expect([f.box[g.a]!.pts, f.box[g.h]!.pts], g.id).toEqual([g.as, g.hs]);
      const last = play(f.plays[f.plays.length - 1]!);
      expect([last.as, last.hs], g.id).toEqual([g.as, g.hs]);
    }
  });
  it('draws every play without breaking and ends it where the yards say', () => {
    let n = 0, wrong = 0;
    for (const { g, f, c } of files) for (const t of f.plays) {
      const p = play(t);
      if (!drawn(p)) continue;
      const x = facts(p, f.people, c[p.pid]), s = replay(x);
      n++;
      for (const k of s.tracks) if (!(k.xs.every(Number.isFinite) && k.ys.every(Number.isFinite))) throw new Error(`${g.id} ${p.pid}`);
      const end = replayAt(s, s.duration).ball[1];
      if ((p.kind === 'run' || p.kind === 'scramble' || p.kind === 'sack' || (p.kind === 'pass' && is(p, 'complete'))) && Math.abs(end - (x.yds ?? 0)) > 0.1) wrong++;
    }
    expect(n).toBeGreaterThan(25000);
    expect(wrong).toBe(0);
  });
  it('never prints a hole in a headline or a situation', () => {
    for (const { g, f } of files) for (const t of f.plays) {
      const p = play(t), opp = p.pos === g.a ? g.h : g.a, h = `${headline(p, f.people)} | ${situation(p, opp)}`;
      expect(h, `${g.id} ${p.pid}`).not.toMatch(/undefined|NaN|null|\[object/);
      expect(headline(p, f.people).trim().length, `${g.id} ${p.pid} ${p.kind} ${p.txt}`).toBeGreaterThan(3);
    }
  });
  it('gives every play its own id and every named man a number or a blank', () => {
    for (const { g, f } of files) { expect(new Set(f.plays.map((p) => p[0])).size, g.id).toBe(f.plays.length); for (const [n] of Object.values(f.people)) expect(n === null || (n >= 0 && n <= 99)).toBe(true); }
  });
  it('filters find plays, and the scoring filter covers every point', () => {
    for (const { g, f } of files.slice(0, 40)) {
      const ps = f.plays.map(play);
      for (const [k] of FILTERS) expect(ps.filter((p) => keep(p, k)).length, `${g.id} ${k}`).toBeGreaterThanOrEqual(k === 'all' ? 1 : 0);
      let prev = 0; for (const p of ps) { const now = p.as + p.hs; if (now > prev && p.kind !== 'note') { const i = ps.indexOf(p); expect(ps.slice(Math.max(0, i - 2), i + 1).some((x) => keep(x, 'score')), `${g.id} ${p.pid} ${p.txt}`).toBe(true); } prev = now; }
    }
  });
  it('win probability stays between 0 and 1 and ends with the winner', () => {
    for (const { g, f } of files) { for (const w of f.wp) expect(w[1] >= 0 && w[1] <= 1).toBe(true); if (g.as !== g.hs) expect(f.wp[f.wp.length - 1]![1] > 0.5, g.id).toBe((g.hs ?? 0) > (g.as ?? 0)); }
  });
});

describe('standings', () => {
  const st = standings(games, teams);
  it('match the records in the team file', () => { for (const t of teams) { const s = st.find((x) => x.t === t.t)!; expect([s.w, s.l, s.tie, s.pf, s.pa], t.t).toEqual([t.w, t.l, t.tie, t.pf, t.pa]); } });
  it('balance across the league', () => { const sum = (k: 'w' | 'l' | 'pf' | 'pa'): number => st.reduce((a, s) => a + s[k], 0); expect(sum('w')).toBe(sum('l')); expect(sum('pf')).toBe(sum('pa')); });
});

describe('team stats', () => {
  const f = read<TeamStats>('teamstats.json');
  it('rank all 32, best first', () => { for (const [k, , , , dir] of f.cols) { const l = teams.map((t) => f.rows[t.t]![k]!); expect(Math.min(...l.map((x) => x[1]))).toBe(1); expect(Math.max(...l.map((x) => x[1]))).toBeLessThanOrEqual(32); const s = [...l].sort((a, b) => a[1] - b[1]); for (let i = 1; i < s.length; i++) expect(dir < 0 ? s[i]![0] >= s[i - 1]![0] : s[i]![0] <= s[i - 1]![0], k).toBe(true); } });
  it('points for and against average the same', () => { const avg = (k: string): number => teams.reduce((a, t) => a + f.rows[t.t]![k]![0] * f.games[t.t]!, 0); expect(avg('ppg')).toBeCloseTo(avg('oppg'), 0); expect(avg('ypg')).toBeCloseTo(avg('oypg'), 0); });
});

describe('players', () => {
  const all = people(read<StatsFile>('stats.json')); const ids = new Set(all.map((p) => p['id']));
  it('season totals equal the game log, for everyone', () => {
    for (const t of teams) for (const [id, l] of Object.entries(read<Record<string, PlayerLog>>(`logs/${t.t}.json`))) {
      const p = all.find((x) => x['id'] === id)!; expect(p, id).toBeTruthy();
      for (const k of ['pyd', 'ryd', 'cyd', 'ptd', 'tk', 'dsk', 'fgm']) expect(l.log.reduce((a, g) => a + (g[4][k] ?? 0), 0), `${p['name']} ${k}`).toBeCloseTo(Number(p[k] ?? 0), 1);
      for (const b of l.best) expect(files.find((x) => x.g.id === b[0])!.f.plays.some((x) => x[0] === b[1]), `${id} ${b[0]} ${b[1]}`).toBe(true);
      for (const g of l.log) expect(fin.some((x) => x.id === g[0])).toBe(true);
    }
  });
  it('every board has qualified players and prints numbers', () => { for (const b of BOARDS) { const q = all.filter((p) => (b.pos.length ? b.pos.includes(String(p['pos'])) : true) && b.floor(p, 12)); expect(q.length, b.id).toBeGreaterThan(20); for (const p of q) for (const s of b.stats) expect(fmt(s.v(p), s.f)).not.toMatch(/NaN|undefined|Infinity/); } });
  it('passer rating follows the league formula', () => { expect(rating({ att: 30, cmp: 20, pyd: 300, ptd: 3, int: 0 })).toBeCloseTo(132.64, 1); expect(rating({ att: 10, cmp: 10, pyd: 200, ptd: 5, int: 0 })).toBeCloseTo(158.33, 1); expect(rating({ att: 0 })).toBeNull(); });
  it('percentiles run both ways', () => { expect(percentile(9, [1, 5, 9])).toBe(83); expect(percentile(1, [1, 5, 9], -1)).toBe(83); });
  it('injury rows point at real teams', () => { for (const r of read<Injury[]>('injuries.json')) expect(teams.some((t) => t.t === r[0])).toBe(true); expect(ids.size).toBe(all.length); });
});

describe('formations', () => {
  it('shares add up, examples open a real play, and every team has some', () => {
    for (const t of teams) {
      const f = read<FormFile>(`ftn/${t.t}-form.json`);
      expect(f.forms.length).toBeGreaterThanOrEqual(4); expect(f.forms.reduce((a, r) => a + r[3], 0)).toBeGreaterThan(0.9); expect(f.forms.reduce((a, r) => a + r[3], 0)).toBeLessThanOrEqual(1.001);
      for (const [k, l] of Object.entries(f.ex)) for (const e of l) { const x = files.find((q) => q.g.id === e[0])!; const p = x.f.plays.map(play).find((q) => q.pid === e[1])!; expect(p, `${t.t} ${k}`).toBeTruthy(); expect(p.pos).toBe(t.t); expect(snap(p), `${t.t} ${k} ${p.kind}`).toBe(true); expect(x.c[p.pid]![0], k).toBe(k[0]); }
      expect(f.box.reduce((a, r) => a + r[2]!, 0)).toBeCloseTo(1, 1); expect(f.rush.reduce((a, r) => a + r[2]!, 0)).toBeCloseTo(1, 1);
    }
  });
});
