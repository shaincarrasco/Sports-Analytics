import type { ReplayFacts, ReplayKind, Who } from '@install/diagram';
import type { TeamRow } from './lib';

// ---------- files ----------
export interface GameRow { id: string; w: number; gt: string; d: string; tm: string | null; a: string; h: string; as: number | null; hs: number | null; st: string; roof: string | null; surf: string | null; temp: number | null; wind: number | null; div: number; ot: number | null; aq: string | null; hq: string | null; ac: string | null; hc: string | null; ref: string | null; loc: string; /** 1 when plays and stats are in, which can trail the score by hours. */ pl: number }
export type PlayTuple = [number, number, number, string | null, string | null, number | null, number | null, number | null, ReplayKind, number | null, string, number, number | null, 'left' | 'middle' | 'right' | null, 'end' | 'tackle' | 'guard' | null, number | null, number | null, number | null, string | null, string | null, string | null, string | null, string | null, number | null, number | null, number, number];
export interface Box { pts: number; plays: number; yds: number; cmp: number; att: number; pyd: number; ptd: number; sk: number; sky: number; car: number; ryd: number; rtd: number; fd: number; t3: [number, number]; t4: [number, number]; rz: [number, number]; ic: number; fl: number; pen: number; peny: number; top: number; epa: number; suc: number; x20: number }
export type Line = [string, string, ...(number | null)[]];
export interface Lines { pass: Line[]; rush: Line[]; rec: Line[]; def: Line[]; kick: Line[] }
export interface GameFile { id: string; line: [number[], number[]]; box: Record<string, Box>; players: Record<string, Lines>; people: Record<string, [number | null, string, string]>; wp: [number, number, number][]; plays: PlayTuple[]; drives: [number, string, number, string, number | null, number, number, string | null, string | null][] }
/** loc, backs, box, rushers, blitzers, motion, play action, option, screen, no huddle, trick, sneak, drop, contested, throwaway */
export type FtnGame = Record<string, ['U' | 'S' | 'P' | null, number | null, number | null, number | null, number | null, ...number[]]>;
export type Col = [string, string, string, string, number];
export interface TeamStats { cols: Col[]; rows: Record<string, Record<string, [number, number]>>; games: Record<string, number> }
export interface StatsFile { cols: string[]; rows: (string | number | null)[][] }
export type LogRow = [string, number, string, string, Record<string, number>];
export interface PlayerLog { log: LogRow[]; map: { thr?: number[][][]; tgt?: number[][][]; run?: number[][] }; best: [string, number, number, string, number, string][] }
export type FormRow = ['U' | 'S' | 'P', number, number, number, number, number, number, number, number, number, number, number, number, number | null];
export interface FormFile { team: string; n: number; forms: FormRow[]; ex: Record<string, [string, number, number, string, number, number, number, number, string][]>; who: Record<string, [string, string, number][]>; sit: [string, string, number[], number[]][]; pers: [string, number, number, number, number, number, number][]; box: number[][]; rush: number[][] }
export type Injury = [string, number, string, string, string, string | null, string | null, string | null];

// ---------- plays ----------
export const FLAG = { complete: 1, td: 2, int: 4, fumble: 8, first: 16, penalty: 32, touchback: 64, good: 128, safety: 256, two: 512, block: 1024, returnTd: 2048 };
export interface Play { pid: number; drv: number; q: number; clock: string; pos: string | null; down: number | null; togo: number | null; yl: number | null; kind: ReplayKind; yds: number | null; txt: string; fl: number; ay: number | null; side: PlayTuple[13]; gap: PlayTuple[14]; yac: number | null; kd: number | null; ry: number | null; pas: string | null; rec: string | null; rus: string | null; kic: string | null; ret: string | null; epa: number | null; wp: number | null; as: number; hs: number }
export const play = (t: PlayTuple): Play => ({ pid: t[0], drv: t[1], q: t[2], clock: t[3] ?? '', pos: t[4], down: t[5], togo: t[6], yl: t[7], kind: t[8], yds: t[9], txt: t[10], fl: t[11], ay: t[12], side: t[13], gap: t[14], yac: t[15], kd: t[16], ry: t[17], pas: t[18], rec: t[19], rus: t[20], kic: t[21], ret: t[22], epa: t[23], wp: t[24], as: t[25], hs: t[26] });
export const is = (p: Play, f: keyof typeof FLAG): boolean => (p.fl & FLAG[f]) !== 0;
export const snap = (p: Play): boolean => ['run', 'pass', 'scramble', 'sack', 'kneel', 'spike'].includes(p.kind);
/** Anything that can be drawn. Timeouts and quarter breaks are text only. */
export const drawn = (p: Play): boolean => p.kind !== 'note' && p.yl !== null;

export function facts(p: Play, people: GameFile['people'], c: FtnGame[string] | undefined): ReplayFacts {
  const who = (id: string | null): Who | null => { const w = id ? people[id] : undefined; return w ? { n: w[0], name: w[1], pos: w[2] } : null; };
  const two = is(p, 'two');
  const miss = /wide left/i.test(p.txt) ? 'left' : /wide right/i.test(p.txt) ? 'right' : /short/i.test(p.txt) && p.kind === 'fg' ? 'short' : /upright|crossbar/i.test(p.txt) ? 'post' : null;
  return {
    kind: p.kind,
    // Kickoffs list the kicker's own yard line; the ball flies toward the far goal.
    yl: p.yl === null ? null : p.kind === 'kickoff' ? 100 - p.yl : p.yl,
    down: p.down, togo: p.togo, yds: two && is(p, 'good') ? p.yl : p.yds, ay: p.ay, side: p.side, gap: p.gap, kick: p.kd, ret: p.ry,
    complete: is(p, 'complete'), intercepted: is(p, 'int'), good: is(p, 'good'), touchback: is(p, 'touchback'), blocked: is(p, 'block'), miss,
    loc: c?.[0] ?? null, backs: c?.[1] ?? null, box: c?.[2] ?? null, rushers: c?.[3] ?? null,
    passer: who(p.pas), target: who(p.rec), runner: who(p.rus), kicker: who(p.kic), returner: who(p.ret),
  };
}
export const ORD = ['', '1st', '2nd', '3rd', '4th'];
export const at = (p: Play, opp: string | null): string => (p.yl === null ? '' : p.yl === 50 ? '50' : p.yl > 50 ? `${p.pos} ${100 - p.yl}` : `${opp ?? ''} ${p.yl}`);
export function situation(p: Play, opp: string | null): string {
  if (p.kind === 'kickoff') return 'Kickoff';
  if (p.kind === 'xp') return 'Extra point';
  if (is(p, 'two')) return 'Two-point try';
  if (!p.down) return at(p, opp);
  return `${ORD[p.down]} and ${p.yl !== null && p.togo !== null && p.togo >= p.yl ? 'goal' : p.togo} at ${at(p, opp)}`;
}
const last = (n: string | undefined): string => (n ?? '').replace(/^[A-Za-z.'-]+?\./, '');
/** One line for the list: who did what. */
export function headline(p: Play, people: GameFile['people']): string {
  const nm = (i: string | null): string => (i ? last(people[i]?.[1]) : '');
  const y = p.yds ?? 0, gain = y === 0 ? 'no gain' : `${y} ${Math.abs(y) === 1 ? 'yard' : 'yards'}`;
  const td = is(p, 'td') ? (is(p, 'returnTd') ? ', returned for a touchdown' : ', touchdown') : is(p, 'fumble') ? ', fumble lost' : is(p, 'safety') ? ', safety' : '';
  switch (p.kind) {
    case 'run': return `${nm(p.rus) || 'Run'} run, ${is(p, 'two') ? (is(p, 'good') ? 'good' : 'no good') : gain}${td}`;
    case 'scramble': return `${nm(p.rus) || nm(p.pas)} scramble, ${gain}${td}`;
    case 'sack': return `${nm(p.pas)} sacked, ${gain}${td}`;
    case 'pass': return is(p, 'int') ? `${nm(p.pas)} intercepted${td}` : is(p, 'two') ? `${nm(p.pas)} pass, ${is(p, 'good') ? 'good' : 'no good'}` : is(p, 'complete') ? `${nm(p.pas)} to ${nm(p.rec)}, ${gain}${td}` : `${nm(p.pas)} incomplete${nm(p.rec) ? ` to ${nm(p.rec)}` : ''}`;
    case 'punt': return is(p, 'block') ? 'Punt blocked' : `${nm(p.kic)} punt, ${p.kd ?? 0} yards${is(p, 'td') ? ', returned for a touchdown' : ''}`;
    case 'kickoff': return `${nm(p.kic)} kickoff${is(p, 'touchback') ? ', touchback' : p.ry ? `, returned ${p.ry}` : ''}${is(p, 'td') ? ', touchdown' : ''}`;
    case 'fg': return `${nm(p.kic)} ${p.kd ?? ''} yard field goal, ${is(p, 'block') ? 'blocked' : is(p, 'good') ? 'good' : 'no good'}`;
    case 'xp': return `${nm(p.kic)} extra point, ${is(p, 'block') ? 'blocked' : is(p, 'good') ? 'good' : 'no good'}`;
    case 'kneel': return `${nm(p.rus) || 'Quarterback'} kneels`;
    case 'spike': return 'Spike';
    case 'dead': return /PENALTY/i.test(p.txt) ? `Penalty: ${/PENALTY on ([A-Z]{2,3})[^,]*, ([^,]+)/i.exec(p.txt)?.slice(1, 3).join(', ') ?? 'no play'}` : 'No play';
    default: return p.txt.replace(/\s+at \d+:\d+\.?/, '');
  }
}
export type Filter = 'all' | 'score' | 'big' | 'third' | 'turn' | 'run' | 'pass';
export const FILTERS: [Filter, string][] = [['all', 'Every play'], ['score', 'Scoring'], ['big', '20 yards or more'], ['third', '3rd and 4th down'], ['turn', 'Turnovers'], ['run', 'Runs'], ['pass', 'Passes']];
export function keep(p: Play, f: Filter): boolean {
  if (f === 'all') return true;
  // A foul in the end zone can score on a play that does not count.
  if (f === 'score' && is(p, 'safety')) return true;
  if (p.kind === 'dead' || p.kind === 'note') return false;
  if (f === 'score') return is(p, 'td') || is(p, 'safety') || ((p.kind === 'fg' || p.kind === 'xp' || is(p, 'two')) && is(p, 'good'));
  if (f === 'big') return (snap(p) && (p.yds ?? 0) >= 20) || ((p.kind === 'punt' || p.kind === 'kickoff') && (p.ry ?? 0) >= 40);
  if (f === 'third') return snap(p) && (p.down ?? 0) >= 3;
  if (f === 'turn') return is(p, 'int') || is(p, 'fumble');
  if (f === 'run') return p.kind === 'run' || p.kind === 'scramble';
  return p.kind === 'pass' || p.kind === 'sack';
}

// ---------- games ----------
export const done = (g: GameRow): boolean => g.hs !== null && g.as !== null;
export const kickoff = (g: GameRow): string => { const [h, m] = (g.tm ?? '').split(':').map(Number); return h === undefined || Number.isNaN(h) ? 'Time to come' : `${((h + 11) % 12) + 1}:${String(m ?? 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'} ET`; };
export const weekday = (d: string, long = false): string => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric', timeZone: 'UTC' });
/** First week with a game still to play, or the last week. */
export const thisWeek = (games: GameRow[]): number => Math.min(...games.filter((g) => !done(g)).map((g) => g.w), Math.max(1, ...games.map((g) => g.w)));
export const lastPlayed = (games: GameRow[]): number => Math.max(1, ...games.filter(done).map((g) => g.w));
export const winner = (g: GameRow): string | null => (!done(g) || g.as === g.hs ? null : (g.as ?? 0) > (g.hs ?? 0) ? g.a : g.h);

export interface Standing { t: string; div: string; conf: string; w: number; l: number; tie: number; pct: number; pf: number; pa: number; home: string; away: string; divr: string; confr: string; streak: string; last5: string }
export function standings(games: GameRow[], teams: TeamRow[]): Standing[] {
  const div = new Map(teams.map((t) => [t.t, t.div]));
  const conf = (t: string): string => (div.get(t) ?? '').slice(0, 3);
  return teams.map((t) => {
    const mine = games.filter((g) => g.gt === 'REG' && done(g) && (g.a === t.t || g.h === t.t)).sort((a, b) => a.d.localeCompare(b.d));
    const res = mine.map((g) => { const home = g.h === t.t, us = (home ? g.hs : g.as) ?? 0, them = (home ? g.as : g.hs) ?? 0; return { g, home, us, them, opp: home ? g.a : g.h, r: us > them ? 'W' : us < them ? 'L' : 'T' }; });
    const rec = (l: typeof res): string => { const c = (k: string): number => l.filter((x) => x.r === k).length; return `${c('W')}-${c('L')}${c('T') ? `-${c('T')}` : ''}`; };
    const c = (k: string): number => res.filter((x) => x.r === k).length, w = c('W'), l = c('L'), tie = c('T');
    let k = 0; const end = res[res.length - 1]?.r; while (k < res.length && res[res.length - 1 - k]?.r === end) k++;
    return { t: t.t, div: t.div, conf: conf(t.t), w, l, tie, pct: w + l + tie ? (w + tie / 2) / (w + l + tie) : 0, pf: res.reduce((s, x) => s + x.us, 0), pa: res.reduce((s, x) => s + x.them, 0), home: rec(res.filter((x) => x.home)), away: rec(res.filter((x) => !x.home)), divr: rec(res.filter((x) => div.get(x.opp) === t.div)), confr: rec(res.filter((x) => conf(x.opp) === conf(t.t))), streak: end ? `${end}${k}` : '', last5: rec(res.slice(-5)) };
  }).sort((a, b) => b.pct - a.pct || b.pf - b.pa - (a.pf - a.pa));
}

// ---------- numbers ----------
export const fmt = (v: number | null | undefined, f: string): string => {
  if (v === null || v === undefined) return '—';
  switch (f) {
    case 'pct': return `${(v * 100).toFixed(1)}%`;
    case 'n0': return String(Math.round(v));
    case 'n2': return v.toFixed(2);
    case 's0': return `${v > 0 ? '+' : ''}${Math.round(v)}`;
    case 's1': return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
    case 's2': return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
    case 'n1': return v.toFixed(1);
    default: return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1);
  }
};
export const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// ---------- players ----------
export type P = Record<string, string | number | null>;
export function people(f: StatsFile): P[] { return f.rows.map((r) => Object.fromEntries(f.cols.map((c, i) => [c, r[i] ?? null]))); }
export const n = (p: P, k: string): number => Number(p[k] ?? 0);
const div = (a: number, b: number): number | null => (b ? a / b : null);
/** NFL passer rating, the league's own formula. */
export function rating(p: P): number | null {
  const a = n(p, 'att'); if (!a) return null;
  const c = (v: number): number => Math.min(2.375, Math.max(0, v));
  return ((c((n(p, 'cmp') / a - 0.3) * 5) + c((n(p, 'pyd') / a - 3) * 0.25) + c((n(p, 'ptd') / a) * 20) + c(2.375 - (n(p, 'int') / a) * 25)) / 6) * 100;
}
export interface Stat { k: string; label: string; short: string; f: string; v: (p: P) => number | null; /** -1: less is better. 0: neither is better. */ dir?: -1 | 0 }
const S = (k: string, label: string, short: string, f: string, v: (p: P) => number | null, dir?: -1 | 0): Stat => ({ k, label, short, f, v, ...(dir === undefined ? {} : { dir }) });
const raw = (k: string) => (p: P): number | null => (p[k] === null ? null : n(p, k));
export interface Board { id: string; title: string; pos: string[]; floor: (p: P, weeks: number) => boolean; floorText: string; sort: string; stats: Stat[] }
export const BOARDS: Board[] = [
  { id: 'passing', title: 'Passing', pos: ['QB'], floor: (p, w) => n(p, 'att') >= 14 * w * 0.5, floorText: '7 attempts per week', sort: 'pyd', stats: [
    S('cmpatt', 'Completions', 'CMP', 'n', raw('cmp'), 0), S('att', 'Attempts', 'ATT', 'n', raw('att'), 0), S('cp', 'Completion rate', 'CMP%', 'pct', (p) => div(n(p, 'cmp'), n(p, 'att'))), S('pyd', 'Passing yards', 'YDS', 'n', raw('pyd')), S('ypa', 'Yards per attempt', 'Y/A', 'n1', (p) => div(n(p, 'pyd'), n(p, 'att'))), S('ptd', 'Touchdowns', 'TD', 'n', raw('ptd')), S('int', 'Interceptions', 'INT', 'n', raw('int'), -1), S('sk', 'Sacks taken', 'SK', 'n', raw('sk'), -1), S('rate', 'Passer rating', 'RATE', 'n1', rating), S('epaa', 'Expected points per dropback', 'EPA/DB', 's2', (p) => div(n(p, 'pepa'), n(p, 'att') + n(p, 'sk'))), S('cpoe', 'Completion rate over expected', 'CPOE', 's1', raw('cpoe')), S('ttt', 'Seconds to throw', 'TTT', 'n2', raw('ttt'), 0), S('iay', 'Average throw depth', 'DEPTH', 'n1', raw('iay'), 0), S('agg', 'Throws into tight coverage', 'TIGHT%', 'n1', raw('agg'), 0)] },
  { id: 'rushing', title: 'Rushing', pos: ['RB', 'FB', 'HB', 'QB', 'WR', 'TE'], floor: (p, w) => n(p, 'car') >= 5 * w, floorText: '5 carries per week', sort: 'ryd', stats: [
    S('car', 'Carries', 'CAR', 'n', raw('car'), 0), S('ryd', 'Rushing yards', 'YDS', 'n', raw('ryd')), S('ypc', 'Yards per carry', 'Y/C', 'n1', (p) => div(n(p, 'ryd'), n(p, 'car'))), S('rypg', 'Rushing yards per game', 'Y/G', 'n1', (p) => div(n(p, 'ryd'), n(p, 'gp'))), S('rtd', 'Touchdowns', 'TD', 'n', raw('rtd')), S('rfd', 'First downs', '1D', 'n', raw('rfd')), S('r20', 'Runs of 20 or more', '20+', 'n', raw('r20')), S('repa', 'Expected points added', 'EPA', 's1', raw('repa')), S('ryoe', 'Yards over expected per carry', 'RYOE/C', 's2', raw('ryoe')), S('box8', 'Runs into eight or more in the box', '8BOX%', 'n1', raw('box8'), 0), S('fum', 'Fumbles lost', 'FUM', 'n', raw('fum'), -1)] },
  { id: 'receiving', title: 'Receiving', pos: ['WR', 'TE', 'RB', 'FB', 'HB'], floor: (p, w) => n(p, 'tgt') >= 2.5 * w, floorText: '2.5 targets per week', sort: 'cyd', stats: [
    S('tgt', 'Targets', 'TGT', 'n', raw('tgt'), 0), S('rec', 'Catches', 'REC', 'n', raw('rec')), S('cr', 'Catch rate', 'CATCH%', 'pct', (p) => div(n(p, 'rec'), n(p, 'tgt'))), S('cyd', 'Receiving yards', 'YDS', 'n', raw('cyd')), S('ypr', 'Yards per catch', 'Y/R', 'n1', (p) => div(n(p, 'cyd'), n(p, 'rec'))), S('cypg', 'Receiving yards per game', 'Y/G', 'n1', (p) => div(n(p, 'cyd'), n(p, 'gp'))), S('ctd', 'Touchdowns', 'TD', 'n', raw('ctd')), S('cfd', 'First downs', '1D', 'n', raw('cfd')), S('c20', 'Catches of 20 or more', '20+', 'n', raw('c20')), S('adot', 'Average target depth', 'DEPTH', 'n1', (p) => div(n(p, 'air'), n(p, 'tgt')), 0), S('yacr', 'Yards after catch per catch', 'YAC/R', 'n1', (p) => div(n(p, 'yac'), n(p, 'rec'))), S('cepa', 'Expected points added', 'EPA', 's1', raw('cepa')), S('sep', 'Yards of separation', 'SEP', 'n1', raw('sep')), S('yacx', 'Yards after catch over expected', 'YAC+', 's1', raw('yacx'))] },
  { id: 'defense', title: 'Defense', pos: [], floor: (p, w) => n(p, 'tk') >= w || n(p, 'dsk') >= 2, floorText: '1 tackle per week, or 2 sacks', sort: 'tk', stats: [
    S('tk', 'Tackles', 'TKL', 'n', raw('tk')), S('solo', 'Solo tackles', 'SOLO', 'n', raw('solo')), S('tfl', 'Tackles for loss', 'TFL', 'n', raw('tfl')), S('dsk', 'Sacks', 'SACK', 'n', raw('dsk')), S('hit', 'Hits on the quarterback', 'QBH', 'n', raw('hit')), S('dint', 'Interceptions', 'INT', 'n', raw('dint')), S('pd', 'Passes defended', 'PD', 'n', raw('pd')), S('ff', 'Forced fumbles', 'FF', 'n', raw('ff')), S('dtd', 'Touchdowns', 'TD', 'n', raw('dtd'))] },
  { id: 'kicking', title: 'Kicking', pos: ['K', 'PK', 'P'], floor: (p, w) => n(p, 'fga') >= w * 0.5 || n(p, 'pta') >= w, floorText: 'a field-goal try every other week, or a punt a week', sort: 'fgm', stats: [
    S('fgm', 'Field goals made', 'FGM', 'n', raw('fgm')), S('fga', 'Field goals tried', 'FGA', 'n', raw('fga'), 0), S('fgp', 'Field-goal rate', 'FG%', 'pct', (p) => div(n(p, 'fgm'), n(p, 'fga'))), S('fgl', 'Longest made', 'LONG', 'n', raw('fgl')), S('xpm', 'Extra points made', 'XPM', 'n', raw('xpm')), S('xpa', 'Extra points tried', 'XPA', 'n', raw('xpa'), 0), S('pts', 'Points', 'PTS', 'n', (p) => n(p, 'fgm') * 3 + n(p, 'xpm')), S('pta', 'Punts', 'PUNTS', 'n', raw('pta'), 0), S('avgp', 'Yards per punt', 'AVG', 'n1', (p) => div(n(p, 'pty'), n(p, 'pta')))] },
];
export const boardFor = (pos: string): Board => BOARDS.find((b) => b.id === (pos === 'QB' ? 'passing' : ['RB', 'FB', 'HB'].includes(pos) ? 'rushing' : ['WR', 'TE'].includes(pos) ? 'receiving' : ['K', 'PK', 'P'].includes(pos) ? 'kicking' : 'defense'))!;
/** Share of qualified players this value beats, ties counted half. */
export function percentile(v: number, all: number[], dir: 1 | -1 = 1): number {
  if (!all.length) return 0;
  const below = all.filter((x) => (dir > 0 ? x < v : x > v)).length, same = all.filter((x) => x === v).length;
  return Math.round(((below + same / 2) / all.length) * 100);
}
export const SET: Record<string, string> = { U: 'Under center', S: 'Shotgun', P: 'Pistol' };
export const formName = (loc: string, backs: number): string => `${SET[loc]}, ${backs === 0 ? 'empty' : backs === 1 ? 'one back' : backs === 2 ? 'two backs' : 'three backs'}`;
