import { A } from '../ui/bits';
import { MODES, mode } from '../quiz/gen';
import { useSaved } from '../lib';
import { Runner } from '../quiz/Runner';

const TINT: Record<string, string> = { 'On the field': 'blue', Calls: 'yellow', People: 'pink', History: 'tan', Rules: 'green' };
export function Drills() {
  const s = useSaved();
  return (
    <div className="sheet">
      <header className="pagehead"><h1>Drills</h1><p>{MODES.length} ways to get tested. Number keys answer, Enter moves on.</p>
        <nav className="jump" aria-label="Mixed drills"><A to="drill/daily" className="on">Opening script</A>{[1, 2, 3, 4].map((l) => <A key={l} to={`drill/level-${l}`}>{['', 'Training camp', '53-man', 'Starter', 'Coordinator'][l]} mix</A>)}</nav></header>
      {(['On the field', 'Calls', 'People', 'History', 'Rules'] as const).map((g) => (
        <section key={g} className={`block ${TINT[g]} texty`}><header><h2><A to={`drill/group-${encodeURIComponent(g)}`}>{g}</A></h2><p>Tap the title to mix them all</p></header>
          <div className="cells">{MODES.filter((m) => m.group === g).map((m) => { const k = s.skill[m.id]; return <A key={m.id} to={`drill/${m.id}`} className="cell"><b>{m.title}</b><span>{m.blurb}</span><em>{k ? `${Math.round(k[0] * 100)}% lately, ${k[1]} answered` : 'Not tried'}</em></A>; })}</div></section>
      ))}
    </div>
  );
}
export function Drill({ id }: { id: string }) {
  const ok = id === 'daily' || id.startsWith('group-') || id.startsWith('level-') || mode(id);
  return ok ? <Runner key={id} id={id} /> : <div className="pad"><h1>No drill called {id}</h1><p><A to="drills">All drills</A></p></div>;
}
