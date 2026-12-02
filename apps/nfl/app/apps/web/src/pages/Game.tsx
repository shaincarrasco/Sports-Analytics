import { useEffect, useMemo, useRef, useState } from 'react';
import { A, Mark, Proof, Tabs, useTeams, Wait } from '../ui/bits';
import { Replay } from '../ui/Replay';
import { go, useData, type TeamRow } from '../lib';
import { at, done, drawn, facts, FILTERS, fmt, formName, headline, is, keep, kickoff, mmss, play, SET, situation, snap, weekday, winner, type Filter, type FtnGame, type GameFile, type GameRow, type Line, type Play } from '../stats';
import { rec } from './Teams';

const TABS = [['plays', 'Every play'], ['box', 'Box score'], ['team', 'Team stats'], ['drives', 'Drives']] as const;
type Tab = (typeof TABS)[number][0];

export function GamePage({ id, rest }: { id: string; rest: string[] }) {
  const games = useData<GameRow[]>('games.json'), teams = useTeams();
  const g = games?.find((x) => x.id === id);
  const file = useData<GameFile>(g?.pl ? `game/${id}.json` : null), ftn = useData<FtnGame>(g?.pl ? `ftn/game/${id}.json` : null);
  if (!games || !teams.length) return <Wait />;
  if (!g) return <div className="pad"><h1>No game called {id}</h1><p><A to="games">All games</A></p></div>;
  const a = teams.find((t) => t.t === g.a), h = teams.find((t) => t.t === g.h);
  if (!a || !h) return <Wait />;
  const tab: Tab = (TABS.find(([k]) => k === rest[0])?.[0] ?? 'plays');
  const pid = rest[0] && /^\d+$/.test(rest[0]) ? Number(rest[0]) : undefined;
  return (
    <div className="pg game">
      <GameHead g={g} a={a} h={h} file={file} />
      {!g.pl ? <Upcoming g={g} a={a} h={h} /> : <>
        <nav className="tabs" aria-label="Game pages">{TABS.map(([k, l]) => <A key={k} to={k === 'plays' ? `game/${id}` : `game/${id}/${k}`} className={tab === k ? 'on' : ''}>{l}</A>)}</nav>
        {!file || !ftn ? <Wait /> : tab === 'plays' ? <Plays g={g} a={a} h={h} file={file} ftn={ftn} pid={pid} /> : tab === 'box' ? <BoxScore g={g} a={a} h={h} file={file} /> : tab === 'team' ? <TeamBox a={a} h={h} file={file} /> : <Drives g={g} a={a} h={h} file={file} />}
        <p className="fine">Play-by-play from nflverse, CC-BY 4.0. Formation, box and rush counts by FTN Data via nflverse, CC-BY-SA 4.0.</p></>}
    </div>
  );
}

function GameHead({ g, a, h, file }: { g: GameRow; a: TeamRow; h: TeamRow; file: GameFile | undefined }) {
  const w = winner(g), fin = done(g);
  const side = (t: TeamRow, s: number | null, home: boolean) => <div className={`gside ${home ? 'home' : ''} ${fin && w && w !== t.t ? 'lost' : ''}`}><A to={`team/${t.t}`}><Mark t={t} size={64} /></A><div><A to={`team/${t.t}`}><b>{t.nick}</b></A><small>{rec(t)}</small></div>{fin ? <strong>{s}</strong> : null}</div>;
  const n = Math.max(4, file?.line[0].length ?? 4);
  return (
    <header className="card ghead">
      <p className="gmeta"><A to={`games/${g.w}`}>Week {g.w}</A><span>{weekday(g.d, true)}{fin ? '' : `, ${kickoff(g)}`}</span><span>{g.st}</span></p>
      <div className="gscore">{side(a, g.as, false)}<span className="mid">{fin ? `Final${g.ot ? ' (OT)' : ''}` : 'at'}</span>{side(h, g.hs, true)}</div>
      {file ? <div className="scrollx"><table className="line"><thead><tr><th scope="col"><span className="sr">Team</span></th>{Array.from({ length: n }, (_, i) => <th key={i} scope="col">{i < 4 ? i + 1 : 'OT'}</th>)}<th scope="col">T</th></tr></thead><tbody>{([[a, file.line[0], g.as], [h, file.line[1], g.hs]] as const).map(([t, l, s]) => <tr key={t.t}><th scope="row">{t.t}</th>{Array.from({ length: n }, (_, i) => <td key={i}>{l[i] ?? 0}</td>)}<td><b>{s}</b></td></tr>)}</tbody></table></div> : null}
    </header>
  );
}

function Upcoming({ g, a, h }: { g: GameRow; a: TeamRow; h: TeamRow }) {
  return <section className="card pad2"><h2>{done(g) ? 'Plays are on the way' : 'Not played yet'}</h2><p>{done(g) ? 'The score is final. Plays and stats usually follow within a day.' : `Kickoff ${weekday(g.d, true)}, ${kickoff(g)}. Plays show up here the day after.`}</p><p className="links"><A to={`matchup/${a.t}/${h.t}`}>Compare the two teams</A><A to={`team/${a.t}/formations`}>{a.nick} formations</A><A to={`team/${h.t}/formations`}>{h.nick} formations</A></p></section>;
}

/** Win probability for the home team, play by play. Click to jump to the play. */
function WinProb({ file, a, h, plays, cur, pick }: { file: GameFile; a: TeamRow; h: TeamRow; plays: Map<number, Play>; cur: number | undefined; pick: (pid: number) => void }) {
  const box = useRef<SVGSVGElement>(null);
  const [hov, setHov] = useState<number | null>(null);
  const pts = file.wp, end = Math.max(3600, ...pts.map((p) => p[0]));
  const X = (s: number): number => (s / end) * 1000, Y = (v: number): number => 8 + (1 - v) * 124;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
  const near = (cx: number): number => { const r = box.current!.getBoundingClientRect(); const s = ((cx - r.left) / r.width) * end; let b = 0; pts.forEach((p, i) => { if (Math.abs(p[0] - s) < Math.abs((pts[b]?.[0] ?? 0) - s)) b = i; }); return b; };
  const ci = cur === undefined ? -1 : pts.findIndex((p) => p[2] === cur);
  const show = hov ?? (ci >= 0 ? ci : null), p = show === null ? undefined : pts[show], pl = p ? plays.get(p[2]) : undefined;
  const lead = (v: number): string => (v >= 0.5 ? `${h.nick} ${Math.round(v * 100)}%` : `${a.nick} ${Math.round((1 - v) * 100)}%`);
  return (
    <section className="card wp"><header><h2>Win probability</h2><span className="fine" aria-live="off">{p && pl ? `Q${pl.q} ${pl.clock}, ${a.t} ${pl.as}, ${h.t} ${pl.hs}. ${lead(p[1])}` : 'Hover or tap the line. Click to open that play.'}</span></header>
      <div className="wpbox"><span className="wpt">{h.t}</span><span className="wpb">{a.t}</span>
        <svg ref={box} viewBox="0 0 1000 140" preserveAspectRatio="none" role="img" aria-label={`Win probability for the ${h.name}. ${lead(pts[pts.length - 1]?.[1] ?? 0.5)} at the end.`} onPointerMove={(e) => setHov(near(e.clientX))} onPointerLeave={() => setHov(null)} onClick={(e) => { const q = pts[near(e.clientX)]; if (q) pick(q[2]); }}>
          <line className="half" x1="0" x2="1000" y1={Y(0.5)} y2={Y(0.5)} />{[900, 1800, 2700, 3600].filter((s) => s < end).map((s) => <line key={s} className="qtr" x1={X(s)} x2={X(s)} y1="0" y2="140" />)}
          <path className="wpl" d={path} />{p ? <line className="cur" x1={X(p[0])} x2={X(p[0])} y1="0" y2="140" /> : null}
        </svg>{p ? <i className="wpd" style={{ left: `${(X(p[0]) / 1000) * 100}%`, top: `${(Y(p[1]) / 140) * 100}%` }} /> : null}</div>
      <div className="wpx"><span>Q1</span><span>Q2</span><span>Q3</span><span>Q4</span>{end > 3600 ? <span>OT</span> : null}</div></section>
  );
}

function Plays({ g, a, h, file, ftn, pid }: { g: GameRow; a: TeamRow; h: TeamRow; file: GameFile; ftn: FtnGame; pid: number | undefined }) {
  const all = useMemo(() => file.plays.map(play), [file]);
  const by = useMemo(() => new Map(all.map((p) => [p.pid, p])), [all]);
  const [filter, setFilter] = useState<Filter>('all'), [team, setTeam] = useState<'both' | string>('both'), [roll, setRoll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const first = all.find((p) => snap(p) && drawn(p)) ?? all[0];
  const cur = (pid !== undefined ? by.get(pid) : undefined) ?? first;
  const shown = all.filter((p) => keep(p, filter) && (team === 'both' || p.pos === team));
  const draws = shown.filter(drawn);
  const i = draws.findIndex((p) => p.pid === cur?.pid);
  const open = (p: Play | undefined): void => { if (p) go(`game/${g.id}/${p.pid}`); };
  const step = (d: number): void => { if (i >= 0) open(draws[i + d]); else { const k = draws.findIndex((p) => cur && (d > 0 ? all.indexOf(p) > all.indexOf(cur) : false)); open(d > 0 ? draws[k < 0 ? 0 : k] : [...draws].reverse().find((p) => cur && all.indexOf(p) < all.indexOf(cur)) ?? draws[0]); } };
  const hasNext = draws.length > 0 && i < draws.length - 1, hasPrev = draws.length > 0 && i !== 0;
  const ref = useRef(step); ref.current = step;
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'ArrowRight') { e.preventDefault(); ref.current(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); ref.current(-1); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  useEffect(() => { const box = list.current, el = box?.querySelector<HTMLElement>('.pl.on'); if (box && el && box.scrollHeight > box.clientHeight) box.scrollTop = el.offsetTop - box.clientHeight / 2; }, [cur?.pid, filter, team]);
  const f = useMemo(() => (cur ? facts(cur, file.people, ftn[cur.pid]) : null), [cur, file, ftn]);
  if (!cur || !f) return <p className="none">No plays recorded.</p>;
  const off = cur.pos === g.a ? a : h, def = cur.pos === g.a ? h : a;
  // A kickoff lists the receiving team; the picture runs the way the kicker faces.
  const [ot, dt] = cur.kind === 'kickoff' ? [def, off] : [off, def];
  const c = ftn[cur.pid];
  const tags = [c?.[0] && c[1] !== null && c[1] !== undefined ? formName(c[0], Math.min(3, c[1])) : c?.[0] ? SET[c[0]] : null, c?.[2] ? `${c[2]} in the box` : null, c?.[3] && (cur.kind === 'pass' || cur.kind === 'sack' || cur.kind === 'scramble') ? `${c[3]} rushers` : null, c?.[5] ? 'Motion' : null, c?.[6] ? 'Play action' : null, c?.[7] ? 'Run-pass option' : null, c?.[8] ? 'Screen' : null, c?.[9] ? 'No huddle' : null, c?.[10] ? 'Trick play' : null, c?.[11] ? 'Quarterback sneak' : null, c?.[12] ? 'Drop' : null, c?.[13] ? 'Contested' : null, c?.[14] ? 'Thrown away' : null, cur.ay !== null && cur.kind === 'pass' ? `${cur.ay} yards in the air` : null, is(cur, 'complete') && cur.yac !== null ? `${cur.yac} after the catch` : null].filter((x): x is string => !!x);
  const groups: { key: string; drv: number; plays: Play[] }[] = [];
  for (const p of shown) { const last = groups[groups.length - 1]; if (last && last.drv === p.drv) last.plays.push(p); else groups.push({ key: `${p.drv}-${p.pid}`, drv: p.drv, plays: [p] }); }
  return (
    <div className="gplays">
      <div className="stagecol">
        <div className="card stagecard">
          <header className="sit"><Mark t={ot} size={34} /><div><b>{situation(cur, def.t)}</b><small>Q{cur.q} {cur.clock}. {a.t} {cur.as}, {h.t} {cur.hs}{cur.kind === 'note' ? '' : ' after the play'}</small></div>
            <div className="steps">{hasPrev ? <button type="button" onClick={() => step(-1)}>Previous</button> : null}{hasNext ? <button type="button" onClick={() => step(1)}>Next</button> : null}</div></header>
          {drawn(cur) ? <Replay key={cur.pid} facts={f} colors={[ot.c1, ot.c2]} offName={ot.nick} defName={dt.nick} auto={pid !== undefined} onDone={() => { if (roll) { if (hasNext) step(1); else setRoll(false); } }} label={`${situation(cur, def.t)}. ${headline(cur, file.people)}`} /> : <p className="none">{headline(cur, file.people)}. Nothing to draw.</p>}
          <div className="said" aria-live="polite"><h2>{headline(cur, file.people)}{is(cur, 'penalty') && cur.kind !== 'dead' ? ', penalty on the play' : ''}</h2><p>{cur.txt}</p>
            {tags.length ? <p className="tags">{tags.map((t) => <span key={t}>{t}</span>)}{cur.epa !== null && cur.kind !== 'dead' ? <span className={cur.epa >= 0 ? 'up' : 'dn'}>{fmt(cur.epa, 's2')} expected points</span> : null}</p> : null}
            <p className="fine">Solid: recorded. Yard line, yards, who had the ball, throw depth, left, middle or right, run gap, backs, box and rush counts. Faint: placed to fill the picture. {cur.kind === 'pass' ? 'Where receivers lined up and the route before the catch are not in the data. ' : ''}Defenders who did not rush stay still because nobody publishes where they went.</p></div>
        </div>
      </div>
      <div className="listcol card">
        <div className="listhead"><div className="chips">{FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
          <div className="row2"><Tabs label="Team with the ball" value={team} options={[['both', 'Both'], [a.t, a.t], [h.t, h.t]]} onChange={setTeam} /><button type="button" className="chip" aria-pressed={roll} onClick={() => { if (!roll && hasNext) { setRoll(true); open(pid === undefined ? cur : draws[i + 1]); } else setRoll(!roll); }}>{roll ? 'Stop' : 'Play them all'}</button></div></div>
        <div className="plist" ref={list}>
          {groups.map(({ key, drv, plays: l }) => { const d = file.drives.find((x) => x[0] === drv); const t = d ? (d[1] === a.t ? a : h) : undefined; return (
            <section key={key}>{d && t ? <header><Mark t={t} size={24} /><b>{d[8] ?? 'Drive'}</b><small>{d[5]} {d[5] === 1 ? 'play' : 'plays'}, {d[6]} yards{d[7] ? `, ${d[7]}` : ''}</small></header> : null}
              <ul>{l.map((p) => p.kind === 'note' ? <li key={p.pid} className="note">{headline(p, file.people)}</li>
                : <li key={p.pid}><A to={`game/${g.id}/${p.pid}`} className={`pl ${p.pid === cur.pid ? 'on' : ''} ${keep(p, 'score') ? 'scored' : ''} ${keep(p, 'turn') ? 'lostit' : ''}`}><small>{p.kind === 'kickoff' || p.kind === 'xp' ? situation(p, null) : p.down ? `${p.down} & ${p.yl !== null && p.togo !== null && p.togo >= p.yl ? 'G' : p.togo}, ${at(p, p.pos === a.t ? h.t : a.t)}` : at(p, p.pos === a.t ? h.t : a.t)}<i>Q{p.q} {p.clock}</i></small><span>{headline(p, file.people)}</span></A></li>)}</ul></section>); })}
          {shown.length ? null : <p className="none">No plays match. <button type="button" className="link" onClick={() => { setFilter('all'); setTeam('both'); }}>Show every play</button></p>}
        </div>
      </div>
      <WinProb file={file} a={a} h={h} plays={by} cur={cur.pid} pick={(x) => open(by.get(x))} />
    </div>
  );
}

const HEADS: Record<string, [string, [string, string][]]> = {
  pass: ['Passing', [['C/ATT', ''], ['YDS', ''], ['TD', ''], ['INT', ''], ['SK', ''], ['EPA', 's1']]], rush: ['Rushing', [['CAR', ''], ['YDS', ''], ['AVG', 'n1'], ['TD', ''], ['EPA', 's1']]], rec: ['Receiving', [['TGT', ''], ['REC', ''], ['YDS', ''], ['TD', ''], ['EPA', 's1']]],
  def: ['Defense', [['TKL', ''], ['SOLO', ''], ['SACK', ''], ['TFL', ''], ['QBH', ''], ['INT', ''], ['PD', '']]], kick: ['Kicking', [['FG', ''], ['LONG', ''], ['XP', '']]],
};
const cells = (k: string, l: Line): (string | number)[] => {
  const v = l.slice(2) as (number | null)[], x = (i: number): number => v[i] ?? 0;
  return k === 'pass' ? [`${x(0)}/${x(1)}`, x(2), x(3), x(4), x(5), fmt(v[6], 's1')] : k === 'rush' ? [x(0), x(1), x(0) ? (x(1) / x(0)).toFixed(1) : '—', x(2), fmt(v[3], 's1')] : k === 'rec' ? [x(0), x(1), x(2), x(3), fmt(v[4], 's1')] : k === 'kick' ? [`${x(0)}/${x(1)}`, x(2) || '—', `${x(3)}/${x(4)}`] : v.map((q) => q ?? 0);
};
function BoxScore({ g, a, h, file }: { g: GameRow; a: TeamRow; h: TeamRow; file: GameFile }) {
  const [tm, setTm] = useState(winner(g) ?? h.t);
  const L = file.players[tm];
  return (
    <div><div className="bar2"><h2>Box score</h2><Tabs label="Team" value={tm} options={[[a.t, a.nick], [h.t, h.nick]]} onChange={setTm} /></div>
      <div className="boxes">{(['pass', 'rush', 'rec', 'def', 'kick'] as const).map((k) => { const rows = L?.[k] ?? [], head = HEADS[k]!; return rows.length ? <section key={k} className="card"><h3>{head[0]}</h3><div className="scrollx"><table className="dt"><thead><tr><th className="l">Player</th>{head[1].map(([c]) => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r[0]}><td className="l"><A to={`player/${r[0]}`}>{r[1]}</A></td>{cells(k, r).map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody></table></div></section> : null; })}</div>
      <p className="fine"><Proof sources={[]} stat="nflverse weekly player stats. EPA is expected points added. Tackles count solo and assisted." /></p></div>
  );
}

function TeamBox({ a, h, file }: { a: TeamRow; h: TeamRow; file: GameFile }) {
  const A_ = file.box[a.t]!, B = file.box[h.t]!;
  const rows: [string, number, number, string, string, (1 | -1 | 0)?][] = [
    ['Total yards', A_.yds, B.yds, String(A_.yds), String(B.yds), 1], ['Plays', A_.plays, B.plays, String(A_.plays), String(B.plays), 0], ['Yards per play', A_.yds / A_.plays, B.yds / B.plays, (A_.yds / A_.plays).toFixed(1), (B.yds / B.plays).toFixed(1), 1], ['Net passing', A_.pyd, B.pyd, String(A_.pyd), String(B.pyd), 1], ['Completions', A_.cmp / Math.max(1, A_.att), B.cmp / Math.max(1, B.att), `${A_.cmp} of ${A_.att}`, `${B.cmp} of ${B.att}`, 1], ['Rushing', A_.ryd, B.ryd, String(A_.ryd), String(B.ryd), 1], ['Carries', A_.car, B.car, String(A_.car), String(B.car), 0],
    ['First downs by run or pass', A_.fd, B.fd, String(A_.fd), String(B.fd), 1], ['Third downs', A_.t3[0] / Math.max(1, A_.t3[1]), B.t3[0] / Math.max(1, B.t3[1]), A_.t3.join(' of '), B.t3.join(' of '), 1], ['Fourth downs', A_.t4[0] / Math.max(1, A_.t4[1]), B.t4[0] / Math.max(1, B.t4[1]), A_.t4.join(' of '), B.t4.join(' of '), 1], ['Red-zone touchdowns', A_.rz[0] / Math.max(1, A_.rz[1]), B.rz[0] / Math.max(1, B.rz[1]), A_.rz.join(' of '), B.rz.join(' of '), 1],
    ['Turnovers', A_.ic + A_.fl, B.ic + B.fl, String(A_.ic + A_.fl), String(B.ic + B.fl), -1], ['Sacks taken', A_.sk, B.sk, `${A_.sk}, ${A_.sky} yards`, `${B.sk}, ${B.sky} yards`, -1], ['Penalties', A_.peny, B.peny, `${A_.pen}, ${A_.peny} yards`, `${B.pen}, ${B.peny} yards`, -1], ['Possession', A_.top, B.top, mmss(A_.top), mmss(B.top), 0], ['Plays of 20 or more', A_.x20, B.x20, String(A_.x20), String(B.x20), 1], ['Successful plays', A_.suc, B.suc, fmt(A_.suc, 'pct'), fmt(B.suc, 'pct'), 1], ['Expected points per play', A_.epa, B.epa, fmt(A_.epa, 's2'), fmt(B.epa, 's2'), 1],
  ];
  return <div><h2>Team stats</h2><div className="card vs"><div className="vsrow head"><b><Mark t={a} size={26} /> {a.nick}</b><span /><b>{h.nick} <Mark t={h} size={26} /></b></div>{rows.map(([l, x, y, sx, sy, dir]) => { const w = !dir || x === y ? 0 : (x > y) === (dir > 0) ? 1 : 2; return <div key={l} className="vsrow"><b className={w === 1 ? 'better' : ''}>{sx}</b><span>{l}</span><b className={w === 2 ? 'better' : ''}>{sy}</b></div>; })}</div><p className="fine"><Proof sources={[]} stat="Counted from nflverse play-by-play and team stats. The brighter side did better." /></p></div>;
}

function Drives({ g, a, h, file }: { g: GameRow; a: TeamRow; h: TeamRow; file: GameFile }) {
  const firstOf = (n: number): number | undefined => file.plays.find((p) => p[1] === n && ['run', 'pass', 'sack', 'scramble', 'kneel', 'punt', 'fg'].includes(p[8]))?.[0];
  return (
    <div><h2>Drives</h2><p className="fine">Each bar runs from where the drive began to where it ended. Away team attacks right, home team attacks left. Open one to watch it.</p>
      <div className="card drives">{file.drives.map((d) => { const [n, t, q, c, yl, np, y, top, res] = d; const tm = t === a.t ? a : h, p = firstOf(n); if (p === undefined) return null;
        const s = yl === null ? null : 100 - yl, e = s === null ? null : Math.min(100, Math.max(0, s + y)), lo = s === null ? 0 : Math.min(s, e!), hi = s === null ? 0 : Math.max(s, e!);
        const L = t === a.t ? lo : 100 - hi, R = t === a.t ? hi : 100 - lo;
        return <A key={n} to={`game/${g.id}/${p}`} className={`drv ${/Touchdown|Field goal/.test(res ?? '') && !/Opp/.test(res ?? '') ? 'made' : ''}`}><Mark t={tm} size={26} /><span className="dq">Q{q} {c}</span><span className="dbar" title={`${np} plays, ${y} yards`}>{s === null ? null : <i style={{ left: `${L}%`, width: `${Math.max(1, R - L)}%` }} className={t === a.t ? 'r' : 'l'} />}</span><span className="dres"><b>{res ?? ''}</b><small>{np} {np === 1 ? 'play' : 'plays'}, {y} yards{top ? `, ${top}` : ''}</small></span></A>; })}</div></div>
  );
}
