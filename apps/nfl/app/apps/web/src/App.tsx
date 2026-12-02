import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { A, Drawer, Mark, useTeams } from './ui/bits';
import { getSaved, go, save, theme, useData, useRoute, useSaved } from './lib';
import { KINDS, NODES, what } from './nodes';
import { MODES } from './quiz/gen';
import { Almanac } from './pages/Almanac';
import { Drill, Drills } from './pages/Drills';
import { NodePage, Playbook } from './pages/NodePage';
import { TeamPage, Teams } from './pages/Teams';
import { Today } from './pages/Today';
import { Games, Injuries } from './pages/Games';
import { GamePage } from './pages/Game';
import { PlayerPage, Players } from './pages/Players';
import { Matchup, Standings, TeamStatsPage } from './pages/TeamHub';
import type { GameRow } from './stats';

/** Main sections, the pages listed under each, and the routes that belong to them. */
const NAV: { to: string; label: string; under: [string, string][]; own: string[] }[] = [
  { to: '', label: 'Today', under: [], own: [''] },
  { to: 'games', label: 'Games', under: [['games', 'Scoreboard'], ['injuries', 'Injury report']], own: ['games', 'game', 'injuries'] },
  { to: 'teams', label: 'Teams', under: [['teams', 'All teams'], ['standings', 'Standings'], ['teamstats', 'Team stats'], ['matchup', 'Matchup']], own: ['teams', 'team', 'standings', 'teamstats', 'matchup'] },
  { to: 'players', label: 'Players', under: [], own: ['players', 'player'] },
  { to: 'playbook', label: 'Learn', under: [['playbook', 'Playbook'], ['drills', 'Drills'], ['almanac', 'Almanac']], own: [] },
];
const place = (a: string | undefined) => NAV.find((n) => n.own.includes(a ?? '')) ?? NAV[NAV.length - 1]!;
const page = (a: string | undefined): string => (a === 'game' ? 'games' : a === 'team' ? 'teams' : a === 'drill' ? 'drills' : a && KINDS.some((k) => k.kind === a) ? 'playbook' : a ?? '');

export function App() {
  const r = useRoute(), saved = useSaved(), teams = useTeams();
  const [search, setSearch] = useState(false), [settings, setSettings] = useState(false);
  const dark = saved.night ?? true;
  const shownTeam = r[0] === 'team' && r[1] ? r[1] : saved.team;
  const t = teams.find((x) => x.t === shownTeam);
  useLayoutEffect(() => {
    const el = document.documentElement;
    el.dataset['theme'] = dark ? 'night' : 'day';
    for (const [k, v] of Object.entries(theme(t?.c1 ?? '#0B162A', t?.c2 ?? '#C83803', dark))) el.style.setProperty(k, v);
  }, [dark, t]);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } else if (e.key === '/' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setSearch(true); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  const route = r.join('/');
  const top = `${r[0] ?? ''}/${r[1] ?? ''}`;
  useEffect(() => { scrollTo(0, 0); setSearch(false); }, [top]);
  useEffect(() => { document.title = r.length ? `${NODES.find((n) => n.kind === r[0] && n.id === r[1])?.title || (r[0] === 'team' && teams.find((x) => x.t === r[1])?.name) || place(r[0]).under.find(([k]) => k === page(r[0]))?.[1] || place(r[0]).label} | The Install` : 'The Install'; }, [route]); // eslint-disable-line
  const here = place(r[0]);
  const mine = teams.find((x) => x.t === saved.team);
  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <A to="" className="logo"><svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="11" ry="6.6" transform="rotate(-38 12 12)" /><path d="M8.4 15.6l7.2-7.2M9.6 12l2.4 2.4M11 10.6l2.4 2.4M12.4 9.2l2.4 2.4" /></svg>The Install</A>
        <div className="navs">{NAV.map((n) => <a key={n.to} href={`#/${n.to}`} aria-current={here === n ? 'page' : undefined}>{n.label}</a>)}</div>
        <div className="tools">
          <button type="button" onClick={() => setSearch(true)}>Search</button>
          <button type="button" onClick={() => save({ night: !dark })}>{dark ? 'Day' : 'Night'}</button>
          <button type="button" onClick={() => setSettings(true)} aria-label="Team and settings">{mine ? <Mark t={mine} size={34} /> : 'Team'}</button>
        </div>
      </nav>
      {here.under.length ? <nav className="subnav" aria-label={here.label}><b>{here.label}</b>{here.under.map(([k, l]) => <a key={k} href={`#/${k}`} aria-current={page(r[0]) === k ? 'page' : undefined}>{l}</a>)}</nav> : null}
      <main id="main">
        {!r[0] ? <Today /> : r[0] === 'games' ? <Games week={r[1]} /> : r[0] === 'game' ? <GamePage key={r[1]} id={r[1] ?? ''} rest={r.slice(2)} /> : r[0] === 'injuries' ? <Injuries /> : r[0] === 'standings' ? <Standings /> : r[0] === 'teamstats' ? <TeamStatsPage group={r[1]} /> : r[0] === 'matchup' ? <Matchup a={r[1]} b={r[2]} /> : r[0] === 'players' ? <Players key={r[1]} board={r[1]} /> : r[0] === 'player' ? <PlayerPage key={r[1]} id={r[1] ?? ''} /> : r[0] === 'playbook' ? <Playbook kind={r[1]} /> : r[0] === 'teams' ? <Teams /> : r[0] === 'team' ? <TeamPage key={r[1]} id={r[1] ?? 'CHI'} tab={r[2]} arg={r[3]} /> : r[0] === 'almanac' ? <Almanac tab={r[1]} arg={r[2]} /> : r[0] === 'drills' ? <Drills /> : r[0] === 'drill' ? <Drill id={r[1] ?? 'daily'} /> : KINDS.some((k) => k.kind === r[0]) ? <NodePage key={`${r[0]}${r[1]}`} kind={r[0]} id={r[1] ?? ''} rest={r.slice(2)} /> : <div className="pad"><h1>Nothing here</h1><p><A to="">Go to Today</A></p></div>}
      </main>
      <Footer />
      {search ? <Search onClose={() => setSearch(false)} /> : null}
      {settings ? <Settings onClose={() => setSettings(false)} /> : null}
    </div>
  );
}

/** Set when the app is built as part of Sports Analytics, so the other sites are one folder up. */
const HUB = import.meta.env['VITE_HUB'] as string | undefined;
function Footer() {
  return (
    <footer className="foot">
      {HUB ? <nav aria-label="Sports Analytics"><a href={HUB}><b>Sports Analytics</b></a><a href={`${HUB}d1-hoops/`}>D1 Hoops</a><a href={`${HUB}football/`}>Gridiron</a><a href={`${HUB}tennis/`}>Baseline</a></nav> : null}
      <p>Play-by-play and stats: <a href="https://github.com/nflverse/nflverse-data">nflverse</a>, CC BY 4.0. Charting: FTN Data via nflverse, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Diagrams are drawn to teach and are approximate. Not affiliated with the NFL.</p>
    </footer>
  );
}

function Search({ onClose }: { onClose: () => void }) {
  const teams = useTeams(), players = useData<[string, string, number | null, string, string][]>('players.json'), games = useData<GameRow[]>('games.json');
  const [q, setQ] = useState(''), [i, setI] = useState(0); const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const hits = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return NODES.slice(0, 8).map((n) => ({ to: `${n.kind}/${n.id}`, title: n.title, sub: n.kind }));
    const score = (s: string): number => { const x = s.toLowerCase(); return x === k ? 3 : x.startsWith(k) ? 2 : x.includes(k) ? 1 : 0; };
    const out = [
      ...NODES.map((n) => ({ to: `${n.kind}/${n.id}`, title: n.title, sub: n.kind, s: Math.max(score(n.title), ...n.aka.map(score)) * 1.2 || (what(n).toLowerCase().includes(k) ? 0.3 : 0) })),
      ...teams.map((t) => ({ to: `team/${t.t}`, title: t.name, sub: 'team', s: Math.max(score(t.name), score(t.nick), score(t.t)) * 1.3 })),
      ...MODES.map((m) => ({ to: `drill/${m.id}`, title: m.title, sub: 'drill', s: score(m.title) })),
      ...(players ?? []).map((p) => ({ to: `player/${p[4]}`, title: p[0], sub: `${p[3]}, ${p[1]}${p[2] !== null ? `, ${p[2]}` : ''}`, s: Math.max(score(p[0]), score(p[0].split(' ').slice(1).join(' '))) })),
      ...(games ?? []).map((g) => { const a = teams.find((t) => t.t === g.a), h = teams.find((t) => t.t === g.h), s = Math.max(score(a?.nick ?? ''), score(h?.nick ?? ''), score(`${a?.nick} ${h?.nick}`), score(`${a?.nick} at ${h?.nick}`)); return { to: `game/${g.id}`, title: `${a?.nick} at ${h?.nick}`, sub: g.hs === null ? `week ${g.w}` : `week ${g.w}, ${g.as}-${g.hs}`, s: s * 0.8 }; }),
      ...(/^\d{1,2}$/.test(k) ? [{ to: `team/${getSaved().team}/numbers/${Number(k)}`, title: `Number ${Number(k)}`, sub: 'number wall', s: 9 }] : []),
    ];
    return out.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 14);
  }, [q, teams, players, games]);
  useEffect(() => setI(0), [q]);
  const open = (to: string): void => { onClose(); go(to); };
  return (
    <div className="scrim" onClick={onClose}><div className="finder" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
      <input ref={input} className="find" value={q} placeholder="Player, team, game, play or number" aria-label="Search everything" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(hits.length - 1, x + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } if (e.key === 'Enter' && hits[i]) open(hits[i]!.to); }} />
      <ul>{hits.map((h, k) => <li key={h.to + h.title}><button type="button" className={k === i ? 'on' : ''} onMouseEnter={() => setI(k)} onClick={() => open(h.to)}><b>{h.title}</b><span>{h.sub}</span></button></li>)}{hits.length ? null : <li className="none">Nothing matches {q}. Try a last name or a play.</li>}</ul>
    </div></div>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const teams = useTeams(), s = useSaved(); const [msg, setMsg] = useState(''); const file = useRef<HTMLInputElement>(null);
  const out = (): void => { const u = URL.createObjectURL(new Blob([JSON.stringify(getSaved())], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = 'the-install-progress.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); setMsg('Progress saved to a file.'); };
  const bring = async (f: File | undefined): Promise<void> => { if (!f) return; try { const d = JSON.parse(await f.text()) as Record<string, unknown>; if (typeof d['team'] !== 'string' || typeof d['cards'] !== 'object') throw new Error('shape'); save(d); setMsg('Progress restored.'); } catch { setMsg('That file is not a progress file from this app.'); } };
  return (
    <Drawer title="Your team and progress" onClose={onClose}>
      <p>The whole app takes your team's colors.</p>
      <div className="teampick">{teams.map((t) => <button key={t.t} type="button" aria-pressed={t.t === s.team} aria-label={t.name} title={t.name} onClick={() => save({ team: t.t })}><Mark t={t} size={48} /></button>)}</div>
      <h3>Progress</h3><p>{Object.keys(s.cards).length} facts in review. It lives in this browser only, so save a copy before clearing site data.</p>
      <p className="links"><button type="button" className="btn" onClick={out}>Save a copy</button><button type="button" className="btn ghost" onClick={() => file.current?.click()}>Restore a copy</button></p>
      <input ref={file} type="file" accept="application/json" hidden onChange={(e) => void bring(e.target.files?.[0])} /><p aria-live="polite">{msg}</p>
      <h3>Evidence</h3><ul className="plain"><li><b>Chalk</b>: two solid publishers agree</li><li><b>Report</b>: one publisher, or thin sites only</li><li><b>Disputed</b>: coaches disagree, and quizzes skip it</li><li><b>Stat</b>: counted from play data</li><li><b>Rule</b>: the NFL's own pages</li></ul>
      <p className="fine">Diagrams are drawn to teach. Spacing and timing are approximate. Team marks are initials drawn for this app.</p>
    </Drawer>
  );
}
