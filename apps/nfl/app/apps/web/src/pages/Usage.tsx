import { useState } from 'react';
import { A, Proof, Tabs } from '../ui/bits';
import { BEARS, libNode, NOTES, ROLE_TITLE, type TeamNote } from '../nodes';
import { ord, pct, spot, type Role, type Sig, type Team, type TeamRow, type Use } from '../lib';
import { thumb } from './NodePage';

// ---------------------------------------------------------------- roles
const OLINE: [string, string, number][] = [['ol-lt', 'LT', -5.6], ['ol-lg', 'LG', -2.8], ['ol-c', 'C', 0], ['ol-rg', 'RG', 2.8], ['ol-rt', 'RT', 5.6]];
/** Each spot takes the first man on its list who is not already on the field, so eleven different people line up. */
const OFF: [string[], number, number][] = [[['qb'], 0, 4.8], [['lead-back'], -4.6, 7.4], [['te1'], 9.4, 0.9], [['middle', 'chain', 'first-read'], -11, 3.2], [['outside', 'deep', 'first-read'], -18.5, 1.4], [['first-read', 'deep', 'chain', 'outside', 'middle', 'screen', 'redzone', 'yac'], 18.5, 1.4]];
const DEF: [string[], number, number][] = [[['edge'], -8, 0], [['edge'], 8, 0], [['inside'], -2.8, 0], [['runstop', 'inside'], 2.8, 0], [['lb1'], -2, 3.2], [['lb2', 'lb1'], 4, 3.2], [['lcb'], -18.5, 2], [['rcb'], 18.5, 2], [['nickel'], -10.8, 3.2], [['deepS', 'boxS'], -5.5, 7], [['boxS', 'deepS'], 8.4, 5.8]];
const surname = (n: string): string => n.replace(/ (Jr\.|Sr\.|II|III|IV)$/, '').split(' ').slice(1).join(' ') || n;

export function Roles({ use, t, open, arg }: { use: Use; t: TeamRow; open: (n: string) => void; arg: string | undefined }) {
  const [side, setSide] = useState<'off' | 'def' | 'st'>(use.roles.find((r) => r.id === arg)?.side ?? 'off');
  const [sel, setSel] = useState<string | null>(arg ?? null);
  const by = new Map(use.roles.map((r) => [r.id, r]));
  const notes = NOTES[t.t]?.roles ?? [];
  const list = use.roles.filter((r) => r.side === side);
  const jobs = (name: string): Role[] => use.roles.filter((r) => r.side === side && r.who.some((w) => w.name === name));
  const used = new Set<string>();
  const dots: { key: string; name: string; n: number | null; x: number; y: number; go: string; sub: string }[] = [];
  const put = (ids: string[], x: number, y: number, code?: string): void => {
    for (const only of [true, false]) for (const id of ids) { const r = by.get(id); const m = r && (only ? r.who : r.next.filter((w) => !w.out)).find((w) => !used.has(w.name)); if (r && m) { used.add(m.name); const js = jobs(m.name); dots.push({ key: `${id}${x}`, name: m.name, n: m.n, x, y, go: js[0]?.id ?? id, sub: code ?? (js.slice(0, 3).map((j) => j.title).join(', ') || `Next at ${r.title.toLowerCase()}`) }); return; } }
  };
  if (side === 'off') { for (const [id, code, x] of OLINE) put([id], x, 0, code); for (const [ids, x, y] of OFF) put(ids, x, y); } else if (side === 'def') for (const [ids, x, y] of DEF) put(ids, x, y);
  const pickRole = (id: string): void => { setSel(id); requestAnimationFrame(() => document.getElementById(`role-${id}`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); };
  return (
    <div>
      <div className="row"><div><h2>Who does what for the {t.nick}</h2><p className="fine">Filled by what each man has done this season, not by title. One man can hold several jobs. Tap a name to find them below.</p></div><Tabs label="Unit" value={side} options={[['off', 'Offense'], ['def', 'Defense'], ['st', 'Kicking']]} onChange={(v) => { setSide(v); setSel(null); }} /></div>
      {side === 'st' ? null : <div className="depthfield" ref={(el) => { if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; }}><div className={`dots roles ${side}`}>{dots.map((d) => <button key={d.key} type="button" className={sel === d.go ? 'on' : ''} style={{ left: `${((d.x + 22.5) / 45) * 100}%`, top: side === 'off' ? `${((d.y + 1.6) / 10) * 100}%` : `${((8.4 - d.y) / 10) * 100}%` }} onClick={() => pickRole(d.go)}><b>{d.n ?? ''}</b><span>{surname(d.name)}</span><em>{d.sub}</em></button>)}</div></div>}
      <div className="rolegrid">{list.map((r) => (
        <section key={r.id} id={`role-${r.id}`} className={`role ${sel === r.id ? 'on' : ''}`}>
          <h3>{r.title}</h3><p className="fine">{r.job}</p>
          {r.who.map((w) => <button key={w.name} type="button" className="holder" onClick={() => open(w.name)}><b>{w.n ?? ''}</b><span>{w.name}<small>{w.stat}</small></span></button>)}
          {r.next.length ? <p className="fine">Next: {r.next.map((w, i) => <span key={w.name}>{i ? ', ' : ''}<button type="button" className="link" onClick={() => open(w.name)}>{w.name}</button>{w.out ? ' (out)' : ''}</span>)}</p> : null}
          {r.link ? <p className="fine"><A to={r.link}>What the job is</A></p> : null}
        </section>))}</div>
      {notes.length ? <section className="claims wide"><h2>Reported roles</h2><p className="fine">What writers say about alignment, which open data does not chart.</p>{notes.map((n) => <div key={n.player + n.role} className="claim"><p><button type="button" className="link" onClick={() => open(n.player)}>{n.player}</button>, {(ROLE_TITLE[n.role] ?? n.role).toLowerCase()}. {n.text} ({n.season}) <Proof sources={n.sources} /></p></div>)}</section> : null}
      <p className="fine"><Proof sources={[]} stat="Counted from nflverse play-by-play and FTN Data via nflverse, 2026 to date. Line, corners, nickel and specialists are the ESPN depth chart. Open data does not say who lined up at X, Z or in the slot, so receivers are sorted by where they are thrown to. Jobs go to the best man who is not on reserve." /></p>
    </div>
  );
}

// ---------------------------------------------------------------- plays
function Candidates({ ids }: { ids: string[] }) {
  const l = ids.flatMap((i) => { const n = libNode(i); return n ? [n] : []; });
  if (!l.length) return null;
  return <div className="cands">{l.map((n) => <A key={n.kind + n.id} to={`${n.kind}/${n.id}`} className="cell">{thumb(n)}<b>{n.title}</b></A>)}</div>;
}
function SigRow({ s, season, open }: { s: Sig; season: number; open: (n: string) => void }) {
  const [on, setOn] = useState(false);
  const top = Math.max(s.p, s.lg);
  return (
    <li className={`sig ${s.firm ? 'firm' : ''}`}>
      <button type="button" aria-expanded={on} onClick={() => setOn((o) => !o)}><span className="lab">{s.label}<small>{s.n} plays{s.firm ? '' : ', a lean'}</small></span><span className="pair" role="img" aria-label={`${(s.p * 100).toFixed(1)}% against league ${(s.lg * 100).toFixed(1)}%`}><i style={{ width: `${(s.p / top) * 100}%` }} /><i className="lg" style={{ width: `${(s.lg / top) * 100}%` }} /></span><span className="val">{(s.p * 100).toFixed(1)}%<small>league {(s.lg * 100).toFixed(1)}%</small></span></button>
      {on ? <div className="sigbody">
        <p>{s.epa === null ? null : <>{s.epa >= 0 ? '+' : ''}{s.epa.toFixed(2)} expected points a play, {pct(s.suc ?? 0)} successful{s.kind === 'coverage' ? ' for the offense' : ''}. </>}{s.who.length ? <>Goes to {s.who.map(([n, k], i) => <span key={n}>{i ? ', ' : ''}<button type="button" className="link" onClick={() => open(n)}>{n}</button> ({k})</span>)}.</> : null}</p>
        {s.lib.length ? <><h3>{s.kind === 'coverage' ? 'What it looks like' : 'Could be any of these'}</h3><p className="fine">{s.kind === 'coverage' ? 'Drawn from the library.' : 'Open data gives direction and depth, not the play name. These fit the description.'}</p><Candidates ids={s.lib} /></> : null}
        {s.ex.length ? <><h3>Real ones</h3><ul className="plain">{s.ex.map((e, i) => <li key={i}>Week {e[0]} against {e[1]}, {ord(e[3])} and {e[4]} at the {spot(e[5])}, {e[6]} yards. {e[7]} <A to={`game/${e[8]}/${e[9]}`}>Watch it</A></li>)}</ul></> : null}
        <p className="fine"><Proof sources={[]} stat={`nflverse and FTN Data via nflverse, ${season}. ${s.firm ? 'At least 3.2 standard errors above the other 31 teams.' : 'Between 2.2 and 3.2 standard errors above the rest, so it could be chance.'}`} /></p></div> : null}
    </li>
  );
}
/** Newest source date on a note. Anything before the opener is a forecast, and says so. */
const dated = (n: TeamNote): string => {
  const ds = n.sources.map((x) => Date.parse(x.date ?? '')).filter((d) => Number.isFinite(d));
  if (!ds.length) return String(n.season);
  const d = new Date(Math.max(...ds)), when = d.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return d.getTime() < Date.UTC(2026, 8, 9) && d.getUTCFullYear() === 2026 && n.season === 2026 ? `${when}, preseason` : when;
};
const Note = ({ n }: { n: TeamNote }) => <div className="claim"><p>{n.text} <small className="in">{dated(n)}</small> <Proof sources={n.sources} /></p>{n.lib.length ? <p className="links small">{n.lib.map((i) => libNode(i)).filter((x) => !!x).map((x) => <A key={x.kind + x.id} to={`${x.kind}/${x.id}`}>{x.title}</A>)}</p> : null}</div>;

export function Plays({ use, t, open, team }: { use: Use; t: TeamRow; open: (n: string) => void; team: Team }) {
  const [side, setSide] = useState<'off' | 'def'>('off');
  const n = NOTES[t.t];
  const notes = (n?.scheme ?? []).filter((x) => x.side === (side === 'off' ? 'offense' : 'defense'));
  const bears = t.t === 'CHI' ? (BEARS?.scheme2026 ?? []).filter((x) => (/^defense/i.test(x.text) ? 'def' : 'off') === side) : [];
  const now = side === 'off' ? use.sig : use.dsig, old = side === 'off' ? use.sig25 : use.dsig25;
  const firm = now.filter((s) => s.firm), lean = now.filter((s) => !s.firm);
  const caller = side === 'off' ? n?.offCaller : n?.defCaller;
  const changed = /interim|replac|took over|took the lead/i.test(`${caller?.name ?? ''} ${notes.map((x) => x.text).join(' ')}`);
  const gone = [...new Set(notes.flatMap((x) => team.roster.filter((p) => p.st === 'RES' && x.text.includes(p.name)).map((p) => p.name)))];
  return (
    <div>
      <div className="row"><div><h2>Calls that are theirs</h2><p className="fine">Things the {t.nick} do far more than the other 31. Open one for who gets it, what it looks like and real examples.{caller ? <> {side === 'off' ? 'Offense' : 'Defense'} called by {caller.name}. <Proof sources={caller.sources} /></> : null}</p></div><Tabs label="Side" value={side} options={[['off', 'Offense'], ['def', 'Defense']]} onChange={setSide} /></div>
      {firm.length ? <ul className="sigs">{firm.map((s) => <SigRow key={s.label} s={s} season={2026} open={open} />)}</ul> : <p>Nothing stands far enough from the league in 2026. They live near the middle, which is its own answer.</p>}
      {lean.length ? <><h2 className="gapup">Leans</h2><p className="fine">More than most, but close enough to be chance.</p><ul className="sigs">{lean.map((s) => <SigRow key={s.label} s={s} season={2026} open={open} />)}</ul></> : null}
      {side === 'off' && use.never.length ? <><h2 className="gapup">What they avoid</h2><ul className="plain avoid">{use.never.map((x) => <li key={x.label}><b>{x.label}</b> {x.n} times. An average team would have {x.exp}.</li>)}</ul></> : null}
      {old.length ? <><h2 className="gapup">{side === 'off' ? 'With personnel and routes, 2025' : 'By coverage, 2025'}</h2><p className="fine">This charting arrives after each season.{use.sameCoach ? ' Same head coach, so it should still mean something.' : ' The head coach has changed since, so treat it as history.'}</p><ul className="sigs">{old.map((s) => <SigRow key={s.label} s={s} season={2025} open={open} />)}</ul></> : null}
      <section className="claims wide"><h2>What film writers say</h2>{changed ? <p className="fine warn">The {side === 'off' ? 'offensive' : 'defensive'} caller changed during the season. Notes and numbers from before the change describe the old one.</p> : null}{gone.length ? <p className="fine warn">{gone.join(' and ')} {gone.length > 1 ? 'are' : 'is'} on reserve now, so notes naming {gone.length > 1 ? 'them' : 'him'} may not hold.</p> : null}{notes.length || bears.length ? <>{notes.map((x) => <Note key={x.text} n={x} />)}{bears.map((s) => <div key={s.text} className="claim"><p>{s.text.replace(/^(offense|defense)\.?:?\s*/i, '')} <Proof sources={[s]} /></p></div>)}</> : <p className="muted">No sourced notes on file for this side yet.</p>}</section>
    </div>
  );
}
