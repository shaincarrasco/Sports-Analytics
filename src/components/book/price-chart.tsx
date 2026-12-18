"use client";
// The game page's price chart: one side's chance to win over time from Polymarket's price, drawn by hand in SVG and
// HTML like the /bot/ page's charts (src/app/bot/charts.tsx). The bot's bets and yours are marked where they were bought.
// The line can follow either side, and zoom to the hours around the start. Every value a hover shows is also in the
// table under the chart, and the arrow keys step through the points.
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Point, Side } from "./game-data";

export type Marker = { t: number; side: Side; price: number; color: string; label: string; ring?: boolean };

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const pctText = (p: number) => (p > 0 && p < 0.005 ? "<1%" : p > 0.995 && p < 1 ? ">99%" : `${Math.round(p * 100)}%`);
const timeText = (t: number, withDay: boolean) => new Date(t).toLocaleString("en-US", withDay ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { hour: "numeric", minute: "2-digit" });
const nearest = (xs: number[], x: number) => xs.reduce((b, v, i) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? i : b), 0);

/** At most n points, evenly spread, always keeping the first and last: for the table under the chart. */
export function sample(points: Point[], n: number): Point[] {
  if (points.length <= n) return points;
  return Array.from({ length: n }, (_, i) => points[Math.round((i * (points.length - 1)) / (n - 1))]);
}

export default function PriceChart({ points, home, away, start, markers = [], source, result, initialSide = "home", order = ["away", "home"], homeOnly = false }: {
  points: Point[]; home: string; away: string; start: string; markers?: Marker[]; source: string; result?: Side | "void" | null; initialSide?: Side;
  /** The order the two sides are named in: away first for team sports, Polymarket's order (home slot first) for tennis. */
  order?: [Side, Side];
  /** A 3-way game (soccer): only the home side's price, since the other side is not 1 minus it when a draw is possible. */
  homeOnly?: boolean;
}) {
  const [chosen, setSide] = useState<Side>(initialSide);
  const side: Side = homeOnly ? "home" : chosen;
  const [zoom, setZoom] = useState<"all" | "start">("all");
  const [hover, setHover] = useState<number | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  const tip = Date.parse(start), team = side === "home" ? home : away;
  const all = useMemo(() => points.map(([t, p]) => [t, side === "home" ? p : 1 - p] as Point), [points, side]);
  const canZoom = all.length > 1 && all[0][0] < tip - 6 * 3600e3;
  const pts = zoom === "start" && canZoom ? all.filter(p => p[0] >= tip - 3 * 3600e3) : all;
  const mks = markers.filter(m => !homeOnly || m.side === "home").map(m => ({ ...m, p: m.side === side ? m.price : 1 - m.price })).filter(m => !pts.length || m.t >= pts[0][0] - 3600e3);

  if (pts.length < 2) {
    return <p className="text-[13px] text-mute">No price history yet: Polymarket&apos;s chart for this game fills in once its market trades.</p>;
  }
  const t0 = Math.min(pts[0][0], ...mks.map(m => m.t)), t1 = Math.max(pts.at(-1)![0], ...mks.map(m => m.t));
  const X = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * 100 : 50), Y = (p: number) => 100 - p * 100;
  const line = pts.map(([t, p], i) => `${i ? "L" : "M"}${X(t).toFixed(2)},${Y(p).toFixed(2)}`).join(" ");
  const area = `${line} L${X(pts.at(-1)![0]).toFixed(2)},100 L${X(pts[0][0]).toFixed(2)},100 Z`;
  const multiDay = t1 - t0 > 20 * 3600e3;
  const h = hover == null ? null : pts[hover], m = mark == null ? null : mks[mark];
  const last = pts.at(-1)!, firstP = pts[0][1];
  const lo = pts.reduce((a, b) => (b[1] < a[1] ? b : a)), hi = pts.reduce((a, b) => (b[1] > a[1] ? b : a));
  const showTip = tip > t0 && tip < t1;
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") return setHover(null);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    setMark(null);
    setHover(i => (e.key === "Home" ? 0 : e.key === "End" ? pts.length - 1 : Math.min(pts.length - 1, Math.max(0, (i ?? pts.length - 1) + (e.key === "ArrowLeft" ? -1 : 1)))));
  };
  const onMove = (e: PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); setMark(null); setHover(nearest(pts.map(p => X(p[0])), clamp(((e.clientX - r.left) / r.width) * 100))); };
  const word = result && result !== "void" ? (result === side ? `${team} won` : `${team} lost`) : "Latest";
  const table = sample(pts, 24);

  return (
    <figure className="m-0 text-[12px]">
      <div className="mb-3 flex flex-wrap items-center gap-2 [&>.seg]:max-w-full [&>.seg]:shrink-0">
        <div className="seg" role="group" aria-label="Whose chance the line follows">
          {(homeOnly ? (["home"] as Side[]) : order).map(s => <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className="max-w-[13rem] truncate !flex-auto">{s === "home" ? home : away}</button>)}
        </div>
        {canZoom && (
          <div className="seg" role="group" aria-label="Time range">
            <button type="button" aria-pressed={zoom === "all"} onClick={() => setZoom("all")}>All</button>
            <button type="button" aria-pressed={zoom === "start"} onClick={() => setZoom("start")}>From 3 h before</button>
          </div>
        )}
      </div>
      <figcaption className="mb-1.5 flex min-h-[36px] flex-wrap items-baseline gap-x-3 text-mute">
        <span>{team}&apos;s chance to win</span>
        <span className="ml-auto text-[13px] tnum" aria-live="polite">
          {m ? <><b className="text-ink">{m.label}</b> · {timeText(m.t, multiDay)}</>
            : h ? <>{timeText(h[0], multiDay)} · <b className="text-ink">{pctText(h[1])}</b> <span className="text-dim">({Math.round(h[1] * 100)}¢)</span></>
            : <>{word} · <b className="font-display text-[20px] text-ink">{pctText(last[1])}</b></>}
        </span>
      </figcaption>
      <div
        className="relative ml-9 h-[180px] touch-none outline-none focus-visible:ring-2 focus-visible:ring-bulb sm:h-[220px]"
        role="img" tabIndex={0}
        aria-label={`${team}'s chance to win by Polymarket's price went from ${pctText(firstP)} to ${pctText(last[1])}, between ${pctText(lo[1])} and ${pctText(hi[1])}${mks.length ? `, with ${mks.length} bet${mks.length === 1 ? "" : "s"} marked` : ""}. Use the arrow keys to step through it.`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={onKey}
      >
        {[0, 0.25, 0.5, 0.75, 1].map(v => (
          <div key={v} className={`absolute inset-x-0 border-t ${v === 0.5 ? "border-line2" : "border-line"}`} style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-9 -top-2 w-7 text-right text-[10.5px] text-dim tnum">{pctText(v)}</span>
          </div>
        ))}
        {showTip && (
          <div className="absolute inset-y-0 border-l border-dashed border-line2" style={{ left: `${X(tip)}%` }} aria-hidden>
            <span className={`absolute -top-0.5 text-[10.5px] text-dim ${X(tip) > 88 ? "right-1" : "left-1"}`}>Start</span>
          </div>
        )}
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={area} fill="rgb(var(--bulb-rgb) / 0.08)" stroke="none" />
          <path d={line} fill="none" stroke="rgb(var(--bulb-rgb))" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {!h && !m && <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck bg-bulb" style={{ left: `${X(last[0])}%`, top: `${Y(last[1])}%` }} aria-hidden />}
        {h && !m && (
          <>
            <div className="pointer-events-none absolute inset-y-0 border-l border-line2" style={{ left: `${X(h[0])}%` }} aria-hidden />
            <span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck bg-bulb" style={{ left: `${X(h[0])}%`, top: `${Y(h[1])}%` }} aria-hidden />
          </>
        )}
        {mks.map((mk, i) => (
          <button
            key={i} type="button" aria-label={`${mk.label}, ${timeText(mk.t, true)}`}
            className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-bulb"
            style={{ left: `${X(mk.t)}%`, top: `${Y(mk.p)}%` }}
            onPointerEnter={() => setMark(i)} onPointerLeave={() => setMark(null)} onFocus={() => setMark(i)} onBlur={() => setMark(null)}
            onPointerMove={e => e.stopPropagation()}
          >
            <span className={`block rounded-full border-2 ${mark === i ? "h-4 w-4" : "h-3 w-3"} ${mk.ring ? "border-[rgb(var(--ink-rgb))]" : "border-deck"}`} style={{ background: mk.color }} />
          </button>
        ))}
      </div>
      <div className="ml-9 mt-1 flex justify-between text-[10.5px] text-dim tnum" aria-hidden><span>{timeText(t0, multiDay)}</span><span>{timeText(t1, multiDay)}</span></div>
      <p className="mt-2 text-[11.5px] text-dim">{source}</p>
      <details className="mt-2 text-[12.5px]">
        <summary className="link cursor-pointer font-semibold">Show the prices as a table</summary>
        <div className="scroll-x mt-2 max-h-72 overflow-y-auto">
          <table className="w-full max-w-md border-collapse tnum">
            <thead><tr className="text-left text-[11.5px] text-dim"><th scope="col" className="py-1 pr-4 font-semibold">Time</th><th scope="col" className="py-1 pr-4 font-semibold">{team}</th><th scope="col" className="py-1 font-semibold">{side === "home" ? away : home}</th></tr></thead>
            <tbody>
              {table.map(([t, p]) => (
                <tr key={t} className="border-t border-line"><td className="py-1 pr-4 text-mute">{timeText(t, true)}</td><td className="py-1 pr-4">{pctText(p)}</td><td className="py-1">{pctText(1 - p)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
