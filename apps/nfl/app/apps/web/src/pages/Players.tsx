import { useMemo, useState } from 'react';
import { A, Mark, Proof, useTeams, Wait } from '../ui/bits';
import { Table, type TCol } from '../ui/Table';
import { ROLE_TITLE, NOTES } from '../nodes';
import { accent, ord, pct, useData, useSaved, type Manifest, type Team, type Use } from '../lib';
import { boardFor, BOARDS, fmt, people, percentile, rating, type Board, type GameRow, type Injury, type P, type PlayerLog, type StatsFile } from '../stats';

export function usePeople(): P[] | undefined { const f = useData<StatsFile>('stats.json'); return useMemo(() => (f ? people(f) : undefined), [f]); }
const str = (p: P, k: string): string => String(p[k] ?? '');
const DEFPOS: [string, string[]][] = [['Line', ['DE', 'DT', 'NT', 'DL', 'EDGE']], ['Linebackers', ['LB', 'ILB', 'MLB', 'OLB']], ['Secondary', ['CB', 'NB', 'DB', 'S', 'FS', 'SS']]];
const inBoard = (b: Board, p: P): boolean => (b.pos.length ? b.pos.includes(str(p, 'pos')) : Number(p['tk'] ?? 0) > 0 && !['QB', 'RB', 'WR', 'TE', 'K', 'P', 'T', 'G', 'C', 'OT', 'OG', 'FB', 'LS'].includes(str(p, 'pos')));

export function Players({ board }: { board: string | undefined }) {
  const all = usePeople(), teams = useTeams(), man = useData<Manifest>('manifest.json'), saved = useSaved();
  const b = BOARDS.find((x) => x.id === board) ?? BOARDS[0]!;
  const [q, setQ] = useState(''), [tm, setTm] = useState('all'), [pos, setPos] = useState('all'), [everyone, setEveryone] = useState(false);
  if (!all || !man || !teams.length) return <Wait />;
  const pool = all.filter((p) => inBoard(b, p) && b.stats.some((s) => (s.v(p) ?? 0) !== 0));
  const qual = pool.filter((p) => b.floor(p, man.week));
  const dpos = DEFPOS.find(([k]) => k === pos)?.[1];
  const opts = b.id === 'defense' ? DEFPOS.map(([k]) => k) : [...new Set(qual.map((p) => str(p, 'pos')))].sort();
  const rows = (everyone || q ? pool : qual).filter((p) => (tm === 'all' || p['team'] === tm) && (pos === 'all' || (dpos ? dpos.includes(str(p, 'pos')) : p['pos'] === pos)) && str(p, 'name').toLowerCase().includes(q.trim().toLowerCase()));
  const vals = new Map(b.stats.map((s) => [s.k, qual.map((p) => s.v(p)).filter((v): v is number => v !== null)]));
  const cols: TCol<P>[] = [
    { k: 'name', label: 'Player', full: 'Player', left: true, v: (p) => str(p, 'name'), show: (p) => { const t = teams.find((x) => x.t === p['team']); return <A to={`player/${p['id']}`} className="who">{t ? <Mark t={t} size={24} /> : null}<span><b>{str(p, 'name')}</b><small>{str(p, 'pos')}, {str(p, 'team')}</small></span></A>; } },
    { k: 'gp', label: 'G', full: 'Games', v: (p) => Number(p['gp']), show: (p) => String(p['gp']) },
    ...b.stats.map((s): TCol<P> => ({ k: s.k, label: s.short, full: s.label, v: s.v, show: (p) => fmt(s.v(p), s.f), ...(s.dir === -1 ? { low: true } : {}), heat: (p) => { const v = s.v(p), l = vals.get(s.k)!; if (v === null || s.dir === 0 || !b.floor(p, man.week) || l.length < 12) return null; const r = percentile(v, l, s.dir === -1 ? -1 : 1); return r >= 80 ? (r - 70) / 30 : r <= 20 ? (r - 30) / 30 : null; } })),
  ];
  return (
    <div className="pg">
      <header className="pghead"><h1>Players</h1><p>{all.length.toLocaleString()} players with a stat in 2026, through week {man.week}. Tap a heading to sort.</p></header>
      <nav className="tabs" aria-label="Stat groups">{BOARDS.map((x) => <A key={x.id} to={`players/${x.id}`} className={x.id === b.id ? 'on' : ''}>{x.title}</A>)}</nav>
      <div className="bar2 wrap"><input className="find" placeholder="Find a player" aria-label="Find a player" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="find sel" aria-label="Team" value={tm} onChange={(e) => setTm(e.target.value)}><option value="all">All teams</option><option value={saved.team}>My team</option>{[...teams].sort((x, y) => x.name.localeCompare(y.name)).map((t) => <option key={t.t} value={t.t}>{t.name}</option>)}</select>
        {opts.length > 1 ? <select className="find sel" aria-label="Position" value={opts.includes(pos) ? pos : 'all'} onChange={(e) => setPos(e.target.value)}><option value="all">All positions</option>{opts.map((o) => <option key={o}>{o}</option>)}</select> : null}
        <div className="chips"><button type="button" aria-pressed={!everyone} onClick={() => setEveryone(false)}>Qualified <i>{qual.length}</i></button><button type="button" aria-pressed={everyone} onClick={() => setEveryone(true)}>Everyone <i>{pool.length}</i></button></div></div>
      {rows.length ? <Table key={b.id} rows={rows} cols={cols} sort={b.sort} id={(p) => str(p, 'id')} csv={`nfl-2026-${b.id}`} mine={(p) => p['team'] === saved.team} /> : <p className="none">Nobody matches. <button type="button" className="link" onClick={() => { setQ(''); setTm('all'); setPos('all'); setEveryone(true); }}>Show everyone</button></p>}
      <p className="fine">Qualified means {b.floorText}. Green is the top fifth of qualified players, red the bottom fifth. <Proof sources={[]} stat="nflverse weekly stats, regular season. Depth, separation, time to throw and over-expected numbers come from Next Gen Stats through nflverse, which lists only players with enough attempts." /></p>
    </div>
  );
}

const SIDES = ['Left', 'Middle', 'Right'], DEP = ['Behind the line', '0 to 9 yards', '10 to 19 yards', '20 or more'], LANES = ['Left end', 'Left tackle', 'Left guard', 'Middle', 'Right guard', 'Right tackle', 'Right end'];
function Grid({ g, noun }: { g: number[][][]; noun: string }) {
  const [on, setOn] = useState<string | null>(null);
  const tot = g.flat().reduce((s, c) => s + (c[0] ?? 0), 0), top = Math.max(1, ...g.flat().map((c) => c[0] ?? 0));
  const sel = on ? g[Number(on[0])]?.[Number(on[1])] : undefined;
  return <div className="pgrid">{[3, 2, 1, 0].map((r) => <div key={r} className="trow"><span>{DEP[r]}</span>{[0, 1, 2].map((c) => { const x = g[r]?.[c] ?? [0, 0, 0, 0]; const k = `${r}${c}`; return <button key={c} type="button" aria-pressed={on === k} style={{ '--a': (x[0] ?? 0) / top * 0.85 } as React.CSSProperties} aria-label={`${DEP[r]}, ${SIDES[c]}: ${x[0]} ${noun}`} onClick={() => setOn(on === k ? null : k)}>{x[0]}</button>; })}</div>)}<div className="trow foot"><span />{SIDES.map((s) => <b key={s}>{s}</b>)}</div>
    <p className="caption" aria-live="polite">{sel && on ? `${DEP[Number(on[0])]}, ${SIDES[Number(on[1])]?.toLowerCase()}: ${sel[0]} ${noun}, ${sel[1]} caught for ${sel[2]} yards${sel[3] ? ` and ${sel[3]} ${sel[3] === 1 ? 'touchdown' : 'touchdowns'}` : ''}.` : `${tot} ${noun} with a recorded depth and side. Tap a box.`}</p></div>;
}
function Lanes({ r }: { r: number[][] }) {
  const top = Math.max(1, ...r.map((x) => x[0] ?? 0)); const [on, setOn] = useState<number | null>(null); const x = on === null ? undefined : r[on];
  return <div><div className="lanes">{r.map((l, i) => <button key={LANES[i]} type="button" aria-pressed={on === i} aria-label={`${LANES[i]}: ${l[0]} carries`} onClick={() => setOn(on === i ? null : i)}><span className="col"><i style={{ height: `${((l[0] ?? 0) / top) * 100}%` }} /></span><b>{l[0]}</b></button>)}</div><div className="lanes names">{LANES.map((n) => <span key={n}>{n}</span>)}</div><p className="caption" aria-live="polite">{x && on !== null ? `${LANES[on]}: ${x[0]} carries, ${x[1]} yards${x[0] ? `, ${((x[1] ?? 0) / (x[0] ?? 1)).toFixed(1)} each` : ''}${x[2] ? `, ${x[2]} touchdowns` : ''}.` : 'Carries by lane. Tap a bar.'}</p></div>;
}

const LOGCOLS: Record<string, [string, string][]> = {
  passing: [['cmp', 'CMP'], ['att', 'ATT'], ['pyd', 'YDS'], ['ptd', 'TD'], ['int', 'INT'], ['sk', 'SK'], ['car', 'CAR'], ['ryd', 'RYDS'], ['pepa', 'EPA']], rushing: [['car', 'CAR'], ['ryd', 'YDS'], ['rtd', 'TD'], ['tgt', 'TGT'], ['rec', 'REC'], ['cyd', 'RYDS'], ['ctd', 'RTD'], ['repa', 'EPA']],
  receiving: [['tgt', 'TGT'], ['rec', 'REC'], ['cyd', 'YDS'], ['ctd', 'TD'], ['air', 'AIR'], ['yac', 'YAC'], ['car', 'CAR'], ['cepa', 'EPA']], defense: [['tk', 'TKL'], ['tfl', 'TFL'], ['dsk', 'SACK'], ['hit', 'QBH'], ['dint', 'INT'], ['pd', 'PD'], ['ff', 'FF']], kicking: [['fgm', 'FGM'], ['fga', 'FGA'], ['xpm', 'XPM'], ['xpa', 'XPA'], ['pta', 'PUNTS'], ['pty', 'PYDS']],
};
export function PlayerPage({ id }: { id: string }) {
  const all = usePeople(), teams = useTeams(), man = useData<Manifest>('manifest.json'), games = useData<GameRow[]>('games.json'), inj = useData<Injury[]>('injuries.json');
  const p = all?.find((x) => x['id'] === id);
  const hurt = inj?.find((r) => r[2] === id);
  const idx = useData<[string, string, number | null, string, string][]>('players.json'), listed = idx?.find((r) => r[4] === id);
  const tid = p ? str(p, 'team') : hurt?.[0] ?? listed?.[1];
  const logs = useData<Record<string, PlayerLog>>(tid ? `logs/${tid}.json` : null), team = useData<Team>(tid ? `team/${tid}.json` : null), use = useData<Use>(tid ? `ftn/${tid}-use.json` : null);
  if (!all || !teams.length || !man || !games || !idx) return <Wait />;
  const bio = team?.roster.find((r) => r.id === id);
  const t = teams.find((x) => x.t === tid);
  if (!p && !hurt && !listed) return <div className="pad"><h1>No stats for this player</h1><p>Nothing recorded in 2026. <A to="players">All players</A></p></div>;
  const name = p ? str(p, 'name') : hurt?.[3] ?? listed![0], pos = bio?.pos ?? (p ? str(p, 'pos') : hurt?.[4] ?? listed![3]);
  const b = boardFor(pos), log = logs?.[id];
  const qual = all.filter((x) => inBoard(b, x) && b.floor(x, man.week)), isQ = p ? qual.includes(p) : false;
  const age = bio?.born ? Math.floor((Date.now() - Date.parse(bio.born)) / 31557600000) : null;
  const jobs = use?.roles.flatMap((r) => r.who.filter((w) => w.name === name).map((w) => ({ r, w }))) ?? [], says = (NOTES[tid ?? '']?.roles ?? []).filter((x) => x.player === name);
  const lc = LOGCOLS[b.id] ?? [];
  const big = p ? b.stats.filter((s) => s.v(p) !== null && (s.v(p) !== 0 || s.k === b.sort)).slice(0, 8) : [];
  return (
    <div className="pg player">
      <header className="card phead" style={{ '--tc': t ? accent(t.c1, t.c2) : undefined } as React.CSSProperties}>{t ? <Mark t={t} size={72} /> : null}<div><h1>{name}</h1><p>{[bio?.n !== null && bio?.n !== undefined ? `No. ${bio.n}` : null, pos].filter(Boolean).join(', ')}{t ? <>, <A to={`team/${t.t}`}>{t.name}</A></> : null}</p>
        <p className="fine">{[age ? `${age} years old` : null, bio?.ht ? `${Math.floor(Number(bio.ht) / 12)}-${Number(bio.ht) % 12}, ${bio.wt} lb` : null, bio?.col ?? null, bio?.rd ? `Round ${bio.rd}, pick ${bio.pk}, ${bio.dy}` : bio ? 'Undrafted' : null].filter(Boolean).join('. ')}</p></div>
        {hurt?.[6] ? <em className={`st ${hurt[6].toLowerCase()}`}>{hurt[6]}: {hurt[5]?.toLowerCase()}, week {hurt[1]}</em> : null}</header>
      {p ? <section className="tilesrow">{big.map((s) => { const v = s.v(p)!, vals = qual.map((x) => s.v(x)).filter((x): x is number => x !== null); const rank = isQ ? 1 + vals.filter((x) => (s.dir === -1 ? x < v : x > v)).length : null; return <div key={s.k} className="stat"><small>{s.label}</small><b>{fmt(v, s.f)}</b><em>{rank && s.dir !== 0 ? `${ord(rank)} of ${vals.length}` : `${p['gp']} games`}</em></div>; })}</section> : <p className="none">No counted stats in 2026. Linemen rarely have any.</p>}
      <div className="cols">
        <div>
          {log?.log.length ? <section className="card"><header><h2>Game log</h2><small>Tap a game to open it</small></header><div className="scrollx"><table className="dt"><thead><tr><th className="l">Week</th><th className="l">Opponent</th><th className="l">Result</th>{lc.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead><tbody>{[...log.log].reverse().map(([gid, w, tm, opp, st]) => { const g = games.find((x) => x.id === gid); const home = g?.h === tm, us = g ? (home ? g.hs : g.as) : null, th = g ? (home ? g.as : g.hs) : null; return <tr key={gid}><td className="l"><A to={`game/${gid}/box`}>{w}</A></td><td className="l"><A to={`game/${gid}/box`}>{home ? 'v' : 'at'} {opp}</A></td><td className="l">{us === null || th === null ? '' : <span className={us > th ? 'win' : us < th ? 'loss' : ''}>{us > th ? 'W' : us < th ? 'L' : 'T'} {us}-{th}</span>}</td>{lc.map(([k]) => <td key={k}>{st[k] ?? (k === 'pepa' || k === 'repa' || k === 'cepa' ? '—' : 0)}</td>)}</tr>; })}</tbody></table></div></section> : null}
          {log?.best.length ? <section className="card"><header><h2>Biggest plays</h2><small>Tap one to watch it</small></header><ul className="rows">{log.best.map((x) => <li key={`${x[0]}${x[1]}`}><A to={`game/${x[0]}/${x[1]}`}><span><b>{x[4]} yards, week {x[2]} against {x[3]}</b><small>{x[5]}</small></span><em>Watch</em></A></li>)}</ul></section> : null}
        </div>
        <div>
          {p && isQ ? <section className="card"><header><h2>Against the league</h2><small>{qual.length} qualified</small></header><div className="pcts">{b.stats.filter((s) => s.v(p) !== null && s.dir !== 0).map((s) => { const v = s.v(p)!, r = percentile(v, qual.map((x) => s.v(x)).filter((x): x is number => x !== null), s.dir === -1 ? -1 : 1); return <div key={s.k} className="pct" title={`${s.label}: better than ${r}% of qualified players`}><span>{s.label}</span><span className="bar"><i style={{ width: `${r}%` }} /></span><b>{fmt(v, s.f)}</b><em>{ord(r)}</em></div>; })}</div><p className="fine padb">Percentile among qualified players. Qualified means {b.floorText}.</p></section> : p ? <p className="fine">Below {b.floorText}, so no league percentiles.</p> : null}
          {log?.map.thr ? <section className="card pad2"><h2>Where the throws go</h2><Grid g={log.map.thr} noun="throws" /></section> : null}
          {log?.map.tgt ? <section className="card pad2"><h2>Where the targets come</h2><Grid g={log.map.tgt} noun="targets" /></section> : null}
          {log?.map.run ? <section className="card pad2"><h2>Where the runs go</h2><Lanes r={log.map.run} /></section> : null}
          {jobs.length || says.length ? <section className="card pad2"><h2>His jobs</h2><ul className="plain">{jobs.map(({ r, w }) => <li key={r.id}><A to={`team/${tid}/roles/${r.id}`}>{r.title}</A><small> {w.stat}</small></li>)}{says.map((x) => <li key={x.role}>{ROLE_TITLE[x.role] ?? x.role}. {x.text} <Proof sources={x.sources} /></li>)}</ul></section> : null}
          {p && b.id === 'passing' && rating(p) !== null ? <p className="fine">Rating is the NFL formula. {pct(Number(p['cmp']) / Math.max(1, Number(p['att'])))} completed.</p> : null}
        </div>
      </div>
    </div>
  );
}
