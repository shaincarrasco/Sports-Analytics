"use client";
// The bet slip for your own paper bets (since 2026-12-07). It reads the game's live order book from Polymarket, prices
// your stake the way the bot's fills are priced (walk the asks, Polymarket's taker fee inside the stake), and checks
// the book once more when you press Place: if the price has moved more than a cent against you, it asks first.
// A bottom sheet on phones and a centred panel on wider screens, built like the scoreboard's filter sheet: rendered
// into <body>, locks the page's scroll, traps focus, and closes on the backdrop, Escape, the close button or Back.
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PmBook, PmEvent } from "../../../scripts/lib/polymarket.mjs";
import { MAX_PRICE, MIN_PRICE, MIN_STAKE, buyQuote, depthUsd, makeBet, outcomeIdx, type MyBet, type Quote } from "@/lib/paper-wallet";
/** The bot page bets on the bot's two-sided games only (no draws). */
type Side = "home" | "away";
import { fetchBook, fetchMarket } from "./wallet";
import { SportTag, cents, chance, clock, football, money, signedMoney, type Betable } from "./shared";

const EASE = [0.22, 1, 0.36, 1] as const;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const REFRESH_MS = 15e3;
const CHIPS = [5, 10, 25, 50, 100];

type Market = { g: PmEvent; books: Record<Side, PmBook>; at: number };
type Load = { state: "loading" } | { state: "ready"; m: Market } | { state: "closed" | "error"; why: string };

async function loadMarket(game: Betable, signal: AbortSignal): Promise<Load> {
  if (game.homeIdx == null) return { state: "closed", why: "Betting on this game opens at the bot's next update, within 5 minutes." };
  const g = await fetchMarket(game.slug, signal);
  if (!g) return { state: "closed", why: "Polymarket doesn't list this as a single game to win, so there is nothing to bet on." };
  if (g.closed || g.ended) return { state: "closed", why: "This game is over: Polymarket isn't taking bets on it any more." };
  if (!g.accepting) return { state: "closed", why: "Polymarket has paused this market. Try again in a minute." };
  const [home, away] = await Promise.all((["home", "away"] as const).map(s => fetchBook(g.tokens[outcomeIdx(s, game.homeIdx!)], signal)));
  return { state: "ready", m: { g, books: { home, away }, at: Date.now() } };
}
/** Polymarket's chance for one side: the middle of its bid and ask, or the ask alone when nobody is bidding. */
const midOf = (b: PmBook | undefined) => (b?.ask == null ? null : b.bid == null ? b.ask : (b.bid + b.ask) / 2);
const parseUsd = (s: string) => { const v = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(v) ? Math.floor(v * 100) / 100 : NaN; };

export type SlipTarget = { game: Betable; side?: Side };

export default function BetSheet({ target, cash, onPlace, onClose }: { target: SlipTarget | null; cash: number; onPlace: (b: MyBet) => string | null; onClose: (go?: "mine") => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>{target && <Panel key={target.game.slug} target={target} cash={cash} onPlace={onPlace} onClose={onClose} />}</AnimatePresence>,
    document.body,
  );
}

function Panel({ target, cash, onPlace, onClose }: { target: SlipTarget; cash: number; onPlace: (b: MyBet) => string | null; onClose: (go?: "mine") => void }) {
  const reduce = useReducedMotion() ?? false;
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Closing goes through history when the sheet added an entry, so Back and the close button end the same way.
  const close = useRef<(go?: "mine") => void>(go => onCloseRef.current(go));

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const body = document.body;
    const prev = { overflow: body.style.overflow, pad: body.style.paddingRight };
    const gap = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (gap > 0) body.style.paddingRight = `${gap}px`;
    panel.current?.focus({ preventScroll: true });

    let pushed = true, go: "mine" | undefined;
    window.history.pushState(null, "", window.location.href);
    const onPop = () => { pushed = false; onCloseRef.current(go); };
    window.addEventListener("popstate", onPop);
    close.current = g => { go = g; if (pushed) window.history.back(); else onCloseRef.current(g); };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel.current.contains(document.activeElement) || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !panel.current.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("popstate", onPop);
      body.style.overflow = prev.overflow;
      body.style.paddingRight = prev.pad;
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  const g = target.game, started = Date.now() >= Date.parse(g.start);
  const fade = reduce ? { duration: 0 } : { duration: 0.2, ease: EASE };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <motion.div className="absolute inset-0 bg-[rgba(3,5,14,0.72)]" onClick={() => close.current()} aria-hidden
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} />
      <motion.div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid="bet-sheet"
        className="relative flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[18px] border border-b-0 border-line2 bg-deck outline-none sm:max-w-md sm:rounded-[18px] sm:border-b [&_.field]:!bg-deck2"
        initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }} animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.26, ease: EASE }}>
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line2 sm:hidden" aria-hidden />
        <div className="flex shrink-0 items-start justify-between gap-2 px-4 pb-1 pt-2 sm:pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[17px] font-semibold leading-tight"><SportTag sport={g.sport} />{g.away} at {g.home}</h2>
            <p className="mt-0.5 text-[12.5px] text-mute">{started ? "Under way: you're betting during the game" : `${clock(g.start)} ${football(g.sport) ? "kickoff" : "tip-off"}`}</p>
          </div>
          <button type="button" className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-mute hover:bg-deck2 hover:text-ink" onClick={() => close.current()} aria-label="Close the bet slip"><X size={18} aria-hidden /></button>
        </div>
        <Slip target={target} cash={cash} started={started} onPlace={onPlace} onDone={go => close.current(go)} />
      </motion.div>
    </div>
  );
}

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set(n => n + 1), ms); return () => clearInterval(id); }, [ms]);
}

function Slip({ target, cash, started, onPlace, onDone }: { target: SlipTarget; cash: number; started: boolean; onPlace: (b: MyBet) => string | null; onDone: (go?: "mine") => void }) {
  const game = target.game;
  const [side, setSide] = useState<Side | null>(target.side ?? null);
  const [amount, setAmount] = useState("10");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [phase, setPhase] = useState<"edit" | "placing" | "moved" | "done">("edit");
  const [moved, setMoved] = useState<Quote | null>(null);
  const [placed, setPlaced] = useState<MyBet | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useTick(5e3);

  const refresh = useCallback(async () => {
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    try { const l = await loadMarket(game, c.signal); if (!c.signal.aborted) setLoad(l); }
    catch { if (!c.signal.aborted) setLoad(l => (l.state === "ready" ? l : { state: "error", why: "Couldn't reach Polymarket for the price. Check your connection and try again." })); }
  }, [game]);
  // Fresh prices on open and every 15 seconds while you decide; paused once the bet is placed.
  const done = phase === "done";
  useEffect(() => {
    if (done) return;
    refresh();
    const id = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    return () => { clearInterval(id); ctl.current?.abort(); };
  }, [refresh, done]);

  if (phase === "done" && placed) {
    return (
      <div className="px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3" aria-live="polite">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-win/15 text-win"><Check size={15} aria-hidden /></span>Bet placed</p>
        <p className="mt-2 text-[14px] tnum">{money(placed.cost)} on {placed.team} at {cents(placed.price)}. Pays <b>{money(placed.shares)}</b> if {placed.team} wins.</p>
        <p className="mt-1.5 text-[12.5px] text-mute">It settles when Polymarket pays out, usually within a few hours of the end. Until then it&apos;s in My bets, where you can follow the score or cash out.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn btn-primary min-h-[48px] flex-1" onClick={() => onDone("mine")}>See my bets</button>
          <button type="button" className="btn min-h-[48px] flex-1" onClick={() => onDone()}>Done</button>
        </div>
      </div>
    );
  }

  const m = load.state === "ready" ? load.m : null;
  const usd = parseUsd(amount);
  const book = side && m ? m.books[side] : null;
  const ask = book?.ask ?? null, askOk = ask != null && ask >= MIN_PRICE && ask <= MAX_PRICE;
  const quote = book && askOk && usd >= MIN_STAKE && usd <= cash ? buyQuote(book.asks, usd, m!.g.feeRate) : null;
  const max = book ? Math.min(cash, depthUsd(book.asks)) : cash;
  const team = side ? game[side] : null;
  const problem = !m ? null
    : m.books.home.ask == null && m.books.away.ask == null ? "Nobody is selling either side yet. Polymarket's market for this game hasn't opened up; try closer to the start."
    : !side ? "Pick a side."
    : !askOk ? (ask == null ? `Nobody is selling ${team} right now.` : `${team} costs ${cents(ask)}: you can bet at 1¢ to 99¢.`)
    : !(usd >= MIN_STAKE) ? `Bet at least ${money(MIN_STAKE)}.`
    : usd > cash ? `That's more than your ${money(cash)} cash.`
    : !quote ? `Only about ${money(depthUsd(book!.asks))} of ${team} is for sale near this price. Bet less.`
    : null;
  const forecasts = game.sources ? ([["pm", "Polymarket (bot's look)"], ["espn", "ESPN's model"], ["book", "DraftKings"], ["dhr", "DHR"], ["model", "Learning model"]] as const)
    .filter(([k]) => game.sources![k] != null).map(([k, name]) => ({ name, p: side === "away" ? 1 - game.sources![k]! : game.sources![k]! })) : [];

  const place = async () => {
    if (!side || !quote || !m) return;
    setPhase("placing"); setNote(null);
    try {
      const fresh = await fetchBook(m.g.tokens[outcomeIdx(side, game.homeIdx!)]);
      const books = { ...m.books, [side]: fresh };
      setLoad({ state: "ready", m: { ...m, books, at: Date.now() } });
      const q = buyQuote(fresh.asks, usd, m.g.feeRate);
      if (!q || fresh.ask == null || fresh.ask > MAX_PRICE || fresh.ask < MIN_PRICE) { setNote("The price moved and the book can't take that bet now. Check the new price."); setPhase("edit"); return; }
      if (q.price > quote.price + 0.01) { setMoved(q); setPhase("moved"); return; }
      commit(q, fresh);
    } catch { setNote("Couldn't reach Polymarket to confirm the price. Try again."); setPhase("edit"); }
  };
  const commit = (q: Quote, b: PmBook) => {
    const bet = makeBet({ ...game, homeIdx: game.homeIdx! }, side!, q, midOf(b), Date.now(), started || !!m?.g.live);
    const error = onPlace(bet);
    if (error) { setNote(error); setPhase("edit"); return; }
    setPlaced(bet); setPhase("done");
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 pt-2">
        {load.state === "loading" && <p className="py-6 text-center text-[13px] text-mute">Getting Polymarket&apos;s prices…</p>}
        {(load.state === "closed" || load.state === "error") && (
          <div className="py-4">
            <p className="text-[14px]">{load.why}</p>
            {load.state === "error" && <button type="button" className="btn mt-3" onClick={refresh}><RefreshCw size={14} aria-hidden />Try again</button>}
          </div>
        )}
        {m && (
          <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Who you're backing">
              {(["away", "home"] as const).map(s => {
                const b = m.books[s], a = b.ask, mid = midOf(b), on = side === s;
                return (
                  <button key={s} type="button" aria-pressed={on} onClick={() => { setSide(s); setPhase("edit"); setNote(null); }}
                    className={`min-h-[76px] rounded-[12px] border px-3 py-2.5 text-left transition-colors ${on ? "border-bulb bg-bulb/10" : "border-line2 hover:border-mute"}`}>
                    <span className="block truncate text-[14px] font-semibold">{game[s]}</span>
                    <span className="mt-0.5 block text-[22px] font-semibold leading-none tnum">{a == null ? "—" : cents(a)}</span>
                    <span className="mt-1 block text-[11.5px] text-mute tnum">{mid == null ? "nobody selling" : `${chance(mid)} to win`}</span>
                  </button>
                );
              })}
            </div>

            <label htmlFor="bet-usd" className="label mb-1.5 mt-4 block">Stake</label>
            <div className="flex flex-wrap items-center gap-2">
              {CHIPS.map(c => <button key={c} type="button" className="chip" aria-pressed={usd === c} disabled={c > cash} onClick={() => { setAmount(String(c)); setPhase("edit"); }}>${c}</button>)}
              <button type="button" className="chip" aria-pressed={usd === Math.floor(max * 100) / 100 && !CHIPS.includes(usd)} disabled={max < MIN_STAKE} onClick={() => { setAmount(String(Math.floor(max * 100) / 100)); setPhase("edit"); }}>Max</button>
              <div className="relative basis-full">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute">$</span>
                <input id="bet-usd" className="field w-full pl-6 tnum" inputMode="decimal" autoComplete="off" value={amount} onChange={e => { setAmount(e.target.value); setPhase("edit"); }} aria-describedby="bet-quote" />
              </div>
            </div>

            <div id="bet-quote" className="mt-4 rounded-[12px] border border-line bg-deck2/60 p-3" aria-live="polite">
              {phase === "moved" && moved ? (
                <p className="text-[13.5px]"><b>The price moved.</b> {team} is now about {cents(moved.price)} (it was {cents(quote?.price ?? moved.price)}), so {money(usd)} pays {money(moved.pays)}.</p>
              ) : quote && !problem ? (
                <>
                  <p className="text-[13px] text-mute tnum">{quote.shares.toFixed(2)} shares at {(quote.price * 100).toFixed(1)}¢ each, plus a {money(quote.fee)} Polymarket fee</p>
                  <p className="mt-1 text-[17px] font-semibold tnum">Pays {money(quote.pays)} if {team} wins <span className="text-[14px] text-win">({signedMoney(quote.profit)})</span></p>
                  <p className="mt-1 text-[12.5px] text-mute tnum">Cash after: {money(cash - quote.cost)}{side && midOf(m.books[side]) != null ? ` · the market gives ${team} ${chance(midOf(m.books[side])!)}` : ""}</p>
                </>
              ) : (
                <p className="text-[13.5px] text-mute">{problem ?? "Pick a side and a stake."}</p>
              )}
              {note && <p className="mt-2 text-[12.5px] text-loss">{note}</p>}
            </div>

            {forecasts.length > 0 && side && (
              <div className="mt-3 text-[12.5px]">
                <p className="label mb-1">What the forecasters give {team}</p>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-mute tnum">{forecasts.map(f => <li key={f.name}>{f.name} <b className="text-ink">{chance(f.p)}</b></li>)}</ul>
              </div>
            )}
            <p className="mt-3 flex items-center gap-2 text-[11.5px] text-dim">
              <span>Prices from Polymarket&apos;s order book, {Math.max(0, Math.round((Date.now() - m.at) / 1000))} s ago.</span>
              <button type="button" className="link font-semibold" onClick={refresh}>Refresh</button>
            </p>
          </>
        )}
      </div>
      <div className="shrink-0 border-t border-line px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3">
        {phase === "moved" && moved ? (
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary min-h-[48px] flex-1 tnum" onClick={() => m && side && commit(moved, m.books[side])}>Bet at {cents(moved.price)}</button>
            <button type="button" className="btn min-h-[48px]" onClick={() => setPhase("edit")}>Back</button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary min-h-[48px] w-full tnum disabled:opacity-50" disabled={!quote || !!problem || phase === "placing"} onClick={place}>
            {phase === "placing" ? "Checking the price…" : quote && team ? `Bet ${money(usd)} on ${team}` : "Place bet"}
          </button>
        )}
        <p className="mt-2 text-center text-[11px] text-dim">Pretend money: nothing is sent to Polymarket.</p>
      </div>
    </>
  );
}

export function BetButton({ onClick, children, className = "" }: { onClick: () => void; children: ReactNode; className?: string }) {
  return <button type="button" className={`btn min-h-[40px] px-3.5 text-[13px] ${className}`} onClick={onClick} aria-haspopup="dialog">{children}</button>;
}
