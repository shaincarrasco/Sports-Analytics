import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HALF, replay, replayAt, type ReplayFacts } from '@install/diagram';
import { contrast, lum, TURF } from '../lib';

const H = 31, BASE_TOP = 20;
const sy = (y: number): number => -y;
const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Team colour that shows on the field: whichever of the two stands out more. */
export const onField = (c1: string, c2: string): string => (contrast(c1, TURF) >= 2.4 ? c1 : contrast(c2, TURF) >= contrast(c1, TURF) ? c2 : c1);

export interface ReplayProps { facts: ReplayFacts; colors: [string, string]; defName: string; offName: string; auto?: boolean; onDone?: () => void; label: string }

/** Overhead view of one real play. Solid is recorded; faint is placed to fill the picture. */
export function Replay({ facts: f, colors, defName, offName, auto, onDone, label }: ReplayProps) {
  const scene = useMemo(() => replay(f), [f]);
  const svg = useRef<SVGSVGElement>(null), cam = useRef<SVGGElement>(null), range = useRef<HTMLInputElement>(null);
  const time = useRef(0);
  const [playing, setPlaying] = useState(false), [slow, setSlow] = useState(false), [now, setNow] = useState(0);
  const yl = f.yl ?? 50;
  const top = Math.min(BASE_TOP, yl + 11.5), hi = Math.max(0, yl + 13 - top);
  const tc = onField(...colors), ink = lum(tc) > 0.32 ? '#0B0D10' : '#FFFFFF';
  const done = useRef(onDone); done.current = onDone;

  const paint = useCallback((t: number) => {
    time.current = t;
    const root = svg.current; if (!root) return;
    const s = replayAt(scene, t);
    for (const [id, p] of Object.entries(s.players)) root.querySelector(`[data-id="${id}"]`)?.setAttribute('transform', `translate(${p[0].toFixed(3)} ${sy(p[1]).toFixed(3)})`);
    // Held beside the man so it never covers his number.
    const held = scene.tracks.some((k) => { const p = k.real ? s.players[k.id] : undefined; return !!p && Math.hypot(p[0] - s.ball[0], p[1] - s.ball[1]) < 0.7; });
    root.querySelector('[data-id="ball"]')?.setAttribute('transform', `translate(${(s.ball[0] + (held ? 1.55 : 0)).toFixed(3)} ${sy(s.ball[1]).toFixed(3)})`);
    const shift = s.ball[1] < top - H + 4 ? s.ball[1] - (top - H + 4) : Math.min(hi, Math.max(0, s.ball[1] - top + 11));
    cam.current?.setAttribute('transform', `translate(0 ${shift.toFixed(3)})`);
    if (range.current) range.current.value = String(t);
    setNow(Math.round(t * 10) / 10);
  }, [scene, top, hi]);
  useEffect(() => { setPlaying(false); paint(0); if (!auto) return; if (reduced()) { paint(scene.duration); return; } const t = setTimeout(() => setPlaying(true), 450); return () => clearTimeout(t); }, [paint, auto, scene]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), hold: ReturnType<typeof setTimeout> | undefined;
    const tick = (n: number): void => {
      const t = time.current + ((n - last) / 1000) * (slow ? 0.4 : 1); last = n;
      paint(Math.min(t, scene.duration));
      if (t >= scene.duration) { hold = setTimeout(() => { setPlaying(false); done.current?.(); }, 500); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(hold); };
  }, [playing, slow, paint, scene]);
  const toggle = useCallback((): void => {
    if (reduced()) { const next = scene.moments.find((m) => m.t > time.current + 0.01); paint(next ? next.t : 0); return; }
    if (time.current >= scene.duration - 0.01) paint(0);
    setPlaying((p) => !p);
  }, [scene, paint]);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === ' ' && !(e.target instanceof HTMLElement && e.target.closest('button,a,input,[role=button]'))) { e.preventDefault(); toggle(); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [toggle]);
  const jump = (t: number): void => { setPlaying(false); paint(t); };

  const lines = Array.from({ length: 21 }, (_, i) => i * 5).map((m) => ({ m, y: m - (100 - yl) }));
  const ticks = Array.from({ length: 99 }, (_, i) => i + 1).filter((m) => m % 5).map((m) => m - (100 - yl));
  const toGain = f.togo !== null && f.down && f.togo < yl && !scene.kicking ? f.togo : null;
  const poly = (pts: [number, number][]): string => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${sy(p[1]).toFixed(2)}`).join('');
  const tip = scene.carry.length > 1 ? scene.carry : null;
  const deg = tip ? (Math.atan2(sy(tip[tip.length - 1]![1]) - sy(tip[tip.length - 2]![1]), tip[tip.length - 1]![0] - tip[tip.length - 2]![0]) * 180) / Math.PI : 0;
  return (
    <figure className="field replay" style={{ '--tc': tc, '--ti': ink } as React.CSSProperties}>
      <svg ref={svg} viewBox={`${-HALF} ${-top} ${HALF * 2} ${H}`} role="img" aria-label={label}>
        <g ref={cam}>
          <rect className="ez" x={-HALF} width={HALF * 2} y={sy(yl + 10)} height={10} /><rect className="ez" x={-HALF} width={HALF * 2} y={sy(-(100 - yl))} height={10} />
          <text className="ezname" x={0} y={sy(yl + 3.6)}>{defName}</text><text className="ezname" x={0} y={sy(-(100 - yl) - 6.4)}>{offName}</text>
          <g aria-hidden="true">
            {lines.map(({ m, y }) => <line key={m} className={m === 0 || m === 100 ? 'goal' : 'yard'} x1={-HALF} x2={HALF} y1={sy(y)} y2={sy(y)} />)}
            {ticks.map((y) => <g key={y} className="hash"><line x1={-3.5} x2={-2.7} y1={sy(y)} y2={sy(y)} /><line x1={2.7} x2={3.5} y1={sy(y)} y2={sy(y)} /><line x1={-HALF + 0.3} x2={-HALF + 1.1} y1={sy(y)} y2={sy(y)} /><line x1={HALF - 1.1} x2={HALF - 0.3} y1={sy(y)} y2={sy(y)} /></g>)}
            {lines.filter(({ m }) => m % 10 === 0 && m > 0 && m < 100).map(({ m, y }) => [-1, 1].map((s) => <text key={`${m}${s}`} className="ydn" x={s * 19.5} y={sy(y) + 0.75}>{m > 50 ? 100 - m : m}</text>))}
            {scene.kicking ? <path className="post" d={`M-3.08 ${sy(yl + 10)}H3.08M-3.08 ${sy(yl + 10)}V${sy(yl + 12)}M3.08 ${sy(yl + 10)}V${sy(yl + 12)}`} /> : null}
          </g>
          <path className="sideline" d={`M${-HALF} ${sy(yl + 10)}V${sy(-(100 - yl) - 10)}M${HALF} ${sy(yl + 10)}V${sy(-(100 - yl) - 10)}`} />
          <line className="los" x1={-HALF} x2={HALF} y1={0} y2={0} />
          {toGain !== null ? <line className="gain" x1={-HALF} x2={HALF} y1={sy(toGain)} y2={sy(toGain)} /> : null}
          {scene.tracks.filter((t) => !t.real).map((t) => <g key={t.id} data-id={t.id} className={`gh ${t.side}`}>{t.side === 'off' ? (t.id === 'C' ? <rect x="-0.62" y="-0.62" width="1.24" height="1.24" /> : <circle r={/^(LT|LG|RG|RT)$/.test(t.id) ? 0.64 : 0.8} />) : <path d="M-0.55 -0.55L0.55 0.55M0.55 -0.55L-0.55 0.55" />}</g>)}
          {scene.air.length ? <path className="air" d={poly(scene.air)} /> : null}
          {tip ? <><path className="carried" d={poly(tip)} /><path className="carried" d="M-0.9 -0.7L0 0L-0.9 0.7" transform={`translate(${tip[tip.length - 1]![0]} ${sy(tip[tip.length - 1]![1])}) rotate(${deg})`} /></> : null}
          {scene.spot && !tip ? <path className="miss" d="M-0.8 -0.8L0.8 0.8M0.8 -0.8L-0.8 0.8" transform={`translate(${scene.spot[0]} ${sy(scene.spot[1])})`} /> : scene.spot ? <circle className="caught" r="0.55" cx={scene.spot[0]} cy={sy(scene.spot[1])} /> : null}
          {scene.tracks.filter((t) => t.real).map((t) => <g key={t.id} data-id={t.id} className={`pm ${t.side}`}><circle r="1.35" /><text y="0.56">{t.label}</text><text className="nm" y={t.id === 'Q' || t.id === 'K' ? 3 : -1.9}>{t.name}</text></g>)}
          <g data-id="ball" className="ball"><ellipse rx="0.62" ry="0.42" /></g>
        </g>
      </svg>
      <div className="deck">
        <div className="transport"><button type="button" className="play" onClick={toggle}>{playing ? 'Pause' : 'Run it'}</button><input ref={range} type="range" min={0} max={scene.duration} step={0.01} defaultValue={0} aria-label="Seconds after the snap" onChange={(e) => jump(Number(e.target.value))} /></div>
        <div className="chips">{scene.moments.map((m, i) => <button key={m.label + i} type="button" aria-pressed={Math.abs(now - m.t) < 0.06} onClick={() => jump(m.t)}>{m.label}</button>)}<button type="button" aria-pressed={slow} onClick={() => setSlow((s) => !s)}>Slow</button></div>
      </div>
    </figure>
  );
}
