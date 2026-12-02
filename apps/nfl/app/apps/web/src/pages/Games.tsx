import { useEffect, useRef, useState } from 'react';
import { A, Mark, Proof, useTeams, Wait } from '../ui/bits';
import { useData, useSaved, type Manifest, type TeamRow } from '../lib';
import { done, kickoff, thisWeek, lastPlayed, weekday, winner, type GameRow, type Injury } from '../stats';
import { rec } from './Teams';

export function ScoreCard({ g, teams, mine }: { g: GameRow; teams: TeamRow[]; mine?: string }) {
  const fin = done(g), win = winner(g);
  const row = (t: string, s: number | null) => { const x = teams.find((q) => q.t === t); return <span className={`side ${fin && win !== t ? 'lost' : ''}`}>{x ? <Mark t={x} size={26} /> : null}<b>{x?.nick ?? t}</b><small>{x ? rec(x) : ''}</small>{fin ? <strong>{s}</strong> : null}</span>; };
  return (
    <A to={`game/${g.id}`} className={`score ${mine && (g.a === mine || g.h === mine) ? 'mine' : ''}`}>
      <span className="when">{fin ? `Final${g.ot ? ', overtime' : ''}` : kickoff(g)}<em>{weekday(g.d)}</em></span>
      {row(g.a, g.as)}{row(g.h, g.hs)}
      <span className="where">{g.st}</span>
    </A>
  );
}

export function Games({ week }: { week: string | undefined }) {
  const games = useData<GameRow[]>('games.json'), teams = useTeams(), saved = useSaved();
  const [only, setOnly] = useState<'all' | 'mine' | 'close' | 'div'>('all');
  const strip = useRef<HTMLDivElement>(null);
  const cur = games ? (week && /^\d+$/.test(week) ? Number(week) : lastPlayed(games)) : 0;
  useEffect(() => { const el = strip.current?.querySelector<HTMLElement>('.on'); if (el && strip.current) strip.current.scrollLeft = el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2; }, [cur, games]);
  if (!games || !teams.length) return <Wait />;
  const weeks = [...new Set(games.map((g) => g.w))];
  const list = games.filter((g) => g.w === cur);
  const tests = { all: () => true, mine: (g: GameRow) => g.a === saved.team || g.h === saved.team, close: (g: GameRow) => done(g) && Math.abs((g.as ?? 0) - (g.hs ?? 0)) <= 8, div: (g: GameRow) => g.div === 1 };
  const shown = list.filter(tests[only]);
  const days = [...new Set(shown.map((g) => g.d))];
  const fin = list.filter(done).length;
  return (
    <div className="pg">
      <header className="pghead"><h1>Games</h1><p>Open any finished game to watch every play from above.</p></header>
      <div className="weeks" ref={strip}>{weeks.map((w) => { const l = games.filter((g) => g.w === w); return <A key={w} to={`games/${w}`} className={w === cur ? 'on' : ''}><small>{w === thisWeek(games) ? 'Next up' : 'Week'}</small><b>{w}</b><small>{l.length} games</small></A>; })}</div>
      <div className="bar2"><h2>Week {cur} <small className="in">{list.length} games, {fin} final</small></h2><div className="chips">{([['all', 'All', list.length], ['mine', 'My team', list.filter(tests.mine).length], ['close', 'One score', list.filter(tests.close).length], ['div', 'Division', list.filter(tests.div).length]] as const).map(([k, l, c]) => <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)}>{l} <i>{c}</i></button>)}</div></div>
      {shown.length ? days.map((d) => <section key={d} className="day"><h3>{weekday(d, true)}</h3><div className="scores">{shown.filter((g) => g.d === d).map((g) => <ScoreCard key={g.id} g={g} teams={teams} mine={saved.team} />)}</div></section>)
        : <p className="none">{only === 'mine' ? `${teams.find((t) => t.t === saved.team)?.nick ?? 'Your team'} had week ${cur} off.` : only === 'close' ? 'No finished game this week was within one score.' : 'No games match.'} <button type="button" className="link" onClick={() => setOnly('all')}>Show all</button></p>}
    </div>
  );
}

export function Injuries() {
  const inj = useData<Injury[]>('injuries.json'), teams = useTeams(), saved = useSaved(), man = useData<Manifest>('manifest.json');
  const [st, setSt] = useState<'all' | 'Out' | 'Doubtful' | 'Questionable'>('all'); const [tm, setTm] = useState('all');
  if (!inj || !teams.length) return <Wait />;
  const list = inj.filter((r) => (st === 'all' ? r[6] : r[6] === st) && (tm === 'all' || r[0] === tm));
  const order = [...teams].sort((a, b) => Number(b.t === saved.team) - Number(a.t === saved.team) || a.name.localeCompare(b.name));
  return (
    <div className="pg">
      <header className="pghead"><h1>Injury report</h1><p>Game status each team filed for its latest week. Data built {man ? new Date(man.built).toLocaleDateString() : ''}.</p></header>
      <div className="bar2"><div className="chips">{(['all', 'Out', 'Doubtful', 'Questionable'] as const).map((k) => <button key={k} type="button" aria-pressed={st === k} onClick={() => setSt(k)}>{k === 'all' ? 'All' : k} <i>{inj.filter((r) => (k === 'all' ? r[6] : r[6] === k)).length}</i></button>)}</div>
        <select className="find sel" aria-label="Team" value={tm} onChange={(e) => setTm(e.target.value)}><option value="all">All teams</option>{order.map((t) => <option key={t.t} value={t.t}>{t.name}</option>)}</select></div>
      <div className="injs">{order.filter((t) => list.some((r) => r[0] === t.t)).map((t) => { const l = list.filter((r) => r[0] === t.t); return (
        <section key={t.t} className="card"><header><Mark t={t} size={28} /><h2><A to={`team/${t.t}`}>{t.name}</A></h2><small>Week {l[0]?.[1]}</small></header>
          <ul className="rows">{l.map((r) => <li key={r[2] + r[3]}><span><A to={`player/${r[2]}`}><b>{r[3]}</b></A><small>{r[4]}, {r[5] ?? 'not listed'}</small></span><em className={`st ${(r[6] ?? '').toLowerCase()}`}>{r[6]}</em></li>)}</ul></section>); })}</div>
      {list.length ? null : <p className="none">Nobody listed. <button type="button" className="link" onClick={() => { setSt('all'); setTm('all'); }}>Show all</button></p>}
      <p className="fine"><Proof sources={[]} stat="nflverse injury reports. A team that has not filed for the coming week shows its last report." /></p>
    </div>
  );
}
