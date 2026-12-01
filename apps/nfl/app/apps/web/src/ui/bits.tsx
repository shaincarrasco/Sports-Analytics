import { useEffect, useState, type ReactNode } from 'react';
import { disputed, strong, type Claim, type Src } from '../nodes';
import { contrast, getSaved, useData, type TeamRow } from '../lib';

export const A = ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => <a href={`#/${to}`} className={className}>{children}</a>;

/** Evidence: two or more publishers is chalk, one is a report, official is a rule. Tap to see pages and quotes. */
export function Proof({ sources, stat, split }: { sources: Src[]; stat?: string; split?: boolean }) {
  const [open, setOpen] = useState(false);
  const who = strong(sources);
  const rule = sources.some((s) => /nfl\.com/.test(s.url) && /rule/i.test(`${s.title} ${s.who}`));
  const kind = stat ? 'Stat' : rule ? 'Rule' : split ? 'Disputed' : who > 1 ? 'Chalk' : sources.length ? 'Report' : 'Unsourced';
  const n = sources.length;
  return (
    <span className="proof">
      <button type="button" className={`stamp ${kind.toLowerCase()}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{kind}{n > 1 ? ` ${n}` : ''}</button>
      {open && (
        <span className="sources">
          {stat ? <span>{stat}</span> : null}
          {sources.map((s) => <span key={s.url + (s.quote ?? '')}><a href={s.url} target="_blank" rel="noreferrer">{s.who}: {s.title}</a>{s.quote ? <q>{s.quote}</q> : null}</span>)}
          {!stat && !n ? <span>No source yet. Treat it as a drawing.</span> : null}
        </span>
      )}
    </span>
  );
}

export function Claims({ claims, slot, title, players }: { claims: Claim[]; slot: string | string[]; title: string; players?: boolean }) {
  const want = Array.isArray(slot) ? slot : [slot];
  const list = claims.filter((c) => want.includes(c.slot));
  if (!list.length) return null;
  return (
    <section className="claims">
      <h2>{title}</h2>
      {list.map((c) => <div key={c.slot + c.text} className="claim">{players && c.player ? <b className="who">{c.player}</b> : null}<p>{c.text}{c.yards ? ` (${c.yards} yards)`.replace('yards yards', 'yards') : ''} <Proof sources={c.sources} split={disputed(c)} /></p></div>)}
    </section>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

/** Original team mark: initials on the team's own colours. No league logos anywhere. */
export function Mark({ t, size = 44 }: { t: TeamRow; size?: number }) {
  const ink = contrast(t.c1, t.c2) >= 3 ? t.c2 : contrast(t.c1, '#FFFFFF') >= contrast(t.c1, '#000000') ? '#FFFFFF' : '#000000';
  return <span className="mark" style={{ width: size, height: size, fontSize: size * (t.t.length > 2 ? 0.34 : 0.42), borderWidth: size < 40 ? 1.5 : 2, background: t.c1, color: ink, borderColor: t.c2 }}>{t.t}</span>;
}
export const useTeams = (): TeamRow[] => useData<TeamRow[]>('teams.json') ?? [];
export const myTeam = (): string => getSaved().team;

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button type="button" className="x" onClick={onClose}>Close</button></header>
        {children}
      </aside>
    </div>
  );
}
export const Wait = () => <p className="wait">Loading the data file. If this stays, check your connection and reload.</p>;
