"use client";
// The /bot/ page's interactive charts, drawn by hand in SVG and HTML like the balance chart: a game's win chance over
// time with the bot's bets on it, profit over time by strategy, profit by the price paid, how well each forecaster's
// chances came true, and tonight's slate. Every value a hover shows is also printed somewhere without hovering.
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { STRATS, cents, chance, clock, money, signedMoney, when, type Path, type Side } from "./shared";

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
/** Round tick values for a range: 3 to 5 of them. */
export function niceTicks(lo: number, hi: number, count = 4) {
  const span = hi - lo || 1, raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
/** Step through points with the arrow keys; Escape clears. */
function stepKeys(n: number, set: (f: (i: number | null) => number | null) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") return set(() => null);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    set(i => Math.min(n - 1, Math.max(0, (i ?? n - 1) + (e.key === "ArrowLeft" ? -1 : 1))));
  };
}
const nearest = (xs: number[], x: number) => xs.reduce((b, v, i) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? i : b), 0);
const fracOf = (e: PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };

type Marker = { t: number; p: number; color: string; label: string };
/**
 * One team's chance to win over time, from Polymarket's price: the pregame drift, then the game itself, with the bot's
 * bets marked where it bought. `side` picks the team the line follows (the bot's side, or the home side).
 */
export function PathChart({ path, side, home, away, start, markers = [], compact = false, result }: {
  path: Path; side: Side; home: string; away: string; start: string; markers?: Marker[]; compact?: boolean; result?: Side | "void" | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  const tip = Date.parse(start), team = side === "home" ? home : away;
  // The full game, and at most 3 hours of the pregame drift before it.
  const pts = path.filter(p => compact || p[0] >= tip - 3 * 3600e3).map(([t, p, m]) => ({ t, p: side === "home" ? p : 1 - p, lead: m == null ? null : side === "home" ? m : -m }));
  if (pts.length < 2) return <p className="text-[12.5px] text-mute">{compact ? "The price chart fills in as the bot keeps watching this game." : "No price history for this game: the bot started recording it on Dec 7."}</p>;
  const t0 = Math.min(pts[0].t, ...markers.map(m => m.t)), t1 = Math.max(pts.at(-1)!.t, ...markers.map(m => m.t), compact ? 0 : Math.min(tip, pts.at(-1)!.t));
  const X = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * 100 : 50), Y = (p: number) => 100 - p * 100;
  const line = pts.map((q, i) => `${i ? "L" : "M"}${X(q.t).toFixed(2)},${Y(q.p).toFixed(2)}`).join(" ");
  const h = hover == null ? null : pts[hover], m = mark == null ? null : markers[mark];
  const leadText = (l: number | null) => (l == null ? "before the start" : l === 0 ? "tied" : l > 0 ? `${team} up ${l}` : `${team} down ${-l}`);
  const last = pts.at(-1)!;
  const showTip = tip > t0 && tip < t1;
  return (
    <figure className="text-[12px]">
      <figcaption className="mb-1.5 flex min-h-[18px] flex-wrap items-baseline gap-x-3 text-mute">
        <span>{team}&apos;s chance to win, from Polymarket&apos;s price</span>
        <span className="ml-auto tnum" aria-live="polite">
          {m ? <><b className="text-ink">{m.label}</b> · {clock(m.t)}</> : h ? <>{clock(h.t)} · <b className="text-ink">{chance(h.p)}</b> · {leadText(h.lead)}</> : <>{result && result !== "void" ? (result === side ? `${team} won` : `${team} lost`) : "Latest"} · <b className="text-ink">{chance(last.p)}</b></>}
        </span>
      </figcaption>
      <div
        className={`relative ml-9 ${compact ? "h-[72px]" : "h-[150px]"} touch-none outline-none focus-visible:ring-2 focus-visible:ring-bulb`}
        role="img" tabIndex={0}
        aria-label={`${team}'s chance to win went from ${chance(pts[0].p)} to ${chance(last.p)}${markers.length ? `, with ${markers.length} bet${markers.length === 1 ? "" : "s"} marked` : ""}. Use the arrow keys to step through it.`}
        onPointerMove={e => { setMark(null); setHover(nearest(pts.map(q => X(q.t)), fracOf(e) * 100)); }}
        onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={stepKeys(pts.length, setHover)}
      >
        {[0, 0.5, 1].map(v => (
          <div key={v} className={`absolute inset-x-0 border-t ${v === 0.5 ? "border-line2" : "border-line"}`} style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-9 -top-2 w-7 text-right text-[10.5px] text-dim tnum">{chance(v)}</span>
          </div>
        ))}
        {showTip && (
          <div className="absolute inset-y-0 border-l border-line2" style={{ left: `${X(tip)}%` }} aria-hidden>
            {!compact && <span className="absolute -top-0.5 left-1 text-[10.5px] text-dim">Start</span>}
          </div>
        )}
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={line} fill="none" stroke="rgb(var(--bulb-rgb))" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {h && !m && (
          <>
            <div className="pointer-events-none absolute inset-y-0 border-l border-line2" style={{ left: `${X(h.t)}%` }} aria-hidden />
            <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck bg-bulb" style={{ left: `${X(h.t)}%`, top: `${Y(h.p)}%` }} aria-hidden />
          </>
        )}
        {markers.map((mk, i) => (
          <button
            key={i} type="button" aria-label={`${mk.label} at ${clock(mk.t)}`}
            className="absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-bulb"
            style={{ left: `${X(mk.t)}%`, top: `${Y(mk.p)}%` }}
            onPointerEnter={() => setMark(i)} onPointerLeave={() => setMark(null)} onFocus={() => setMark(i)} onBlur={() => setMark(null)}
            onPointerMove={e => e.stopPropagation()}
          >
            <span className={`block rounded-full border-2 border-deck ${mark === i ? "h-3.5 w-3.5" : "h-3 w-3"}`} style={{ background: mk.color }} />
          </button>
        ))}
      </div>
      {!compact && (
        <div className="ml-9 mt-1 flex justify-between text-[10.5px] text-dim tnum" aria-hidden><span>{clock(t0)}</span><span>{clock(t1)}</span></div>
      )}
    </figure>
  );
}

type Series = { key: string; label: string; color: string; points: [number, number][] };
/** Cumulative profit over time, one line per strategy, with a crosshair that reads every line at once. */
export function ProfitLines({ series }: { series: Series[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const live = series.filter(s => s.points.length);
  if (!live.length) return <p className="text-sm text-mute">No settled bets match these filters.</p>;
  const ts = [...new Set(live.flatMap(s => s.points.map(p => p[0])))].sort((a, b) => a - b);
  const t0 = ts[0], t1 = ts.at(-1)!;
  const vs = live.flatMap(s => s.points.map(p => p[1]));
  const lo0 = Math.min(0, ...vs), hi0 = Math.max(0, ...vs), pad = Math.max(0.5, (hi0 - lo0) * 0.12), lo = lo0 - pad, hi = hi0 + pad;
  const X = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * 100 : 100), Y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  // Profit only changes when a game settles, so each line steps.
  const at = (s: Series, t: number) => { let v = 0; for (const p of s.points) { if (p[0] > t) break; v = p[1]; } return v; };
  const path = (s: Series) => { let d = `M${X(t0).toFixed(2)},${Y(0).toFixed(2)}`; for (const [t, v] of s.points) d += ` H${X(t).toFixed(2)} V${Y(v).toFixed(2)}`; return `${d} H100`; };
  const ticks = niceTicks(lo0, hi0, 4);
  // End labels on the right, dropped where two would overlap (the legend above always names every line).
  const ends = live.map(s => ({ s, v: s.points.at(-1)![1] })).sort((a, b) => Y(a.v) - Y(b.v));
  const keep = ends.filter((e, i) => i === 0 || Y(e.v) - Y(ends[i - 1].v) >= 9);
  const h = hover == null ? null : ts[hover];
  return (
    <figure>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]" aria-label="Lines">
        {live.map(s => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-[2px] w-3.5 rounded" style={{ background: s.color }} aria-hidden />
            <span className="text-mute">{s.label}</span> <b className="tnum">{signedMoney(h == null ? s.points.at(-1)![1] : at(s, h))}</b>
          </li>
        ))}
        <li className="ml-auto text-mute tnum">{h == null ? "Now" : when(h)}</li>
      </ul>
      <div
        className="relative ml-12 mr-3 h-[220px] sm:mr-36 touch-none outline-none focus-visible:ring-2 focus-visible:ring-bulb"
        role="img" tabIndex={0}
        aria-label={`Profit by strategy: ${live.map(s => `${s.label} ${signedMoney(s.points.at(-1)![1])}`).join(", ")}. Use the arrow keys to step through it.`}
        onPointerMove={e => setHover(nearest(ts.map(X), fracOf(e) * 100))} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={stepKeys(ts.length, setHover)}
      >
        {ticks.map(v => (
          <div key={v} className={`absolute inset-x-0 border-t ${v === 0 ? "border-line2" : "border-line"}`} style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-12 -top-2 w-10 text-right text-[10.5px] text-dim tnum">{v === 0 ? "$0" : signedMoney(v).replace(".00", "")}</span>
          </div>
        ))}
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {live.map(s => <path key={s.key} d={path(s)} fill="none" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />)}
        </svg>
        {live.map(s => { const v = h == null ? s.points.at(-1)![1] : at(s, h); return <span key={s.key} className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck" style={{ left: `${h == null ? 100 : X(h)}%`, top: `${Y(v)}%`, background: s.color }} aria-hidden />; })}
        {h != null && <div className="pointer-events-none absolute inset-y-0 border-l border-line2" style={{ left: `${X(h)}%` }} aria-hidden />}
        {keep.map(({ s, v }) => <span key={s.key} className="absolute left-full ml-2.5 hidden -translate-y-1/2 whitespace-nowrap sm:block text-[11px] text-mute" style={{ top: `${Y(v)}%` }} aria-hidden>{s.label}</span>)}
      </div>
      <div className="ml-12 mr-3 mt-1.5 flex sm:mr-36 justify-between text-[10.5px] text-dim" aria-hidden><span>{when(t0, false)}</span><span>{when(t1, false)}</span></div>
    </figure>
  );
}

/** expect is the sum of the prices paid: how many of the bets the prices said would win. */
export type Bucket = { lo: number; hi: number; label: string; n: number; wins: number; cost: number; pnl: number; expect: number };
/** Profit by the price the bot paid, as bars from a zero line. A bucket is a button: it filters the game list below. */
export function ProfitBars({ buckets, picked, onPick }: { buckets: Bucket[]; picked: number | null; onPick: (i: number | null) => void }) {
  const max = Math.max(0.01, ...buckets.map(b => Math.abs(b.pnl))), mixed = buckets.some(b => b.pnl < 0) && buckets.some(b => b.pnl > 0);
  return (
    <ul className="space-y-1">
      {buckets.map((b, i) => {
        const w = (Math.abs(b.pnl) / max) * (mixed ? 50 : 100), neg = b.pnl < 0;
        return (
          <li key={b.label}>
            <button
              type="button" aria-pressed={picked === i} disabled={!b.n} onClick={() => onPick(picked === i ? null : i)}
              className={`grid w-full grid-cols-[96px_1fr] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-deck2 disabled:opacity-40 aria-pressed:bg-deck2 aria-pressed:ring-1 aria-pressed:ring-line2 sm:grid-cols-[130px_1fr]`}
            >
              <span className="text-[13px] font-semibold">{b.label}<span className="block text-[11.5px] font-normal text-mute">{b.n} bet{b.n === 1 ? "" : "s"}</span></span>
              <span className="block">
                <span className="relative block h-[14px]">
                  {mixed && <span className="absolute inset-y-[-4px] left-1/2 border-l border-line2" aria-hidden />}
                  {b.n > 0 && (
                    <span
                      className={`absolute top-0 h-full ${neg ? "rounded-l bg-loss" : "rounded-r bg-win"}`}
                      style={mixed ? (neg ? { right: "50%", width: `${w}%` } : { left: "50%", width: `${w}%` }) : { left: 0, width: `${w}%` }}
                      aria-hidden
                    />
                  )}
                </span>
                <span className="mt-1 block text-[12px] text-mute tnum">
                  <b className={neg ? "text-loss" : b.pnl > 0 ? "text-win" : "text-ink"}>{signedMoney(b.pnl)}</b>
                  {b.n > 0 && <> · {money(b.cost + b.pnl)} back on {money(b.cost)} · won {b.wins} of {b.n}, the prices expected about {b.expect < 1 && b.expect > 0 ? "1 or fewer" : Math.round(b.expect)}</>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export type CalBin = { lo: number; hi: number; n: number; said: number; won: number };
/**
 * Did a forecaster's chances come true? Each dot is a group of games by the favourite's chance (50-60%, 60-70%, ...):
 * across, what it said; up, how often that favourite won. Dots on the diagonal mean its chances were right.
 */
export function Calibration({ name, bins, games, picked, logLoss }: { name: string; bins: CalBin[]; games: number; picked: number; logLoss: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const maxN = Math.max(1, ...bins.map(b => b.n));
  const X = (p: number) => ((p - 0.5) / 0.5) * 100, Y = (p: number) => 100 - p * 100;
  const b = hover == null ? null : bins[hover];
  return (
    <figure className="deck p-4">
      <figcaption className="flex items-baseline justify-between gap-2"><b className="text-[14px]">{name}</b><span className="text-[11.5px] text-mute tnum">{games} games</span></figcaption>
      <p className="mt-0.5 min-h-[34px] text-[12px] text-mute tnum" aria-live="polite">
        {b ? <>Said {chance(b.lo)}–{chance(b.hi)} ({b.n} games): the favourite won <b className="text-ink">{chance(b.won)}</b>, against {chance(b.said)} said.</> : <>Picked the winner in <b className="text-ink">{chance(picked)}</b> of games{logLoss != null ? `; log loss ${logLoss.toFixed(3)}` : ""}.</>}
      </p>
      <div className="relative ml-8 mt-2 h-[150px]">
        {[0, 0.5, 1].map(v => (
          <div key={v} className="absolute inset-x-0 border-t border-line" style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-8 -top-2 w-6 text-right text-[10px] text-dim tnum">{chance(v)}</span>
          </div>
        ))}
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <line x1={X(0.5)} y1={Y(0.5)} x2={X(1)} y2={Y(1)} stroke="rgb(var(--line-2-rgb))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        {bins.map((d, i) => d.n > 0 && (
          <button
            key={i} type="button" aria-label={`${name} said ${chance(d.lo)} to ${chance(d.hi)} in ${d.n} games; the favourite won ${chance(d.won)}`}
            className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-bulb"
            style={{ left: `${X(d.said)}%`, top: `${Y(d.won)}%` }}
            onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          >
            <span className="block rounded-full border-2 border-deck" style={{ width: 8 + 12 * Math.sqrt(d.n / maxN), height: 8 + 12 * Math.sqrt(d.n / maxN), background: "var(--s1)", opacity: hover == null || hover === i ? 1 : 0.55 }} />
          </button>
        ))}
      </div>
      <div className="ml-8 mt-1 flex justify-between text-[10px] text-dim" aria-hidden><span>Said 50%</span><span>Said 100%</span></div>
    </figure>
  );
}

export type SlateGame = { id: string; t: number; fav: number | null; planned: boolean; label: string; detail: string };
/** Tonight's games by start time and by how lopsided they are. Filled dots have money planned; tap one to jump to it. */
export function Slate({ games, onPick, children }: { games: SlateGame[]; onPick: (id: string) => void; children?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = games.filter(g => g.fav != null);
  if (shown.length < 2) return null;
  const t0 = Math.min(...shown.map(g => g.t)), t1 = Math.max(...shown.map(g => g.t)), span = Math.max(3600e3, t1 - t0);
  const X = (t: number) => 4 + ((t - t0) / span) * 92, Y = (p: number) => 100 - ((p - 0.5) / 0.5) * 100;
  // Games starting together sit side by side instead of on top of each other.
  const order = new Map<string, number>(), count = new Map<number, number>();
  for (const g of shown) { const k = Math.round(g.t / 60e3); order.set(g.id, count.get(k) ?? 0); count.set(k, (count.get(k) ?? 0) + 1); }
  const step = span / 3600e3 > 8 ? 2 : 1, hours: number[] = [];
  for (let t = Math.ceil(t0 / 3600e3) * 3600e3; t <= t0 + span; t += step * 3600e3) hours.push(t);
  const h = hover == null ? null : shown[hover];
  return (
    <figure className="deck p-4 sm:p-5">
      <figcaption className="mb-2 flex flex-wrap items-baseline gap-x-4 text-[12.5px] text-mute">
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--s1)" }} aria-hidden />Money planned</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: "var(--s1)" }} aria-hidden />No bet at these numbers</span>
        <span className="ml-auto min-h-[18px] tnum" aria-live="polite">{h ? <><b className="text-ink">{h.label}</b> · {h.detail}</> : "Up: how sure the market is about the favourite"}</span>
      </figcaption>
      {children}
      <div className="relative ml-9 h-[170px]">
        {[0.5, 0.75, 1].map(v => (
          <div key={v} className="absolute inset-x-0 border-t border-line" style={{ top: `${Y(v)}%` }} aria-hidden>
            <span className="absolute -left-9 -top-2 w-7 text-right text-[10.5px] text-dim tnum">{chance(v)}</span>
          </div>
        ))}
        {shown.map((g, i) => {
          const k = Math.round(g.t / 60e3), n = count.get(k) ?? 1, dx = ((order.get(g.id) ?? 0) - (n - 1) / 2) * 9;
          return (
            <button
              key={g.id} type="button" aria-label={`${g.label}: ${g.detail}`}
              className="absolute flex h-6 w-6 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-bulb"
              style={{ left: `${X(g.t)}%`, top: `${Y(g.fav!)}%`, transform: `translate(calc(-50% + ${dx}px), -50%)` }}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => onPick(g.id)}
            >
              <span className={`block rounded-full border-2 ${hover === i ? "h-3.5 w-3.5" : "h-2.5 w-2.5"}`} style={g.planned ? { background: "var(--s1)", borderColor: "rgb(var(--deck-rgb))" } : { borderColor: "var(--s1)", background: "rgb(var(--deck-rgb))" }} />
            </button>
          );
        })}
      </div>
      <div className="relative ml-9 mt-1.5 h-4 text-[10.5px] text-dim tnum" aria-hidden>
        {hours.map(t => <span key={t} className="absolute -translate-x-1/2" style={{ left: `${X(t)}%` }}>{new Date(t).toLocaleTimeString("en-US", { hour: "numeric" })}</span>)}
      </div>
    </figure>
  );
}

/** Two teams' chances as one split bar, the favourite in the series colour. */
export function SplitBar({ away, home, pHome }: { away: string; home: string; pHome: number }) {
  const favHome = pHome >= 0.5;
  return (
    <div>
      <p className="flex justify-between gap-3 text-[13px] tnum">
        <span className={favHome ? "text-mute" : "font-semibold"}>{away} {chance(1 - pHome)}</span>
        <span className={favHome ? "font-semibold" : "text-mute"}>{home} {chance(pHome)}</span>
      </p>
      <div className="mt-1.5 flex h-2 gap-[2px]" role="img" aria-label={`${away} ${chance(1 - pHome)}, ${home} ${chance(pHome)}`}>
        <span className="rounded-full" style={{ width: `${(1 - pHome) * 100}%`, background: favHome ? "rgb(var(--line-2-rgb))" : "var(--s1)" }} />
        <span className="rounded-full" style={{ width: `${pHome * 100}%`, background: favHome ? "var(--s1)" : "rgb(var(--line-2-rgb))" }} />
      </div>
    </div>
  );
}

/** Each forecaster's chance for one game, on one shared 0-100% track with the even line marked. */
export function SourceRows({ rows, away, home, winner }: { rows: { name: string; home: number }[]; away: string; home: string; winner?: Side | null }) {
  return (
    <ul className="space-y-1.5">
      {rows.map(r => {
        const fav = r.home >= 0.5 ? home : away, p = r.home >= 0.5 ? r.home : 1 - r.home, right = winner ? (winner === "home") === r.home >= 0.5 : null;
        return (
          <li key={r.name} className="grid grid-cols-[104px_1fr_auto] items-center gap-3 text-[12.5px]">
            <span className="truncate text-mute">{r.name}</span>
            <span className="relative block h-[3px] rounded-full bg-line2/60" aria-hidden>
              <span className="absolute -top-[4px] left-1/2 h-[11px] border-l border-mute/60" />
              <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck bg-ink" style={{ left: `${r.home * 100}%` }} />
            </span>
            <span className="tnum">{fav} {chance(p)}{right != null && <span className={`ml-1.5 text-[11px] font-semibold ${right ? "text-win" : "text-loss"}`}>{right ? "✓ right" : "✗ wrong"}</span>}</span>
          </li>
        );
      })}
      <li className="grid grid-cols-[104px_1fr_auto] gap-3 text-[10.5px] text-dim" aria-hidden><span /><span className="flex justify-between"><span>{away}</span><span>even</span><span>{home}</span></span><span /></li>
    </ul>
  );
}

/** A fill as a chart marker: where the bot bought, on the line of the team the chart follows. */
export function fillMarker(f: { t: number; side: Side; price: number; strat: string; team: string; cost: number }, side: Side): Marker {
  return { t: f.t, p: f.side === side ? f.price : 1 - f.price, color: STRATS[f.strat]?.color ?? "rgb(var(--ink-rgb))", label: `${STRATS[f.strat]?.label ?? f.strat}: ${money(f.cost)} on ${f.team} at ${cents(f.price)}` };
}
