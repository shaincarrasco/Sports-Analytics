import { useState } from 'react';
import { A, Drawer, Mark, Proof, Tabs, useTeams, Wait } from '../ui/bits';
import { BEARS, NOTES, ROLE_TITLE } from '../nodes';
import { Plays, Roles } from './Usage';
import { Formations, Overview, TeamNumbers, TeamSchedule } from './TeamHub';
import { ord, pct, save, SIT, spot, useData, useSaved, type Charting, type League, type Manifest, type Metric, type Player, type PlayRow, type Team, type TeamRow, type Use } from '../lib';

export const cap = (f: string): string => (f === 'rpo' ? 'Run-pass option' : `${f[0]?.toUpperCase() ?? ''}${f.slice(1)}`);
const DIVS = ['NFC North', 'NFC East', 'NFC South', 'NFC West', 'AFC North', 'AFC East', 'AFC South', 'AFC West'];
export const rec = (t: TeamRow): string => `${t.w}-${t.l}${t.tie ? `-${t.tie}` : ''}`;
export const niceDate = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function Teams() {
  const teams = useTeams();
  const mine = useSaved().team;
  if (!teams.length) return <Wait />;
  return (
    <div className="pg">
      <header className="pghead"><h1>Teams</h1><p>All 32. Yours is marked.</p></header>
      <div className="divs">{DIVS.map((d) => (
        <section key={d}><h2>{d}</h2>{teams.filter((t) => t.div === d).sort((a, b) => b.w - a.w || a.l - b.l || b.pf - b.pa - a.pf + a.pa).map((t) => (
          <A key={t.t} to={`team/${t.t}`} className={`teamrow ${t.t === mine ? 'mine' : ''}`}><Mark t={t} /><span><b>{t.name}</b><small>{t.coach}</small></span><strong>{rec(t)}</strong></A>))}</section>))}</div>
    </div>
  );
}

/** Main tabs, each with the pages under it. The first page is where the tab lands. */
const TABS: [string, [string, string][]][] = [['Overview', [['overview', 'Overview']]], ['Schedule', [['schedule', 'Schedule']]], ['Roster', [['roster', 'Roster'], ['depth', 'Depth chart'], ['numbers', 'Numbers']]], ['Stats', [['stats', 'Team stats'], ['throws', 'Throws and runs'], ['identity', 'Identity']]], ['Formations', [['formations', 'Formations']]], ['Plays', [['plays', 'Their plays'], ['calls', 'Call sheet'], ['roles', 'Roles']]], ['History', [['seasons', 'Seasons'], ['draft', 'Draft']]]];
export function TeamPage({ id, tab, arg }: { id: string; tab: string | undefined; arg: string | undefined }) {
  const teams = useTeams(), saved = useSaved();
  const t = teams.find((x) => x.t === id);
  const team = useData<Team>(`team/${id}.json`), ch = useData<Charting>(`ftn/${id}.json`), lg = useData<League>('ftn/league.json'), man = useData<Manifest>('manifest.json'), use = useData<Use>(`ftn/${id}-use.json`);
  const [who, setWho] = useState<Player | null>(null);
  if (!teams.length) return <Wait />;
  if (!t) return <div className="pad"><h1>No team called {id}</h1><p><A to="teams">All teams</A></p></div>;
  const cur = tab ?? 'overview';
  const group = TABS.find(([, l]) => l.some(([k]) => k === cur)) ?? TABS[0]!;
  const byName = new Map(team?.roster.map((p) => [p.name, p]));
  const open = (name: string): void => { const p = byName.get(name); if (p) setWho(p); };
  return (
    <div className="team">
      <header className="card thead">
        <Mark t={t} size={72} />
        <div><h1>{t.name}</h1><p>{rec(t)}, {t.div}. Head coach {t.coach}.</p>
          <p>{t.next ? <>Next: {t.next.home ? 'home to' : 'at'} <A to={`team/${t.next.opp}`}>{teams.find((x) => x.t === t.next?.opp)?.nick ?? t.next.opp}</A>, {niceDate(t.next.d)}</> : null}</p></div>
        {saved.team === id ? <span className="yours">Your team</span> : <button type="button" className="btn" onClick={() => save({ team: id })}>Make this my team</button>}
      </header>
      <nav className="tabs" aria-label="Team pages">{TABS.map(([l, ps]) => <A key={l} to={`team/${id}/${ps[0]![0]}`} className={group[0] === l ? 'on' : ''}>{l}</A>)}</nav>
      {group[1].length > 1 ? <nav className="jump" aria-label={group[0]}>{group[1].map(([k, l]) => <A key={k} to={`team/${id}/${k}`} className={cur === k ? 'on' : ''}>{l}</A>)}</nav> : null}
      <div className="tbody">
        {!team || !ch || !lg || !use ? <Wait />
          : cur === 'overview' ? <Overview t={t} teams={teams} team={team} use={use} />
          : cur === 'stats' ? <TeamNumbers t={t} />
          : cur === 'formations' ? <Formations key={id} t={t} />
          : cur === 'plays' ? <Plays use={use} t={t} open={open} team={team} />
          : cur === 'roles' ? <Roles key={arg ?? ''} use={use} t={t} open={open} arg={arg} />
          : cur === 'calls' ? <Calls ch={ch} lg={lg} t={t} week={man?.week ?? 0} arg={arg} />
            : cur === 'identity' ? <Identity ch={ch} lg={lg} t={t} />
              : cur === 'throws' ? <Throws ch={ch} lg={lg} week={man?.week ?? 0} />
                : cur === 'depth' ? <Depth team={team} open={open} />
                  : cur === 'roster' ? <Roster team={team} onPick={setWho} />
                    : cur === 'numbers' ? <Numbers team={team} arg={arg} open={open} />
                      : cur === 'schedule' ? <TeamSchedule t={t} teams={teams} />
                        : cur === 'seasons' ? <Seasons team={team} />
                          : <Draft team={team} />}
      </div>
      {who ? <PlayerCard p={who} team={team} id={id} use={use} onClose={() => setWho(null)} /> : null}
    </div>
  );
}

function PlayerCard({ p, team, id, use, onClose }: { p: Player; team: Team | undefined; id: string; use: Use | undefined; onClose: () => void }) {
  const jobs = use?.roles.flatMap((r) => r.who.filter((w) => w.name === p.name).map((w) => ({ r, w }))) ?? [];
  const says = (NOTES[id]?.roles ?? []).filter((n) => n.player === p.name);
  const age = p.born ? Math.floor((Date.now() - Date.parse(p.born)) / 31557600000) : null;
  const ht = p.ht ? `${Math.floor(Number(p.ht) / 12)}-${Number(p.ht) % 12}` : null;
  const worn = Object.entries(team?.numbers ?? {}).flatMap(([n, l]) => l.filter((r) => r[0] === p.name).map((r) => `${n} (${r[2]} to ${r[3]})`));
  const same = (team?.numbers[String(p.n)] ?? []).filter((r) => r[0] !== p.name).slice(0, 6);
  return (
    <Drawer title={p.name} onClose={onClose}>
      <p className="jersey">{p.n ?? ''}</p>
      <dl className="facts">
        <dt>Position</dt><dd>{p.pos}</dd>{age ? <><dt>Age</dt><dd>{age}</dd></> : null}{ht ? <><dt>Size</dt><dd>{ht}, {p.wt} lb</dd></> : null}
        {p.col ? <><dt>College</dt><dd>{p.col}</dd></> : null}
        <dt>Drafted</dt><dd>{p.rd ? <>Round {p.rd}, pick {p.pk}, {p.dy}{p.dt ? <> by <A to={`team/${p.dt}/draft`}>{p.dt}</A></> : null}</> : 'Undrafted'}</dd>
        <dt>Season</dt><dd>{p.exp === 0 ? 'Rookie' : `Year ${(p.exp ?? 0) + 1}`}</dd><dt>Status</dt><dd>{({ ACT: 'Active', RES: 'Reserve list', INA: 'Inactive last game', DEV: 'Practice squad' } as Record<string, string>)[p.st] ?? p.st}</dd>
        {worn.length ? <><dt>Numbers here</dt><dd>{worn.join(', ')}</dd></> : null}
      </dl>
      {jobs.length ? <><h3>His jobs</h3><ul className="plain">{jobs.map(({ r, w }) => <li key={r.id}><A to={`team/${id}/roles/${r.id}`}>{r.title}</A><small> {w.stat}</small></li>)}</ul></> : null}
      {says.length ? <><h3>Reported</h3><ul className="plain">{says.map((n) => <li key={n.role}>{ROLE_TITLE[n.role] ?? n.role}. {n.text} <Proof sources={n.sources} /></li>)}</ul></> : null}
      {p.n !== null && same.length ? <><h3>Others in {p.n} since 2002</h3><ul className="plain">{same.map((r) => <li key={r[0]}>{r[0]}, {r[1]}, {r[2]} to {r[3]}</li>)}</ul></> : null}
      <p className="links"><A to={`player/${p.id}`}>Stats and game log</A><A to={`team/${id}/numbers/${p.n}`}>The number {p.n} wall</A><A to="drill/number-player">Drill numbers</A></p>
    </Drawer>
  );
}

function Calls({ ch, lg, t, week, arg }: { ch: Charting; lg: League; t: TeamRow; week: number; arg: string | undefined }) {
  const [yr, setYr] = useState<'2026' | '2025'>('2026');
  const cur = lg.sits.includes(arg ?? '') ? arg! : '3s';
  const tot = (a: number[]): number => a.reduce((x, y) => x + y, 0);
  const cell = ch.sheet[yr]?.[cur] ?? [], lc = lg.sheet[yr]?.[cur] ?? [];
  const n = tot(cell), ln = tot(lc);
  const passShare = (a: number[]): number => (tot(a) ? (a[2]! + a[3]! + a[4]! + a[5]!) / tot(a) : 0);
  return (
    <div className="calls">
      <div className="row"><div><h2>What they call, and when</h2><p className="fine">Each bar is one situation. Pick one to see the mix against the league and the real plays.</p></div><Tabs label="Season" value={yr} options={[['2026', `2026, week ${week}`], ['2025', '2025']]} onChange={setYr} /></div>
      <ul className="legend">{lg.fams.map((f, i) => <li key={f}><i className={`c${i}`} />{cap(f)}</li>)}</ul>
      <div className="stack">{lg.sits.map((s) => {
        const a = ch.sheet[yr]?.[s] ?? [], m = tot(a), small = m < 15;
        return <A key={s} to={`team/${t.t}/calls/${s}`} className={`srow ${s === cur ? 'on' : ''}`}><span>{SIT[s]}</span><span className="bar" role="img" aria-label={lg.fams.map((f, i) => `${f} ${m ? pct((a[i] ?? 0) / m) : '0%'}`).join(', ')}>{small ? <em>Only {m} plays</em> : a.map((v, i) => (v ? <i key={i} className={`c${i}`} style={{ flexGrow: v }} title={`${lg.fams[i]}: ${v} of ${m}, ${pct(v / m)}`} /> : null))}</span><small>{m}</small></A>;
      })}</div>
      <div className="split even">
        <section><h2>{SIT[cur]}</h2>
          <p>{n < 15 ? `Only ${n} plays. Too few to say anything.` : <>{pct(passShare(cell))} pass or option from {n} plays. League {pct(passShare(lc))}.{n < 40 ? ' Under 40 plays, so read it as a hint.' : ''}</>}</p>
          {n >= 15 ? <table className="compare"><thead><tr><th>Call</th><th>{t.t}</th><th>League</th><th>Gap</th></tr></thead><tbody>{lg.fams.map((f, i) => { const a = (cell[i] ?? 0) / n, b = (lc[i] ?? 0) / ln; return <tr key={f}><th scope="row"><i className={`sw c${i}`} />{cap(f)}</th><td>{pct(a)}</td><td>{pct(b)}</td><td>{a - b >= 0 ? '+' : ''}{Math.round((a - b) * 100)}</td></tr>; })}</tbody></table> : null}
          <p className="fine"><Proof sources={[]} stat={`nflverse play-by-play and FTN Data via nflverse, ${yr}${yr === '2026' ? ` through week ${week}` : ''}, playoffs included. Families are assigned in order: screen, option, play action, dropback, run. Charting lags about two days.`} /></p></section>
        <section><h2>Latest calls here</h2>{(ch.plays[cur] ?? []).length ? <ul className="plays">{ch.plays[cur]!.map((p, i) => <PlayLine key={i} p={p} me={t.t} />)}</ul> : <p>No plays yet.</p>}</section>
      </div>
    </div>
  );
}
export const playHead = (p: PlayRow): string => `Week ${p[0]} ${p[2] ? 'v' : 'at'} ${p[1]}, Q${p[3]} ${p[4].slice(0, 5)}, ${ord(p[5])} and ${p[6]} at the ${spot(p[7])}, ${p[8] === 0 ? 'tied' : p[8] > 0 ? `up ${p[8]}` : `down ${-p[8]}`}`;
function PlayLine({ p }: { p: PlayRow; me: string }) {
  const [open, setOpen] = useState(false);
  return <li><button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span>{playHead(p)}</span><b>{p[9]}, {p[10] > 0 ? '+' : ''}{p[10]}</b></button>{open ? <p>{p[12]} <A to={`game/${p[13]}/${p[14]}`}>Watch it</A></p> : null}</li>;
}

function Identity({ ch, lg, t }: { ch: Charting; lg: League; t: TeamRow }) {
  const [side, setSide] = useState<'off' | 'def'>('off');
  const [open, setOpen] = useState<string | null>(null);
  const defs = side === 'off' ? lg.offDefs : lg.defDefs;
  const show = (v: number, k: string): string => (k === 'pct' ? `${(v * 100).toFixed(1)}%` : v.toFixed(3));
  return (
    <div>
      <div className="row"><div><h2>What makes them different</h2><p className="fine">Dot is this team among 32, most on the right. Tap a line for the whole league.</p></div><Tabs label="Side" value={side} options={[['off', 'Offense'], ['def', 'Defense']]} onChange={setSide} /></div>
      <div className="strips">{defs.map(([id, label, kind]) => {
        const m: Metric | undefined = ch[side][id]; const y = m?.['2026'] ? '2026' : '2025'; const r = m?.[y];
        if (!r) return null;
        const [v, l, rank, n] = r; const lead = lg.leaders[id]?.[y] ?? [];
        return (
          <div key={id} className="strip">
            <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
              <span>{label}<small>{y}, {n} plays</small></span>
              <span className="track" title={`${show(v, kind)}, ${ord(rank)} of 32`}><i style={{ left: `${((32 - rank) / 31) * 100}%` }} /></span>
              <span className="val">{show(v, kind)}<small>{ord(rank)}, league {show(l, kind)}</small></span>
            </button>
            {open === id ? <ol className="rank wide">{lead.map(([tm, x], i) => <li key={tm} className={tm === t.t ? 'me' : ''}><A to={`team/${tm}/identity`}>{i + 1}. {tm}</A><i style={{ width: `${kind === 'pct' ? (x / Math.max(0.0001, lead[0]?.[1] ?? 1)) * 100 : 50 + x * 120}%` }} /><span>{show(x, kind)}</span></li>)}</ol> : null}
          </div>
        );
      })}</div>
      <p className="fine"><Proof sources={[]} stat="nflverse play-by-play; FTN Data via nflverse. Personnel and coverage are published only after a season, so those lines show 2025. Charting says what the defense played, not what the quarterback saw." /></p>
    </div>
  );
}

const LANE = ['Left end', 'Left tackle', 'Left guard', 'Middle', 'Right guard', 'Right tackle', 'Right end'];
const DEPTHS = ['Behind the line', '0 to 9 yards', '10 to 19 yards', '20 or more'];
function Throws({ ch, lg, week }: { ch: Charting; lg: League; week: number }) {
  const [hit, setHit] = useState<string | null>(null);
  const sum = (x: Charting['throws']): number => x.flat().reduce((a, b) => a + b[0], 0);
  const a = sum(ch.throws), b = sum(lg.throws), ra = ch.lanes.reduce((x, y) => x + y[0], 0), rb = lg.lanes.reduce((x, y) => x + y[0], 0);
  const top = Math.max(...ch.throws.flat().map((c) => c[0] / a)), lt = Math.max(...ch.lanes.map((l) => l[0] / ra));
  return (
    <div className="split even">
      <section><h2>Where the throws go</h2><p className="fine">Share of passes. Darker is more. Tap a box for completion rate and league share.</p>
        <div className="throwmap">{[3, 2, 1, 0].map((dep) => <div key={dep} className="trow"><span>{DEPTHS[dep]}</span>{[0, 1, 2].map((s) => { const c = ch.throws[dep]![s]!, sh = c[0] / a; const k = `${dep}${s}`; return <button key={s} type="button" aria-pressed={hit === k} style={{ '--a': String(0.08 + (sh / top) * 0.85) } as React.CSSProperties} className={sh / top > 0.5 ? 'dk' : ''} onClick={() => setHit(k)}>{pct(sh)}</button>; })}</div>)}</div>
        <div className="trow foot"><span /><b>Left</b><b>Middle</b><b>Right</b></div>
        <p aria-live="polite">{hit && !hit.startsWith('l') ? (() => { const dep = Number(hit[0]), s = Number(hit[1]); const c = ch.throws[dep]![s]!, l = lg.throws[dep]![s]!; return `${DEPTHS[dep]}, ${['left', 'middle', 'right'][s]}: ${c[0]} throws, ${c[1] === null ? 'no' : pct(c[1])} completed. League throws ${pct(l[0] / b)} here and completes ${l[1] === null ? 'none' : pct(l[1])}.`; })() : 'Pick a box.'}</p></section>
      <section><h2>Where the runs go</h2><p className="fine">Share of runs by gap, yards per carry beneath.</p>
        <div className="lanes">{ch.lanes.map((l, i) => <button key={i} type="button" aria-pressed={hit === `l${i}`} onClick={() => setHit(`l${i}`)} title={`${LANE[i]}: ${l[0]} runs`}><span className="col"><i style={{ height: `${(l[0] / ra / lt) * 100}%` }} /></span><b>{pct(l[0] / ra)}</b><small>{l[1]?.toFixed(1)}</small></button>)}</div>
        <div className="lanes names">{LANE.map((n) => <span key={n}>{n}</span>)}</div>
        <p aria-live="polite">{hit?.startsWith('l') ? (() => { const i = Number(hit.slice(1)); const c = ch.lanes[i]!, l = lg.lanes[i]!; return `${LANE[i]}: ${c[0]} runs for ${c[1]?.toFixed(1)} a carry. League sends ${pct(l[0] / rb)} there for ${l[1]?.toFixed(1)}.`; })() : 'Pick a lane.'}</p>
        <p className="fine"><Proof sources={[]} stat={`nflverse play-by-play, 2026 through week ${week}. ${a} throws and ${ra} runs with a recorded direction.`} /></p></section>
    </div>
  );
}

const OSPOT: Record<string, [number, number][]> = { WR: [[-19, 1.2], [18, 1.2], [-11, 3.4]], LT: [[-5.6, 0]], LG: [[-2.8, 0]], C: [[0, 0]], RG: [[2.8, 0]], RT: [[5.6, 0]], TE: [[9, 0.6]], QB: [[0, 5]], RB: [[-4.4, 7.6]], FB: [[3, 7.6]] };
const DSPOT: Record<string, [number, number][]> = { LDE: [[-7, -2.4]], LDT: [[-2.4, -2.4]], NT: [[0, -2.4]], RDT: [[2.4, -2.4]], RDE: [[7, -2.4]], DT: [[2.4, -2.4]], WLB: [[-5, -6]], LILB: [[-2.6, -6]], MLB: [[0, -6]], RILB: [[2.6, -6]], SLB: [[8, -6]], LCB: [[-18, -6]], RCB: [[18, -6]], NB: [[-11.4, -6]], SS: [[6.5, -10.4]], FS: [[-6.5, -10.4]] };
function Depth({ team, open }: { team: Team; open: (n: string) => void }) {
  const gs = Object.keys(team.depth);
  const off = gs.find((g) => /WR/.test(g)) ?? '', def = gs.find((g) => /D$/.test(g)) ?? '';
  const [side, setSide] = useState<'off' | 'def'>('off');
  const rows = team.depth[side === 'off' ? off : def] ?? [];
  const place = side === 'off' ? OSPOT : DSPOT;
  const by = new Map<string, string[]>();
  for (const [pos, , , name] of [...rows].sort((a, b) => a[2] - b[2])) by.set(pos, [...(by.get(pos) ?? []), name]);
  const num = new Map(team.roster.map((p) => [p.name, p.n]));
  return (
    <div>
      <div className="row"><div><h2>Depth chart</h2><p className="fine">ESPN listing, latest snapshot. Tap a name for the player.</p></div><Tabs label="Side" value={side} options={[['off', `Offense, ${off}`], ['def', `Defense, ${def.replace(' D', '')}`]]} onChange={setSide} /></div>
      <div className="depthfield" ref={(el) => { if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; }}><div className={`dots ${side}`}>{[...by].flatMap(([pos, names]) => (place[pos] ?? []).map((p, i) => names[i] ? <button key={pos + i} type="button" style={{ left: `${((p[0] + 22.5) / 45) * 100}%`, top: `${side === 'off' ? ((p[1] + 2.4) / 12.4) * 100 : ((p[1] + 12.4) / 12.4) * 100}%` }} onClick={() => open(names[i]!)}><b>{num.get(names[i]!) ?? ''}</b><span>{names[i]!.split(' ').slice(1).join(' ') || names[i]}</span></button> : null))}</div></div>
      <div className="groups">{[...by].map(([pos, names]) => <section key={pos}><h3>{pos}</h3><ol>{names.map((n) => <li key={n}><button type="button" onClick={() => open(n)}>{n}</button></li>)}</ol></section>)}</div>
    </div>
  );
}

const GROUPS = ['All', 'QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'SPEC'];
const bucket = (p: Player): string => (['K', 'P', 'LS'].includes(p.pos) ? 'SPEC' : ['FB', 'HB'].includes(p.pos) ? 'RB' : ['T', 'G', 'C', 'OT', 'OG'].includes(p.pos) ? 'OL' : ['DE', 'DT', 'NT'].includes(p.pos) ? 'DL' : ['CB', 'S', 'FS', 'SS', 'NB'].includes(p.pos) ? 'DB' : ['MLB', 'ILB', 'OLB'].includes(p.pos) ? 'LB' : p.pos);
function Roster({ team, onPick }: { team: Team; onPick: (p: Player) => void }) {
  const [g, setG] = useState('All'); const [q, setQ] = useState(''); const [ps, setPs] = useState(false);
  const [sort, setSort] = useState<'n' | 'name' | 'exp'>('n');
  const list = team.roster.filter((p) => (ps || p.st !== 'DEV') && (g === 'All' || bucket(p) === g) && p.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'exp' ? (b.exp ?? 0) - (a.exp ?? 0) : (a.n ?? 999) - (b.n ?? 999));
  return (
    <div>
      <div className="row"><h2>{list.length} players</h2><input className="find" placeholder="Find a player" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a player" /></div>
      <div className="chips">{GROUPS.map((x) => <button key={x} type="button" aria-pressed={g === x} onClick={() => setG(x)}>{x === 'SPEC' ? 'Kickers' : x}</button>)}<button type="button" aria-pressed={ps} onClick={() => setPs((v) => !v)}>Practice squad</button></div>
      <div className="chips">{([['n', 'By number'], ['name', 'By name'], ['exp', 'By experience']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>)}</div>
      <div className="roster">{list.map((p) => <button key={p.id + p.name} type="button" className={p.st === 'RES' ? 'res' : ''} onClick={() => onPick(p)}><b>{p.n ?? ''}</b><span>{p.name}<small>{p.pos}{p.col ? `, ${p.col}` : ''}{p.st === 'RES' ? ', reserve' : p.st === 'DEV' ? ', practice squad' : ''}</small></span></button>)}</div>
    </div>
  );
}

function Numbers({ team, arg, open }: { team: Team; arg: string | undefined; open: (n: string) => void }) {
  const chi = team.team === 'CHI' ? BEARS : undefined;
  const cur = arg !== undefined && /^\d+$/.test(arg) ? Number(arg) : chi ? 34 : Number(Object.keys(team.numbers)[0] ?? 1);
  const retired = chi?.retired.find((r) => r.num === cur), old = chi?.legends.filter((r) => r.num === cur) ?? [];
  const now = team.roster.filter((p) => p.n === cur && p.st !== 'DEV');
  const list = team.numbers[String(cur)] ?? [];
  return (
    <div className="split even">
      <section><h2>The number wall</h2><p className="fine">{chi ? 'Filled means retired. ' : ''}Underlined means someone wears it now. Pale means nobody active since 2002{chi ? ' and no cited legend' : ''}.</p>
        <div className="wall">{Array.from({ length: 100 }, (_, i) => i).map((i) => { const r = chi?.retired.some((x) => x.num === i), w = team.roster.some((p) => p.n === i && p.st !== 'DEV'), any = r || w || team.numbers[String(i)] || chi?.legends.some((x) => x.num === i); return <A key={i} to={`team/${team.team}/numbers/${i}`} className={`${r ? 'ret' : ''} ${w ? 'worn' : ''} ${any ? '' : 'none'} ${i === cur ? 'on' : ''}`}>{i}</A>; })}</div></section>
      <section className="wearers"><p className="jersey">{cur}</p>
        {retired ? <p><b>Retired for {retired.name}.</b> {retired.pos}, {retired.years}. {retired.note} <Proof sources={[{ who: 'Wikipedia', title: retired.name, url: retired.url }]} /></p> : null}
        {now.length ? <><h3>Now</h3><ul className="plain">{now.map((p) => <li key={p.name}><button type="button" className="link" onClick={() => open(p.name)}>{p.name}</button>, {p.pos}</li>)}</ul></> : null}
        {list.length ? <><h3>Since 2002</h3><ul className="plain">{list.map((r) => <li key={r[0]}>{r[0]}, {r[1]}, {r[2] === r[3] ? r[2] : `${r[2]} to ${r[3]}`}<small> {r[4]} active weeks</small></li>)}</ul></> : null}
        {old.length ? <><h3>Before 2002</h3><ul className="plain">{old.map((r) => <li key={r.name}>{r.name}, {r.pos}, {r.years} <Proof sources={[{ who: 'Bears history list', title: r.name, url: r.url }]} /></li>)}</ul></> : null}
        {!now.length && !list.length && !old.length && !retired ? <p>Nobody verified. Blank beats a guess.</p> : null}
        {!chi ? <p className="fine">Open data has no jersey numbers before 2002, so this wall starts there.</p> : null}
        <p className="links"><A to="drill/number-player">Drill numbers</A><A to={`almanac/number/${cur}`}>Number {cur} across the league</A></p></section>
    </div>
  );
}

function Seasons({ team }: { team: Team }) {
  const ys = Object.entries(team.seasons).sort((a, b) => Number(b[0]) - Number(a[0]));
  const [c, setC] = useState<string | null>(null);
  const coaches = [...new Set(ys.map(([, s]) => s.coach))];
  return (
    <div><h2>Seasons since 1999</h2><p className="fine">Bar is wins. Pick a coach to pull out the years.</p>
      <div className="chips">{coaches.map((x) => <button key={x} type="button" aria-pressed={c === x} onClick={() => setC(c === x ? null : x)}>{x}</button>)}</div>
      <div className="years">{ys.map(([y, s]) => <div key={y} className={c && c !== s.coach ? 'dim' : ''}><b>{y}</b><span className="bar"><i style={{ width: `${(s.w / 17) * 100}%` }} /></span><span>{s.w}-{s.l}{s.t ? `-${s.t}` : ''}</span><span>{s.coach}</span><em>{s.post ?? ''}</em></div>)}</div>
      <p className="fine"><Proof sources={[]} stat="nflverse schedules. Coach is whoever led the last regular-season game." /></p></div>
  );
}

function Draft({ team }: { team: Team }) {
  const [f, setF] = useState<'best' | 'r1' | 'all'>('best'); const [n, setN] = useState(60);
  const list = team.draft.filter((r) => f === 'all' || (f === 'r1' ? r[1] === 1 : r[6] || r[7] > 0 || r[8] > 1));
  return (
    <div><div className="row"><div><h2>Draft since 1980</h2><p className="fine">{list.length} picks. HOF is the Hall of Fame, AP is first-team All-Pro seasons, PB is Pro Bowls.</p></div><Tabs label="Show" value={f} options={[['best', 'The hits'], ['r1', 'First rounders'], ['all', 'Everyone']]} onChange={(v) => { setF(v); setN(60); }} /></div>
      <div className="draft">{list.slice(0, n).map((r) => <div key={`${r[0]}${r[2]}`}><b>{r[0]}</b><span>Round {r[1]}, pick {r[2]}</span><strong>{r[3]}</strong><span>{r[4]}, {r[5]}</span><em>{[r[6] ? 'HOF' : '', r[7] ? `${r[7]} AP` : '', r[8] ? `${r[8]} PB` : '', r[9] ? `${r[9]} games` : ''].filter(Boolean).join(', ')}</em></div>)}</div>
      {list.length > n ? <button type="button" className="btn" onClick={() => setN(n + 100)}>Show more</button> : null}</div>
  );
}
