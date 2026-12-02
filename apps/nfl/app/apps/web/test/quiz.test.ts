import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Charting, League, Team, TeamRow, Use } from '../src/lib';
import { contrast, theme } from '../src/lib';
import { build, MODES, type Ctx, type Q } from '../src/quiz/gen';
import { BEARS, disputed, firm, libNode, NODES, NOTES, strong, verdicts } from '../src/nodes';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8')) as T;
const teams = read<TeamRow[]>('teams.json');
const make = (team: string): Ctx => ({ team, teams, mine: read<Team>(`team/${team}.json`), lg: read<League>('ftn/league.json'), chi: read<Team>('team/CHI.json'), all: Object.fromEntries(teams.map((t) => [t.t, read<Charting>(`ftn/${t.t}.json`)])), ch: read<Charting>(`ftn/${team}.json`), season: 2026, uses: Object.fromEntries(teams.map((t) => [t.t, read<Use>(`ftn/${t.t}-use.json`)])) });
let chi: Ctx, gb: Ctx;
beforeAll(() => { chi = make('CHI'); gb = make('GB'); });
const N = Number(process.env['FUZZ'] ?? 400);
const run = (id: string, c: Ctx, f: (q: Q) => void): void => { const m = MODES.find((x) => x.id === id)!; for (let i = 0; i < N; i++) { const q = build(m, c); if (q) f(q); } };

describe.each(MODES)('$title', (m) => {
  it('always builds a fair question', () => {
    for (const c of [chi, gb]) {
      let built = 0;
      for (let i = 0; i < N; i++) {
        const q = build(m, c);
        if (!q) continue;
        built++;
        expect(q.prompt.length).toBeGreaterThan(5);
        expect(`${q.prompt}${typeof q.why === 'string' ? q.why : ''}`).not.toMatch(/undefined|NaN|\[object|null/);
        if (q.kind === 'choice') {
          expect(new Set(q.options).size, q.options.join()).toBe(q.options.length);
          expect(q.options.length).toBeGreaterThanOrEqual(2);
          const right = q.options.filter((o) => q.answers.includes(o));
          expect(right.length, q.prompt).toBeGreaterThanOrEqual(1);
          expect(right.length, 'not every option may be right').toBeLessThan(q.options.length);
        }
        if (q.kind === 'order') { expect([...q.items].sort()).toEqual([...q.right].sort()); expect(new Set(q.items).size).toBe(4); }
      }
      expect(built, `${m.id} for ${c.team}`).toBeGreaterThan(N * 0.9);
    }
  });
});

describe('answers are true', () => {
  it('no distractor wears the number asked about', () => run('number-player', chi, (q) => { if (q.kind !== 'choice') return; const n = Number(q.key.split('|')[1]); const holders = chi.mine.roster.filter((p) => p.n === n).map((p) => p.name); for (const o of q.options) if (!q.answers.includes(o)) expect(holders).not.toContain(o); }));
  it('run or pass answers agree with the play', () => run('run-pass', chi, (q) => { if (q.kind === 'choice' && typeof q.why === 'string') expect(/\(run,/.test(q.why)).toBe(q.answers[0] === 'Run'); }));
  it('coverage questions never offer two looks the picture cannot separate', () => run('name-coverage', chi, (q) => { if (q.kind !== 'choice') return; for (const [a, b] of [['Cover 2', 'Tampa 2'], ['Cover 1, five rush', 'Cover 1 rat'], ['Cover 3', 'Fire zone'], ['Quarters', 'Cover 6']]) expect(q.options.includes(a!) && q.options.includes(b!) && q.answers.some((x) => x === a || x === b)).toBe(false); }));
  it('matchup questions only use firm claims', () => {
    for (const p of NODES.filter((n) => n.kind === 'pass')) for (const c of Object.values(verdicts(p.id))) if (firm(c)) { expect(disputed(c)).toBe(false); expect(strong(c.sources)).toBeGreaterThanOrEqual(2); }
  });
  it('timeline order is strictly by year', () => run('timeline', chi, (q) => { if (q.kind === 'order' && typeof q.why === 'string') { const ys = [...q.why.matchAll(/(\d{4}):/g)].map((x) => Number(x[1])); expect(ys).toEqual([...ys].sort((a, b) => a - b)); } }));
  it('rules prompts hide the name of the foul', () => run('rules', chi, (q) => { if (q.kind === 'choice') for (const w of q.answers[0]!.toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 3)) expect(q.prompt.toLowerCase()).not.toContain(w); }));
});

describe('roles and signature calls', () => {
  const uses = teams.map((t) => ({ t: t.t, u: read<Use>(`ftn/${t.t}-use.json`), roster: new Map(read<Team>(`team/${t.t}.json`).roster.map((p) => [p.name, p])) }));
  it.each(uses)('$t', ({ u, roster }) => {
    for (const id of ['qb', 'lead-back', 'first-read', 'te1', 'ol-lt', 'ol-lg', 'ol-c', 'ol-rg', 'ol-rt', 'edge', 'lb1', 'lcb', 'rcb', 'pk', 'p']) expect(u.roles.some((r) => r.id === id), id).toBe(true);
    for (const r of u.roles) for (const w of r.who) { expect(roster.has(w.name), w.name).toBe(true); expect(['ACT', 'INA']).toContain(roster.get(w.name)!.st); expect(w.stat).not.toMatch(/nan|None|undefined/i); }
    for (const s of [...u.sig, ...u.sig25, ...u.dsig, ...u.dsig25]) { expect(s.p).toBeGreaterThan(s.lg); expect(s.n).toBeGreaterThanOrEqual(12); for (const i of s.lib) expect(NODES.some((n) => n.id === i), i).toBe(true); for (const [n] of s.who) expect(roster.has(n)).toBe(true); }
    expect(new Set(u.sig.map((s) => s.label)).size).toBe(u.sig.length);
  });
  it('team notes name real teams, real players and real library pages', () => {
    for (const n of Object.values(NOTES)) { const x = uses.find((q) => q.t === n.team)!; expect(x, n.team).toBeTruthy(); for (const r of n.roles) expect(x.roster.has(r.player), `${n.team} ${r.player}`).toBe(true); for (const s of n.scheme) { expect(s.sources.length).toBeGreaterThan(0); for (const i of s.lib) expect(libNode(i), i).toBeTruthy(); } }
  });
});

describe('content', () => {
  it('every claim has a source with a link', () => { for (const n of NODES) for (const c of n.claims) { expect(c.sources.length, `${n.kind}/${n.id}: ${c.text}`).toBeGreaterThan(0); for (const s of c.sources) { expect(s.url).toMatch(/^https?:\/\//); expect(s.url).not.toMatch(/pro-football-reference/); } } });
  it('page ids are unique per kind', () => expect(new Set(NODES.map((n) => `${n.kind}/${n.id}`)).size).toBe(NODES.length));
  it('Bears data is complete', () => { expect(BEARS!.retired).toHaveLength(14); expect(BEARS!.legends.length).toBeGreaterThan(70); for (const l of BEARS!.legends) expect(l.num >= 0 && l.num <= 99, l.name).toBe(true); });
});

describe('every team palette reads in both themes', () => {
  it.each(teams)('$t', (t) => {
    for (const night of [false, true]) {
      const v = theme(t.c1, t.c2, night), paper = night ? '#18181A' : '#FFFFFF';
      expect(contrast(v['--chalk']!, v['--flood']!), 'chalk on flood').toBeGreaterThan(5.5);
      expect(contrast(v['--hot']!, v['--flood']!), 'hot on flood').toBeGreaterThan(4);
      expect(contrast(v['--spot']!, paper), 'spot on paper').toBeGreaterThan(3);
      expect(contrast(v['--spot-text']!, paper), 'spot text on paper').toBeGreaterThan(4.5);
      expect(contrast(v['--on-spot']!, v['--spot']!), 'text on spot').toBeGreaterThan(4.3);
    }
  });
});
