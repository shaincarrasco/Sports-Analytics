import { compile, COVERAGES, coverage, FORMATIONS, FRONTS, GAPS, PASSES, passLook, route, ROUTE_NAMES, ROUTE_TITLE, RUNS, runLook, validateFormation, type Formation, type Look, type Play, type Pt } from '@install/diagram';
import type { ReactNode } from 'react';
import { Field } from '../ui/Field';
import { FrontView } from '../pages/NodePage';
import { BEARS, firm, node, ofKind, verdicts, what } from '../nodes';
import { load, ord, pct, pick, shuffle, SIT, type Charting, type League, type Player, type Team, type TeamRow, type Use } from '../lib';
import { playHead } from '../pages/Teams';

export interface Ctx { team: string; teams: TeamRow[]; mine: Team; ch: Charting; lg: League; all: Record<string, Charting>; chi: Team; season: number; uses: Record<string, Use> }
interface Base { key: string; prompt: string; visual?: ReactNode; why: ReactNode; link?: [string, string] }
export type Q = Base & (
  | { kind: 'choice'; options: string[]; answers: string[]; minis?: Record<string, ReactNode> }
  | { kind: 'tap'; formation: Formation; play: Play; look: Look; answers: string[]; defense: boolean }
  | { kind: 'gap'; front: string; answers: string[] }
  | { kind: 'slider'; answer: number; unit: string }
  | { kind: 'order'; items: string[]; right: string[] }
  | { kind: 'type'; answers: string[]; total: number }
  | { kind: 'set'; formation: Formation }
  | { kind: 'draw'; formation: Formation; who: string; target: Pt[]; name: string });
type R = () => number;
type Gen = (c: Ctx, r: R, want?: string) => Q | null;
export interface Mode { id: string; title: string; blurb: string; group: 'On the field' | 'Calls' | 'People' | 'History' | 'Rules'; level: 1 | 2 | 3 | 4; gen: Gen }

const still = (_f: Formation, defenders: Look['defenders'], name = ''): Look => ({ id: 's', name, verdict: 'even', summary: '', defenders, duration: 3, ball: [{ t: 0, ev: 'snap', to: 'Q' }], moments: [{ t: 0, label: 'Snap', note: '' }], alt: 'Quiz diagram' });
const blank = (f: Formation): Play => ({ id: f.id, name: '', formation: f.id, jobs: {}, looks: [] });
const four = (right: string, pool: string[], r: R): string[] => shuffle([right, ...shuffle([...new Set(pool)].filter((x) => x !== right), r).slice(0, 3)], r);
const byWant = <T,>(l: T[], id: (t: T) => string, want: string | undefined, r: R): T | undefined => l.find((x) => id(x) === want) ?? pick(l, r);
const FS = Object.values(FORMATIONS), CV = Object.values(COVERAGES);
/** Looks a viewer could not tell apart from the picture alone never sit in the same question. */
const TWINS: string[][] = [['c2', 'tampa2'], ['c1', 'c1rat'], ['c3', 'firezone'], ['c4', 'c6']];
const twin = (a: string, b: string): boolean => TWINS.some((t) => t.includes(a) && t.includes(b));
const defField = (cov: string, formation: string, opts: { run?: boolean; stopAt?: number; hide?: boolean } = {}): ReactNode => {
  const def = PASSES.find((p) => p.formation === formation) ?? PASSES[0]!;
  const { formation: f, play, look } = passLook(def, cov);
  return <Field formation={f} play={opts.run ? play : blank(f)} look={opts.run ? { ...look, name: '' } : still(f, look.defenders)} hideLabels still={!opts.run} autoplay={opts.run ?? false} note={opts.run ? 'Watch the drop. Run it again as often as you like.' : 'Before the snap.'} exam pick={null} onPick={() => undefined} {...(opts.stopAt ? { stopAt: opts.stopAt } : {})} />;
};
const active = (t: Team): Player[] => t.roster.filter((p) => ['ACT', 'INA', 'RES'].includes(p.st) && p.n !== null);
const starters = (t: Team): { pos: string; name: string }[] => {
  const out: { pos: string; name: string }[] = [];
  for (const [g, rows] of Object.entries(t.depth)) if (!/Special/.test(g)) {
    const by = new Map<string, string[]>();
    for (const [pos, , , name] of [...rows].sort((a, b) => a[2] - b[2])) by.set(pos, [...(by.get(pos) ?? []), name]);
    for (const [pos, names] of by) names.slice(0, pos === 'WR' ? 3 : 1).forEach((name) => out.push({ pos, name }));
  }
  return out;
};
const last = (n: string): string => n.replace(/ (Jr\.|Sr\.|II|III|IV)$/, '').split(' ').slice(1).join(' ') || n;
const famPass = (a: number[]): number => a[2]! + a[3]! + a[4]! + a[5]!;
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);

export const MODES: Mode[] = [
  // ---------------------------------------------------------------- field
  { id: 'name-formation', title: 'Name the formation', blurb: 'Eleven men. What is it called?', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const f = byWant(FS, (x) => x.id, w, r)!;
    return { kind: 'choice', key: `name-formation|${f.id}`, prompt: 'What formation is this?', visual: <Field formation={f} play={blank(f)} look={still(f, {})} still showDefense={false} quiet exam pick={null} onPick={() => undefined} />, options: four(f.name, FS.filter((x) => !(f.id === 'doubles' && x.id === 'tight') && !(f.id === 'tight' && x.id === 'doubles')).map((x) => x.name), r), answers: [f.name], why: what(node('formation', f.id)!) || `${f.name} with ${f.personnel} personnel.`, link: [`formation/${f.id}`, f.name] };
  } },
  { id: 'name-personnel', title: 'Name the personnel', blurb: 'Backs first, tight ends second.', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const f = byWant(FS.filter((x) => x.personnel !== 'T'), (x) => x.id, w, r)!;
    return { kind: 'choice', key: `name-personnel|${f.id}`, prompt: 'What personnel is on the field? R and F are backs. Y, U and J are tight ends.', visual: <Field formation={f} play={blank(f)} look={still(f, {})} still showDefense={false} quiet exam pick={null} onPick={() => undefined} />, options: ['11', '12', '13', '21', '10', '22'], answers: [f.personnel], why: `${f.personnel[0]} back${f.personnel[0] === '1' ? '' : 's'} and ${f.personnel[1]} tight end${f.personnel[1] === '1' ? '' : 's'} makes ${f.personnel}.`, link: [`personnel/p${f.personnel}`, `${f.personnel} personnel`] };
  } },
  { id: 'name-route', title: 'Name the route', blurb: 'One line, one name.', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const list = ROUTE_NAMES.filter((x) => !['check', 'sit', 'quick-out', 'sail', 'stick'].includes(x)), id = byWant(list, (x) => x, w, r)!;
    const f = FORMATIONS['doubles']!, who = ['wheel', 'swing', 'angle', 'screen'].includes(id) ? 'R' : 'Z';
    const play: Play = { ...blank(f), jobs: { [who]: route(id, f.align[who]!.p) } };
    const near: Record<string, string[]> = { seam: ['go'], go: ['seam'], curl: ['hitch', 'comeback'], hitch: ['curl'], over: ['dig', 'drag'] };
    return { kind: 'choice', key: `name-route|${id}`, prompt: `What is ${who === 'R' ? 'the back' : 'Z'} running?`, visual: <Field formation={f} play={play} look={{ ...still(f, {}), duration: 4 }} showDefense={false} hideLabels autoplay exam pick={null} onPick={() => undefined} note="Depth matters as much as shape." />, options: four(ROUTE_TITLE[id]!, list.filter((x) => !(near[id] ?? []).includes(x) || id === 'curl').map((x) => ROUTE_TITLE[x]!), r), answers: [ROUTE_TITLE[id]!], why: what(node('route', id)!) || `That is a ${ROUTE_TITLE[id]!.toLowerCase()}.`, link: [`route/${id}`, ROUTE_TITLE[id]!] };
  } },
  { id: 'draw-route', title: 'Draw the route', blurb: 'Finger or mouse, from the receiver.', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const id = byWant(['slant', 'out', 'dig', 'corner', 'post', 'go', 'curl', 'flat', 'comeback', 'drag', 'hitch'], (x) => x, w, r)!, f = FORMATIONS['doubles']!;
    const who = pick(['X', 'Z'], r)!, play: Play = { ...blank(f), jobs: { [who]: route(id, f.align[who]!.p) } };
    const target = compile(f, play, still(f, {})).routes[0]!.pts;
    return { kind: 'draw', key: `draw-route|${id}`, prompt: `Draw a ${ROUTE_TITLE[id]!.toLowerCase()} for ${who}.`, formation: f, who, target, name: ROUTE_TITLE[id]!, why: what(node('route', id)!) || '', link: [`route/${id}`, ROUTE_TITLE[id]!] };
  } },
  { id: 'name-concept', title: 'Name the pass concept', blurb: 'Five routes working together.', group: 'On the field', level: 3, gen: (_c, r, w) => {
    const p = byWant(PASSES, (x) => x.id, w, r)!, { formation, play, look } = passLook(p, 'c3');
    return { kind: 'choice', key: `name-concept|${p.id}`, prompt: 'Name the concept.', visual: <Field formation={formation} play={play} look={{ ...look, alt: 'A pass concept' }} showDefense={false} hideLabels autoplay exam pick={null} onPick={() => undefined} note="Look for the pair of routes that stress one defender." />, options: four(p.title, PASSES.map((x) => x.title), r), answers: [p.title], why: what(node('pass', p.id)!) || `${p.title}.`, link: [`pass/${p.id}`, p.title] };
  } },
  { id: 'name-run', title: 'Name the run', blurb: 'Watch who pulls.', group: 'On the field', level: 3, gen: (_c, r, w) => {
    const p = byWant(RUNS, (x) => x.id, w, r)!, { formation, play, look } = runLook(p);
    return { kind: 'choice', key: `name-run|${p.id}`, prompt: 'Name the run.', visual: <Field formation={formation} play={play} look={{ ...look, alt: 'A run play' }} hideLabels autoplay exam pick={null} onPick={() => undefined} note="Count pullers and lead blockers." />, options: four(p.title, RUNS.map((x) => x.title), r), answers: [p.title], why: what(node('run', p.id)!) || `${p.title}.`, link: [`run/${p.id}`, p.title] };
  } },
  { id: 'shell', title: 'One high or two', blurb: 'Read the safeties before the snap.', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const c = byWant(CV, (x) => x.id, w, r)!, f = pick(['doubles', 'trips', 'tight', 'ace'], r)!;
    const name = { zero: 'None', one: 'One', two: 'Two', four: 'Two' }[c.shell];
    return { kind: 'choice', key: `shell|${c.id}`, prompt: 'How many safeties are deep before the snap?', visual: defField(c.id, f), options: ['None', 'One', 'Two'], answers: [name], why: `${c.name} shows ${name.toLowerCase()} deep here.`, link: [`coverage/${c.id}`, c.name] };
  } },
  { id: 'man-zone', title: 'Man or zone', blurb: 'Do they chase or drop?', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const c = byWant(CV, (x) => x.id, w, r)!, f = pick(['doubles', 'trips', 'tight'], r)!;
    return { kind: 'choice', key: `man-zone|${c.id}`, prompt: 'Man or zone?', visual: defField(c.id, f, { run: true }), options: ['Man', 'Zone'], answers: [c.kind === 'man' ? 'Man' : 'Zone'], why: `${c.name} is ${c.kind}.`, link: [`coverage/${c.id}`, c.name] };
  } },
  { id: 'name-coverage', title: 'Name the coverage', blurb: 'Post-snap, from all 22.', group: 'On the field', level: 3, gen: (_c, r, w) => {
    const c = byWant(CV, (x) => x.id, w, r)!, f = pick(['doubles', 'trips', 'tight'], r)!;
    return { kind: 'choice', key: `name-coverage|${c.id}`, prompt: 'What coverage is it?', visual: defField(c.id, f, { run: true }), options: four(c.name, CV.filter((x) => !twin(x.id, c.id)).map((x) => x.name), r), answers: [c.name], why: what(node('coverage', c.id)!) || c.name, link: [`coverage/${c.id}`, c.name] };
  } },
  { id: 'count-rush', title: 'Count the rush', blurb: 'How many come?', group: 'On the field', level: 2, gen: (_c, r, w) => {
    const c = byWant(CV, (x) => x.id, w, r)!, f = pick(['doubles', 'trips', 'tight'], r)!;
    return { kind: 'choice', key: `count-rush|${c.id}`, prompt: 'How many rush the passer?', visual: defField(c.id, f, { run: true }), options: ['3', '4', '5', '6'], answers: [String(c.rush)], why: `${c.name} is drawn with ${c.rush} rushing.`, link: [`coverage/${c.id}`, c.name] };
  } },
  { id: 'find-player', title: 'Find the player', blurb: 'Tap the man I name.', group: 'On the field', level: 1, gen: (_c, r, w) => {
    const f = FORMATIONS['doubles']!, look = still(f, coverage(f, 'c2')), all: [string, string[]][] = [['the X receiver', ['X']], ['the Z receiver', ['Z']], ['the slot receiver', ['H']], ['the tight end', ['Y']], ['the running back', ['R']], ['the quarterback', ['Q']], ['a guard', ['LG', 'RG']], ['a tackle on offense', ['LT', 'RT']], ['the center', ['C']], ['the Mike linebacker', ['M']], ['the Will linebacker', ['W']], ['the nickel', ['N']], ['a cornerback', ['C1', 'C2']], ['a deep safety', ['F', 'SS']], ['a defensive end', ['E1', 'E2']], ['a defensive tackle', ['T1', 'T2']]];
    const t = byWant(all, (x) => x[0], w, r)!;
    return { kind: 'tap', key: `find-player|${t[0]}`, prompt: `Tap ${t[0]}.`, formation: f, play: blank(f), look, defense: true, answers: t[1], why: `That is ${t[0]}.` };
  } },
  { id: 'legal', title: 'Legal or flag', blurb: 'Seven on the line, ends eligible.', group: 'On the field', level: 2, gen: (_c, r) => {
    const base = structuredClone(pick(FS.filter((x) => x.id !== 't-form'), r)!);
    if (r() < 0.55) {
      const k = pick(Object.keys(base.align).filter((x) => !['LT', 'LG', 'C', 'RG', 'RT', 'Q', 'R', 'FB'].includes(x)), r)!, s = base.align[k]!;
      base.align[k] = s.onLOS ? { ...s, p: [s.p[0], -1.8], onLOS: false } : { ...s, p: [s.p[0], -0.5], onLOS: true };
    }
    const errs = validateFormation(base).filter((e) => /on the line|covered|ends the line/.test(e));
    return { kind: 'choice', key: `legal|${base.id}${errs.length ? 'x' : ''}`, prompt: 'Legal, or throw the flag?', visual: <Field formation={base} play={blank(base)} look={still(base, {})} still showDefense={false} quiet exam pick={null} onPick={() => undefined} />, options: ['Legal', 'Flag'], answers: [errs.length ? 'Flag' : 'Legal'], why: errs.length ? `${errs[0]}.` : 'Seven on the line, and everyone who can catch is on an end or in the backfield.', link: ['rule/illegal-formation', 'Illegal formation'] };
  } },
  { id: 'set-formation', title: 'Set the formation', blurb: 'Drag everyone to his spot.', group: 'On the field', level: 3, gen: (_c, r, w) => {
    const f = byWant(FS.filter((x) => ['doubles', 'trips', 'bunch', 'empty', 'ace', 'i-form', 'wing', 'pistol'].includes(x.id)), (x) => x.id, w, r)!;
    return { kind: 'set', key: `set-formation|${f.id}`, prompt: `Set up ${f.name}, ${f.personnel} personnel.`, formation: f, why: what(node('formation', f.id)!) || '', link: [`formation/${f.id}`, f.name] };
  } },
  { id: 'tap-gap', title: 'Tap the gap', blurb: 'A, B, C, D.', group: 'On the field', level: 2, gen: (_c, r) => {
    const fr = pick(FRONTS, r)!, g = pick(['A', 'B', 'C', 'D'], r)!, side = pick(['left', 'right'], r)!;
    return { kind: 'gap', key: `tap-gap|${g}${side}`, prompt: `Tap the offense's ${side} ${g} gap.`, front: fr.id, answers: GAPS.filter((x) => x.name === g && x.id.startsWith(side[0]!)).map((x) => x.id), why: 'A is beside the center, B outside the guard, C outside the tackle, D outside the tight end.', link: [`front/${fr.id}`, fr.title] };
  } },
  { id: 'technique', title: 'Name the technique', blurb: 'Where he lines up is a number.', group: 'On the field', level: 4, gen: (_c, r) => {
    const fr = pick(FRONTS, r)!, m = pick(Object.entries(fr.men).filter(([, x]) => x.tech), r)!;
    return { kind: 'choice', key: `technique|${fr.id}${m[0]}`, prompt: 'What technique is the highlighted man playing?', visual: <FrontView fr={{ ...fr, men: Object.fromEntries(Object.entries(fr.men).map(([k, v]) => [k, { ...v, tech: undefined as never }])) }} f={FORMATIONS['ace']!} man={m[0]} />, options: ['0', '1', '3', '5', '6', '7', '9'], answers: [m[1].tech!], why: 'Zero is over the center, 1 shades him, 3 is outside the guard, 5 outside the tackle, 7 inside the tight end, 9 outside him.', link: [`front/${fr.id}`, fr.title] };
  } },
  { id: 'name-front', title: 'Name the front', blurb: 'Count and shade.', group: 'On the field', level: 4, gen: (_c, r, w) => {
    const fr = byWant(FRONTS, (x) => x.id, w, r)!;
    return { kind: 'choice', key: `name-front|${fr.id}`, prompt: 'What front is this? The strong side is to the right.', visual: <FrontView fr={fr} f={FORMATIONS['ace']!} />, options: FRONTS.map((x) => x.title), answers: [fr.title], why: what(node('front', fr.id)!) || fr.title, link: [`front/${fr.id}`, fr.title] };
  } },
  // ---------------------------------------------------------------- calls
  { id: 'beat-it', title: 'Beat this coverage', blurb: 'Pick the call that works.', group: 'Calls', level: 3, gen: (_c, r, w) => {
    const ok = CV.map((c) => ({ c, win: PASSES.filter((p) => { const v = verdicts(p.id)[c.id]; return v?.verdict === 'wins' && firm(v); }), lose: PASSES.filter((p) => { const v = verdicts(p.id)[c.id]; return v?.verdict === 'struggles' && firm(v); }) })).filter((x) => x.win.length && x.lose.length >= 1);
    const x = byWant(ok, (q) => q.c.id, w, r); if (!x) return null;
    const p = pick(x.win, r)!, claim = verdicts(p.id)[x.c.id]!;
    return { kind: 'choice', key: `beat-it|${x.c.id}`, prompt: `The defense is in ${x.c.name}. Which call is good?`, visual: defField(x.c.id, p.formation === 'ace' ? 'doubles' : p.formation), options: shuffle([p.title, ...shuffle(x.lose, r).slice(0, 3).map((q) => q.title)], r), answers: x.win.map((q) => q.title), why: claim.text, link: [`pass/${p.id}/${x.c.id}`, p.title] };
  } },
  { id: 'stop-it', title: 'Stop this concept', blurb: 'You call the defense.', group: 'Calls', level: 3, gen: (_c, r, w) => {
    const ok = PASSES.map((p) => { const v = verdicts(p.id); const f = Object.entries(v).filter(([, c]) => firm(c)); return { p, lose: f.filter(([, c]) => c.verdict === 'struggles').map(([k]) => k), win: f.filter(([, c]) => c.verdict === 'wins').map(([k]) => k) }; }).filter((x) => x.lose.length && x.win.length);
    const x = byWant(ok, (q) => q.p.id, w, r); if (!x) return null;
    const cov = pick(x.lose, r)!, { formation, play, look } = passLook(x.p, cov);
    return { kind: 'choice', key: `stop-it|${x.p.id}`, prompt: `They are running ${x.p.title}. Which coverage gives it trouble?`, visual: <Field formation={formation} play={play} look={{ ...look, alt: x.p.title }} showDefense={false} hideLabels autoplay exam pick={null} onPick={() => undefined} note="" />, options: shuffle([COVERAGES[cov]!.name, ...shuffle(x.win, r).slice(0, 3).map((k) => COVERAGES[k]!.name)], r), answers: x.lose.map((k) => COVERAGES[k]!.name), why: verdicts(x.p.id)[cov]!.text, link: [`pass/${x.p.id}/${cov}`, x.p.title] };
  } },
  { id: 'tendency', title: 'Guess the tendency', blurb: 'How often do they throw?', group: 'Calls', level: 3, gen: (c, r) => {
    const t = r() < 0.5 ? c.team : pick(Object.keys(c.all), r)!, ch = c.all[t]!, sits = c.lg.sits.filter((s) => sum(ch.sheet['2026']?.[s] ?? []) >= 40), s = pick(sits, r); if (!s) return null;
    const a = ch.sheet['2026']![s]!, l = c.lg.sheet['2026']![s]!, v = Math.round((famPass(a) / sum(a)) * 100);
    return { kind: 'slider', key: `tendency|${t}${s}`, prompt: `${c.teams.find((x) => x.t === t)?.name}, ${SIT[s]!.toLowerCase()}, 2026. How often is it a pass or an option?`, answer: v, unit: '%', why: `${v}% of ${sum(a)} plays. League ${pct(famPass(l) / sum(l))}.`, link: [`team/${t}/calls/${s}`, `${t} call sheet`] };
  } },
  { id: 'fingerprint', title: 'Whose fingerprint', blurb: 'Four numbers, one team.', group: 'Calls', level: 4, gen: (c, r, w) => {
    const t = byWant(Object.keys(c.all), (x) => x, w, r)!, ch = c.all[t]!;
    const ms = [...c.lg.offDefs.map((d) => [d, ch.off[d[0]]] as const), ...c.lg.defDefs.map((d) => [d, ch.def[d[0]]] as const)].flatMap(([d, m]) => { const y = m?.['2026'] ? '2026' : '2025', x = m?.[y]; return x ? [{ d, y, v: x[0], rank: x[2] }] : []; }).filter((x) => x.d[2] === 'pct').sort((a, b) => Math.abs(b.rank - 16.5) - Math.abs(a.rank - 16.5)).slice(0, 4);
    const name = (x: string): string => c.teams.find((q) => q.t === x)?.name ?? x;
    return { kind: 'choice', key: `fingerprint|${t}`, prompt: 'Which team is this?', visual: <ul className="prints">{ms.map((m) => <li key={m.d[0]}><span>{m.d[1]} <small>{m.y}</small></span><b>{(m.v * 100).toFixed(0)}%</b><em>{ord(m.rank)} of 32</em></li>)}</ul>, options: four(name(t), Object.keys(c.all).map(name), r), answers: [name(t)], why: `${name(t)}.`, link: [`team/${t}/identity`, `${t} identity`] };
  } },
  { id: 'run-pass', title: 'Run or pass', blurb: 'Real snaps. Call it first.', group: 'Calls', level: 2, gen: (c, r) => {
    const t = r() < 0.6 ? c.team : pick(Object.keys(c.all), r)!, s = pick(c.lg.sits, r)!, p = pick(c.all[t]!.plays[s] ?? [], r); if (!p) return null;
    const run = p[9].startsWith('run');
    return { kind: 'choice', key: `run-pass|${t}${s}`, prompt: `${c.teams.find((x) => x.t === t)?.name} have the ball. ${playHead(p)}.`, options: ['Run', 'Pass or option'], answers: [run ? 'Run' : 'Pass or option'], why: `${p[12]} (${p[9]}, ${p[10] > 0 ? '+' : ''}${p[10]} yards)`, link: [`team/${t}/calls/${s}`, `${t} call sheet`] };
  } },
  { id: 'which-more', title: 'Who does it more', blurb: 'Two teams, one habit.', group: 'Calls', level: 2, gen: (c, r) => {
    const d = pick([...c.lg.offDefs, ...c.lg.defDefs].filter((x) => x[2] === 'pct'), r)!, y = c.lg.leaders[d[0]]?.['2026'] ? '2026' : '2025', l = c.lg.leaders[d[0]]![y]!;
    const i = Math.floor(r() * 12), a = l[i]!, b = l[i + 12 + Math.floor(r() * 7)]!; if (a[1] - b[1] < 0.03) return null;
    const name = (x: string): string => c.teams.find((q) => q.t === x)?.name ?? x;
    return { kind: 'choice', key: `which-more|${d[0]}`, prompt: `${d[1]}, ${y}. Who is higher?`, options: shuffle([name(a[0]), name(b[0])], r), answers: [name(a[0])], why: `${name(a[0])} ${pct(a[1])}, ${name(b[0])} ${pct(b[1])}.`, link: [`team/${a[0]}/identity`, `${a[0]} identity`] };
  } },
  { id: 'whose-call', title: 'Whose call is it', blurb: 'One habit, four teams.', group: 'Calls', level: 3, gen: (c, r) => {
    const t = r() < 0.4 ? c.team : pick(Object.keys(c.uses), r)!, u = c.uses[t]!, s = pick([...u.sig, ...u.dsig].filter((x) => x.firm), r); if (!s) return null;
    const name = (x: string): string => c.teams.find((q) => q.t === x)?.name ?? x;
    const also = Object.entries(c.uses).filter(([k, v]) => k !== t && [...v.sig, ...v.dsig].some((x) => x.label === s.label)).map(([k]) => name(k));
    return { kind: 'choice', key: `whose-call|${t}${s.label}`, prompt: `${s.label}. ${(s.p * 100).toFixed(1)}% of the time, league ${(s.lg * 100).toFixed(1)}%. Whose habit?`, options: four(name(t), Object.keys(c.uses).map(name).filter((x) => !also.includes(x)), r), answers: [name(t)], why: `${name(t)}, ${s.n} plays in 2026.`, link: [`team/${t}/plays`, `${t} plays`] };
  } },
  { id: 'their-habit', title: 'Which one do they do', blurb: 'Four habits, one is theirs.', group: 'Calls', level: 3, gen: (c, r) => {
    const t = c.team, own = [...c.uses[t]!.sig, ...c.uses[t]!.dsig], s = pick(own, r); if (!s) return null;
    const mine = new Set(own.map((x) => x.label)), never = c.uses[t]!.never.map((x) => x.label);
    const pool = [...never, ...Object.entries(c.uses).filter(([k]) => k !== t).flatMap(([, v]) => v.sig.filter((x) => x.firm).map((x) => x.label))].filter((x) => !mine.has(x) && ![...mine].some((m) => m.includes(x) || x.includes(m)));
    return { kind: 'choice', key: `their-habit|${t}${s.label}`, prompt: `Which of these do the ${c.teams.find((x) => x.t === t)?.nick} do more than the league in 2026?`, options: four(s.label, pool, r), answers: [s.label], why: `${s.label}: ${(s.p * 100).toFixed(1)}%, league ${(s.lg * 100).toFixed(1)}%.`, link: [`team/${t}/plays`, `${t} plays`] };
  } },
  // ---------------------------------------------------------------- people
  { id: 'who-does', title: 'Whose job is it', blurb: 'Role to player.', group: 'People', level: 2, gen: (c, r, w) => {
    const u = c.uses[c.team]!, l = u.roles.filter((x) => x.side !== 'st' && x.who.length === 1), x = byWant(l, (q) => q.id, w, r); if (!x) return null;
    const near = new Set(x.next.map((q) => q.name)), side = u.roles.filter((q) => q.side === x.side).flatMap((q) => q.who.map((m) => m.name));
    return { kind: 'choice', key: `who-does|${x.id}`, prompt: `${x.title} for ${c.team}. ${x.job}`, options: four(x.who[0]!.name, side.filter((n) => !near.has(n)), r), answers: [x.who[0]!.name], why: `${x.who[0]!.name}. ${x.who[0]!.stat}.${x.next.length ? ` Next: ${x.next.map((q) => q.name).join(', ')}.` : ''}`, link: [`team/${c.team}/roles/${x.id}`, x.title] };
  } },
  { id: 'number-player', title: 'Number to player', blurb: 'Who wears it now?', group: 'People', level: 1, gen: (c, r, w) => {
    const l = active(c.mine), st = new Set(starters(c.mine).map((s) => s.name)), pool = l.filter((p) => l.filter((q) => q.n === p.n).length === 1 && (st.has(p.name) || r() < 0.35)), p = byWant(pool, (x) => String(x.n), w, r); if (!p) return null;
    return { kind: 'choice', key: `number-player|${p.n}`, prompt: `${c.team}, number ${p.n}.`, visual: <p className="jersey big">{p.n}</p>, options: four(p.name, l.filter((q) => last(q.name) !== last(p.name)).map((q) => q.name), r), answers: l.filter((q) => q.n === p.n).map((q) => q.name), why: `${p.name}, ${p.pos}${p.col ? `, ${p.col}` : ''}.`, link: [`team/${c.team}/numbers/${p.n}`, `Number ${p.n}`] };
  } },
  { id: 'player-number', title: 'Player to number', blurb: 'What is on his back?', group: 'People', level: 1, gen: (c, r, w) => {
    const l = active(c.mine), st = new Set(starters(c.mine).map((s) => s.name)), pool = l.filter((p) => st.has(p.name) && l.filter((q) => q.name === p.name).length === 1), p = byWant(pool, (x) => x.name, w, r); if (!p) return null;
    const near = [p.n! - 2, p.n! - 1, p.n! + 1, p.n! + 2, p.n! + 10, p.n! - 10].filter((x) => x >= 0 && x <= 99).map(String);
    return { kind: 'choice', key: `player-number|${p.name}`, prompt: `What number is ${p.name}?`, options: four(String(p.n), near, r), answers: [String(p.n)], why: `${p.name}, ${p.pos}, wears ${p.n}.`, link: [`team/${c.team}/numbers/${p.n}`, `Number ${p.n}`] };
  } },
  { id: 'who-starts', title: 'Who starts there', blurb: 'Fill the depth chart.', group: 'People', level: 2, gen: (c, r) => {
    const s = pick(starters(c.mine), r); if (!s) return null;
    const right = starters(c.mine).filter((x) => x.pos === s.pos).map((x) => x.name), pool = starters(c.mine).filter((x) => x.pos !== s.pos).map((x) => x.name);
    return { kind: 'choice', key: `who-starts|${s.pos}${s.name}`, prompt: `Who is listed first at ${s.pos}?`, options: four(s.name, pool, r), answers: right, why: `${right.join(', ')} at ${s.pos}.`, link: [`team/${c.team}/depth`, 'Depth chart'] };
  } },
  { id: 'what-position', title: 'What does he play', blurb: 'Name to position.', group: 'People', level: 1, gen: (c, r, w) => {
    const p = byWant(active(c.mine), (x) => x.name, w, r); if (!p) return null;
    const fam: string[][] = [['T', 'OT'], ['G', 'OG'], ['DE', 'OLB', 'EDGE'], ['DT', 'NT', 'DL'], ['S', 'FS', 'SS', 'DB'], ['CB', 'DB', 'NB'], ['MLB', 'ILB', 'LB', 'OLB']];
    const kin = new Set([p.pos, ...fam.filter((g) => g.includes(p.pos)).flat()]);
    return { kind: 'choice', key: `what-position|${p.name}`, prompt: `What position does ${p.name} play?`, options: shuffle([p.pos, ...shuffle(['QB', 'RB', 'WR', 'TE', 'T', 'G', 'C', 'DE', 'DT', 'MLB', 'CB', 'FS', 'K', 'P'].filter((x) => !kin.has(x)), r).slice(0, 3)], r), answers: [p.pos], why: `${p.name}, ${p.pos}, number ${p.n}.`, link: [`team/${c.team}/roster`, 'Roster'] };
  } },
  { id: 'college', title: 'Where did he play college', blurb: 'Player to school.', group: 'People', level: 3, gen: (c, r, w) => {
    const l = active(c.mine).filter((p) => p.col && !p.col.includes(';')), p = byWant(l, (x) => x.name, w, r); if (!p) return null;
    return { kind: 'choice', key: `college|${p.name}`, prompt: `Where did ${p.name} go?`, options: four(p.col!, l.map((x) => x.col!), r), answers: [p.col!], why: `${p.name}, ${p.col}.`, link: [`team/${c.team}/roster`, 'Roster'] };
  } },
  { id: 'drafted-first', title: 'Who went first', blurb: 'Draft order.', group: 'People', level: 3, gen: (c, r) => {
    const l = active(c.mine).filter((p) => p.pk && p.dy), a = pick(l, r), b = pick(l.filter((x) => x !== a && x.pk !== a?.pk), r); if (!a || !b) return null;
    const f = a.pk! < b.pk! ? a : b;
    return { kind: 'choice', key: `drafted-first|${a.name}`, prompt: 'Who was picked higher, in his own draft?', options: shuffle([a.name, b.name], r), answers: [f.name], why: `${a.name} went ${ord(a.pk!)} in ${a.dy}. ${b.name} went ${ord(b.pk!)} in ${b.dy}.`, link: [`team/${c.team}/draft`, 'Draft'] };
  } },
  { id: 'mystery', title: 'Mystery player', blurb: 'Clues, hardest first.', group: 'People', level: 3, gen: (c, r, w) => {
    const st = new Set(starters(c.mine).map((s) => s.name)), l = active(c.mine), pool = l.filter((p) => st.has(p.name) && p.col), p = byWant(pool, (x) => x.name, w, r); if (!p) return null;
    const clues = [`Played at ${p.col}`, p.rd ? `Drafted in round ${p.rd}, ${p.dy}, by ${p.dt}` : 'Went undrafted', `${Math.floor(Number(p.ht) / 12)}-${Number(p.ht) % 12}, ${p.wt} pounds`, `Listed at ${p.pos}`];
    return { kind: 'choice', key: `mystery|${p.name}`, prompt: `Which ${c.team} starter?`, visual: <ol className="clues">{clues.map((x) => <li key={x}>{x}</li>)}</ol>, options: four(p.name, pool.filter((x) => !(x.col === p.col && x.pos === p.pos)).map((x) => x.name), r), answers: [p.name], why: `${p.name}, number ${p.n}.`, link: [`team/${c.team}/numbers/${p.n}`, `Number ${p.n}`] };
  } },
  { id: 'type-starters', title: 'Type the starters', blurb: 'All 22 you can remember.', group: 'People', level: 4, gen: (c) => {
    const s = [...new Set(starters(c.mine).map((x) => x.name))];
    return { kind: 'type', key: `type-starters|${c.team}`, prompt: `Type every ${c.team} starter you know. Last names count.`, answers: s, total: s.length, why: s.join(', '), link: [`team/${c.team}/depth`, 'Depth chart'] };
  } },
  // ---------------------------------------------------------------- history
  { id: 'retired', title: 'Retired numbers', blurb: 'Fourteen of them.', group: 'History', level: 2, gen: (_c, r, w) => {
    const l = BEARS?.retired ?? [], x = byWant(l, (q) => String(q.num), w, r); if (!x) return null;
    return { kind: 'choice', key: `retired|${x.num}`, prompt: `The Bears retired ${x.num} for whom?`, visual: <p className="jersey big">{x.num}</p>, options: four(x.name, l.map((q) => q.name), r), answers: l.filter((q) => q.num === x.num).map((q) => q.name), why: `${x.name}, ${x.pos}, ${x.years}. ${x.note ?? ''}`, link: [`team/CHI/numbers/${x.num}`, `Number ${x.num}`] };
  } },
  { id: 'legend-number', title: 'Legends and their numbers', blurb: 'Bears before 2002.', group: 'History', level: 3, gen: (_c, r, w) => {
    const l = BEARS?.legends ?? [], x = byWant(l, (q) => q.name, w, r); if (!x) return null;
    return { kind: 'choice', key: `legend-number|${x.name}`, prompt: `${x.name}, ${x.pos}, ${x.years}. Which number?`, options: four(String(x.num), l.filter((q) => q.name !== x.name).map((q) => String(q.num)), r), answers: l.filter((q) => q.name === x.name).map((q) => String(q.num)), why: `${x.name} wore ${x.num}.`, link: [`team/CHI/numbers/${x.num}`, `Number ${x.num}`] };
  } },
  { id: 'timeline', title: 'Put history in order', blurb: 'Oldest first.', group: 'History', level: 2, gen: (_c, r) => {
    const l = shuffle(BEARS?.timeline ?? [], r); const out: typeof l = [];
    for (const e of l) if (out.length < 4 && out.every((o) => Math.abs(o.year - e.year) >= 3)) out.push(e);
    if (out.length < 4) return null;
    const clean = (s: string): string => s.replace(/\b(18|19|20)\d\d\b/g, '').replace(/\s+/g, ' ').trim();
    const right = [...out].sort((a, b) => a.year - b.year).map((e) => clean(e.title));
    return { kind: 'order', key: `timeline|${out[0]!.year}`, prompt: 'Oldest to newest. Tap in order.', items: shuffle(out.map((e) => clean(e.title)), r), right, why: [...out].sort((a, b) => a.year - b.year).map((e) => `${e.year}: ${e.title}`).join('. '), link: ['almanac/timeline', 'Timeline'] };
  } },
  { id: 'what-year', title: 'What year was it', blurb: 'Event to year.', group: 'History', level: 3, gen: (_c, r, w) => {
    const l = (BEARS?.timeline ?? []).filter((e) => !/\b(18|19|20)\d\d\b/.test(e.text + e.title)), e = byWant(l, (x) => x.title, w, r); if (!e) return null;
    return { kind: 'choice', key: `what-year|${e.title}`, prompt: `${e.title}. ${e.text}`, options: four(String(e.year), [e.year - 7, e.year - 3, e.year + 4, e.year + 9].filter((y) => y >= 1919 && y <= 2026).map(String), r).sort(), answers: [String(e.year)], why: `${e.year}.`, link: ['almanac/timeline', 'Timeline'] };
  } },
  { id: 'coach-record', title: 'Who coached that year', blurb: 'Seasons since 1999.', group: 'History', level: 2, gen: (c, r, w) => {
    const ys = Object.entries(c.mine.seasons), x = byWant(ys, (q) => q[0], w, r); if (!x) return null;
    const pool = [...new Set(ys.map(([, s]) => s.coach))]; if (pool.length < 2) return null;
    return { kind: 'choice', key: `coach-record|${x[0]}`, prompt: `${c.team} went ${x[1].w}-${x[1].l}${x[1].t ? `-${x[1].t}` : ''} in ${x[0]}. Who was the head coach?`, options: four(x[1].coach, pool, r), answers: [x[1].coach], why: `${x[1].coach}.${x[1].post ? ` Reached: ${x[1].post.toLowerCase()}.` : ''}`, link: [`team/${c.team}/seasons`, 'Seasons'] };
  } },
  // ---------------------------------------------------------------- rules
  { id: 'rules', title: 'Know the rule', blurb: 'From the 2026 rulebook.', group: 'Rules', level: 1, gen: (_c, r, w) => {
    const l = ofKind('rule'), x = byWant(l, (q) => q.id, w, r); if (!x) return null;
    const cl = pick(x.claims, r); if (!cl) return null;
    const words = x.title.toLowerCase().split(/[^a-z]+/).filter((q) => q.length > 3);
    const hide = words.reduce((s, q) => s.replace(new RegExp(q, 'gi'), '____'), cl.text);
    return { kind: 'choice', key: `rules|${x.id}`, prompt: hide, options: four(x.title, l.map((q) => q.title), r), answers: [x.title], why: cl.text, link: [`rule/${x.id}`, x.title] };
  } },
  { id: 'yards', title: 'How many yards', blurb: 'The cost of a flag.', group: 'Rules', level: 1, gen: (_c, r, w) => {
    const l = ofKind('rule').flatMap((x) => { const c = x.claims.find((q) => /^\d+$/.test(String(q.yards ?? ''))); return c ? [{ x, y: String(c.yards), c }] : []; }), q = byWant(l, (z) => z.x.id, w, r); if (!q) return null;
    return { kind: 'choice', key: `yards|${q.x.id}`, prompt: `${q.x.title}. How many yards?`, options: ['5', '10', '15'], answers: [q.y], why: q.c.text, link: [`rule/${q.x.id}`, q.x.title] };
  } },
];
export const mode = (id: string): Mode | undefined => MODES.find((m) => m.id === id);

let ctx: Promise<Ctx> | null = null; let ctxTeam = '';
export function context(team: string): Promise<Ctx> {
  if (ctx && ctxTeam === team) return ctx;
  ctxTeam = team;
  ctx = (async () => {
    const [teams, mine, lg, chi] = await Promise.all([load<TeamRow[]>('teams.json'), load<Team>(`team/${team}.json`), load<League>('ftn/league.json'), load<Team>('team/CHI.json')]);
    const all = Object.fromEntries(await Promise.all(teams.map(async (t) => [t.t, await load<Charting>(`ftn/${t.t}.json`)] as const)));
    const uses = Object.fromEntries(await Promise.all(teams.map(async (t) => [t.t, await load<Use>(`ftn/${t.t}-use.json`)] as const)));
    return { team, teams, mine, lg, chi, all, ch: all[team]!, season: 2026, uses };
  })();
  ctx.catch(() => { ctx = null; });
  return ctx;
}
export function build(m: Mode, c: Ctx, want?: string): Q | null { for (let i = 0; i < 25; i++) { const q = m.gen(c, Math.random, i === 0 ? want : undefined); if (q && (q.kind !== 'choice' || (q.options.length > 1 && q.answers.some((a) => q.options.includes(a))))) return q; } return null; }
