import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';
import { dist, FORMATIONS, FRONTS, LINE, type Pt } from '@install/diagram';
import { A, Wait } from '../ui/bits';
import { Field } from '../ui/Field';
import { FrontView } from '../pages/NodePage';
import { getSaved, save, shuffle, today, useSaved } from '../lib';
import { build, context, mode, MODES, type Ctx, type Mode, type Q } from './gen';

const sched = fsrs();
const asCard = (v: unknown): Card => { const c = v as Card; return { ...c, due: new Date(c.due), ...(c.last_review ? { last_review: new Date(c.last_review) } : {}) }; };
function record(key: string, ok: boolean): void {
  const s = getSaved(), id = key.split('|')[0]!;
  const prev = s.cards[key] ? asCard(s.cards[key]) : createEmptyCard(new Date());
  const { card } = sched.next(prev, new Date(), ok ? Rating.Good : Rating.Again);
  const [v, n] = s.skill[id] ?? [0.5, 0];
  save({ cards: { ...s.cards, [key]: card }, skill: { ...s.skill, [id]: [v + ((ok ? 1 : 0) - v) * (n < 4 ? 0.35 : 0.18), n + 1] }, log: { ...s.log, [today()]: (s.log[today()] ?? 0) + 1 } });
}
export const dueKeys = (): string[] => Object.entries(getSaved().cards).filter(([, c]) => new Date((c as Card).due).getTime() <= Date.now()).sort((a, b) => new Date((a[1] as Card).due).getTime() - new Date((b[1] as Card).due).getTime()).map(([k]) => k);

function plan(id: string, c: Ctx): Q[] {
  const out: Q[] = []; const seen = new Set<string>();
  const add = (m: Mode | undefined, want?: string): void => { for (let i = 0; m && i < 12; i++) { const q = build(m, c, i === 0 ? want : undefined); if (q && !seen.has(q.key)) { seen.add(q.key); out.push(q); return; } } };
  const m = mode(id);
  if (m) { for (let i = 0; i < (m.id === 'type-starters' ? 1 : 10); i++) add(m); return out; }
  const pool = id.startsWith('group-') ? MODES.filter((x) => x.group === decodeURIComponent(id.slice(6))) : id.startsWith('level-') ? MODES.filter((x) => x.level <= Number(id.slice(6))) : MODES.filter((x) => x.id !== 'type-starters' && x.level <= 3);
  if (id === 'daily') {
    for (const k of dueKeys().slice(0, 5)) { const [mid, ...rest] = k.split('|'); add(mode(mid!), rest.join('|')); }
    const weak = [...pool].filter((x) => (getSaved().skill[x.id]?.[1] ?? 0) > 0).sort((a, b) => (getSaved().skill[a.id]?.[0] ?? 1) - (getSaved().skill[b.id]?.[0] ?? 1));
    for (const x of weak.slice(0, 3)) add(x);
  }
  const rest = shuffle(pool.filter((x) => x.id !== 'type-starters'));
  for (let i = 0; out.length < 10 && i < 60; i++) add(rest[i % rest.length]);
  return id === 'daily' ? shuffle(out) : out;
}

export function Runner({ id }: { id: string }) {
  const { team } = useSaved();
  const [qs, setQs] = useState<Q[] | null>(null); const [i, setI] = useState(0); const [marks, setMarks] = useState<boolean[]>([]); const [res, setRes] = useState<null | { ok: boolean; note?: string }>(null);
  const [err, setErr] = useState(false);
  const start = useCallback(() => { setQs(null); setI(0); setMarks([]); setRes(null); setErr(false); context(team).then((c) => setQs(plan(id, c)), () => setErr(true)); }, [id, team]);
  useEffect(start, [start]);
  const q = qs?.[i];
  const answer = useCallback((ok: boolean, note?: string) => { if (!q) return; record(q.key, ok); setMarks((m) => [...m, ok]); setRes({ ok, ...(note ? { note } : {}) }); }, [q]);
  const next = useCallback(() => { setRes(null); setI((x) => x + 1); }, []);
  useEffect(() => { const k = (e: KeyboardEvent): void => { if (e.key === 'Enter' && res && !(e.target instanceof HTMLAnchorElement) && !(e.target instanceof HTMLButtonElement)) next(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [res, next]);
  const title = id === 'daily' ? 'Opening script' : id.startsWith('group-') ? decodeURIComponent(id.slice(6)) : mode(id)?.title ?? 'Mixed drill';
  if (err) return <div className="pad"><h1>{title}</h1><p>The data files did not load. Check your connection, then <button type="button" className="link" onClick={start}>try again</button>.</p></div>;
  if (!qs) return <Wait />;
  if (!qs.length) return <div className="pad"><h1>{title}</h1><p>Nothing to ask here yet. <A to="drills">Pick another drill</A></p></div>;
  if (!q) {
    const right = marks.filter(Boolean).length;
    if (right > (getSaved().best[id] ?? -1)) queueMicrotask(() => save({ best: { ...getSaved().best, [id]: right } }));
    return <div className="pad done"><h1>{right} of {marks.length}</h1><p>{right === marks.length ? 'Clean sheet.' : right >= marks.length * 0.7 ? 'Good series. The misses come back tomorrow.' : 'The misses come back soon. Read their pages first.'}</p><ul className="review">{qs.map((x, k) => <li key={x.key + k} className={marks[k] ? 'ok' : 'no'}><span>{marks[k] ? 'Right' : 'Missed'}</span>{x.link ? <A to={x.link[0]}>{x.link[1]}</A> : <span>{x.prompt}</span>}</li>)}</ul><p className="links"><button type="button" className="btn" onClick={start}>Go again</button><A to="drills" className="btn ghost">All drills</A></p></div>;
  }
  return (
    <div className="run">
      <header><h1>{title}</h1><div className="bugs" aria-label={`Question ${i + 1} of ${qs.length}`}>{qs.map((x, k) => <i key={x.key + k} className={k < marks.length ? (marks[k] ? 'ok' : 'no') : k === i ? 'now' : ''} />)}</div></header>
      <div className={`ask ${q.visual || ['tap', 'gap', 'set', 'draw'].includes(q.kind) ? 'wide' : ''}`}>
        <Ask key={i} q={q} done={res} onDone={answer} />
      </div>
      {res ? <footer className={`result ${res.ok ? 'ok' : 'no'}`} aria-live="polite"><div><b>{res.ok ? 'Right' : 'Not that'}</b><p>{res.note ? `${res.note} ` : ''}{q.why}</p>{q.link ? <A to={q.link[0]}>Open {q.link[1]}</A> : null}</div><button type="button" className="btn" autoFocus onClick={next}>{i + 1 < qs.length ? 'Next' : 'Finish'}</button></footer> : null}
    </div>
  );
}

type AP = { q: Q; done: null | { ok: boolean }; onDone: (ok: boolean, note?: string) => void };
function Ask({ q, done, onDone }: AP) {
  switch (q.kind) {
    case 'choice': return <Choice q={q} done={done} onDone={onDone} />;
    case 'tap': return <TapQ q={q} done={done} onDone={onDone} />;
    case 'gap': return <GapQ q={q} done={done} onDone={onDone} />;
    case 'slider': return <SliderQ q={q} done={done} onDone={onDone} />;
    case 'order': return <OrderQ q={q} done={done} onDone={onDone} />;
    case 'type': return <TypeQ q={q} done={done} onDone={onDone} />;
    case 'set': return <SetQ q={q} done={done} onDone={onDone} />;
    default: return <DrawQ q={q} done={done} onDone={onDone} />;
  }
}
type Of<K extends Q['kind']> = Omit<AP, 'q'> & { q: Extract<Q, { kind: K }> };
function Choice({ q, done, onDone }: Of<'choice'>) {
  const [p, setP] = useState<string | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent): void => { const o = q.options[Number(e.key) - 1]; if (o && !done) { setP(o); onDone(q.answers.includes(o)); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [q, done, onDone]);
  return <>{q.visual ? <div className="vis">{q.visual}</div> : null}<div className="answers"><h2>{q.prompt}</h2>{q.options.map((o, i) => <button key={o} type="button" disabled={!!done} className={done ? (q.answers.includes(o) ? 'ok' : o === p ? 'no' : '') : ''} onClick={() => { setP(o); onDone(q.answers.includes(o)); }}><kbd>{i + 1}</kbd>{o}</button>)}</div></>;
}
function TapQ({ q, done, onDone }: Of<'tap'>) {
  const [p, setP] = useState<string | null>(null);
  return <><div className="vis"><Field formation={q.formation} play={q.play} look={q.look} still quiet showDefense={q.defense} hideLabels pick={p} onPick={(id) => { if (done) return; setP(id); onDone(q.answers.includes(id)); }} marks={done ? { ...(p ? { [p]: 'wrong' as const } : {}), ...Object.fromEntries(q.answers.map((a) => [a, 'right' as const])) } : {}} /></div><div className="answers"><h2>{q.prompt}</h2></div></>;
}
function GapQ({ q, done, onDone }: Of<'gap'>) {
  const [p, setP] = useState<string | null>(null);
  return <><div className="vis"><FrontView fr={FRONTS.find((f) => f.id === q.front)!} f={FORMATIONS['ace']!} gap={done ? q.answers[0]! : p} onGap={(g) => { if (done) return; setP(g); onDone(q.answers.includes(g)); }} /></div><div className="answers"><h2>{q.prompt}</h2><p className="fine">You are looking at it from behind the offense, so left is left.</p></div></>;
}
function SliderQ({ q, done, onDone }: Of<'slider'>) {
  const [v, setV] = useState(50);
  return <div className="answers"><h2>{q.prompt}</h2><p className="bignum">{v}{q.unit}</p><input type="range" min={0} max={100} value={v} disabled={!!done} onChange={(e) => setV(Number(e.target.value))} aria-label="Your guess" className="guess" />{done ? <p className="fine">The answer was {q.answer}{q.unit}. You were {Math.abs(v - q.answer)} off. Within 8 counts.</p> : <button type="button" className="btn" onClick={() => onDone(Math.abs(v - q.answer) <= 8, `You said ${v}%.`)}>Lock it in</button>}</div>;
}
function OrderQ({ q, done, onDone }: Of<'order'>) {
  const [l, setL] = useState<string[]>([]);
  const tap = (x: string): void => { if (done) return; const n = l.includes(x) ? l.filter((y) => y !== x) : [...l, x]; setL(n); if (n.length === q.items.length) onDone(n.every((y, i) => y === q.right[i])); };
  return <div className="answers"><h2>{q.prompt}</h2>{(done ? q.right : q.items).map((x) => <button key={x} type="button" className={done ? (l.indexOf(x) === q.right.indexOf(x) ? 'ok' : 'no') : ''} onClick={() => tap(x)}><kbd>{done ? q.right.indexOf(x) + 1 : l.includes(x) ? l.indexOf(x) + 1 : ''}</kbd>{x}</button>)}</div>;
}
const norm = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv)$/, '').trim();
function TypeQ({ q, done, onDone }: Of<'type'>) {
  const [got, setGot] = useState<string[]>([]); const [v, setV] = useState('');
  const type = (s: string): void => { const k = norm(s); const hit = k.length > 2 ? q.answers.find((a) => !got.includes(a) && (norm(a) === k || norm(a).split(' ').slice(1).join(' ') === k)) : undefined; if (hit) { const n = [...got, hit]; setGot(n); setV(''); if (n.length === q.total) onDone(true); } else setV(s); };
  return <div className="answers"><h2>{q.prompt}</h2><p className="bignum">{got.length}<small>of {q.total}</small></p>{done ? null : <><input className="find" value={v} onChange={(e) => type(e.target.value)} placeholder="Type a name" aria-label="Type a name" autoFocus /><button type="button" className="btn" onClick={() => onDone(got.length >= q.total * 0.6, `You got ${got.length} of ${q.total}.`)}>That is all I have</button></>}<p className="links">{q.answers.map((a) => <span key={a} className={`pill ${got.includes(a) ? 'got' : ''}`}>{got.includes(a) || done ? a : '?'}</span>)}</p></div>;
}

const V = { x0: -22.5, x1: 22.5, y0: -12.5, y1: 4 };
const toYards = (e: { clientX: number; clientY: number }, el: SVGSVGElement, v: typeof V): Pt => { const b = el.getBoundingClientRect(); return [v.x0 + ((e.clientX - b.left) / b.width) * (v.x1 - v.x0), v.y1 - ((e.clientY - b.top) / b.height) * (v.y1 - v.y0)]; };
function SetQ({ q, done, onDone }: Of<'set'>) {
  const ids = useMemo(() => Object.keys(q.formation.align).filter((k) => !LINE.includes(k)), [q]);
  const [pos, setPos] = useState<Record<string, Pt>>(() => Object.fromEntries(ids.map((k, i) => [k, [-12 + i * (24 / Math.max(1, ids.length - 1)), -10.8] as Pt])));
  const drag = useRef<string | null>(null); const svg = useRef<SVGSVGElement>(null);
  const grade = (): void => {
    const off = ids.filter((k) => dist(pos[k]!, q.formation.align[k]!.p) > 2.6);
    // Mirror image counts: left and right are the coach's choice.
    const mir = ids.filter((k) => { const t = q.formation.align[k]!.p; return dist(pos[k]!, [-t[0], t[1]]) > 2.6; });
    const bad = mir.length < off.length ? mir : off;
    onDone(bad.length === 0, bad.length ? `Check ${bad.join(', ')}.` : '');
  };
  return (
    <><div className="vis"><svg ref={svg} className="setter" viewBox={`${V.x0} ${-V.y1} ${V.x1 - V.x0} ${V.y1 - V.y0}`} onPointerMove={(e) => { if (drag.current && svg.current && !done) { const p = toYards(e, svg.current, V); setPos((o) => ({ ...o, [drag.current!]: [Math.max(-21.5, Math.min(21.5, p[0])), Math.max(-11.6, Math.min(-0.5, p[1]))] })); } }} onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}>
      <line className="los" x1={V.x0} x2={V.x1} y1={0} y2={0} /><line className="yard" x1={V.x0} x2={V.x1} y1={5} y2={5} />
      {done ? ids.map((k) => <circle key={k} className="ghost" cx={q.formation.align[k]!.p[0]} cy={-q.formation.align[k]!.p[1]} r={1.1} />) : null}
      {LINE.map((k) => <g key={k} className="off line" transform={`translate(${q.formation.align[k]!.p[0]} ${-q.formation.align[k]!.p[1]})`}>{k === 'C' ? <rect x="-0.72" y="-0.72" width="1.44" height="1.44" /> : <circle className="body" r="0.74" />}</g>)}
      {ids.map((k) => <g key={k} className="off grab" tabIndex={0} role="button" aria-label={`${k}, move with arrow keys`} transform={`translate(${pos[k]![0]} ${-pos[k]![1]})`} onPointerDown={(e) => { drag.current = k; (e.target as Element).releasePointerCapture?.(e.pointerId); e.preventDefault(); }} onKeyDown={(e) => { const m = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, Pt>)[e.key]; if (m && !done) { e.preventDefault(); setPos((o) => ({ ...o, [k]: [o[k]![0] + m[0], Math.min(-0.5, o[k]![1] + m[1])] })); } }}><circle className="hit" r="2" /><circle className="body" r="1.1" /><text y="0.55">{k === 'FB' ? 'F' : k}</text></g>)}
    </svg></div><div className="answers"><h2>{q.prompt}</h2><p className="fine">X, Z and H are receivers. Y and U are tight ends. R and F are backs. Either side can be strong.</p>{done ? null : <button type="button" className="btn" onClick={grade}>Check it</button>}</div></>
  );
}
const D = { x0: -22.5, x1: 22.5, y0: -7, y1: 20.5 };
function resample(p: Pt[], n: number): Pt[] { const acc = [0]; for (let i = 1; i < p.length; i++) acc.push(acc[i - 1]! + dist(p[i - 1]!, p[i]!)); const L = acc[acc.length - 1]!; return Array.from({ length: n }, (_, k) => { const s = (L * k) / (n - 1); let i = acc.findIndex((a) => a >= s); if (i < 1) i = 1; const a = acc[i - 1]!, b = acc[i] ?? a, u = b > a ? (s - a) / (b - a) : 0; const x = p[i - 1]!, y = p[i] ?? x; return [x[0] + (y[0] - x[0]) * u, x[1] + (y[1] - x[1]) * u] as Pt; }); }
function DrawQ({ q, done, onDone }: Of<'draw'>) {
  const [pts, setPts] = useState<Pt[]>([]); const on = useRef(false); const svg = useRef<SVGSVGElement>(null);
  const path = (p: Pt[]): string => p.map((x, i) => `${i ? 'L' : 'M'}${x[0].toFixed(2)} ${(-x[1]).toFixed(2)}`).join('');
  const s = q.formation.align[q.who]!.p;
  const finish = (): void => {
    if (!on.current) return; on.current = false;
    if (pts.length < 4) { setPts([]); return; }
    const a = resample([s, ...pts], 24), b = resample(q.target, 24);
    const err = a.reduce((t, p, i) => t + dist(p, b[i]!), 0) / 24, top = Math.max(...pts.map((p) => p[1])), want = Math.max(...q.target.map((p) => p[1]));
    const ex = pts[pts.length - 1]![0] - s[0], tx = q.target[q.target.length - 1]![0] - s[0];
    onDone(err < 2.8, err < 2.8 ? `Average miss ${err.toFixed(1)} yards.` : Math.sign(ex) !== Math.sign(tx) && Math.abs(tx) > 1.5 ? 'It breaks the other way.' : top > want + 2.5 ? `Too deep. It peaks near ${Math.round(want)} yards.` : top < want - 2.5 ? `Too short. It gets to about ${Math.round(want)} yards.` : 'Shape is off.');
  };
  return (
    <><div className="vis"><svg ref={svg} className="setter" viewBox={`${D.x0} ${-D.y1} ${D.x1 - D.x0} ${D.y1 - D.y0}`} onPointerDown={(e) => { if (done || !svg.current) return; on.current = true; setPts([toYards(e, svg.current, D)]); }} onPointerMove={(e) => { if (on.current && svg.current) { const p = toYards(e, svg.current, D); setPts((o) => (o.length && dist(o[o.length - 1]!, p) < 0.35 ? o : [...o, p])); } }} onPointerUp={finish} onPointerLeave={finish}>
      {[0, 5, 10, 15, 20].map((y) => <g key={y}><line className={y ? 'yard' : 'los'} x1={D.x0} x2={D.x1} y1={-y} y2={-y} />{y ? <text className="ydn" x={D.x0 + 0.6} y={-y - 0.4}>{y}</text> : null}</g>)}
      {Object.entries(q.formation.align).map(([k, p]) => <g key={k} className={`off ${LINE.includes(k) ? 'line' : ''} ${k === q.who ? 'on' : ''}`} transform={`translate(${p.p[0]} ${-p.p[1]})`}>{k === 'C' ? <rect x="-0.72" y="-0.72" width="1.44" height="1.44" /> : <circle className="body" r={LINE.includes(k) ? 0.74 : 1.06} />}{LINE.includes(k) ? null : <text y="0.5">{k}</text>}</g>)}
      {done ? <path className="targetpath" d={path(q.target)} /> : null}{pts.length ? <path className="mypath" d={path([s, ...pts])} /> : null}
    </svg></div><div className="answers"><h2>{q.prompt}</h2><p className="fine">Press on the field and draw. Lines are every five yards.</p></div></>
  );
}
