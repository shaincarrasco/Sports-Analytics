import { A, Mark, useTeams, Wait } from '../ui/bits';
import { BEARS, KINDS, NODES, what } from '../nodes';
import { MODES } from '../quiz/gen';
import { dueKeys } from '../quiz/Runner';
import { ord, pct, streak, today, useData, useSaved, type Charting, type League, type Manifest, type Team } from '../lib';
import { done, kickoff, lastPlayed, thisWeek, weekday, winner, type GameRow } from '../stats';
import { ScoreCard } from './Games';
import { rec } from './Teams';
import { thumb } from './NodePage';

const dayNo = (): number => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
export function Today() {
  const saved = useSaved(), teams = useTeams(), games = useData<GameRow[]>('games.json');
  const me = teams.find((t) => t.t === saved.team), opp = teams.find((t) => t.t === me?.next?.opp);
  const och = useData<Charting>(opp ? `ftn/${opp.t}.json` : null), lg = useData<League>('ftn/league.json'), mine = useData<Team>(`team/${saved.team}.json`), man = useData<Manifest>('manifest.json');
  if (!me || !games) return <Wait />;
  const n = dayNo();
  const lessons = NODES.filter((x) => ['pass', 'run', 'formation', 'coverage', 'route', 'front'].includes(x.kind) && x.claims.length);
  const lesson = lessons[(n * 7) % Math.max(1, lessons.length)], rule = NODES.filter((x) => x.kind === 'rule')[n % Math.max(1, NODES.filter((x) => x.kind === 'rule').length)];
  const nums = Object.keys(mine?.numbers ?? {}).map(Number), num = saved.team === 'CHI' ? (BEARS?.retired[n % BEARS.retired.length]?.num ?? 34) : nums[n % Math.max(1, nums.length)] ?? 1;
  const ret = saved.team === 'CHI' ? BEARS?.retired.find((r) => r.num === num) : undefined;
  const ev = saved.team === 'CHI' ? BEARS?.timeline[(n * 11) % (BEARS?.timeline.length ?? 1)] : undefined;
  const due = dueKeys().length, did = saved.log[today()] ?? 0;
  const odd = och && lg ? [...lg.offDefs.map((d) => [d, och.off[d[0]], 'offense'] as const), ...lg.defDefs.map((d) => [d, och.def[d[0]], 'defense'] as const)].flatMap(([d, m, side]) => { const y = m?.['2026'] ? '2026' : '2025', x = m?.[y]; return x && d[2] === 'pct' ? [{ label: d[1], side, y, v: x[0], l: x[1], rank: x[2] }] : []; }).sort((a, b) => Math.abs(b.rank - 16.5) - Math.abs(a.rank - 16.5)).slice(0, 5) : [];
  const groups = ['On the field', 'Calls', 'People', 'History', 'Rules'] as const;
  const level = (g: string): { v: number; n: number } => { const l = MODES.filter((m) => m.group === g).map((m) => saved.skill[m.id]).filter((x): x is [number, number] => !!x); const k = l.reduce((a, b) => a + b[1], 0); return { v: k ? l.reduce((a, b) => a + b[0] * b[1], 0) / k : 0, n: k }; };
  const role = (g: string): string => { const { v, n: k } = level(g); return k < 5 ? 'Not graded yet' : v > 0.88 && k > 30 ? 'All-Pro' : v > 0.72 && k > 15 ? 'Starter' : v > 0.5 ? 'Backup' : 'Practice squad'; };
  const wk = thisWeek(games), lw = lastPlayed(games), now = games.filter((g) => g.w === wk), before = games.filter((g) => g.w === lw && done(g));
  const isMine = (g: GameRow): boolean => g.a === me.t || g.h === me.t;
  const next = games.find((g) => isMine(g) && !done(g)), lastMine = [...games].reverse().find((g) => isMine(g) && done(g) && g.pl);
  const date = new Date();
  const lo = lastMine ? teams.find((t) => t.t === (lastMine.a === me.t ? lastMine.h : lastMine.a)) : undefined;
  const first = (a: GameRow, b: GameRow): number => Number(isMine(b)) - Number(isMine(a)) || a.d.localeCompare(b.d) || (a.tm ?? '').localeCompare(b.tm ?? '');
  const tv = (t: typeof me) => <A to={`team/${t.t}`} className="bt"><Mark t={t} size={60} /><b>{t.nick}</b><small>{rec(t)}</small></A>;
  return (
    <div className="pg todaypage">
      <header className="pghead hero"><div><h1>{date.toLocaleDateString(undefined, { weekday: 'long' })}</h1><p>{date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}, week {wk}</p></div><A to="games" className="btn ghost">Full scoreboard</A></header>
      <div className="cols even">
        <div>
          {next && opp ? <section className="card bigcard"><header><small>Your next game</small><b>{weekday(next.d)}, {kickoff(next)}</b></header><div className="bts">{tv(teams.find((t) => t.t === next.a)!)}<A to={`game/${next.id}`} className="vsmark"><span>at</span><small>{next.st}</small></A>{tv(teams.find((t) => t.t === next.h)!)}</div><p className="links"><A to={`matchup/${next.a}/${next.h}`}>Matchup</A><A to={`team/${opp.t}/formations`}>{opp.nick} formations</A><A to={`team/${opp.t}/plays`}>{opp.nick} plays</A></p></section>
            : <section className="card bigcard"><header><small>Your team</small></header><div className="bts">{tv(me)}</div></section>}
          {lastMine && lo ? <A to={`game/${lastMine.id}`} className="card watch"><Mark t={lo} size={40} /><span><b>Watch the last one, play by play</b><small>Week {lastMine.w}, {lastMine.h === me.t ? 'v' : 'at'} {lo.nick}: {winner(lastMine) === me.t ? 'won' : winner(lastMine) ? 'lost' : 'tied'} {lastMine.h === me.t ? `${lastMine.hs}-${lastMine.as}` : `${lastMine.as}-${lastMine.hs}`}</small></span><em>Watch</em></A> : null}
          <div className="bar2"><h2>Week {lw} results</h2><A to={`games/${lw}`}>All {before.length}</A></div>
          <div className="scores half">{[...before].sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || Math.abs((a.as ?? 0) - (a.hs ?? 0)) - Math.abs((b.as ?? 0) - (b.hs ?? 0))).slice(0, 6).map((g) => <ScoreCard key={g.id} g={g} teams={teams} mine={me.t} />)}</div>
        </div>
        <div>
          <div className="bar2 gap0"><h2>Week {wk}</h2><A to={`games/${wk}`}>All {now.length}</A></div>
          <section className="card"><ul className="rows slate">{[...now].sort(first).slice(0, 8).map((g) => { const a = teams.find((t) => t.t === g.a)!, h = teams.find((t) => t.t === g.h)!; return <li key={g.id}><A to={`game/${g.id}`}><span className="duo">{[a, h].map((t) => <span key={t.t}><Mark t={t} size={24} /><b>{t.nick}</b><small>{rec(t)}</small></span>)}</span><em><b>{done(g) ? `${g.as}-${g.hs}` : kickoff(g)}</b><small>{weekday(g.d)}</small></em></A></li>; })}</ul></section>
          {odd.length && opp ? <section className="card"><header><h2>Scouting the {opp.nick}</h2><small>Furthest from the league</small></header><ul className="rows">{odd.map((o) => <li key={o.label}><A to={`team/${opp.t}/identity`}><span><b>{o.label}</b><small>{o.side}, {o.y}</small></span><em><b>{pct(o.v)}</b><small>{ord(o.rank)}, league {pct(o.l)}</small></em></A></li>)}</ul></section> : null}
        </div>
      </div>
      <div className="bar2"><h2>Learn something</h2><A to="playbook">Playbook</A></div>
      <div className="learn">
        <A to="drill/daily" className="card go"><small>Daily drill</small><b>{did >= 10 ? 'Run another script' : 'Run the opening script'}</b><em>10 questions{due ? `, ${due} due for review` : ''}. {streak(saved.log)} day streak, {did} answered today.</em></A>
        {lesson ? <A to={`${lesson.kind}/${lesson.id}`} className="card">{thumb(lesson)}<small>Today's page</small><b>{lesson.title}</b><em>{what(lesson)}</em></A> : null}
        <A to={`team/${saved.team}/numbers/${num}`} className="card"><span className="jersey">{num}</span><small>Number of the day</small><b>{ret ? ret.name : `Who wore ${num}?`}</b><em>{ret ? `${ret.pos}, ${ret.years}. ${ret.note ?? ''}` : 'Open the wall.'}</em></A>
        {ev ? <A to="almanac/timeline" className="card"><span className="jersey">{ev.year}</span><small>Bears history</small><b>{ev.title}</b><em>{ev.text}</em></A> : null}
        {rule ? <A to={`rule/${rule.id}`} className="card"><small>Rule to know</small><b>{rule.title}</b><em>{what(rule)}</em></A> : null}
      </div>
      <div className="bar2"><h2>Your depth chart</h2><small className="fine">Answer five in a group to get listed</small></div>
      <div className="depthrow">{groups.map((g) => { const { v, n: k } = level(g); return <A key={g} to={`drill/group-${encodeURIComponent(g)}`} className="card"><b>{g}</b><span className="bar"><i style={{ width: `${k < 5 ? 0 : v * 100}%` }} /></span><em>{role(g)}</em><small>{k} answered</small></A>; })}</div>
      <section className="jumpgrid"><div className="chipsrow">{KINDS.map((k) => <A key={k.kind} to={`playbook/${k.kind}`} className="chip">{k.title}</A>)}</div></section>
      <p className="fine credit">Data through week {man?.week}, built {man ? new Date(man.built).toLocaleDateString() : ''}. Play-by-play from nflverse. Charting by FTN Data via nflverse, CC-BY-SA 4.0.</p>
    </div>
  );
}
