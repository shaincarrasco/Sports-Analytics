import { COVERAGES, FORMATIONS, FRONTS, PASSES, ROUTE_NAMES, ROUTE_TITLE, RUNS } from '@install/diagram';
import { mesh } from '../../../content/nodes/mesh';
import { SOURCES } from '../../../content/nodes/mesh';

export interface Src { who: string; title: string; url: string; date?: string; quote?: string }
export interface Claim { slot: string; text: string; player?: string; coverage?: string; verdict?: 'wins' | 'struggles'; yards?: string | number; sources: Src[] }
interface Raw { id: string; kind?: string; title: string; aka?: string[]; claims: Claim[] }
export type Kind = 'pass' | 'run' | 'formation' | 'coverage' | 'front' | 'route' | 'position' | 'personnel' | 'rule';
export interface Node { id: string; kind: Kind; title: string; aka: string[]; claims: Claim[] }

const files = import.meta.glob('../../../content/research/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const file = (n: string): unknown => Object.entries(files).find(([k]) => k.endsWith(`/${n}.json`))?.[1];
const raws: Raw[] = [...((file('pass') as Raw[] | undefined) ?? []).map((r) => ({ ...r, kind: 'pass' })), ...((file('run') as Raw[] | undefined) ?? []), ...((file('def') as Raw[] | undefined) ?? [])];

const src = (ids: string[]): Src[] => ids.flatMap((i) => { const s = SOURCES[i]; return s ? [s] : []; });
raws.push({
  id: 'mesh', kind: 'pass', title: 'Mesh', aka: [], claims: [
    { slot: 'what', text: mesh.inOneLine, sources: src(['fpc', 'tdp', 'ffr']) },
    ...mesh.jobs.map((j) => ({ slot: 'job', player: j.who, text: j.job, sources: src(j.sources) })),
    ...mesh.sideline.map((c) => ({ slot: 'read', text: c.text, sources: src(c.sources) })),
    { slot: 'beats', text: 'Man across with nobody in the middle: the man chasing the low crosser runs into traffic.', coverage: 'c1', verdict: 'wins', sources: src(['ffr', 'tdp', 'itp']) },
    { slot: 'beats', text: 'With no deep help every defender is chasing, and the crossers keep running.', coverage: 'c0', verdict: 'wins', sources: src(['tdp']) },
    { slot: 'loses', text: 'A linebacker left in the middle reads the quarterback and sits where the crossers go.', coverage: 'c1rat', verdict: 'struggles', sources: src(['def']) },
    { slot: 'loses', text: 'Zone blitz and simulated pressure give it trouble: the back is in the route and five are left to protect.', coverage: 'firezone', verdict: 'struggles', sources: src(['tdp']) },
    ...mesh.booth.slice(0, 2).map((c) => ({ slot: 'when', text: c.text, sources: src(c.sources) })),
  ],
});

const find = (id: string, kind: string): Raw | undefined => raws.find((r) => r.id === id && (r.kind === kind || (kind === 'front' && r.kind === 'front')));
const n = (id: string, kind: Kind, title: string): Node => { const r = find(id, kind); return { id, kind, title, aka: r?.aka ?? [], claims: r?.claims ?? [] }; };

const POS: [string, string][] = [['qb', 'Quarterback'], ['rb', 'Running back'], ['fb', 'Fullback'], ['wr-x', 'X receiver'], ['wr-z', 'Z receiver'], ['slot', 'Slot receiver'], ['te', 'Tight end'], ['ot', 'Tackle'], ['og', 'Guard'], ['c', 'Center'], ['edge', 'Edge'], ['dt', 'Defensive tackle'], ['mike', 'Mike linebacker'], ['will', 'Will linebacker'], ['nickel', 'Nickel'], ['cb', 'Cornerback'], ['ss', 'Strong safety'], ['fs', 'Free safety']];
const PERS: [string, string][] = [['p11', '11 personnel'], ['p12', '12 personnel'], ['p13', '13 personnel'], ['p21', '21 personnel'], ['p10', '10 personnel']];
export const NODES: Node[] = [
  ...PASSES.map((p) => n(p.id, 'pass', p.title)), ...RUNS.map((r) => n(r.id, 'run', r.title)), ...Object.values(FORMATIONS).map((f) => n(f.id, 'formation', f.name)),
  ...Object.values(COVERAGES).map((c) => n(c.id, 'coverage', c.name)), ...FRONTS.map((f) => n(f.id, 'front', f.title)), ...ROUTE_NAMES.map((r) => n(r, 'route', ROUTE_TITLE[r] ?? r)),
  ...POS.map(([id, t]) => n(id, 'position', t)), ...PERS.map(([id, t]) => n(id, 'personnel', t)),
  ...raws.filter((r) => r.kind === 'rule').map((r) => n(r.id, 'rule', r.title)),
];
export const node = (kind: string, id: string): Node | undefined => NODES.find((x) => x.kind === kind && x.id === id);
export const ofKind = (k: Kind): Node[] => NODES.filter((x) => x.kind === k);
export const KINDS: { kind: Kind; title: string; blurb: string; tint: string }[] = [
  { kind: 'pass', title: 'Passes', blurb: 'Route combinations and the coverages they attack', tint: 'blue' },
  { kind: 'run', title: 'Runs', blurb: 'Who blocks whom, and where the hole opens', tint: 'yellow' },
  { kind: 'formation', title: 'Formations', blurb: 'Where eleven men stand, and what that says', tint: 'tan' },
  { kind: 'coverage', title: 'Coverages', blurb: 'How seven or eight defenders split the field', tint: 'pink' },
  { kind: 'front', title: 'Fronts', blurb: 'Gaps and techniques along the line', tint: 'lilac' },
  { kind: 'route', title: 'Routes', blurb: 'The alphabet every pass is spelled with', tint: 'green' },
  { kind: 'personnel', title: 'Personnel', blurb: 'Which backs and tight ends are on the field', tint: 'tan' },
  { kind: 'position', title: 'Positions', blurb: 'What each job is', tint: 'blue' },
  { kind: 'rule', title: 'Rules', blurb: 'Fouls, the clock and the kickoff', tint: 'yellow' },
];
export const what = (x: Node): string => x.claims.find((c) => c.slot === 'what' || c.slot === 'rule')?.text ?? '';
/** Sourced verdicts of a pass concept, by coverage id. Cover 1 claims about a hole or robber belong to the rat look. */
export function verdicts(id: string): Record<string, Claim> {
  const out: Record<string, Claim> = {};
  for (const c of node('pass', id)?.claims ?? []) if (c.coverage && c.verdict && COVERAGES[c.coverage]) out[c.coverage] ??= c;
  return out;
}
export interface Bears {
  retired: { num: number; name: string; pos: string; years: string; note?: string; url: string }[]; hof: { name: string; pos: string; years: string; inducted: number; url: string }[];
  legends: { num: number; name: string; pos: string; years: string; url: string }[]; timeline: { year: number; title: string; text: string; url: string }[];
  coaches: { name: string; from: number; to: number | string; record?: string; url: string }[]; quarterbacks: { name: string; from: number; to: number | string; note?: string; url: string }[];
  rivals: { team: string; record?: string; asOf?: string; text: string; url: string }[]; scheme2026: { text: string; who: string; title: string; url: string; date?: string; quote?: string }[];
}
export const BEARS = file('bears') as Bears | undefined;

/** Thin or unsigned sites: shown as sources, never counted toward the two publishers chalk needs. */
const WEAK = /sportology|cfbtrack|coachyouths|football nation/i;
export const strong = (s: Src[]): number => new Set(s.filter((x) => !WEAK.test(x.who) && !WEAK.test(x.url.replace(/[-]/g, ''))).map((x) => x.who)).size;
export const disputed = (c: Claim): boolean => /sources? (disagree|differ|split here|split on|split:|name different|use rat)|names conflict|definitions differ/i.test(c.text);
/** Safe to grade an answer on: two solid publishers and no recorded disagreement. */
export const firm = (c: Claim): boolean => strong(c.sources) >= 2 && !disputed(c);

export interface TeamNote { side: 'offense' | 'defense'; text: string; lib: string[]; season: number; sources: Src[] }
export interface RoleNote { player: string; role: string; text: string; season: number; sources: Src[] }
export interface TeamNotes { team: string; offCaller?: { name: string; sources: Src[] }; defCaller?: { name: string; sources: Src[] }; scheme: TeamNote[]; roles: RoleNote[] }
export const NOTES: Record<string, TeamNotes> = Object.fromEntries(['teams-a', 'teams-b', 'teams-c', 'teams-d'].flatMap((f) => ((file(f) as TeamNotes[] | undefined) ?? []).map((t) => [t.team, t])));
/** Library id to its page. Cover 1 notes land on the five-man look. */
export const libNode = (id: string): Node | undefined => NODES.find((x) => x.id === id && ['pass', 'run', 'coverage', 'formation', 'personnel', 'front'].includes(x.kind));
export const usersOf = (id: string): { team: string; note: TeamNote }[] => Object.values(NOTES).flatMap((t) => t.scheme.filter((n) => n.lib.includes(id)).map((note) => ({ team: t.team, note })));
export const ROLE_TITLE: Record<string, string> = { X: 'X receiver', Z: 'Z receiver', slot: 'Slot receiver', 'inline-te': 'In-line tight end', 'move-te': 'Move tight end', 'lead-back': 'Lead back', 'third-down-back': 'Third-down back', 'short-yardage': 'Short yardage', fullback: 'Fullback', gadget: 'Gadget', 'left-tackle': 'Left tackle', 'swing-tackle': 'Swing tackle', edge: 'Edge', nose: 'Nose tackle', 'three-tech': 'Three technique', mike: 'Mike', will: 'Will', nickel: 'Nickel', 'boundary-corner': 'Boundary corner', 'deep-safety': 'Deep safety', 'box-safety': 'Box safety', blitzer: 'Blitzer', returner: 'Returner' };
