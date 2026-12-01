import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compile, DEF_NAME, placeReads, ROUTE_TITLE, sampleAt, spaceAt, type Formation, type Look, type Play, type Pt, type Scene } from '@install/diagram';
import { A } from './bits';

const V = { x0: -22.5, x1: 22.5, y0: -8.6, y1: 20 };
const sy = (y: number): number => -y;
const d = (pts: Pt[]): string => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${sy(p[1]).toFixed(2)}`).join('');
const LINEMEN = new Set(['LT', 'LG', 'C', 'RG', 'RT']);
const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const OFF_NAME: Record<string, string> = { X: 'X receiver', Z: 'Z receiver', H: 'Slot receiver', Y: 'Tight end', U: 'Second tight end', J: 'Third tight end', R: 'Running back', FB: 'Fullback', Q: 'Quarterback', LT: 'Left tackle', LG: 'Left guard', C: 'Center', RG: 'Right guard', RT: 'Right tackle', L: 'Left end' };
export const offName = (id: string, f: Formation): string => (f.id === 't-form' && id === 'H' ? 'Left halfback' : f.id === 't-form' && id === 'R' ? 'Right halfback' : f.id === 't-form' && id === 'Y' ? 'Right end' : OFF_NAME[id] ?? id);
const OFF_POS: Record<string, string> = { X: 'wr-x', Z: 'wr-z', H: 'slot', Y: 'te', U: 'te', J: 'te', R: 'rb', FB: 'fb', Q: 'qb', LT: 'ot', RT: 'ot', LG: 'og', RG: 'og', C: 'c' };
const DEF_POS: Record<string, string> = { E1: 'edge', E2: 'edge', T1: 'dt', T2: 'dt', M: 'mike', W: 'will', N: 'nickel', C1: 'cb', C2: 'cb', F: 'fs', SS: 'ss' };

function End({ pts, kind }: { pts: Pt[]; kind: 'arrow' | 'settle' | 'block' }) {
  const b = pts[pts.length - 1], a = pts[Math.max(0, pts.length - 6)];
  if (!a || !b) return null;
  const deg = (Math.atan2(sy(b[1]) - sy(a[1]), b[0] - a[0]) * 180) / Math.PI;
  return <path className="end" d={kind === 'arrow' ? 'M-1.05 -0.65L0.1 0L-1.05 0.65' : 'M0 -0.75L0 0.75'} transform={`translate(${b[0]} ${sy(b[1])}) rotate(${deg})`} />;
}

function Ground() {
  const ys = [-5, 0, 5, 10, 15, 20];
  return (
    <g aria-hidden="true">
      {ys.map((y) => <line key={y} className={y === 0 ? 'los' : 'yard'} x1={V.x0} x2={V.x1} y1={sy(y)} y2={sy(y)} />)}
      {Array.from({ length: 28 }, (_, i) => i - 8).filter((y) => y % 5 !== 0).map((y) => <g key={y} className="hash"><line x1={-3.4} x2={-2.75} y1={sy(y)} y2={sy(y)} /><line x1={2.75} x2={3.4} y1={sy(y)} y2={sy(y)} /></g>)}
    </g>
  );
}

function Routes({ scene, sel, dim }: { scene: Scene; sel: string | null; dim: boolean }) {
  return <>{scene.routes.filter((r) => r.k !== 'drop').map((r) => (
    <g key={r.id} className={`route ${r.k} ${r.read === 1 ? 'first' : ''} ${sel === r.id ? 'on' : dim && sel ? 'dim' : ''}`}><path className="path" d={d(r.pts)} /><End pts={r.pts} kind={r.end} /></g>
  ))}</>;
}

/** Small still of a play for the call sheet. */
export function Mini({ formation, play, look, only, shell }: { formation: Formation; play: Play; look: Look; only?: string; shell?: boolean }) {
  const scene = useMemo(() => compile(formation, play, look), [formation, play, look]);
  return (
    <svg className="mini" viewBox={`${V.x0} ${-V.y1} ${V.x1 - V.x0} ${V.y1 - V.y0}`} aria-hidden="true">
      <line className="los" x1={V.x0} x2={V.x1} y1={0} y2={0} />
      {shell ? scene.zones.map((z) => <ellipse key={z.id} className="zone" cx={z.c[0]} cy={sy(z.c[1])} rx={z.r[0]} ry={z.r[1]} />) : null}
      {shell ? scene.man.map((m) => { const a = scene.tracks[m.from], b = scene.tracks[m.to]; return a && b ? <line key={m.from} className="man" x1={a.xs[0]} y1={sy(a.ys[0] ?? 0)} x2={b.xs[0]} y2={sy(b.ys[0] ?? 0)} /> : null; }) : null}
      {!shell ? <Routes scene={only ? { ...scene, routes: scene.routes.filter((r) => r.id === only) } : scene} sel={null} dim={false} /> : null}
      {Object.values(scene.tracks).filter((t) => (shell ? true : t.side === 'off')).map((t) => t.side === 'def'
        ? <text key={t.id} className="dletter" x={t.xs[0]} y={sy(t.ys[0] ?? 0) + 0.9}>{t.label}</text>
        : t.id === 'C' ? <rect key={t.id} className="dot" x={(t.xs[0] ?? 0) - 0.7} y={sy(t.ys[0] ?? 0) - 0.7} width="1.4" height="1.4" /> : <circle key={t.id} className="dot" cx={t.xs[0]} cy={sy(t.ys[0] ?? 0)} r={LINEMEN.has(t.id) ? 0.7 : 1} />)}
    </svg>
  );
}

export interface FieldProps {
  formation: Formation; play: Play; look: Look; note?: string; still?: boolean; showDefense?: boolean; hideLabels?: boolean; shell?: boolean; quiet?: boolean;
  pick?: string | null; onPick?: (id: string) => void; marks?: Record<string, 'right' | 'wrong'>; autoplay?: boolean; stopAt?: number; /** Quiz: hide anything that gives the answer away. */ exam?: boolean;
}

export function Field({ formation, play, look, note, still, showDefense = true, hideLabels, shell, quiet, pick, onPick, marks, autoplay, stopAt, exam }: FieldProps) {
  const [flip, setFlip] = useState(false);
  const scene = useMemo(() => compile(formation, play, look, { flip }), [formation, play, look, flip]);
  const reads = useMemo(() => (hideLabels ? [] : placeReads(scene, V)), [scene, hideLabels]);
  const svg = useRef<SVGSVGElement>(null);
  const range = useRef<HTMLInputElement>(null);
  const time = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [slow, setSlow] = useState(false);
  const [cov, setCov] = useState(shell ?? false);
  const [space, setSpace] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const end = stopAt ?? scene.duration;
  const picked = pick !== undefined ? pick : sel;

  const paint = useCallback((t: number) => {
    time.current = t;
    const root = svg.current;
    if (!root) return;
    const f = sampleAt(scene, t);
    for (const [id, p] of Object.entries(f.players)) root.querySelector(`[data-id="${id}"]`)?.setAttribute('transform', `translate(${p[0].toFixed(3)} ${sy(p[1]).toFixed(3)})`);
    root.querySelector('[data-id="ball"]')?.setAttribute('transform', `translate(${f.ball[0].toFixed(3)} ${sy(f.ball[1]).toFixed(3)})`);
    if (range.current) range.current.value = String(t);
    setNow(Math.round(t * 10) / 10);
  }, [scene]);

  useEffect(() => { setPlaying(false); paint(0); }, [paint]);
  useEffect(() => { setSel(null); }, [play]);
  useEffect(() => { if (autoplay && !reduced()) { const t = setTimeout(() => setPlaying(true), 500); return () => clearTimeout(t); } return; }, [autoplay, scene]);
  useEffect(() => { const reset = (): void => { setPlaying(false); paint(0); }; addEventListener('beforeprint', reset); return () => removeEventListener('beforeprint', reset); }, [paint]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const tick = (n: number): void => {
      const t = time.current + ((n - last) / 1000) * (slow ? 0.35 : 1);
      last = n;
      paint(Math.min(t, end));
      if (t >= end) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, slow, paint, end]);

  const toggle = (): void => {
    if (reduced()) { const next = scene.moments.find((m) => m.t > time.current + 0.01 && m.t <= end); paint(next ? next.t : 0); return; }
    if (time.current >= end - 0.01) paint(0);
    setPlaying((p) => !p);
  };
  const jump = (t: number): void => { setPlaying(false); paint(Math.min(t, end)); };
  const choose = (id: string): void => { if (onPick) onPick(id); else setSel((s) => (s === id ? null : id)); };
  const gaps = space ? spaceAt(scene, now) : {};
  const yards = (id: string): string => (gaps[id] !== undefined ? `${gaps[id]?.toFixed(1)}` : '');

  const info = (() => {
    if (!picked || onPick) return null;
    const spotO = formation.align[picked];
    if (spotO) {
      const job = look.jobs?.[picked] ?? play.jobs[picked];
      const man = Object.entries(look.defenders).filter(([, x]) => x.duty.k === 'man' && x.duty.target === picked).map(([k]) => DEF_NAME[k] ?? k);
      return (
        <>
          <b>{offName(picked, formation)}</b>
          <span>{job?.name && job.name !== 'block' ? <>Runs a <A to={`route/${job.name}`}>{(ROUTE_TITLE[job.name] ?? job.name).toLowerCase()}</A>. </> : job?.k === 'block' ? 'Blocks. ' : job?.k === 'carry' ? 'Carries the ball, or fakes it. ' : job?.k === 'drop' ? 'Drops, reads and throws. ' : null}
            {job?.read ? `Number ${job.read} in this drawing's order. ` : null}{showDefense && man.length ? `Covered by the ${man.join(' and ').toLowerCase()}. ` : null}
            {OFF_POS[picked] ? <A to={`position/${OFF_POS[picked]}`}>About the position</A> : null}</span>
        </>
      );
    }
    const x = look.defenders[picked];
    if (!x) return null;
    const u = x.duty;
    const text = u.k === 'man' ? `Man coverage on the ${offName(u.target, formation).toLowerCase()}. ` : u.k === 'rush' ? 'Rushes. ' : u.k === 'zone' ? (u.to[1] > 12.5 ? 'Deep zone. ' : 'Underneath zone. ') : 'Fits the run. ';
    return <><b>{DEF_NAME[picked] ?? picked}</b><span>{text}{DEF_POS[picked] ? <A to={`position/${DEF_POS[picked]}`}>About the position</A> : null}</span></>;
  })();

  return (
    <figure className={`field ${picked ? 'has-sel' : ''}`}>
      <svg ref={svg} viewBox={`${V.x0} ${-V.y1} ${V.x1 - V.x0} ${V.y1 - V.y0}`} role="group" aria-label={look.alt}>
        <Ground />
        {showDefense && cov ? scene.zones.map((z) => <ellipse key={z.id} className={`zone ${picked === z.id ? 'on' : ''}`} cx={z.c[0]} cy={sy(z.c[1])} rx={z.r[0]} ry={z.r[1]} />) : null}
        {showDefense && cov ? scene.man.map((m) => { const a = scene.tracks[m.from], b = scene.tracks[m.to]; return a && b ? <line key={m.from} className="man" x1={a.xs[0]} y1={sy(a.ys[0] ?? 0)} x2={b.xs[0]} y2={sy(b.ys[0] ?? 0)} /> : null; }) : null}
        <Routes scene={scene} sel={picked} dim />
        {reads.map((r) => <text key={r.id} className={`read ${picked && picked !== r.id ? 'dim' : ''}`} x={r.p[0]} y={sy(r.p[1]) + 0.6}>{r.text}</text>)}
        {Object.values(scene.tracks).filter((t) => t.side === 'off' || showDefense).map((t) => {
          const line = LINEMEN.has(t.id);
          const cls = `${t.side} ${line ? 'line' : ''} ${picked === t.id ? 'on' : ''} ${marks?.[t.id] ?? ''}`;
          return (
            <g key={t.id} data-id={t.id} className={cls} role="button" tabIndex={0} aria-label={t.side === 'off' ? offName(t.id, formation) : DEF_NAME[t.id] ?? t.label}
              onClick={() => choose(t.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(t.id); } }}>
              <circle className="hit" r={line ? 0.85 : 1.9} />
              {t.side === 'off' ? (t.id === 'C' ? <rect x="-0.72" y="-0.72" width="1.44" height="1.44" /> : <circle className="body" r={line ? 0.74 : 1.06} />) : null}
              {line ? null : <text y={t.side === 'off' ? 0.52 : 0.68}>{t.label}</text>}
              {space && t.side === 'off' && !line && t.id !== 'Q' ? <text className="gap" y={-1.5}>{yards(t.id)}</text> : null}
            </g>
          );
        })}
        <g data-id="ball" className="ball"><ellipse rx="0.52" ry="0.34" /></g>
      </svg>
      {quiet ? null : (
        <div className="deck">
          {still ? null : (
            <div className="transport">
              <button type="button" className="play" onClick={toggle}>{playing ? 'Pause' : 'Run it'}</button>
              <input ref={range} type="range" min={0} max={end} step={0.01} defaultValue={0} aria-label="Seconds after the snap" onChange={(e) => jump(Number(e.target.value))} />
            </div>
          )}
          <div className="chips">
            {still ? null : scene.moments.filter((m) => m.t <= end).map((m) => <button key={m.label} type="button" aria-pressed={Math.abs(now - m.t) < 0.06} onClick={() => jump(m.t)}>{m.label}</button>)}
            {still ? null : <button type="button" aria-pressed={slow} onClick={() => setSlow((s) => !s)}>Slow</button>}
            <button type="button" aria-pressed={flip} onClick={() => setFlip((f) => !f)}>Flip</button>
            {showDefense && !exam ? <button type="button" aria-pressed={cov} onClick={() => setCov((c) => !c)}>Coverage</button> : null}
            {showDefense && !still && !exam ? <button type="button" aria-pressed={space} onClick={() => setSpace((c) => !c)}>Space</button> : null}
          </div>
          <figcaption aria-live="polite">{info ?? <span>{space ? 'Yards to the nearest defender, in this drawing.' : note ?? 'Tap any player.'}</span>}</figcaption>
        </div>
      )}
    </figure>
  );
}
