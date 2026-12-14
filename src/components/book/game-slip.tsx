"use client";
// The game page's bet slip: your own paper money on this game, at the prices Polymarket's order book offers now. The same
// sums and wallet as the /bot/ page's slip (src/app/bot/bet-sheet.tsx, src/lib/paper-wallet.ts): walk the asks, the taker
// fee inside the stake, and one more look at the book when you press Bet, asking first if the price moved more than a
// cent against you. It sits in the page (a side panel on wide screens, a section on phones) rather than a sheet, since
// the whole page is about this one game. Nothing is ever sent to Polymarket.
import { Check, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { PmBook } from "../../../scripts/lib/polymarket.mjs";
import { MAX_PRICE, MIN_PRICE, MIN_STAKE, buyQuote, depthUsd, makeBet, outcomeIdx, type MyBet, type Quote } from "@/lib/paper-wallet";
import { fetchBook } from "@/app/bot/wallet";
import { americanText, cents, chance, money, signedMoney } from "@/app/bot/shared";
import type { Side } from "./game-data";
import type { Market } from "./use-game-feeds";

const CHIPS = [5, 10, 25, 50, 100];
const midOf = (b: PmBook | null | undefined) => (b?.ask == null ? null : b.bid == null ? b.ask : (b.bid + b.ask) / 2);
const parseUsd = (s: string) => { const v = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(v) ? Math.floor(v * 100) / 100 : NaN; };

export type SlipGame = { slug: string; sport: string; espnId: string | null; home: string; away: string; start: string; homeIdx: number | null };

/** The book for one side, from books in Polymarket's outcome order. */
export const bookFor = (m: Market, side: Side, homeIdx: number | null) => (m.state === "ready" && m.books && homeIdx != null ? m.books[outcomeIdx(side, homeIdx)] : null);

export default function GameSlip({ game, market, side, onSide, cash, started, onPlace, onRefresh, id, order = ["away", "home"] }: {
  game: SlipGame; market: Market; side: Side | null; onSide: (s: Side) => void; cash: number | null; started: boolean;
  /** Records the bet; returns null when it went in, else why not (e.g. another tab spent the cash). */
  onPlace: (b: MyBet) => string | null; onRefresh: () => void; id?: string;
  /** The order the sides are named in on this page (tennis: Polymarket's, home slot first). */
  order?: [Side, Side];
}) {
  const [amount, setAmount] = useState("10");
  const [phase, setPhase] = useState<"edit" | "placing" | "moved" | "done">("edit");
  const [moved, setMoved] = useState<{ q: Quote; side: Side } | null>(null);
  const [placed, setPlaced] = useState<MyBet | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [, tick] = useState(0);
  const inputId = useId();
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 5e3); return () => clearInterval(t); }, []);
  // A new side is a new bet: a moved price or a price check still running for the other side never carries over.
  const sideRef = useRef(side);
  sideRef.current = side;
  useEffect(() => { setPhase(p => (p === "done" ? p : "edit")); setMoved(null); setNote(null); }, [side]);

  const head = (
    <div className="flex items-baseline justify-between gap-2">
      <h2 id={id} className="h-section">Bet slip</h2>
      {cash != null && <span className="text-[12.5px] text-mute tnum">Balance <b className="text-ink">{money(cash)}</b></span>}
    </div>
  );
  const shell = (body: ReactNode) => (
    <section aria-labelledby={id} className="deck p-4 [&_.field]:!bg-deck2" data-testid="game-slip">
      {head}
      {body}
      <p className="mt-3 text-[11px] text-dim">Pretend money: nothing is sent to Polymarket. Your wallet lives in this browser.</p>
    </section>
  );

  if (phase === "done" && placed) {
    return shell(
      <div className="mt-3" aria-live="polite">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-win/15 text-win"><Check size={15} aria-hidden /></span>Bet placed</p>
        <p className="mt-2 text-[14px] tnum">{money(placed.cost)} on {placed.team} at {cents(placed.price)}. Pays <b>{money(placed.shares)}</b> if {placed.team} wins.</p>
        <p className="mt-1.5 text-[12.5px] text-mute">It settles when Polymarket pays out, and shows under Your bets below until then.</p>
        <button type="button" className="btn mt-3 min-h-[44px] w-full" onClick={() => { setPhase("edit"); setPlaced(null); }}>Bet again</button>
      </div>,
    );
  }
  if (market.state === "loading") return shell(<p className="mt-3 text-[13px] text-mute">Getting Polymarket&apos;s prices…</p>);
  if (market.state === "none") return shell(<p className="mt-3 text-[13px]">Polymarket doesn&apos;t list this as a single game to win, so there is nothing to bet on.</p>);
  if (market.state === "error") return shell(<div className="mt-3"><p className="text-[13px]">Couldn&apos;t reach Polymarket for the price.</p><button type="button" className="btn mt-2 min-h-[44px]" onClick={onRefresh}><RefreshCw size={14} aria-hidden />Try again</button></div>);
  if (market.event.closed || market.event.ended) return shell(<p className="mt-3 text-[13px] text-mute">Betting is closed: Polymarket isn&apos;t taking bets on this game any more.</p>);
  if (!market.event.accepting) return shell(<p className="mt-3 text-[13px] text-mute">Polymarket has paused this market. Try again in a minute.</p>);
  if (game.homeIdx == null || !market.books) return shell(<p className="mt-3 text-[13px] text-mute">{game.homeIdx == null ? <>Polymarket&apos;s names for this game don&apos;t say for sure which side is {game.home}, so betting is off rather than risk the wrong team. It opens at the bot&apos;s next update.</> : "Getting Polymarket's order book…"}</p>);

  const usd = parseUsd(amount), wallet = cash ?? 0;
  const book = side ? bookFor(market, side, game.homeIdx) : null;
  const ask = book?.ask ?? null, askOk = ask != null && ask >= MIN_PRICE && ask <= MAX_PRICE;
  const quote = book && askOk && usd >= MIN_STAKE && usd <= wallet ? buyQuote(book.asks, usd, market.event.feeRate) : null;
  const max = book ? Math.min(wallet, depthUsd(book.asks)) : wallet;
  const team = side ? game[side] : null;
  const home = bookFor(market, "home", game.homeIdx), away = bookFor(market, "away", game.homeIdx);
  const problem = cash == null ? "Opening your wallet…"
    : home?.ask == null && away?.ask == null ? "Nobody is selling either side yet. Polymarket's market for this game hasn't opened up; try closer to the start."
    : !side ? "Pick a side."
    : !askOk ? (ask == null ? `Nobody is selling ${team} right now.` : `${team} costs ${cents(ask)}: you can bet at 1¢ to 99¢.`)
    : !(usd >= MIN_STAKE) ? `Bet at least ${money(MIN_STAKE)}.`
    : usd > wallet ? `That's more than your ${money(wallet)} balance.`
    : !quote ? `Only about ${money(depthUsd(book!.asks))} of ${team} is for sale near this price. Bet less.`
    : null;

  /** Records the bet on side `s`, only if `s` is still the side picked; the wallet is re-read and must still cover it. */
  const commit = (s: Side, q: Quote, b: PmBook) => {
    if (s !== sideRef.current) return;
    const bet = makeBet({ ...game, homeIdx: game.homeIdx! }, s, q, midOf(b), Date.now(), started || market.event.live);
    const error = onPlace(bet);
    if (error) { setNote(error); setMoved(null); setPhase("edit"); return; }
    setPlaced(bet); setPhase("done");
  };
  const place = async () => {
    if (!side || !quote) return;
    const s = side;
    setPhase("placing"); setNote(null);
    try {
      const fresh = await fetchBook(market.event.tokens[outcomeIdx(s, game.homeIdx!)]);
      if (sideRef.current !== s) return;
      const q = buyQuote(fresh.asks, usd, market.event.feeRate);
      if (!q || fresh.ask == null || fresh.ask > MAX_PRICE || fresh.ask < MIN_PRICE) { setNote("The price moved and the book can't take that bet now. Check the new price."); setPhase("edit"); onRefresh(); return; }
      if (q.price > quote.price + 0.01) { setMoved({ q, side: s }); setPhase("moved"); return; }
      commit(s, q, fresh);
    } catch { if (sideRef.current === s) { setNote("Couldn't reach Polymarket to confirm the price. Try again."); setPhase("edit"); } }
  };

  return shell(
    <>
      <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Who you're backing">
        {order.map(s => {
          const b = s === "home" ? home : away, a = b?.ask ?? null, mid = midOf(b), on = side === s;
          return (
            <button key={s} type="button" aria-pressed={on} onClick={() => onSide(s)}
              className={`min-h-[76px] rounded-[12px] border px-3 py-2.5 text-left transition-colors ${on ? "border-bulb bg-bulb/10" : "border-line2 hover:border-mute"}`}>
              <span className="block truncate text-[13.5px] font-semibold">{game[s]}</span>
              <span className="mt-0.5 block text-[22px] font-semibold leading-none tnum">{a == null ? "—" : cents(a)}</span>
              <span className="mt-1 block text-[11.5px] text-mute tnum">{a == null ? "nobody selling" : `${americanText(a)} · ${mid == null ? "" : `${chance(mid)} to win`}`}</span>
            </button>
          );
        })}
      </div>
      <label htmlFor={inputId} className="label mb-1.5 mt-4 block">Stake</label>
      <div className="flex flex-wrap items-center gap-2">
        {CHIPS.map(c => <button key={c} type="button" className="chip" aria-pressed={usd === c} disabled={c > wallet} onClick={() => { setAmount(String(c)); setPhase("edit"); }}>${c}</button>)}
        <button type="button" className="chip" aria-pressed={usd === Math.floor(max * 100) / 100 && !CHIPS.includes(usd)} disabled={max < MIN_STAKE} onClick={() => { setAmount(String(Math.floor(max * 100) / 100)); setPhase("edit"); }}>Max</button>
        <div className="relative basis-full">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute">$</span>
          <input id={inputId} className="field w-full pl-6 tnum" inputMode="decimal" autoComplete="off" value={amount} onChange={e => { setAmount(e.target.value); setPhase("edit"); }} aria-describedby={`${inputId}-q`} />
        </div>
      </div>
      <div id={`${inputId}-q`} className="mt-3 rounded-[12px] border border-line bg-deck2/60 p-3" aria-live="polite">
        {phase === "moved" && moved && moved.side === side ? (
          <p className="text-[13.5px]"><b>The price moved.</b> {team} is now about {cents(moved.q.price)} (it was {cents(quote?.price ?? moved.q.price)}), so {money(usd)} pays {money(moved.q.pays)}.</p>
        ) : quote && !problem ? (
          <>
            <p className="text-[12.5px] text-mute tnum">{quote.shares.toFixed(2)} shares at {(quote.price * 100).toFixed(1)}¢, plus a {money(quote.fee)} Polymarket fee</p>
            <p className="mt-1 text-[17px] font-semibold tnum">Pays {money(quote.pays)} <span className="text-[14px] text-win">({signedMoney(quote.profit)})</span></p>
            <p className="mt-0.5 text-[12.5px] text-mute tnum">if {team} wins · balance after {money(wallet - quote.cost)}</p>
          </>
        ) : <p className="text-[13.5px] text-mute">{problem ?? "Pick a side and a stake."}</p>}
        {note && <p className="mt-2 text-[12.5px] text-loss">{note}</p>}
      </div>
      {phase === "moved" && moved && moved.side === side ? (
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-primary min-h-[48px] flex-1 tnum" onClick={() => { const b = bookFor(market, moved.side, game.homeIdx); if (b) commit(moved.side, moved.q, b); }}>Bet at {cents(moved.q.price)}</button>
          <button type="button" className="btn min-h-[48px]" onClick={() => setPhase("edit")}>Back</button>
        </div>
      ) : (
        <button type="button" className="btn btn-primary mt-3 min-h-[48px] w-full tnum disabled:opacity-50" disabled={!quote || !!problem || phase === "placing"} onClick={place}>
          {phase === "placing" ? "Checking the price…" : quote && team ? `Bet ${money(usd)} on ${team}` : "Place bet"}
        </button>
      )}
      <p className="mt-2 flex items-center gap-2 text-[11.5px] text-dim">
        <span>Order book read {Math.max(0, Math.round((Date.now() - market.at) / 1000))} s ago.</span>
        <button type="button" className="link font-semibold" onClick={onRefresh}>Refresh</button>
      </p>
    </>,
  );
}
