import { useState } from 'react';
import { A, Mark, Proof, Tabs, useTeams, Wait } from '../ui/bits';
import { Table, type TCol } from '../ui/Table';
import { Formation } from '../ui/Formation';
import { go, ord, pct, useData, useSaved, type Manifest, type Team, type TeamRow, type Use } from '../lib';
import { done, fmt, formName, kickoff, ORD, SET, standings, weekday, type Col, type FormFile, type GameRow, type Injury, type Standing, type TeamStats } from '../stats';
import { spot } from '../lib';
import { usePeople } from './Players';

const DIVS = ['NFC North', 'NFC East', 'NFC South', 'NFC West', 'AFC North', 'AFC East', 'AFC South', 'AFC West'];
const CHOSEN = ['ppg', 'oppg', 'ypg', 'oypg', 'epa', 'oepa', 'td3', 'otd3', 'tom', 'sk'];
/** Rank 1 is best, so the bar fills from the right end of the league. */
const Meter = ({ rank }: { rank: number }) => <span className="meter" aria-hidden="true"><i style={{ width: `${((33 - rank) / 32) * 100}%` }} /></span>;

// ---------------------------------------------------------------- standings
export function Standings() {
  const games = useData<GameRow[]>('games.json'), teams = useTeams(), saved = useSaved();
  const [by, setBy] = useState<'div' | 'conf' | 'all'>('div');
  if (!games || !teams.length) return <Wait />;
  const all = standings(games, teams);
  const row = (s: Standing) => teams.find((t) => t.t === s.t)!;
  const cols: TCol<Standing>[] = [
    { k: 't', label: 'Team', full: 'Team', left: true, v: (s) => row(s).name, show: (s) => <A to={`team/${s.t}`} className="who"><Mark t={row(s)} size={26} /><span><b>{row(s).name}</b></span></A> },
    { k: 'w', label: 'W', full: 'Wins', v: (s) => s.w, show: (s) => s.w }, { k: 'l', label: 'L', full: 'Losses', low: true, v: (s) => s.l, show: (s) => s.l }, { k: 'tie', label: 'T', full: 'Ties', v: (s) => s.tie, show: (s) => s.tie },
    { k: 'pct', label: 'PCT', full: 'Winning percentage', v: (s) => s.pct * 1000 + (s.pf - s.pa) / 1000, show: (s) => s.pct.toFixed(3).replace(/^0/, '') }, { k: 'pf', label: 'PF', full: 'Points for', v: (s) => s.pf, show: (s) => s.pf }, { k: 'pa', label: 'PA', full: 'Points against', low: true, v: (s) => s.pa, show: (s) => s.pa },
    { k: 'diff', label: 'DIFF', full: 'Point difference', v: (s) => s.pf - s.pa, show: (s) => <span className={s.pf > s.pa ? 'win' : s.pf < s.pa ? 'loss' : ''}>{fmt(s.pf - s.pa, 's0')}</span> },
    ...([['home', 'HOME', 'Home record'], ['away', 'AWAY', 'Away record'], ['divr', 'DIV', 'Division record'], ['confr', 'CONF', 'Conference record'], ['last5', 'LAST 5', 'Last five games']] as const).map(([k, label, full]): TCol<Standing> => ({ k, label, full, v: (s) => { const [w, l] = s[k].split('-').map(Number); return (w ?? 0) / Math.max(1, (w ?? 0) + (l ?? 0)); }, show: (s) => s[k] })),
    { k: 'streak', label: 'STRK', full: 'Streak', v: (s) => (s.streak[0] === 'W' ? 1 : -1) * Number(s.streak.slice(1) || 0), show: (s) => <span className={s.streak[0] === 'W' ? 'win' : s.streak[0] === 'L' ? 'loss' : ''}>{s.streak}</span> },
  ];
  const groups = by === 'div' ? DIVS.map((d) => [d, all.filter((s) => s.div === d)] as const) : by === 'conf' ? (['NFC', 'AFC'] as const).map((c) => [c, all.filter((s) => s.conf === c)] as const) : [['NFL', all] as const];
  return (
    <div className="pg"><header className="pghead"><h1>Standings</h1><p>Counted from final scores. Teams level on record are ordered by point difference, not the league's full tiebreakers.</p></header>
      <div className="bar2"><Tabs label="Group by" value={by} options={[['div', 'Division'], ['conf', 'Conference'], ['all', 'League']]} onChange={setBy} /></div>
      <div className={by === 'div' ? 'stand two2' : 'stand'}>{groups.map(([g, l]) => <section key={g} className="card"><header><h2>{g}</h2></header><Table key={by + g} rows={l} cols={by === 'div' ? cols.filter((c) => !['pf', 'pa', 'confr', 'tie'].includes(c.k) || (c.k === 'tie' && l.some((s) => s.tie))) : cols} sort="pct" id={(s) => s.t} mine={(s) => s.t === saved.team} /></section>)}</div></div>
  );
}

// ---------------------------------------------------------------- league team stats
export function TeamStatsPage({ group }: { group: string | undefined }) {
  const f = useData<TeamStats>('teamstats.json'), teams = useTeams(), saved = useSaved(), man = useData<Manifest>('manifest.json');
  if (!f || !teams.length) return <Wait />;
  const g = group === 'defense' ? 'Defense' : group === 'other' ? 'Other' : 'Offense';
  const list = f.cols.filter((c) => c[2] === g);
  const cols: TCol<TeamRow>[] = [
    { k: 't', label: 'Team', full: 'Team', left: true, v: (t) => t.name, show: (t) => <A to={`team/${t.t}/stats`} className="who"><Mark t={t} size={26} /><span><b>{t.name}</b><small>{t.w}-{t.l}{t.tie ? `-${t.tie}` : ''}</small></span></A> },
    ...list.map((c: Col): TCol<TeamRow> => ({ k: c[0], label: c[1], full: c[1], low: c[4] < 0, v: (t) => f.rows[t.t]?.[c[0]]?.[0] ?? null, show: (t) => fmt(f.rows[t.t]?.[c[0]]?.[0], c[3]), heat: (t) => { const r = f.rows[t.t]?.[c[0]]?.[1]; return !r || !c[4] ? null : r <= 6 ? (7 - r) / 6 : r >= 27 ? (26 - r) / 6 : null; } })),
  ];
  return (
    <div className="pg"><header className="pghead"><h1>Team stats</h1><p>All 32 through week {man?.week}. Tap a heading to sort. Green is the top six, red the bottom six.</p></header>
      <nav className="tabs" aria-label="Stat groups">{[['offense', 'Offense'], ['defense', 'Defense'], ['other', 'Turnovers and the rest']].map(([k, l]) => <A key={k} to={`teamstats/${k}`} className={(group ?? 'offense') === k ? 'on' : ''}>{l}</A>)}</nav>
      <Table key={g} rows={teams} cols={cols} sort={list[0]![0]} id={(t) => t.t} csv={`nfl-2026-team-${g.toLowerCase()}`} mine={(t) => t.t === saved.team} />
      <p className="fine"><Proof sources={[]} stat="nflverse team stats and play-by-play. Net passing yards take sacks off. Expected points and successful plays count runs and passes not wiped out by penalty." /></p></div>
  );
}

// ---------------------------------------------------------------- matchup
export function Matchup({ a, b }: { a: string | undefined; b: string | undefined }) {
  const f = useData<TeamStats>('teamstats.json'), teams = useTeams(), saved = useSaved(), games = useData<GameRow[]>('games.json');
  if (!f || !teams.length || !games) return <Wait />;
  const me = teams.find((t) => t.t === (a ?? saved.team)) ?? teams[0]!, opp = teams.find((t) => t.t === (b ?? me.next?.opp)) ?? teams.find((t) => t.t !== me.t)!;
  const pick = (label: string, v: string, set: (t: string) => void) => <select className="find sel" aria-label={label} value={v} onChange={(e) => set(e.target.value)}>{[...teams].sort((x, y) => x.name.localeCompare(y.name)).map((t) => <option key={t.t} value={t.t}>{t.name}</option>)}</select>;
  const met = games.filter((g) => (g.a === me.t && g.h === opp.t) || (g.a === opp.t && g.h === me.t));
  const pairs = (x: TeamRow, y: TeamRow) => [['Points per game', 'ppg', 'oppg'], ['Yards per play', 'ypp', 'oypp'], ['Net passing yards', 'pyg', 'opyg'], ['Yards per carry', 'ypc', 'oypc'], ['Third downs', 'td3', 'otd3'], ['Red-zone touchdowns', 'rz', 'orz'], ['Expected points per play', 'epa', 'oepa']].map(([l, o, d]) => { const fo = f.cols.find((c) => c[0] === o)!; return { l: l!, f: fo[3], o: f.rows[x.t]![o!]!, d: f.rows[y.t]![d!]! }; });
  const side = (x: TeamRow, y: TeamRow) => <section className="card"><header><Mark t={x} size={28} /><h2>When the {x.nick} have the ball</h2></header><div className="mu"><div className="mrow head"><b>{x.t} offense</b><span /><b>{y.t} defense</b></div>{pairs(x, y).map((r) => <div key={r.l} className="mrow"><b className={r.o[1] < r.d[1] ? 'better' : ''}>{fmt(r.o[0], r.f)}<small>{ord(r.o[1])}</small></b><span>{r.l}</span><b className={r.d[1] < r.o[1] ? 'better' : ''}>{fmt(r.d[0], r.f)}<small>{ord(r.d[1])}</small></b></div>)}</div></section>;
  return (
    <div className="pg"><header className="pghead"><h1>Matchup</h1><p>Two teams side by side, offense against defense. The brighter side ranks higher in the league.</p></header>
      <div className="bar2 wrap">{pick('First team', me.t, (t) => go(`matchup/${t}/${t === opp.t ? me.t : opp.t}`))}<button type="button" className="chip" onClick={() => go(`matchup/${opp.t}/${me.t}`)}>Swap</button>{pick('Second team', opp.t, (t) => go(`matchup/${t === me.t ? opp.t : me.t}/${t}`))}</div>
      <div className="stand two2">{side(me, opp)}{side(opp, me)}</div>
      <section className="card pad2"><h2>This season</h2>{met.length ? <ul className="rows">{met.map((g) => <li key={g.id}><A to={`game/${g.id}`}><span><b>Week {g.w}, {weekday(g.d)}</b><small>{done(g) ? `${g.a} ${g.as}, ${g.h} ${g.hs}` : kickoff(g)}</small></span><em>{done(g) ? 'Watch' : 'Open'}</em></A></li>)}</ul> : <p>They are not scheduled to meet in the 2026 regular season.</p>}</section>
      <p className="fine">Ranks run 1 to 32. No prediction is made here.</p></div>
  );
}

// ---------------------------------------------------------------- one team
export function Overview({ t, teams, team, use }: { t: TeamRow; teams: TeamRow[]; team: Team; use: Use }) {
  const f = useData<TeamStats>('teamstats.json'), games = useData<GameRow[]>('games.json'), inj = useData<Injury[]>('injuries.json'), all = usePeople();
  if (!f || !games || !all) return <Wait />;
  const mine = games.filter((g) => g.a === t.t || g.h === t.t), past = mine.filter(done), last = past.slice(-5).reverse(), next = mine.filter((g) => !done(g)).slice(0, 3);
  const st = standings(games, teams), me = st.find((s) => s.t === t.t)!, place = st.filter((s) => s.div === t.div).findIndex((s) => s.t === t.t) + 1;
  const top = (k: string, l: string) => { const p = [...all].filter((x) => x['team'] === t.t).sort((x, y) => Number(y[k] ?? 0) - Number(x[k] ?? 0))[0]; return p && Number(p[k]) > 0 ? <A key={k} to={`player/${p['id']}`} className="stat"><small>{l}</small><b>{Number(p[k]).toLocaleString()}</b><em>{String(p['name'])}</em></A> : null; };
  const hurt = (inj ?? []).filter((r) => r[0] === t.t && r[6]);
  const line = (g: GameRow) => { const home = g.h === t.t, o = teams.find((x) => x.t === (home ? g.a : g.h))!; const us = home ? g.hs : g.as, th = home ? g.as : g.hs; return <li key={g.id}><A to={`game/${g.id}`}>{<Mark t={o} size={28} />}<span><b>{home ? 'v' : 'at'} {o.nick}</b><small>Week {g.w}, {weekday(g.d)}</small></span><em>{us === null || th === null ? kickoff(g) : <span className={us > th ? 'win' : us < th ? 'loss' : ''}>{us > th ? 'W' : us < th ? 'L' : 'T'} {us}-{th}</span>}</em></A></li>; };
  return (
    <div>
      <section className="tilesrow five">{CHOSEN.map((k) => { const c = f.cols.find((x) => x[0] === k)!, r = f.rows[t.t]![k]!; return <A key={k} to={`team/${t.t}/stats`} className="stat"><small>{c[1]}</small><b>{fmt(r[0], c[3])}</b><em>{ord(r[1])} of 32</em><Meter rank={r[1]} /></A>; })}</section>
      <div className="cols">
        <div>
          <section className="card"><header><h2>Last five</h2><small>{ord(place)} in the {t.div}, {me.streak ? `${me.streak[0] === 'W' ? 'won' : me.streak[0] === 'L' ? 'lost' : 'tied'} ${me.streak.slice(1)}` : ''}</small></header><ul className="rows">{last.map(line)}</ul></section>
          {next.length ? <section className="card"><header><h2>Coming up</h2></header><ul className="rows">{next.map(line)}</ul></section> : null}
        </div>
        <div>
          <h2 className="gap0">Team leaders</h2><section className="tilesrow three">{[top('pyd', 'Passing yards'), top('ryd', 'Rushing yards'), top('cyd', 'Receiving yards'), top('tk', 'Tackles'), top('dsk', 'Sacks'), top('dint', 'Interceptions')]}</section>
          <section className="card"><header><h2>Most their own</h2><small>Calls they use far more than the league</small></header><ul className="rows">{use.sig.slice(0, 4).map((s) => <li key={s.label}><A to={`team/${t.t}/plays`}><span><b>{s.label}</b><small>{s.n} plays</small></span><em>{(s.p * 100).toFixed(1)}%, league {(s.lg * 100).toFixed(1)}%</em></A></li>)}</ul></section>
          <section className="card"><header><h2>Injury report</h2><small>{hurt[0] ? `Week ${hurt[0][1]}` : ''}</small></header>{hurt.length ? <ul className="rows">{hurt.map((r) => <li key={r[3]}><A to={`player/${r[2]}`}><span><b>{r[3]}</b><small>{r[4]}, {r[5]}</small></span><em className={`st ${r[6]!.toLowerCase()}`}>{r[6]}</em></A></li>)}</ul> : <p className="pad2">Nobody listed on the latest report.</p>}</section>
          <p className="fine">{team.roster.filter((p) => p.st === 'ACT' || p.st === 'INA').length} on the active roster.</p>
        </div>
      </div>
    </div>
  );
}

export function TeamSchedule({ t, teams }: { t: TeamRow; teams: TeamRow[] }) {
  const games = useData<GameRow[]>('games.json');
  if (!games) return <Wait />;
  const mine = games.filter((g) => g.a === t.t || g.h === t.t).sort((x, y) => x.d.localeCompare(y.d));
  const byW = new Map(mine.map((g) => [g.w, g])), weeks = Array.from({ length: Math.max(...games.map((g) => g.w)) }, (_, i) => i + 1);
  let w = 0, l = 0, d = 0;
  return (
    <div><h2>2026 schedule</h2><p className="fine">Open a finished game to watch every play.</p>
      <div className="card scrollx"><table className="dt sch"><thead><tr><th className="l">Week</th><th className="l">Date</th><th className="l">Opponent</th><th className="l">Result</th><th>Record</th><th className="l">Where</th></tr></thead><tbody>{weeks.map((k) => {
        const g = byW.get(k); if (!g) return <tr key={k} className="bye"><td className="l">{k}</td><td className="l" colSpan={5}>Bye</td></tr>;
        const home = g.h === t.t, o = teams.find((x) => x.t === (home ? g.a : g.h))!, us = home ? g.hs : g.as, th = home ? g.as : g.hs, fin = us !== null && th !== null;
        if (fin) { if (us > th) w++; else if (us < th) l++; else d++; }
        return <tr key={k}><td className="l">{k}</td><td className="l">{weekday(g.d)}</td><td className="l"><A to={`team/${o.t}`} className="who"><Mark t={o} size={24} /><span><b>{home ? 'v' : 'at'} {o.nick}</b></span></A></td><td className="l"><A to={`game/${g.id}`}>{fin ? <span className={us > th ? 'win' : us < th ? 'loss' : ''}>{us > th ? 'W' : us < th ? 'L' : 'T'} {us}-{th}{g.ot ? ' OT' : ''}</span> : kickoff(g)}</A></td><td>{fin ? `${w}-${l}${d ? `-${d}` : ''}` : ''}</td><td className="l">{g.st}</td></tr>; })}</tbody></table></div></div>
  );
}

export function TeamNumbers({ t }: { t: TeamRow }) {
  const f = useData<TeamStats>('teamstats.json');
  if (!f) return <Wait />;
  return <div className="cols3">{['Offense', 'Defense', 'Other'].map((g) => <section key={g} className="card"><header><h2>{g === 'Other' ? 'Turnovers and the rest' : g}</h2></header><div className="pcts">{f.cols.filter((c) => c[2] === g).map((c) => { const r = f.rows[t.t]![c[0]]!; return <A key={c[0]} to={`teamstats/${g.toLowerCase()}`} className="pct"><span>{c[1]}</span>{c[4] ? <Meter rank={r[1]} /> : <span />}<b>{fmt(r[0], c[3])}</b><em>{c[4] ? ord(r[1]) : ''}</em></A>; })}</div></section>)}</div>;
}

// ---------------------------------------------------------------- formations
export function Formations({ t }: { t: TeamRow }) {
  const f = useData<FormFile>(`ftn/${t.t}-form.json`);
  const [side, setSide] = useState<'off' | 'def'>('off');
  return (
    <div><div className="row"><div><h2>How the {t.nick} line up</h2><p className="fine">{side === 'off' ? 'Where the quarterback stands and how many backs are with him, charted on every snap. Tap one for the plays.' : 'How many men they put in the box and send after the quarterback.'}</p></div><Tabs label="Side" value={side} options={[['off', 'Offense'], ['def', 'Defense']]} onChange={setSide} /></div>
      {!f ? <Wait /> : side === 'off' ? <OffForms f={f} t={t} /> : <DefForms f={f} t={t} />}</div>
  );
}
const Pair = ({ a, b, top, label }: { a: number; b: number; top: number; label: string }) => <span className="pair" role="img" aria-label={label}><i style={{ width: `${(a / top) * 100}%` }} /><i className="lg" style={{ width: `${(b / top) * 100}%` }} /></span>;
function OffForms({ f, t }: { f: FormFile; t: TeamRow }) {
  const [on, setOn] = useState(`${f.forms[0]?.[0]}${f.forms[0]?.[1]}`);
  const r = f.forms.find((x) => `${x[0]}${x[1]}` === on) ?? f.forms[0]!;
  const key = `${r[0]}${r[1]}`, ex = f.ex[key] ?? [], who = f.who[key] ?? [], top = Math.max(...f.forms.map((x) => Math.max(x[3], x[4])));
  const thin = r[2] < 40;
  return (
    <>
      <p className="legend keyline"><span><i className="sw spot" />{t.t}</span><span><i className="sw lgsw" />League</span></p>
      <div className="formgrid">{f.forms.map((x) => { const k = `${x[0]}${x[1]}`; return <button key={k} type="button" aria-pressed={k === key} className="form card" onClick={() => setOn(k)}><Formation loc={x[0]} backs={x[1]} /><b>{formName(x[0], Math.min(3, x[1]))}</b><Pair a={x[3]} b={x[4]} top={top} label={`${pct(x[3])} of snaps, league ${pct(x[4])}`} /><small>{(x[3] * 100).toFixed(1)}% of snaps, league {(x[4] * 100).toFixed(1)}%</small></button>; })}</div>
      <section className="card formbody"><header><h2>{formName(r[0], Math.min(3, r[1]))}</h2><small>{r[2]} plays{thin ? ', too few to lean on' : ''}</small></header>
        <div className="tilesrow">{([['Pass rate', pct(r[5]), pct(r[6])], ['Yards per play', r[7].toFixed(1), r[8].toFixed(1)], ['Successful plays', pct(r[9]), pct(r[10])], ['Pre-snap motion', pct(r[12]), null], ['Play action, of passes', r[13] === null ? '—' : pct(r[13]), null], ['Expected points per play', fmt(r[11], 's2'), null]] as const).map(([l, v, lg]) => <div key={l} className="stat"><small>{l}</small><b>{v}</b><em>{lg ? `League ${lg}` : `${t.t}, 2026`}</em></div>)}</div>
        {who.length ? <p className="pad2">Ball goes to {who.map(([id, n, k], i) => <span key={id}>{i ? ', ' : ''}<A to={`player/${id}`}>{n}</A> ({k})</span>)}.</p> : null}
        <h3 className="pad2">Best plays from it</h3><ul className="rows">{ex.map((e) => <li key={`${e[0]}${e[1]}`}><A to={`game/${e[0]}/${e[1]}`}><span><b>{e[7]} yards, week {e[2]} against {e[3]}</b><small>{ORD[e[4]]} and {e[5]} at the {spot(e[6])}. {e[8]}</small></span><em>Watch</em></A></li>)}</ul></section>
      <section className="card"><header><h2>By situation</h2><small>Share of snaps from each set</small></header><div className="scrollx"><table className="dt"><thead><tr><th className="l">Situation</th><th>Plays</th>{(['U', 'S', 'P'] as const).map((k) => <th key={k}>{SET[k]}</th>)}<th>League under center</th></tr></thead><tbody>{f.sit.map(([k, l, a, b]) => <tr key={k}><td className="l">{l}</td><td>{a[0]}</td>{[1, 2, 3].map((i) => <td key={i}>{(a[0] ?? 0) < 15 ? '—' : pct(a[i] ?? 0)}</td>)}<td>{pct(b[1] ?? 0)}</td></tr>)}</tbody></table></div></section>
      <section className="card"><header><h2>Personnel, 2025</h2><small>Backs then tight ends. Published only after each season</small></header><div className="scrollx"><table className="dt"><thead><tr><th className="l">Group</th><th>Plays</th><th>Share</th><th>League</th><th>Pass rate</th><th>Yards</th><th>Success</th></tr></thead><tbody>{f.pers.map((p) => <tr key={p[0]}><td className="l"><A to={['11', '12', '13', '21', '10', '22'].includes(p[0]) ? `personnel/p${p[0]}` : 'playbook/personnel'}>{p[0]} personnel</A></td><td>{p[1]}</td><td>{pct(p[2])}</td><td>{pct(p[3])}</td><td>{pct(p[4])}</td><td>{p[5].toFixed(1)}</td><td>{pct(p[6])}</td></tr>)}</tbody></table></div></section>
      <p className="fine"><Proof sources={[]} stat="Quarterback location and backfield count: FTN Data via nflverse, 2026. Personnel: nflverse participation, 2025. Receiver alignment is not charted in open data, so the drawings space receivers by rule of thumb." /></p>
    </>
  );
}
function DefForms({ f, t }: { f: FormFile; t: TeamRow }) {
  const bt = Math.max(...f.box.map((r) => Math.max(r[2]!, r[3]!)), 0.01), rt = Math.max(...f.rush.map((r) => Math.max(r[2]!, r[3]!)), 0.01);
  return (
    <><p className="legend keyline"><span><i className="sw spot" />{t.t}</span><span><i className="sw lgsw" />League</span></p>
      <div className="stand two2">
        <section className="card"><header><h2>Men in the box</h2><small>All snaps</small></header><div className="scrollx"><table className="dt"><thead><tr><th className="l">Box</th><th>Plays</th><th className="l">Share</th><th /><th>Yards allowed</th><th>Success allowed</th></tr></thead><tbody>{f.box.map((r) => <tr key={r[0]}><td className="l">{r[0] === 5 ? '5 or fewer' : r[0] === 8 ? '8 or more' : r[0]}</td><td>{r[1]}</td><td className="l wide"><Pair a={r[2]!} b={r[3]!} top={bt} label={`${pct(r[2]!)}, league ${pct(r[3]!)}`} /></td><td>{pct(r[2]!)}</td><td>{r[4]!.toFixed(1)}</td><td>{pct(r[5]!)}</td></tr>)}</tbody></table></div></section>
        <section className="card"><header><h2>Pass rushers</h2><small>Dropbacks</small></header><div className="scrollx"><table className="dt"><thead><tr><th className="l">Rushers</th><th>Plays</th><th className="l">Share</th><th /><th>Expected points</th><th>Success allowed</th></tr></thead><tbody>{f.rush.map((r) => <tr key={r[0]}><td className="l">{r[0] === 3 ? '3 or fewer' : r[0] === 6 ? '6 or more' : r[0]}</td><td>{r[1]}</td><td className="l wide"><Pair a={r[2]!} b={r[3]!} top={rt} label={`${pct(r[2]!)}, league ${pct(r[3]!)}`} /></td><td>{pct(r[2]!)}</td><td>{fmt(r[4], 's2')}</td><td>{pct(r[5]!)}</td></tr>)}</tbody></table></div></section></div>
      <p className="links"><A to={`team/${t.t}/plays`}>Calls that are theirs</A><A to={`team/${t.t}/identity`}>Coverage shares, 2025</A><A to="playbook/front">Fronts in the playbook</A></p>
      <p className="fine"><Proof sources={[]} stat="FTN Data via nflverse, 2026. Coverage is published only after the season, so the coverage page shows 2025." /></p></>
  );
}
