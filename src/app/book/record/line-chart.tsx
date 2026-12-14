"use client";
// One or two lines over time on one money (or units) axis, drawn by hand like the /bot/ page's charts: a reference line
// (the starting balance, or zero), a crosshair that reads every line at once, arrow keys to step through it, and the
// latest value of each line printed above the plot, so nothing needs a hover.
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { niceTicks } from "@/app/bot/charts";
import { valueAt, type Point } from "./record-data";

export type Line = { key: string; label: string; color: string; points: Point[]; step?: boolean; dashed?: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dayTime = (t: number) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function LineChart({ lines, base, fmt, tick, label, height = 200, daysOnly = false, baseLabel }: {
  lines: Line[]; base: number; fmt: (v: number) => string; tick?: (v: number) => string; label: string; height?: number; daysOnly?: boolean; baseLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const live = lines.filter(l => l.points.length > 1);
  if (!live.length) return null;
  const ts = [...new Set(live.flatMap(l => l.points.map(p => p[0])))].sort((a, b) => a - b);
  const t0 = ts[0], t1 = ts.at(-1)!;
  const vs = live.flatMap(l => l.points.map(p => p[1]));
  const lo0 = Math.min(base, ...vs), hi0 = Math.max(base, ...vs), pad = Math.max((hi0 - lo0) * 0.12, Math.abs(base) * 0.002, 0.5);
  const lo = lo0 - pad, hi = hi0 + pad;
  const X = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * 100 : 50), Y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  const path = (l: Line) => l.points.map(([t, v], i) => (i === 0 ? `M${X(t).toFixed(2)},${Y(v).toFixed(2)}` : l.step ? ` H${X(t).toFixed(2)} V${Y(v).toFixed(2)}` : ` L${X(t).toFixed(2)},${Y(v).toFixed(2)}`)).join("");
  const ticks = niceTicks(lo0, hi0, 3).filter(v => Math.abs(Y(v) - Y(base)) > 9);
  const h = hover == null ? null : ts[hover];
  const at = (l: Line) => (h == null ? l.points.at(-1)![1] : h < l.points[0][0] ? null : valueAt(l.points, h));
  // Names at the right end of each line, dropped where two would collide (the legend above always names both).
  const ends = live.map(l => ({ l, y: Y(l.points.at(-1)![1]) })).sort((a, b) => a.y - b.y);
  const keep = ends.filter((e, i) => i === 0 || e.y - ends[i - 1].y >= 10);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width, 0, 1) * 100;
    setHover(ts.reduce((b, t, i) => (Math.abs(X(t) - x) < Math.abs(X(ts[b]) - x) ? i : b), 0));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") return setHover(null);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover(i => clamp((i ?? ts.length - 1) + (e.key === "ArrowLeft" ? -1 : 1), 0, ts.length - 1));
  };
  return (
    <figure className="text-[12.5px]">
      <figcaption className="mb-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {live.length > 1 && live.map(l => {
          const v = at(l);
          return (
            <span key={l.key} className="flex items-center gap-1.5">
              <span className="inline-block h-[3px] w-4 rounded" style={{ background: l.color }} aria-hidden />
              <span className="text-mute">{l.label}</span> <b className="tnum">{v == null ? "—" : fmt(v)}</b>
            </span>
          );
        })}
        {live.length === 1 && <span className="text-mute">{label}</span>}
        <span className="ml-auto text-mute tnum" aria-live="polite">
          {h == null ? (live.length === 1 ? <>Latest <b className="text-ink">{fmt(live[0].points.at(-1)![1])}</b></> : "Latest") : <>{daysOnly ? day(h) : dayTime(h)}{live.length === 1 && at(live[0]) != null ? <> · <b className="text-ink">{fmt(at(live[0])!)}</b></> : null}</>}
        </span>
      </figcaption>
      <div
        className="relative ml-12 mr-2 touch-none outline-none focus-visible:ring-2 focus-visible:ring-bulb sm:mr-24"
        style={{ height }}
        role="img" tabIndex={0}
        aria-label={`${label}: ${live.map(l => `${l.label} from ${fmt(l.points[0][1])} to ${fmt(l.points.at(-1)![1])}`).join("; ")}, ${day(t0)} to ${day(t1)}. Use the arrow keys to step through it.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={key}
      >
        {ticks.map(v => (
          <div key={v} className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-12 -top-2 w-10 text-right text-[10.5px] text-dim tnum">{(tick ?? fmt)(v)}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 border-t border-line2" style={{ top: `${Y(base)}%` }} aria-hidden>
          <span className="absolute -left-12 -top-2 w-10 text-right text-[10.5px] text-mute tnum">{baseLabel ?? (tick ?? fmt)(base)}</span>
        </div>
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {live.map(l => <path key={l.key} d={path(l)} fill="none" stroke={l.color} strokeWidth="2" strokeDasharray={l.dashed ? "4 3" : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />)}
        </svg>
        {h != null && <div className="pointer-events-none absolute inset-y-0 border-l border-line2" style={{ left: `${X(h)}%` }} aria-hidden />}
        {live.map(l => {
          const v = at(l);
          if (v == null) return null;
          return <span key={l.key} className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck" style={{ left: `${h == null ? X(l.points.at(-1)![0]) : X(h)}%`, top: `${Y(v)}%`, background: l.color }} aria-hidden />;
        })}
        {live.length > 1 && keep.map(({ l, y }) => <span key={l.key} className="absolute left-full ml-3 hidden -translate-y-1/2 whitespace-nowrap text-[11.5px] text-mute sm:block" style={{ top: `${y}%` }} aria-hidden>{l.label}</span>)}
      </div>
      <div className="ml-12 mr-2 mt-1.5 flex justify-between text-[10.5px] text-dim tnum sm:mr-24" aria-hidden><span>{day(t0)}</span><span>{day(t1)}</span></div>
    </figure>
  );
}
