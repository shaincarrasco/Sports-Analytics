import { useState } from 'react';
import { A, Mark, Proof, Tabs, useTeams, Wait } from '../ui/bits';
import { BEARS } from '../nodes';
import { useData } from '../lib';

type P = [string, string, number | null, string];
const wiki = (url: string, title: string) => <Proof sources={[{ who: /wikipedia/.test(url) ? 'Wikipedia' : new URL(url).hostname.replace('www.', ''), title, url }]} />;
export function Almanac({ tab, arg }: { tab: string | undefined; arg: string | undefined }) {
  const cur = tab ?? 'timeline';
  const tabs = [['timeline', 'Bears timeline'], ['legends', 'Legends and numbers'], ['hall', 'Hall of Fame'], ['coaches', 'Coaches'], ['quarterbacks', 'Quarterbacks'], ['rivals', 'Rivals'], ['number', 'Number finder'], ['players', 'Player finder']];
  return (
    <div className="sheet">
      <header className="pagehead"><h1>Almanac</h1><p>A century of Bears, plus every player in the league right now.</p><nav className="jump" aria-label="Almanac">{tabs.map(([k, l]) => <A key={k} to={`almanac/${k}`} className={cur === k ? 'on' : ''}>{l}</A>)}</nav></header>
      <div className="pad">{!BEARS ? <Wait /> : cur === 'timeline' ? <Timeline /> : cur === 'legends' ? <Legends /> : cur === 'hall' ? <Hall /> : cur === 'coaches' ? <Coaches /> : cur === 'quarterbacks' ? <QBs /> : cur === 'rivals' ? <Rivals /> : cur === 'players' ? <Finder /> : <NumberFinder n={Number(arg ?? 34)} />}</div>
    </div>
  );
}
function Timeline() {
  const ds = [...new Set(BEARS!.timeline.map((e) => Math.floor(e.year / 10) * 10))].sort();
  const [d, setD] = useState<number | null>(null);
  return <div><div className="chips"><button type="button" aria-pressed={d === null} onClick={() => setD(null)}>All</button>{ds.map((x) => <button key={x} type="button" aria-pressed={d === x} onClick={() => setD(x)}>{x}s</button>)}</div>
    <ol className="timeline">{BEARS!.timeline.filter((e) => d === null || Math.floor(e.year / 10) * 10 === d).sort((a, b) => a.year - b.year).map((e) => <li key={e.year + e.title}><b>{e.year}</b><div><h3>{e.title}</h3><p>{e.text} {wiki(e.url, e.title)}</p></div></li>)}</ol>
    <p className="links"><A to="formation/t-form">See the T formation</A><A to="front/bear46">See the 46</A><A to="coverage/tampa2">See Tampa 2</A><A to="drill/timeline">Put history in order</A></p></div>;
}
function Legends() {
  const [q, setQ] = useState('');
  const l = BEARS!.legends.filter((x) => `${x.num} ${x.name} ${x.pos}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.num - b.num);
  return <div><div className="row"><p>{l.length} players before 2002 whose Bears number a page states.</p><input className="find" placeholder="Name, number or position" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter legends" /></div><div className="roster">{l.map((x) => <A key={x.num + x.name} to={`team/CHI/numbers/${x.num}`} className={BEARS!.retired.some((r) => r.name === x.name) ? 'ret' : ''}><b>{x.num}</b><span>{x.name}<small>{x.pos}, {x.years}</small></span></A>)}</div></div>;
}
const Hall = () => <div><p>{BEARS!.hof.length} inducted mainly as Bears. <A to="drill/retired">Drill retired numbers</A></p><div className="roster">{[...BEARS!.hof].sort((a, b) => a.inducted - b.inducted).map((x) => <a key={x.name} href={x.url} target="_blank" rel="noreferrer"><b className="yr">{x.inducted}</b><span>{x.name}<small>{x.pos}, {x.years}</small></span></a>)}</div></div>;
const span = (a: number, b: number | string | null): string => (b === null ? `${a} to now` : a === b ? String(a) : `${a} to ${b}`);
const Coaches = () => <div className="draft">{BEARS!.coaches.map((c) => <div key={c.name + c.from}><b>{c.from}</b><span>{span(c.from, c.to)}</span><strong>{c.name}</strong><span>{c.record ?? ''}</span><em>{wiki(c.url, c.name)}</em></div>)}</div>;
const QBs = () => <div className="draft">{BEARS!.quarterbacks.map((c) => <div key={c.name + c.from}><b>{c.from}</b><span>{span(c.from, c.to)}</span><strong>{c.name}</strong><span>{c.note ?? ''}</span><em>{wiki(c.url, c.name)}</em></div>)}</div>;
function Rivals() {
  const teams = useTeams();
  return <div className="rivals">{BEARS!.rivals.map((r) => { const t = teams.find((x) => r.team.includes(x.nick)); return <section key={r.team}>{t ? <A to={`team/${t.t}`}><Mark t={t} size={72} /></A> : null}<h2>{t ? <A to={`team/${t.t}`}>{r.team}</A> : r.team}</h2><p className="bignum">{r.record}</p><p>{r.text} {wiki(r.url, r.team)}</p>{r.asOf ? <p className="fine">As of {r.asOf}</p> : null}</section>; })}</div>;
}
function NumberFinder({ n }: { n: number }) {
  const ps = useData<P[]>('players.json');
  const num = Number.isFinite(n) ? n : 34;
  const l = ps?.filter((p) => p[2] === num) ?? [];
  return <div className="split even"><section><h2>Pick a number</h2><div className="wall">{Array.from({ length: 100 }, (_, i) => <A key={i} to={`almanac/number/${i}`} className={i === num ? 'on' : ''}>{i}</A>)}</div></section><section className="wearers"><p className="jersey">{num}</p><h3>Wearing it now</h3>{ps ? <ul className="plain">{l.map((p) => <li key={p[0] + p[1]}><A to={`team/${p[1]}/numbers/${num}`}>{p[1]}</A> {p[0]}, {p[3]}</li>)}</ul> : <Wait />}</section></div>;
}
function Finder() {
  const ps = useData<P[]>('players.json'); const [q, setQ] = useState(''); const [by, setBy] = useState<'name' | 'team'>('name');
  if (!ps) return <Wait />;
  const l = ps.filter((p) => `${p[0]} ${p[1]} ${p[2]} ${p[3]}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (by === 'team' ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return <div><div className="row"><input className="find" placeholder="Name, team, number or position" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a player" /><Tabs label="Sort" value={by} options={[['name', 'By name'], ['team', 'By team']]} onChange={setBy} /></div><p className="fine">{l.length} of {ps.length} players{l.length > 120 ? ', first 120 shown' : ''}.</p><div className="roster">{l.slice(0, 120).map((p) => <A key={p[0] + p[1] + p[2]} to={`team/${p[1]}/roster`}><b>{p[2] ?? ''}</b><span>{p[0]}<small>{p[3]}, {p[1]}</small></span></A>)}</div></div>;
}
