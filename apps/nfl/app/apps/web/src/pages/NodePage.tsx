import { useMemo, useState } from 'react';
import { COVERAGES, coverage, FORMATIONS, FRONTS, GAPS, PASSES, passLook, route, ROUTE_TITLE, RUNS, runLook, type Formation, type Look, type Play } from '@install/diagram';
import { A, Claims, Proof, Tabs } from '../ui/bits';
import { Field, Mini, offName } from '../ui/Field';
import { disputed, KINDS, node, NODES, ofKind, usersOf, verdicts, what, type Kind, type Node } from '../nodes';
import { pct, useData, useSaved, type Charting, type League, type Use } from '../lib';

const still = (f: Formation, defenders: Look['defenders'], name: string): Look => ({ id: 's', name, verdict: 'even', summary: '', defenders, duration: 3, ball: [{ t: 0, ev: 'snap', to: 'Q' }], moments: [{ t: 0, label: 'Snap', note: '' }, { t: 2.6, label: 'Drop', note: '' }], alt: `${name}, ${f.name}` });
const lc = (n: string): string => n.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const empty = (f: Formation): Play => ({ id: f.id, name: f.name, formation: f.id, jobs: {}, looks: [] });

export function Head({ x, sub }: { x: Node; sub?: React.ReactNode }) {
  const k = KINDS.find((q) => q.kind === x.kind);
  return <header className={`nodehead ${k?.tint ?? ''}`}><A to={`playbook/${x.kind}`} className="crumb">{k?.title}</A><h1>{x.title}</h1>{sub ? <p>{sub}</p> : null}</header>;
}
const Lede = ({ x }: { x: Node }) => { const t = x.claims.find((c) => c.slot === 'what' || c.slot === 'rule'); return t ? <p className="lede">{t.text} <Proof sources={t.sources} split={disputed(t)} /></p> : <p className="lede muted">The drawing is here. Sourced text is not written yet.</p>; };
const Drill = ({ to, label }: { to: string; label: string }) => <A to={`drill/${to}`} className="btn">{label}</A>;

function Users({ x }: { x: Node }) {
  const l = usersOf(x.id);
  if (!l.length) return null;
  return <section className="claims wide users"><h2>Teams reported to use it</h2>{l.map(({ team, note }) => <div key={team + note.text} className="claim"><p><A to={`team/${team}/plays`}>{team}</A> {note.text} <small className="in">{note.season}</small> <Proof sources={note.sources} /></p></div>)}</section>;
}
function Holders({ x }: { x: Node }) {
  const { team } = useSaved();
  const use = useData<Use>(`ftn/${team}-use.json`);
  const l = use?.roles.filter((r) => r.link === `${x.kind}/${x.id}`) ?? [];
  if (!l.length) return null;
  return <section className="claims"><h2>Who does it for {team}</h2><ul className="plain">{l.map((r) => <li key={r.id}><A to={`team/${team}/roles/${r.id}`}>{r.title}</A>: {r.who.map((w) => w.name).join(' and ')}<small> {r.who[0]?.stat}</small></li>)}</ul></section>;
}

export function NodePage({ kind, id, rest }: { kind: string; id: string; rest: string[] }) {
  const x = node(kind, id);
  if (!x) return <div className="pad"><h1>No page called {id}</h1><p><A to="playbook">Back to the playbook</A></p></div>;
  const list = ofKind(x.kind);
  const i = list.indexOf(x);
  const prev = list[(i - 1 + list.length) % list.length], next = list[(i + 1) % list.length];
  return (
    <article className="node">
      {x.kind === 'pass' ? <Pass x={x} cov={rest[0]} /> : x.kind === 'run' ? <Run x={x} /> : x.kind === 'formation' ? <FormationPage x={x} /> : x.kind === 'coverage' ? <CoveragePage x={x} /> : x.kind === 'front' ? <Front x={x} /> : x.kind === 'route' ? <RoutePage x={x} /> : <Plain x={x} />}
      <div className="after"><Holders x={x} /><Users x={x} /></div>
      <nav className="pager" aria-label="Next page">{prev ? <A to={`${x.kind}/${prev.id}`}>{prev.title}</A> : null}<A to={`playbook/${x.kind}`}>All {KINDS.find((k) => k.kind === x.kind)?.title.toLowerCase()}</A>{next ? <A to={`${x.kind}/${next.id}`}>{next.title}</A> : null}</nav>
    </article>
  );
}

function Pass({ x, cov: first }: { x: Node; cov: string | undefined }) {
  const def = PASSES.find((p) => p.id === x.id)!;
  const v = useMemo(() => verdicts(x.id), [x.id]);
  const [cov, setCov] = useState(first && COVERAGES[first] ? first : Object.entries(v).find(([, c]) => c.verdict === 'wins')?.[0] ?? 'c3');
  const claim = v[cov];
  const { formation, play, look } = useMemo(() => passLook(def, cov, claim && !disputed(claim) ? claim.verdict : undefined), [def, cov, claim]);
  const others = PASSES.filter((p) => p.formation === def.formation && p.id !== def.id);
  const word = !claim ? 'No source yet' : disputed(claim) ? 'Coaches disagree' : claim.verdict === 'wins' ? 'Good call' : 'Bad call';
  return (
    <>
      <Head x={x} sub={<>From <A to={`formation/${def.formation}`}>{lc(formation.name)}</A>, <A to={`personnel/p${formation.personnel}`}>{formation.personnel} personnel</A></>} />
      <div className="split">
        <div className="stage">
          <Field formation={formation} play={play} look={look} note={claim ? undefined : 'Nobody sourced has judged this matchup, so the ball stays home.'} />
          <div className="matrix" role="group" aria-label="Against which coverage">
            {Object.values(COVERAGES).map((c) => { const q = v[c.id]; const s = !q ? '' : disputed(q) ? 'split' : q.verdict; return <button key={c.id} type="button" aria-pressed={c.id === cov} className={s} onClick={() => setCov(c.id)}><b>{c.name}</b><span>{!q ? 'unsourced' : disputed(q) ? 'disputed' : q.verdict === 'wins' ? 'good call' : 'bad call'}</span></button>; })}
          </div>
        </div>
        <div className="notes">
          <Lede x={x} />
          <section className={`verdict ${claim?.verdict ?? ''}`}><h2>{word} against {COVERAGES[cov]?.name}</h2><p>{claim ? <>{claim.text} <Proof sources={claim.sources} split={disputed(claim)} /></> : 'Run it and judge the spacing yourself. No published verdict is on file.'} <A to={`coverage/${cov}`}>What is {COVERAGES[cov]?.name}?</A></p></section>
          <Claims claims={x.claims} slot="job" title="Who does what" players />
          <section className="claims"><h2>Routes in this drawing</h2><p className="links">{Object.entries(def.routes).map(([who, r]) => { const name = typeof r === 'string' ? r : r.r; return name === 'block' ? null : <A key={who} to={`route/${name}`}>{offName(who, formation)}: {ROUTE_TITLE[name]?.toLowerCase()}</A>; })}</p></section>
          <Claims claims={x.claims} slot="read" title="What the quarterback reads" />
          <Claims claims={x.claims} slot="when" title="When it gets called" />
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="name-concept" label="Name the concept" /><Drill to="beat-it" label="Beat this coverage" /></p></section>
          {others.length ? <section className="claims"><h2>Same formation, different play</h2><p className="links">{others.map((p) => <A key={p.id} to={`pass/${p.id}`}>{p.title}</A>)}</p></section> : null}
        </div>
      </div>
    </>
  );
}

function Run({ x }: { x: Node }) {
  const def = RUNS.find((r) => r.id === x.id)!;
  const { formation, play, look } = useMemo(() => runLook(def), [def]);
  return (
    <>
      <Head x={x} sub={<>From <A to={`formation/${def.formation}`}>{lc(formation.name)}</A>, <A to={`personnel/p${formation.personnel}`}>{formation.personnel} personnel</A></>} />
      <div className="split">
        <div className="stage"><Field formation={formation} play={play} look={look} note="Tap a lineman to see his block. The drawing stops short of a tackle on purpose." /></div>
        <div className="notes"><Lede x={x} /><Claims claims={x.claims} slot="job" title="Who does what" players /><Claims claims={x.claims} slot="why" title="Why it works" /><Claims claims={x.claims} slot="loses" title="What stops it" /><Claims claims={x.claims} slot="when" title="When it gets called" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          <section className="claims"><h2>Compare</h2><p className="links">{RUNS.filter((r) => r.id !== def.id).map((r) => <A key={r.id} to={`run/${r.id}`}>{r.title}</A>)}</p></section>
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="name-run" label="Name the run" /><Drill to="tap-gap" label="Tap the gap" /></p></section></div>
      </div>
    </>
  );
}

function FormationPage({ x }: { x: Node }) {
  const f = FORMATIONS[x.id]!;
  const [cov, setCov] = useState('c3');
  const look = useMemo(() => still(f, coverage(f, cov), COVERAGES[cov]?.name ?? ''), [f, cov]);
  const play = useMemo(() => empty(f), [f]);
  const passes = PASSES.filter((p) => p.formation === f.id), runs = RUNS.filter((r) => r.formation === f.id);
  const recv = Object.entries(f.align).filter(([k, s]) => s.eligible && k !== 'Q');
  return (
    <>
      <Head x={x} sub={f.personnel === 'T' ? 'Three backs, two ends' : <A to={`personnel/p${f.personnel}`}>{f.personnel} personnel</A>} />
      <div className="split">
        <div className="stage"><Field formation={f} play={play} look={look} still note="Tap any player. Change the coverage to see the defense line up." />
          <div className="matrix" role="group" aria-label="Defense">{Object.values(COVERAGES).map((c) => <button key={c.id} type="button" aria-pressed={c.id === cov} onClick={() => setCov(c.id)}><b>{c.name}</b></button>)}</div></div>
        <div className="notes"><Lede x={x} /><Claims claims={x.claims} slot="why" title="What it buys you" /><Claims claims={x.claims} slot="loses" title="What it costs" /><Claims claims={x.claims} slot="when" title="When you see it" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          <section className="claims"><h2>Who lines up where</h2><p className="links">{recv.map(([k]) => <span key={k} className="pill">{k === 'FB' ? 'F' : k}: {offName(k, f).toLowerCase()}</span>)}</p></section>
          {passes.length ? <section className="claims"><h2>Passes drawn from it</h2><p className="links">{passes.map((p) => <A key={p.id} to={`pass/${p.id}`}>{p.title}</A>)}</p></section> : null}
          {runs.length ? <section className="claims"><h2>Runs drawn from it</h2><p className="links">{runs.map((p) => <A key={p.id} to={`run/${p.id}`}>{p.title}</A>)}</p></section> : null}
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="name-formation" label="Name the formation" /><Drill to="set-formation" label="Set the formation" /></p></section></div>
      </div>
    </>
  );
}

const COV_METRIC: Record<string, string> = { c0: 'c0', c1: 'c1', c1rat: 'c1', c2: 'c2', c2man: 'c2m', c3: 'c3', c4: 'c4', c6: 'c6' };
function CoveragePage({ x }: { x: Node }) {
  const info = COVERAGES[x.id]!;
  const [fid, setF] = useState('doubles');
  const f = FORMATIONS[fid]!;
  const lg = useData<League>('ftn/league.json');
  const base = useMemo(() => passLook(PASSES.find((p) => p.formation === fid) ?? PASSES[0]!, x.id), [fid, x.id]);
  const play = PASSES.some((p) => p.formation === fid) ? base.play : empty(f);
  const look = useMemo(() => (PASSES.some((p) => p.formation === fid) ? base.look : still(f, coverage(f, x.id), info.name)), [f, fid, base, x.id, info.name]);
  const m = COV_METRIC[x.id];
  const lead = m ? lg?.leaders[m]?.['2025'] : undefined;
  const beats = PASSES.filter((p) => { const c = verdicts(p.id)[x.id]; return c?.verdict === 'wins' && !disputed(c); }), dies = PASSES.filter((p) => { const c = verdicts(p.id)[x.id]; return c?.verdict === 'struggles' && !disputed(c); });
  return (
    <>
      <Head x={x} sub={`${info.kind === 'man' ? 'Man' : 'Zone'}, ${info.deep} deep, ${info.rush} rushing`} />
      <div className="split">
        <div className="stage"><Field key={fid} formation={f} play={play} look={look} shell note="Shapes are zones. Dashed lines are man assignments. Run it to see the rotation." hideLabels />
          <div className="matrix" role="group" aria-label="Against which formation">{Object.values(FORMATIONS).map((c) => <button key={c.id} type="button" aria-pressed={c.id === fid} onClick={() => setF(c.id)}><b>{c.name}</b></button>)}</div></div>
        <div className="notes"><Lede x={x} /><Claims claims={x.claims} slot="how" title="How it is played" /><Claims claims={x.claims} slot="strong" title="Good against" /><Claims claims={x.claims} slot="weak" title="Bad against" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          {beats.length ? <section className="claims"><h2>Passes that beat it</h2><p className="links">{beats.map((p) => <A key={p.id} to={`pass/${p.id}/${x.id}`}>{p.title}</A>)}</p></section> : null}
          {dies.length ? <section className="claims"><h2>Passes it stops</h2><p className="links">{dies.map((p) => <A key={p.id} to={`pass/${p.id}/${x.id}`}>{p.title}</A>)}</p></section> : null}
          {lead ? <section className="claims"><h2>Who lived in it in 2025</h2><ol className="rank">{lead.slice(0, 5).map(([t, v]) => <li key={t}><A to={`team/${t}/identity`}>{t}</A><i style={{ width: `${(v / (lead[0]?.[1] ?? 1)) * 100}%` }} /><span>{pct(v)}</span></li>)}</ol><p className="fine">Share of charted pass plays. League rank of your team: <A to="teams">see team pages</A>. <Proof sources={[]} stat="FTN Data via nflverse, 2025 season. Charting does not separate Cover 1 with a rat from Cover 1 with five rushers." /></p></section> : null}
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="name-coverage" label="Name the coverage" /><Drill to="shell" label="One high or two" /></p></section></div>
      </div>
    </>
  );
}

function Front({ x }: { x: Node }) {
  const fr = FRONTS.find((q) => q.id === x.id)!;
  const f = FORMATIONS['ace']!;
  const [gap, setGap] = useState<string | null>(null);
  const [man, setMan] = useState<string | null>(null);
  const sel = man ? fr.men[man] : null;
  return (
    <>
      <Head x={x} sub="Against ace, two tight ends" />
      <div className="split">
        <div className="stage"><FrontView fr={fr} f={f} gap={gap} man={man} onGap={(g) => { setGap(g); setMan(null); }} onMan={(m) => { setMan(m); setGap(null); }} labels />
          <p className="caption" aria-live="polite">{gap ? `${GAPS.find((g) => g.id === gap)?.name} gap, ${gap.startsWith('l') ? 'left' : 'right'} side.` : sel ? (sel.tech ? `${sel.label} lines up as a ${sel.tech} technique.` : `${sel.label} plays off the ball.`) : 'Tap a gap or a defender.'}</p></div>
        <div className="notes"><Lede x={x} /><Claims claims={x.claims} slot={['why', 'how', 'strong']} title="What it is good at" /><Claims claims={x.claims} slot={['loses', 'weak']} title="What hurts it" /><Claims claims={x.claims} slot="when" title="When you see it" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          <section className="claims"><h2>Techniques here</h2><p className="links">{Object.entries(fr.men).filter(([, m]) => m.tech).map(([k, m]) => <button key={k} type="button" className="pill" aria-pressed={man === k} onClick={() => { setMan(k); setGap(null); }}>{m.label}: {m.tech}</button>)}</p></section>
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="tap-gap" label="Tap the gap" /><Drill to="name-front" label="Name the front" /><Drill to="technique" label="Name the technique" /></p></section></div>
      </div>
    </>
  );
}

export function FrontView({ fr, f, gap, man, onGap, onMan, labels }: { fr: (typeof FRONTS)[number]; f: Formation; gap?: string | null; man?: string | null; onGap?: (g: string) => void; onMan?: (m: string) => void; labels?: boolean }) {
  return (
    <svg className="frontview" viewBox="-10 -7.4 20 11.6" role="group" aria-label={labels ? fr.title : 'Defensive front'}>
      <line className="los" x1="-10" x2="10" y1="0" y2="0" />
      {onGap ? GAPS.map((g) => <g key={g.id} className={`gapzone ${gap === g.id ? 'on' : ''}`} role="button" tabIndex={0} aria-label={`Gap ${g.id}`} onClick={() => onGap(g.id)} onKeyDown={(e) => { if (e.key === 'Enter') onGap(g.id); }}><rect x={g.x - 0.72} y="-2.6" width="1.44" height="4.2" />{labels ? <text x={g.x} y="2.6">{g.name}</text> : null}</g>) : null}
      {Object.entries(f.align).filter(([, s]) => Math.abs(s.p[0]) < 6 && s.p[1] > -2.5).map(([k, s]) => <g key={k} className="off" transform={`translate(${s.p[0]} ${-s.p[1]})`}>{k === 'C' ? <rect x="-0.7" y="-0.7" width="1.4" height="1.4" /> : <circle className="body" r="0.72" />}<text className="tiny" y="0.3">{k === 'Q' ? 'Q' : k === 'C' ? 'C' : k.slice(-1)}</text></g>)}
      {Object.entries(fr.men).map(([k, m]) => <g key={k} className={`def ${man === k ? 'on' : ''}`} {...(onMan ? { role: 'button', tabIndex: 0, 'aria-label': `Defender ${m.label}` } : { pointerEvents: 'none' })} transform={`translate(${m.p[0]} ${-m.p[1]})`} onClick={() => onMan?.(k)} onKeyDown={(e) => { if (e.key === 'Enter') onMan?.(k); }}><circle className="hit" r="1" /><text y="0.55">{m.label}</text>{labels && m.tech ? <text className="tiny tech" y="-0.95">{m.tech}</text> : null}</g>)}
    </svg>
  );
}

const FTN_ROUTE: Record<string, string> = { hitch: 'HITCH/CURL', curl: 'HITCH/CURL', 'quick-out': 'QUICK OUT', out: 'DEEP OUT', dig: 'IN/DIG', drag: 'SHALLOW CROSS/DRAG', slant: 'SLANT', post: 'POST', corner: 'CORNER', go: 'GO', swing: 'SWING', angle: 'TEXAS/ANGLE', wheel: 'WHEEL', screen: 'SCREEN' };
function RoutePage({ x }: { x: Node }) {
  const f = FORMATIONS['doubles']!;
  const saved = useSaved();
  const ch = useData<Charting>(`ftn/${saved.team}.json`), lg = useData<League>('ftn/league.json');
  const backs = ['wheel', 'swing', 'angle', 'check', 'screen'].includes(x.id);
  const options = backs ? ['R'] : ['X', 'H', 'Y', 'Z'];
  const [who, setWho] = useState(options[0]!);
  const w = options.includes(who) ? who : options[0]!;
  const play = useMemo<Play>(() => ({ id: x.id, name: x.title, formation: f.id, jobs: { [w]: route(x.id, f.align[w]!.p), Q: { k: 'drop', v: 3.4, segs: [{ k: 'line', to: [0, -6.8] }] } }, looks: [] }), [x, f, w]);
  const look = useMemo(() => ({ ...still(f, coverage(f, 'c3'), x.title), duration: 4, moments: [{ t: 0, label: 'Snap', note: '' }, { t: 4, label: 'End', note: '' }] }), [f, x]);
  const used = PASSES.filter((p) => Object.values(p.routes).some((r) => (typeof r === 'string' ? r : r.r) === x.id));
  const key = FTN_ROUTE[x.id];
  const tot = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
  const a = key && ch ? (ch.routes[key] ?? 0) / Math.max(1, tot(ch.routes)) : null, b = key && lg ? (lg.routes[key] ?? 0) / Math.max(1, tot(lg.routes)) : null;
  return (
    <>
      <Head x={x} />
      <div className="split">
        <div className="stage"><Field formation={f} play={play} look={look} showDefense={false} hideLabels note="Drawn from doubles. Pick who runs it." />
          {options.length > 1 ? <Tabs label="Who runs it" value={w} options={options.map((o) => [o, offName(o, f)] as const)} onChange={setWho} /> : null}</div>
        <div className="notes"><Lede x={x} /><Claims claims={x.claims} slot="how" title="How it is run" /><Claims claims={x.claims} slot={['strong', 'why']} title="Good against" /><Claims claims={x.claims} slot={['weak', 'loses']} title="Bad against" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          {used.length ? <section className="claims"><h2>Concepts that use it</h2><p className="links">{used.map((p) => <A key={p.id} to={`pass/${p.id}`}>{p.title}</A>)}</p></section> : null}
          {a !== null && b !== null ? <section className="claims"><h2>How often {saved.team} throws it</h2><p className="bignum">{(a * 100).toFixed(1)}%<small>of targets, league {(b * 100).toFixed(1)}%</small></p><p className="fine"><Proof sources={[]} stat={`FTN Data via nflverse, 2025 season, ${tot(ch!.routes)} charted targets.${key === 'HITCH/CURL' ? ' Charting counts hitches and curls together.' : ''}`} /></p></section> : null}
          <section className="claims"><h2>Drill it</h2><p className="links"><Drill to="name-route" label="Name the route" /><Drill to="draw-route" label="Draw the route" /></p></section></div>
      </div>
    </>
  );
}

const PERS_METRIC: Record<string, string> = { p11: 'p11', p12: 'p12', p13: 'p13', p21: 'p21' };
function Plain({ x }: { x: Node }) {
  const f = x.kind === 'personnel' ? Object.values(FORMATIONS).filter((q) => `p${q.personnel}` === x.id) : [];
  const lg = useData<League>('ftn/league.json');
  const m = PERS_METRIC[x.id];
  const lead = x.kind === 'personnel' && m ? lg?.leaders[m]?.['2025'] : undefined;
  const ids: Record<string, string[]> = { qb: ['Q'], rb: ['R'], 'wr-x': ['X'], 'wr-z': ['Z'], slot: ['H'], te: ['Y'], ot: ['LT', 'RT'], og: ['LG', 'RG'], c: ['C'], edge: ['E1', 'E2'], dt: ['T1', 'T2'], mike: ['M'], will: ['W'], nickel: ['N'], cb: ['C1', 'C2'], ss: ['SS'], fs: ['F'], fb: ['FB'] };
  const pf = x.id === 'fb' ? FORMATIONS['i-form']! : FORMATIONS['doubles']!;
  const look = useMemo(() => still(pf, coverage(pf, 'c3'), x.title), [pf, x]);
  const play = useMemo(() => empty(pf), [pf]);
  const marks = x.kind === 'position' ? Object.fromEntries((ids[x.id] ?? []).map((k) => [k, 'right' as const])) : {};
  return (
    <>
      <Head x={x} />
      <div className={x.kind === 'position' || f.length ? 'split' : 'solo'}>
        {x.kind === 'position' ? <div className="stage"><Field formation={pf} play={play} look={look} still marks={marks} note="Highlighted on the field." /></div> : null}
        {f.length ? <div className="stage tiles">{f.map((q) => <A key={q.id} to={`formation/${q.id}`} className="tile"><Mini formation={q} play={empty(q)} look={still(q, {}, q.name)} /><b>{q.name}</b></A>)}</div> : null}
        <div className="notes"><Lede x={x} />
          <Claims claims={x.claims.slice(x.kind === 'rule' ? 1 : 0)} slot="rule" title="The rest of the rule" /><Claims claims={x.claims} slot="how" title={x.kind === 'position' ? 'The job' : 'How it works'} /><Claims claims={x.claims} slot={['why', 'strong']} title="Good for" /><Claims claims={x.claims} slot={['weak', 'loses']} title="Weak spot" /><Claims claims={x.claims} slot="when" title="When you see it" /><Claims claims={x.claims} slot="tell" title="How to spot it" />
          {lead ? <section className="claims"><h2>Who used it most in 2025</h2><ol className="rank">{lead.slice(0, 5).map(([t, v]) => <li key={t}><A to={`team/${t}/identity`}>{t}</A><i style={{ width: `${(v / (lead[0]?.[1] ?? 1)) * 100}%` }} /><span>{pct(v)}</span></li>)}</ol><p className="fine"><Proof sources={[]} stat="FTN Data via nflverse, 2025 season, run and pass plays." /></p></section> : null}
          <section className="claims"><h2>Drill it</h2><p className="links">{x.kind === 'rule' ? <Drill to="rules" label="Rules quiz" /> : x.kind === 'personnel' ? <Drill to="name-personnel" label="Name the personnel" /> : <Drill to="find-player" label="Find the player" />}</p></section>
          <section className="claims"><h2>More {KINDS.find((k) => k.kind === x.kind)?.title.toLowerCase()}</h2><p className="links">{NODES.filter((q) => q.kind === x.kind && q.id !== x.id).map((q) => <A key={q.id} to={`${q.kind}/${q.id}`}>{q.title}</A>)}</p></section>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- the call sheet
export function thumb(x: Node): React.ReactNode {
  if (x.kind === 'pass') { const p = passLook(PASSES.find((q) => q.id === x.id)!, 'c3'); return <Mini {...p} />; }
  if (x.kind === 'run') { const p = runLook(RUNS.find((q) => q.id === x.id)!); return <Mini {...p} />; }
  if (x.kind === 'formation') { const f = FORMATIONS[x.id]!; return <Mini formation={f} play={empty(f)} look={still(f, {}, f.name)} />; }
  if (x.kind === 'coverage') { const f = FORMATIONS['doubles']!; return <Mini formation={f} play={empty(f)} look={still(f, coverage(f, x.id), x.title)} shell />; }
  if (x.kind === 'front') return <FrontView fr={FRONTS.find((q) => q.id === x.id)!} f={FORMATIONS['ace']!} />;
  if (x.kind === 'route') { const f = FORMATIONS['doubles']!; const who = ['wheel', 'swing', 'angle', 'check', 'screen'].includes(x.id) ? 'R' : 'Z'; return <Mini formation={f} play={{ ...empty(f), jobs: { [who]: route(x.id, f.align[who]!.p) } }} look={still(f, {}, x.title)} only={who} />; }
  return null;
}
export function Playbook({ kind }: { kind: string | undefined }) {
  const shown = kind ? KINDS.filter((k) => k.kind === kind) : KINDS;
  return (
    <div className="sheet">
      <header className="pagehead"><h1>Playbook</h1><p>{NODES.length} pages. Tap anything.</p>
        <nav className="jump" aria-label="Sections"><A to="playbook" className={kind ? '' : 'on'}>Everything</A>{KINDS.map((k) => <A key={k.kind} to={`playbook/${k.kind}`} className={`${k.tint} ${kind === k.kind ? 'on' : ''}`}>{k.title}</A>)}</nav></header>
      {shown.map((k) => <Block key={k.kind} k={k} />)}
    </div>
  );
}
function Block({ k }: { k: (typeof KINDS)[number] }) {
  const list = ofKind(k.kind as Kind);
  if (!list.length) return null;
  const pic = !['position', 'rule', 'personnel'].includes(k.kind);
  return (
    <section className={`block ${k.tint} ${pic ? '' : 'texty'}`}>
      <header><h2><A to={`playbook/${k.kind}`}>{k.title}</A></h2><p>{k.blurb}</p></header>
      <div className="cells">{list.map((x) => <A key={x.id} to={`${x.kind}/${x.id}`} className="cell">{pic ? thumb(x) : null}<b>{x.title}</b>{pic ? null : <span>{what(x)}</span>}</A>)}</div>
    </section>
  );
}
