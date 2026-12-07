"use client";
// The paper bot's public record. The bot runs on one Mac and writes bot.json to the repo's data-only `bot-data` branch every
// half hour (bot/publish.mjs); this page reads it straight from GitHub, so it is fresh without a site rebuild. The snapshot
// holds settled business only, never the side of a game still to be played.
// Since 2026-12-02 the snapshot also has `live` (bot/why.mjs): every open bet with its payout and why it was placed, shown
// in the Live bets tab. While anything is open the bot publishes every 5 minutes; scores on that tab come live from ESPN.
import Link from "next/link";
import { useEffect, useState, type KeyboardEvent, type PointerEvent } from "react";
import { usePolledJson } from "@sports/ui/polling";
import { ErrorState, Loading } from "@sports/ui/states";
import FocusTabs, { type FocusTab } from "@/components/focus-tabs";
import { compactScoreboard } from "../../../scripts/lib/polymarket.mjs";
import { SPORTS, scoreboardUrls, type SportKey } from "../../../bot/sports.mjs";
// Since 2026-12-07 the bot trades every sport in bot/sports.mjs and each sport has a learning model (bot/learner.mjs). The
// What's working tab grades every strategy per sport against chance and every model against the price.

// NEXT_PUBLIC_BOT_URL lets a local build preview a snapshot the bot hasn't published yet.
export const BOT_URL = process.env.NEXT_PUBLIC_BOT_URL || "https://raw.githubusercontent.com/shaincarrasco/Sports-Analytics/bot-data/bot.json";
const STALE_MS = 75 * 60e3;

type Row = { name: string; games: number; wins: number; cost: number; pnl: number; roi: number | null; range: [number, number] | null; fees: number; twinPnl: number | null; verdict: string };
type Pred = { name: string; games: number; logLoss: number; gain: number | null; range: [number, number] | null };
type Fill = { strat: string; team: string; price: number; cost: number; pnl: number | null };
type Trade = { sport?: SportKey; away: string; home: string; start: string; settledAt: number; result: "home" | "away" | "void"; spent: number; pnl: number; fills: Fill[] };
type Graded = { text: string; american: number; start: string; result: string; profit: number };
type Parlay = { day: string; dec: number; prob: number; result: string; profit: number; legs: { text: string; american: number; result: string | null }[] };
type LiveState = { state: "pre" | "in" | "post"; period: number; clock: number; hs: number; as: number };
type GameRef = { slug: string; sport?: SportKey; espnId: string | null; home: string; away: string; start: string; live: LiveState | null };
type OpenFill = { t: number; strat: string; side: "home" | "away"; team: string; price: number; shares: number; cost: number; fee: number; payout: number; profit: number; value: number | null; why: string };
type Position = GameRef & { spent: number; value: number | null; ifHome: { team: string; pays: number; profit: number }; ifAway: { team: string; pays: number; profit: number }; fills: OpenFill[] };
type Waiting = GameRef & { kind: "bid" | "order"; strat: string; team: string; price: number; shares: number; cost: number; payout: number; why: string };
type OpenShout = { text: string; away: string; home: string; start: string; espnId: string | null; american: number; dec: number; stake: number; payout: number; profit: number; why: string };
type OpenParlay = { day: string; dec: number; prob: number; stake: number; payout: number; profit: number; legs: { text: string; american: number; start: string; result: string | null }[]; why: string };
type Live = { positions: Position[]; waiting: Waiting[]; shouts: OpenShout[]; parlay: OpenParlay | null; totals: { games: number; staked: number; value: number | null; waiting: number } };
type Snap = {
  v: number; at: number; lastPass: number | null; startedAt: number; start: number; cash: number; equity: number;
  open: { games: number; spent: number }; watched: number; skips: Record<string, number>;
  board: Row[]; predictors: Pred[]; curve: [number, number][]; offline?: [number, number][]; trades: Trade[];
  shouts: { graded: number; wins: number; units: number; clv: number | null; closed: number; recent: Graded[] };
  parlays: Parlay[]; live?: Live;
  sports?: { key: SportKey; label: string; short: string; watched: number; board: Row[] }[];
  models?: Model[];
};
type Model = { sport: SportKey; games: number; tested: number; weights: Record<string, number>; model: number | null; market: number | null; gain: number | null; range: [number, number] | null; proven: boolean; fitAt: number | null; words: string };

const STRATS: Record<string, { label: string; desc: string }> = {
  maker_join: { label: "Resting bids", desc: "Before tip-off it waits at the best bid on a coin-flip side and pays no fee. Fills only if the market trades down to it." },
  live_blend: { label: "Live model", desc: "During the game it buys when a blend of price, tip-off price, score and clock beats the asking price by 5 cents, twice in a row." },
  picks: { label: "Your picks", desc: "Before the start it puts $2 on the Picks page's pick, the market favourite, in every game of every sport, so the picks you see are played and graded." },
  learner: { label: "Learning model", desc: "Each sport's model learns from every finished game how much to trust ESPN's model, DHR and DraftKings when they disagree with the price. It bets $1 when it beats the price by 3 cents, more once it has proven itself." },
  every_game: { label: "Every game (retired)", desc: "$1 on any game nothing else touched. Retired Dec 7 after losing $19.84 on 179 games, mostly on longshots; Your picks now trades every game." },
};
const LIVE_STRATS = ["maker_join", "picks", "learner", "live_blend"];
const VERDICT: Record<string, string> = { "too few games": "Too few games", "not proven": "No edge proven", "edge shown": "Edge shown", losing: "Losing" };

const money = (v: number, digits = 2) => `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const signedMoney = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(v)}`);
const pct = (v: number | null, digits = 1) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(digits)}%`);
const tone = (v: number | null) => (v == null || v === 0 ? "" : v > 0 ? "text-win" : "text-loss");
const when = (t: number | string, time = true) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) });
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} hr ago` : when(t, false); };
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const american = (a: number) => (a > 0 ? `+${a}` : `${a}`);

export default function BotView() {
  const { data, error } = usePolledJson<Snap>(BOT_URL, 5 * 60e3);
  const [sport, setSport] = useState<SportKey | null>(null);
  if (!data) return error ? <ErrorState message={`The bot's record could not be loaded (${error}).`} /> : <Loading label="Loading the bot's record" />;
  const all = data.board.find(r => r.name === "all");
  const live = data.live, openCount = live ? live.positions.length + live.waiting.length + live.shouts.length + (live.parlay ? 1 : 0) : 0;
  const tabs: FocusTab[] = [
    ...(live ? [{ id: "live", label: "Live bets", badge: openCount || null, content: <LiveBets live={live} at={data.at} sport={sport} /> }] : []),
    { id: "working", label: "What's working", content: <Working snap={data} /> },
    { id: "strategies", label: "Strategies", content: <Strategies board={data.board} /> },
    { id: "trades", label: "Trades", badge: data.trades.length || null, content: <Trades trades={sport ? data.trades.filter(t => (t.sport ?? "cbb") === sport) : data.trades} watched={data.watched} skips={data.skips} /> },
    { id: "forecasts", label: "Forecasts", content: <Forecasts preds={data.predictors} /> },
    { id: "shouts", label: "Shouts", badge: data.shouts.graded || null, content: <Shouts s={data.shouts} parlays={data.parlays} /> },
  ];
  return (
    <>
      <Status snap={data} />
      <section aria-labelledby="bal-h" className="mb-10">
        <h2 id="bal-h" className="h-section mb-3">Balance</h2>
        <p className="font-display text-[72px] font-bold leading-none tnum sm:text-[104px]">{money(data.equity)}</p>
        <p className="mt-2 text-lg tnum"><b className={tone(data.equity - data.start)}>{signedMoney(data.equity - data.start)}</b> <span className="text-mute">since {when(data.startedAt, false)}, from {money(data.start, 0)}</span></p>
        {all && all.games > 0 && (
          <p className="mt-1 text-sm text-mute tnum">{all.games} games settled, {all.wins} won. {money(all.cost)} staked, {pct(all.roi)} back on it.{data.open.games ? ` ${money(data.open.spent)} riding on ${data.open.games} game${data.open.games === 1 ? "" : "s"} not yet settled.` : ""}</p>
        )}
        <div className="deck mt-6 p-4 sm:p-5"><EquityCurve curve={data.curve} offline={data.offline ?? []} start={data.start} /></div>
      </section>
      {(data.sports?.length ?? 0) > 1 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show bets for one sport">
          <button type="button" className="chip" aria-pressed={sport == null} onClick={() => setSport(null)}>All sports</button>
          {data.sports!.map(s => <button key={s.key} type="button" className="chip" aria-pressed={sport === s.key} onClick={() => setSport(s.key)}>{s.short}</button>)}
        </div>
      )}
      <FocusTabs tabs={tabs} />
      <footer className="mt-10 max-w-3xl space-y-3 border-t border-line pt-6 text-[13px] text-mute">
        <p>How the fills stay honest: a bet fills at the next look at the order book (20 seconds or more later), at that look&apos;s prices, and only within a cent of the price it decided on. A resting bid fills only once sellers come down to it. Fees are Polymarket&apos;s own rate. Payouts come from Polymarket&apos;s settlement, not the final score.</p>
        <p>The bot runs on one computer, so it misses games while that computer is off. What it holds still settles when it comes back.</p>
        <p>Paper money, for information, not advice. Follow the law where you are, 21 and over. If betting stops being fun, call or text 1-800-GAMBLER. See also the <Link href="/parlays/" className="link underline">parlay advisor</Link> and <Link href="/receipts/" className="link underline">the model&apos;s receipts</Link>.</p>
      </footer>
    </>
  );
}

function Status({ snap }: { snap: Snap }) {
  const seen = snap.lastPass ?? snap.at, stale = Date.now() - seen > STALE_MS;
  if (!stale) return <p className="mb-6 flex items-center gap-2 text-[13px] text-mute" role="status"><span className="h-[7px] w-[7px] rounded-full bg-win" aria-hidden />Running. Updated {ago(snap.at)}.</p>;
  return (
    <p className="deck mb-6 p-4 text-sm" role="status">
      <b>The bot is offline.</b> <span className="text-mute">Its last check was {when(seen)} ({ago(seen)}). Games in that gap are not traded; anything it already held settles when it comes back.</span>
    </p>
  );
}

function EquityCurve({ curve, offline, start }: { curve: [number, number][]; offline: [number, number][]; start: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (curve.length < 2) return <p className="text-sm text-mute">The balance chart starts after the first few hours of trading.</p>;
  const t0 = curve[0][0], t1 = curve.at(-1)![0];
  const vs = curve.map(p => p[1]);
  const span = Math.max(...vs, start) - Math.min(...vs, start), pad = Math.max(1, span * 0.15);
  const lo = Math.min(...vs, start) - pad, hi = Math.max(...vs, start) + pad;
  const X = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * 100 : 50);
  const Y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  // Stretches when the bot wasn't running (it records them) are drawn dashed rather than as a flat, made-up line.
  const pt = ([t, v]: [number, number]) => `${X(t).toFixed(2)},${Y(v).toFixed(2)}`;
  const isGap = (i: number) => i > 0 && offline.some(([a, b]) => curve[i - 1][0] <= a && b <= curve[i][0]);
  const line = curve.map((p, i) => `${i && !isGap(i) ? "L" : "M"}${pt(p)}`).join(" ");
  const gaps = curve.flatMap((p, i) => (isGap(i) ? [`M${pt(curve[i - 1])} L${pt(p)}`] : [])).join(" ");
  const ticks = [...new Set([lo + pad * 0.5, (lo + hi) / 2, hi - pad * 0.5].map(v => Math.round(v)))].filter(v => Math.abs(v - start) > (hi - lo) * 0.08);
  const nearest = (frac: number) => { const t = t0 + frac * (t1 - t0); let best = 0; curve.forEach(([ct], i) => { if (Math.abs(ct - t) < Math.abs(curve[best][0] - t)) best = i; }); return best; };
  const move = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(nearest(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))); };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setHover(h => Math.min(curve.length - 1, Math.max(0, (h ?? curve.length - 1) + (e.key === "ArrowLeft" ? -1 : 1))));
  };
  const h = hover == null ? null : curve[hover];
  const last = curve.at(-1)!;

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-baseline gap-x-4 text-sm text-mute">
        <span>Balance over time, open bets valued at their bid{gaps ? "; dashed where the bot was offline" : ""}</span>
        <span className="ml-auto tnum">{h ? <>{when(h[0])} <b className="text-ink">{money(h[1])}</b></> : <>Now <b className="text-ink">{money(last[1])}</b></>}</span>
      </figcaption>
      <div
        className="relative ml-12 h-[180px] touch-none outline-none focus-visible:ring-2 focus-visible:ring-bulb"
        role="img" tabIndex={0}
        aria-label={`Balance from ${money(curve[0][1])} on ${when(t0, false)} to ${money(last[1])} on ${when(t1, false)}, low ${money(Math.min(...vs))}, high ${money(Math.max(...vs))}. Use the arrow keys to step through it.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}
      >
        {ticks.map(t => (
          <div key={t} className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${Y(t)}%` }} aria-hidden>
            <span className="absolute -left-12 -top-2 w-10 text-right text-[10.5px] text-dim tnum">${t.toLocaleString("en-US")}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 border-t border-line2" style={{ top: `${Y(start)}%` }} aria-hidden>
          <span className="absolute -left-12 -top-2 w-10 text-right text-[10.5px] text-mute tnum">{money(start, 0)}</span>
        </div>
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={line} fill="none" stroke="rgb(var(--bulb-rgb))" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {gaps && <path d={gaps} fill="none" stroke="rgb(var(--dim-rgb))" strokeWidth="1.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        {h && (
          <>
            <div className="pointer-events-none absolute inset-y-0 border-l border-line2" style={{ left: `${X(h[0])}%` }} aria-hidden />
            <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck bg-bulb" style={{ left: `${X(h[0])}%`, top: `${Y(h[1])}%` }} aria-hidden />
          </>
        )}
      </div>
      <div className="ml-12 mt-1.5 flex justify-between text-[11px] text-dim" aria-hidden>
        <span>{when(t0, false)}</span>
        <span>{when(t1, false)}</span>
      </div>
    </figure>
  );
}

function SportTag({ sport }: { sport?: SportKey }) {
  if (!sport) return null;
  return <span className="mr-2 inline-block rounded border border-line px-1.5 py-px align-[2px] text-[10.5px] font-semibold tracking-wide text-mute">{SPORTS[sport]?.short ?? sport}</span>;
}

const WORD: Record<string, string> = { "edge shown": "Working", losing: "Losing", "not proven": "Not proven", "too few games": "Too few games" };
/** Every strategy in every sport, and every sport's learning model against the price: what's working and what isn't. */
function Working({ snap }: { snap: Snap }) {
  const cols = [{ key: "all", short: "All sports", board: snap.board }, ...(snap.sports ?? []).map(s => ({ key: s.key, short: s.short, board: s.board }))];
  const names = [...LIVE_STRATS, ...snap.board.map(r => r.name).filter(n => n !== "all" && !LIVE_STRATS.includes(n))];
  const cell = (board: Row[], name: string) => board.find(r => r.name === name);
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-[13px] text-mute">Every strategy, graded in every sport on settled games. A strategy needs 20 games before it gets a verdict, and is marked <b>Working</b> only when a running betting test against chance reaches 20 to 1; <b>Losing</b> is the same test the other way. Paper money: the point is to find out, so losing strategies get cut and working ones get more.</p>
      <div className="deck overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed text-left text-[13px] tnum">
          <thead><tr className="border-b border-line text-[12px] text-mute"><th className="w-[30%] px-4 py-2 font-medium">Strategy</th>{cols.map(c => <th key={c.key} className="px-3 py-2 text-right font-medium">{c.short}</th>)}</tr></thead>
          <tbody>
            {names.map(n => (
              <tr key={n} className="border-b border-line last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-semibold">{STRATS[n]?.label ?? n}</th>
                {cols.map(c => {
                  const r = cell(c.board, n);
                  if (!r || !r.games) return <td key={c.key} className="px-3 py-3 text-right text-mute">—</td>;
                  return (
                    <td key={c.key} className="px-3 py-3 text-right">
                      <span className={`block font-semibold ${tone(r.pnl)}`}>{signedMoney(r.pnl)}</span>
                      <span className="block text-[11.5px] text-mute">{r.games} game{r.games === 1 ? "" : "s"} · {WORD[r.verdict] ?? r.verdict}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section aria-labelledby="models-h">
        <h3 id="models-h" className="label mb-2">Learning models</h3>
        <p className="mb-3 max-w-3xl text-[13px] text-mute">One per sport. Each learns from every finished game, bet on or not, how far to move off Polymarket&apos;s price when ESPN&apos;s model, DHR or DraftKings disagree with it. Every game is predicted before the model learns from it, and those predictions are scored against the price&apos;s own: a model counts as proven after beating the price on 150 or more games.</p>
        {snap.models?.length ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {snap.models.map(m => (
              <li key={m.sport} className="deck p-4">
                <p className="flex items-baseline justify-between gap-3"><b className="text-[15px]">{SPORTS[m.sport]?.label ?? m.sport}</b><span className={`text-[12.5px] ${m.proven ? "text-win" : "text-mute"}`}>{m.proven ? "Proven: bets up to $5" : "Learning: bets $1"}</span></p>
                <p className="mt-2 text-[13.5px]">Learned from {m.games} game{m.games === 1 ? "" : "s"}. {m.words}.</p>
                <p className="mt-1 text-[12.5px] text-mute tnum">
                  {m.gain == null ? "Not graded yet." : <>Against the price on {m.tested} games it hadn&apos;t seen: <b className={tone(m.gain)}>{m.gain > 0 ? "better" : m.gain < 0 ? "worse" : "even"}</b>, {pct(m.gain)} a game in log loss{m.range ? ` (plausibly ${pct(m.range[0])} to ${pct(m.range[1])})` : ""}. {m.proven ? "That's enough to call it proven." : m.range && m.range[0] <= 0 && m.range[1] >= 0 ? "Too close to call." : ""}</>}
                </p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-mute">No model has finished a game yet.</p>}
      </section>
    </div>
  );
}

function Strategies({ board }: { board: Row[] }) {
  const rows = board.filter(r => r.name !== "all"), all = board.find(r => r.name === "all");
  return (
    <div className="space-y-6">
      <ul className="grid gap-4 md:grid-cols-3">
        {rows.map(r => (
          <li key={r.name} className="deck flex flex-col p-4">
            <p className="flex items-baseline justify-between gap-3"><b className="text-[15px]">{STRATS[r.name]?.label ?? r.name}</b><span className="text-[12.5px] text-mute">{VERDICT[r.verdict] ?? r.verdict}</span></p>
            <p className={`mt-2 font-display text-4xl font-bold leading-none tnum ${tone(r.pnl)}`}>{signedMoney(r.pnl)}</p>
            <p className="mt-2 text-[13px] tnum">{r.games} game{r.games === 1 ? "" : "s"}, {r.wins} won · {money(r.cost)} staked</p>
            <p className="text-[13px] text-mute tnum">Return {pct(r.roi)}{r.range ? `, plausibly ${pct(r.range[0], 0)} to ${pct(r.range[1], 0)}` : ""}</p>
            <p className="mt-3 border-t border-line pt-3 text-[12.5px] leading-snug text-mute">{STRATS[r.name]?.desc}</p>
          </li>
        ))}
      </ul>
      <div className="max-w-3xl space-y-2 text-[13px] text-mute">
        <p>Return is profit over money staked; the small range under it is where the true return per game plausibly sits, given how few games there are. A strategy needs 20 games before it gets a verdict, and &ldquo;edge shown&rdquo; only when a running betting test against chance reaches 20 to 1.</p>
        {all?.twinPnl != null && <p>Every bet the bot pays the asking price for has a coin-flip twin: the same dollars at the same moment on a random side. The twins are at <b className={`tnum ${tone(all.twinPnl)}`}>{signedMoney(all.twinPnl)}</b>. Beating them is the bar, not beating zero.</p>}
      </div>
    </div>
  );
}

function Trades({ trades, watched, skips }: { trades: Trade[]; watched: number; skips: Record<string, number> }) {
  const skipped = Object.entries(skips).sort((a, b) => b[1] - a[1]);
  const traded = watched - skipped.reduce((s, [, n]) => s + n, 0);
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-mute">{watched} games watched, {traded} traded.{skipped.length ? ` Not traded: ${skipped.map(([why, n]) => `${why} (${n})`).join(", ")}.` : ""}</p>
      {trades.length ? (
        <ul className="deck overflow-hidden">
          {trades.map(t => {
            const winner = t.result === "void" ? null : t[t.result];
            return (
              <li key={`${t.away}-${t.home}-${t.start}`} className="flex gap-3 border-b border-line px-4 py-3 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold"><SportTag sport={t.sport} />{t.away} at {t.home}</p>
                  <p className="text-[12.5px] text-mute">{when(t.start, false)} · {winner ? `${winner} won` : "Voided, stake returned"}</p>
                  <ul className="mt-1 space-y-0.5 text-[12.5px] text-mute tnum">
                    {t.fills.map((f, i) => <li key={i}>{STRATS[f.strat]?.label ?? f.strat}: {f.team} at {cents(f.price)}, {money(f.cost)}</li>)}
                  </ul>
                </div>
                <div className="shrink-0 text-right tnum">
                  <p className={`text-[15px] font-semibold ${tone(t.pnl)}`}>{signedMoney(t.pnl)}</p>
                  <p className="text-[12.5px] text-mute">on {money(t.spent)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-mute">No trades have settled yet.</p>}
    </div>
  );
}

const PRED_LABEL: Record<string, string> = {
  "pregame Polymarket": "Polymarket price", "pregame DraftKings spread": "DraftKings spread", "pregame DHR": "DHR (our ratings)",
  "live Polymarket price": "Polymarket live price", "live combined model": "Live model (price, tip-off price, score, clock)",
};

function Forecasts({ preds }: { preds: Pred[] }) {
  const group = (prefix: string) => preds.filter(p => p.name.startsWith(prefix)).sort((a, b) => a.logLoss - b.logLoss);
  const blend = preds.find(p => p.name === "live combined model");
  const table = (title: string, rows: Pred[], note: string) => rows.length > 0 && (
    <section>
      <h3 className="label mb-2">{title}</h3>
      <ul className="deck overflow-hidden">
        {rows.map((p, i) => (
          <li key={p.name} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0">
            <p className="min-w-0 flex-1 text-[15px]">{PRED_LABEL[p.name] ?? p.name}{i === 0 && rows.length > 1 && <span className="ml-2 text-[12px] font-semibold text-win">Best so far</span>}</p>
            <p className="shrink-0 text-right tnum"><b>{p.logLoss.toFixed(3)}</b> <span className="text-[12.5px] text-mute">over {p.games} games</span></p>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12.5px] text-mute">{note}</p>
    </section>
  );
  if (!preds.length) return <p className="text-sm text-mute">Forecasts are graded as games finish. None have finished yet.</p>;
  return (
    <div className="max-w-3xl space-y-8">
      <p className="text-[13px] text-mute">Each forecast&apos;s win chance is graded on the same games with log loss: lower is better, and a coin flip scores 0.693. A forecast that beats the market price is the only kind worth betting on.</p>
      {table("Before tip-off", group("pregame "), "In last season's 5,584 games, nothing we tried beat Polymarket's own price before tip-off. This keeps checking.")}
      {table("During the game", group("live "), blend?.range ? `The live model's lead over the price alone is ${blend.gain?.toFixed(4)}, with a range of ${blend.range[0].toFixed(4)} to ${blend.range[1].toFixed(4)}. ${blend.range[0] > 0 ? "The whole range is above zero, so the lead looks real." : "The range still includes zero, so the lead isn't proven yet."}` : "Graded once a few games have finished.")}
    </div>
  );
}

function Shouts({ s, parlays }: { s: Snap["shouts"]; parlays: Parlay[] }) {
  return (
    <div className="max-w-3xl space-y-8">
      <p className="text-[13px] text-mute">A shout is a DraftKings price that pays more than Polymarket says it should, sent as an alert before tip-off and graded from the final score at 1 unit each. The bot doesn&apos;t bet them; they are logged to see whether the gap is real.</p>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="deck p-4"><dt className="label">Record</dt><dd className="mt-1 font-display text-3xl font-bold tnum">{s.wins}–{s.graded - s.wins}</dd></div>
        <div className="deck p-4"><dt className="label">Units</dt><dd className={`mt-1 font-display text-3xl font-bold tnum ${tone(s.units)}`}>{s.units > 0 ? "+" : s.units < 0 ? "−" : ""}{Math.abs(s.units).toFixed(2)}</dd></div>
        <div className="deck p-4"><dt className="label">Price at tip-off</dt><dd className={`mt-1 font-display text-3xl font-bold tnum ${tone(s.clv)}`}>{pct(s.clv)}</dd><p className="mt-1 text-[12px] text-mute">Average value left at tip-off, over {s.closed} shouts</p></div>
      </dl>
      {s.recent.length > 0 && (
        <section>
          <h3 className="label mb-2">Latest graded</h3>
          <ul className="deck overflow-hidden">
            {s.recent.map((r, i) => (
              <li key={i} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <p className="min-w-0 flex-1 truncate text-[14px]">{r.text} <span className="text-mute tnum">{american(r.american)}</span></p>
                <p className={`shrink-0 text-[13px] font-semibold capitalize tnum ${tone(r.profit)}`}>{r.result}{r.profit ? ` ${r.profit > 0 ? "+" : "−"}${Math.abs(r.profit).toFixed(2)}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {parlays.length > 0 && (
        <section>
          <h3 className="label mb-2">Parlay of the day</h3>
          <ul className="space-y-3">
            {parlays.map(p => (
              <li key={p.day} className="deck p-4">
                <p className="flex items-baseline justify-between gap-3"><b>{when(`${p.day}T12:00:00Z`, false)}</b><span className={`text-[13px] font-semibold capitalize tnum ${tone(p.profit)}`}>{p.result}, pays {p.dec.toFixed(2)}x</span></p>
                <ul className="mt-1 text-[13px] text-mute">{p.legs.map((l, i) => <li key={i}>{l.text} {american(l.american)}{l.result ? `: ${l.result}` : ""}</li>)}</ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const etDay = (t: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
/** Live scores for the open games' days, straight from ESPN every minute, so the tab doesn't wait for the next snapshot. */
function useScores(games: { start: string; sport?: SportKey }[]) {
  // One scoreboard per sport and Eastern day the open bets fall on (at most three days), keyed "sport:espnId".
  const key = [...new Set(games.map(g => `${g.sport ?? "cbb"}|${etDay(g.start)}`))].sort().slice(0, 8).join(",");
  const [scores, setScores] = useState<Map<string, LiveState>>(new Map());
  useEffect(() => {
    if (!key) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const boards = await Promise.all(key.split(",").flatMap(k => { const [sport, d] = k.split("|") as [SportKey, string]; return scoreboardUrls(sport, d).map(async url => compactScoreboard(await (await fetch(url, { signal: ctl.signal, cache: "no-store" })).json()).map(e => ({ ...e, sport }))); }));
        setScores(new Map(boards.flat().map(e => [`${e.sport}:${e.id}`, { state: e.state as LiveState["state"], period: e.period, clock: e.clock, hs: e.home.score, as: e.away.score }])));
      } catch { /* keep the snapshot's scores */ }
      if (!ctl.signal.aborted) timer = setTimeout(tick, 60e3);
    };
    tick();
    return () => { ctl.abort(); clearTimeout(timer); };
  }, [key]);
  return scores;
}

function gameLine(g: { home: string; away: string; start: string; sport?: SportKey }, s: LiveState | null) {
  const football = g.sport === "nfl" || g.sport === "cfb";
  if (!s || s.state === "pre") return `${when(g.start)} ${football ? "kickoff" : "tip-off"}`;
  if (s.state === "post") return `Final ${g.away} ${s.as}, ${g.home} ${s.hs} · waiting for Polymarket to pay out`;
  // Men's college basketball plays halves; the women's game and football play quarters.
  const half = g.sport && g.sport !== "cbb" ? (s.period > 4 ? "OT" : `Q${s.period}`) : s.period > 2 ? "OT" : s.period === 2 ? "2nd half" : "1st half";
  return `Live: ${g.away} ${s.as}, ${g.home} ${s.hs} · ${half} ${Math.floor(s.clock / 60)}:${String(Math.floor(s.clock % 60)).padStart(2, "0")}`;
}
const outcome = (o: { team: string; pays: number; profit: number }) => `If ${o.team} wins: pays ${money(o.pays)} (${signedMoney(o.profit)})`;

function LiveBets({ live: all, at, sport }: { live: Live; at: number; sport: SportKey | null }) {
  // The sport filter narrows the bot's own bets; shouts and the parlay are men's college basketball only.
  const mine = <T extends GameRef>(xs: T[]) => (sport ? xs.filter(x => (x.sport ?? "cbb") === sport) : xs);
  const live = { ...all, positions: mine(all.positions), waiting: mine(all.waiting), shouts: sport && sport !== "cbb" ? [] : all.shouts, parlay: sport && sport !== "cbb" ? null : all.parlay };
  const scores = useScores([...live.positions, ...live.waiting]);
  const scoreOf = (g: GameRef) => (g.espnId ? scores.get(`${g.sport ?? "cbb"}:${g.espnId}`) : null) ?? g.live;
  const t = live.totals, empty = !live.positions.length && !live.waiting.length && !live.shouts.length && !live.parlay;
  if (empty) return <p className="text-sm text-mute">No open bets right now. Bids go up about 2 hours before tip-off; this updates every 5 minutes while anything is open.</p>;
  return (
    <div className="max-w-3xl space-y-8">
      <p className="text-[13px] text-mute tnum">
        {t.games ? `${money(t.staked)} riding on ${t.games} game${t.games === 1 ? "" : "s"}${t.value != null ? `, worth ${money(t.value)} if sold at the best bid now` : ""}. ` : ""}
        {t.waiting ? `${money(t.waiting)} in bids waiting to fill. ` : ""}Bets as of {ago(at)}; scores live from ESPN.
      </p>

      {live.positions.length > 0 && (
        <section aria-labelledby="pos-h">
          <h3 id="pos-h" className="label mb-2">Money in</h3>
          <ul className="space-y-3">
            {live.positions.map(p => (
              <li key={p.slug} className="deck p-4" data-testid="live-position">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="text-[15px]"><SportTag sport={p.sport} />{p.away} at {p.home}</b><span className="text-[13px] text-mute tnum">{money(p.spent)} in{p.value != null ? `, worth ${money(p.value)} now` : ""}</span></p>
                <p className="text-[12.5px] text-mute tnum">{gameLine(p, scoreOf(p))}</p>
                <p className="mt-2 text-[13.5px] tnum">{outcome(p.ifAway)}. {outcome(p.ifHome)}.</p>
                <ul className="mt-3 space-y-3 border-t border-line pt-3">
                  {p.fills.map((f, i) => (
                    <li key={i} className="text-[13.5px]">
                      <p className="tnum"><b>{STRATS[f.strat]?.label ?? f.strat}</b>: {f.team}, {f.shares} shares at {cents(f.price)} for {money(f.cost)}. Pays {money(f.payout)} if {f.team} wins ({signedMoney(f.profit)}).</p>
                      <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{f.why}</p>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live.waiting.length > 0 && (
        <section aria-labelledby="wait-h">
          <h3 id="wait-h" className="label mb-2">Waiting to fill</h3>
          <ul className="deck overflow-hidden">
            {live.waiting.map(w => (
              <li key={w.slug} className="border-b border-line px-4 py-3 last:border-0">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]"><b><SportTag sport={w.sport} />{w.team}</b><span className="text-[12.5px] text-mute">{w.away} at {w.home} · {gameLine(w, scoreOf(w))}</span></p>
                <p className="text-[13px] tnum">{w.kind === "bid" ? "Bid" : "Order"}: {w.shares} shares at {cents(w.price)}, costs {money(w.cost)} if filled, pays {money(w.payout)} if {w.team} wins.</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{w.why}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live.shouts.length > 0 && (
        <section aria-labelledby="shout-h">
          <h3 id="shout-h" className="label mb-2">Open shouts</h3>
          <p className="mb-2 text-[12.5px] text-mute">Paper picks at DraftKings, graded at $1 each. The bot doesn&apos;t bet them.</p>
          <ul className="deck overflow-hidden">
            {live.shouts.map((s, i) => (
              <li key={i} className="border-b border-line px-4 py-3 last:border-0">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]"><b>{s.text} <span className="tnum">{american(s.american)}</span></b><span className="text-[12.5px] text-mute">{s.away} at {s.home} · {when(s.start)}</span></p>
                <p className="text-[13px] tnum">$1 pays {money(s.payout)} if it wins ({signedMoney(s.profit)}).</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{s.why}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {live.parlay && (
        <section aria-labelledby="parlay-h">
          <h3 id="parlay-h" className="label mb-2">Today&apos;s parlay</h3>
          <div className="deck p-4">
            <p className="text-[14px] tnum"><b>$1 pays {money(live.parlay.payout)}</b> if every leg wins ({signedMoney(live.parlay.profit)}), {Math.round(live.parlay.prob * 100)}% by Polymarket&apos;s prices.</p>
            <ul className="mt-2 space-y-0.5 text-[13px]">{live.parlay.legs.map((l, i) => <li key={i} className="tnum">{l.text} {american(l.american)} <span className="text-mute">· {l.result ? l.result : when(l.start)}</span></li>)}</ul>
            <p className="mt-2 text-[12.5px] leading-snug text-mute">{live.parlay.why}</p>
          </div>
        </section>
      )}
    </div>
  );
}
