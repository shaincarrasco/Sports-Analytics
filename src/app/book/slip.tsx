"use client";
// The Sportsbook's bet slip (docs/sportsbook.md): one pick at a time, priced live from Polymarket's order book the way the
// bot's fills are priced (walk the asks, Polymarket's taker fee inside the stake), placed into the same paper wallet the
// /bot/ page uses (src/lib/paper-wallet.ts, localStorage "d1h-paper-wallet"), so bets made here show up there and the
// other way round. A side panel on desktop that is always there; on phones a bar above the tab bar that opens a drawer.
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronUp, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PmBook, PmEvent } from "../../../scripts/lib/polymarket.mjs";
import { MAX_PRICE, MIN_PRICE, MIN_STAKE, buyQuote, depthUsd, makeBet, sideName, summarize, type MyBet, type Quote, type Wallet } from "@/lib/paper-wallet";
import { americanText } from "@/lib/bot-bets";
import { gameHref, isUnderWay, livePricesMany, orderTokens, paced, type BookGame, type PickSide } from "@/lib/book-data";
import { awayFirst, matchLabel } from "@/lib/book-leagues";
import { fetchMarket, placeBet } from "@/app/bot/wallet";
import { SportTag, cents, chance, clock, money, signedMoney, startWord, tone, when } from "@/app/bot/shared";

export type Pick = { game: BookGame; side: PickSide };
type Market = { ev: PmEvent; homeIdx: number; books: Record<PickSide, PmBook | null>; at: number };
type Load = { state: "loading" } | { state: "ready"; m: Market } | { state: "closed" | "error"; why: string };

const CHIPS = [5, 10, 25, 50, 100];
const REFRESH_MS = 15e3;
const EASE = [0.22, 1, 0.36, 1] as const;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const midOf = (b: PmBook | null | undefined) => (b?.ask == null ? null : b.bid == null ? b.ask : (b.bid + b.ask) / 2);
const parseUsd = (s: string) => { const v = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(v) ? Math.floor(v * 100) / 100 : NaN; };

/** Which of Polymarket's outcomes is the home side: from the snapshot's tokens, the bot's homeIdx, or the names. */
function homeIdxFor(g: BookGame, ev: PmEvent): number | null {
  if (g.tokens) { const i = ev.tokens.indexOf(g.tokens[0]); if (i === 0 || i === 1) return i; }
  if (g.homeIdx === 0 || g.homeIdx === 1) return g.homeIdx;
  return ev.tokens.length === 2 && ev.teams.length === 2 ? orderTokens(g, { tokens: [ev.tokens[0], ev.tokens[1]], outcomes: [ev.teams[0], ev.teams[1]] })?.homeIdx ?? null : null;
}
async function booksFor(ev: PmEvent, homeIdx: number, signal?: AbortSignal): Promise<Record<PickSide, PmBook | null>> {
  const home = ev.tokens[homeIdx], away = ev.tokens[1 - homeIdx], draw = ev.draw?.token ?? null;
  const m = await livePricesMany(draw ? [home, away, draw] : [home, away], signal);
  return { home: m.get(home) ?? null, away: m.get(away) ?? null, draw: draw ? m.get(draw) ?? null : null };
}
async function loadMarket(g: BookGame, signal: AbortSignal): Promise<Load> {
  const ev = await paced(() => fetchMarket(g.slug, signal), signal);
  if (!ev) return { state: "closed", why: "Polymarket doesn't list this as a single game to win, so there is nothing to bet on." };
  if (ev.closed || ev.ended) return { state: "closed", why: "This game is over: Polymarket isn't taking bets on it any more." };
  if (!ev.accepting) return { state: "closed", why: "Polymarket has paused this market. Try again in a minute." };
  const homeIdx = homeIdxFor(g, ev);
  if (homeIdx == null) return { state: "closed", why: `Polymarket's names for this game don't say for sure which side is ${g.home}, so betting is off rather than risk the wrong team. It opens at the bot's next update.` };
  return { state: "ready", m: { ev, homeIdx, books: await booksFor(ev, homeIdx, signal), at: Date.now() } };
}

type SlipProps = { pick: Pick | null; setSide: (s: PickSide) => void; onClear: () => void; wallet: Wallet | null; update: (f: (w: Wallet) => Wallet) => void };

/** The whole slip: the pick, or your open bets. Desktop renders it in a sticky aside; phones in the drawer. */
export function SlipPanel({ pick, setSide, onClear, wallet, update, onClose }: SlipProps & { onClose?: () => void }) {
  const [tab, setTab] = useState<"slip" | "open">(pick ? "slip" : "open");
  const slug = pick?.game.slug, side = pick?.side;
  useEffect(() => { if (slug) setTab("slip"); }, [slug, side]);
  const open = (wallet?.bets ?? []).filter(b => b.status === "open");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <div className="seg flex-1" role="group" aria-label="Bet slip or open bets">
          <button type="button" aria-pressed={tab === "slip"} onClick={() => setTab("slip")}>Bet slip{pick ? " (1)" : ""}</button>
          <button type="button" aria-pressed={tab === "open"} onClick={() => setTab("open")}>Open bets{open.length ? ` (${open.length})` : ""}</button>
        </div>
        {onClose && <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-mute hover:bg-deck2 hover:text-ink" onClick={onClose} aria-label="Close the bet slip"><X size={18} aria-hidden /></button>}
      </div>
      {tab === "slip"
        ? pick ? <Slip key={pick.game.slug} pick={pick} setSide={setSide} onClear={onClear} wallet={wallet} update={update} onSeeOpen={() => setTab("open")} />
          : <p className="px-4 py-6 text-[13.5px] text-mute">Tap a price on any game to start a bet. You have <b className="text-ink tnum">{wallet ? money(summarize(wallet).cash) : "—"}</b> of pretend cash to bet.</p>
        : <OpenBets wallet={wallet} />}
    </div>
  );
}

function Slip({ pick, setSide, onClear, wallet, update, onSeeOpen }: SlipProps & { pick: Pick; onSeeOpen: () => void }) {
  const g = pick.game, side = pick.side;
  const cash = wallet ? summarize(wallet).cash : 0;
  const [amount, setAmount] = useState("10");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [phase, setPhase] = useState<"edit" | "placing" | "moved" | "done">("edit");
  const [moved, setMoved] = useState<{ q: Quote; side: PickSide } | null>(null);
  const [placed, setPlaced] = useState<MyBet | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [, tickNow] = useState(0);
  const ctl = useRef<AbortController | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  // A new side is a new bet: nothing priced, moved or placed for the other side carries over, and a price check still
  // running for the other side is dropped when it answers.
  const sideRef = useRef(side);
  sideRef.current = side;
  useEffect(() => { setPhase("edit"); setMoved(null); setPlaced(null); setNote(null); }, [side]);

  const refresh = useCallback(async () => {
    ctl.current?.abort();
    const c = (ctl.current = new AbortController());
    try {
      // After the first load only the two books are read again (one request); the market itself rarely changes.
      const cur = loadRef.current;
      const l: Load = cur.state === "ready" ? { state: "ready", m: { ...cur.m, books: await booksFor(cur.m.ev, cur.m.homeIdx, c.signal), at: Date.now() } } : await loadMarket(g, c.signal);
      if (!c.signal.aborted) setLoad(l);
    } catch (e) {
      if (!c.signal.aborted && (e as Error)?.name !== "AbortError") setLoad(l => (l.state === "ready" ? l : { state: "error", why: "Couldn't reach Polymarket for the price. Check your connection and try again." }));
    }
  }, [g]);
  const done = phase === "done";
  useEffect(() => {
    if (done) return;
    refresh();
    const id = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    const t = setInterval(() => tickNow(n => n + 1), 5e3);
    return () => { clearInterval(id); clearInterval(t); ctl.current?.abort(); };
  }, [refresh, done]);

  const started = isUnderWay(g, Date.now());
  const head = (
    <div className="flex items-start justify-between gap-2 px-4 pt-3">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold leading-tight"><SportTag sport={g.sport} />{g.label}</p>
        <p className="mt-0.5 text-[12px] text-mute">{started ? "Under way: you're betting during the game" : `${when(g.start)} ${startWord(g.sport)}`}</p>
      </div>
      <button type="button" className="link shrink-0 text-[12.5px] font-semibold text-mute" onClick={onClear}>Clear</button>
    </div>
  );

  if (phase === "done" && placed) {
    return (
      <div className="px-4 py-4" aria-live="polite">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-win/15 text-win"><Check size={15} aria-hidden /></span>Bet placed</p>
        <p className="mt-2 text-[14px] tnum">{money(placed.cost)} on {placed.side === "draw" ? "a draw" : placed.team} at {cents(placed.price)}. Pays <b>{money(placed.shares)}</b> if {placed.side === "draw" ? "it's a draw" : `${placed.team} wins`}.</p>
        <p className="mt-1.5 text-[12.5px] text-mute">It settles when Polymarket pays out, usually within a few hours of the end. Cash left: {money(cash)}.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn min-h-[44px] flex-1" onClick={onSeeOpen}>Open bets</button>
          <button type="button" className="btn btn-primary min-h-[44px] flex-1" onClick={onClear}>Done</button>
        </div>
      </div>
    );
  }

  const m = load.state === "ready" ? load.m : null;
  const usd = parseUsd(amount);
  const book = m ? m.books[side] : null;
  const ask = book?.ask ?? null, askOk = ask != null && ask >= MIN_PRICE && ask <= MAX_PRICE;
  const quote = book && askOk && usd >= MIN_STAKE && usd <= cash ? buyQuote(book.asks, usd, m!.ev.feeRate) : null;
  const max = book ? Math.min(cash, depthUsd(book.asks)) : cash;
  const team = sideName(side, g);
  const winsText = side === "draw" ? "it's a draw" : `${team} wins`;
  const problem = !m ? null
    : !wallet ? "Opening your wallet…"
    : !askOk ? (ask == null ? `Nobody is selling ${team} right now.` : `${team} costs ${cents(ask)}: you can bet at 1¢ to 99¢.`)
    : !(usd >= MIN_STAKE) ? `Bet at least ${money(MIN_STAKE)}.`
    : usd > cash ? `That's more than your ${money(cash)} cash.`
    : !quote ? `Only about ${money(depthUsd(book!.asks))} of ${team} is for sale near this price. Bet less.`
    : null;
  const fair = g.fair == null || side === "draw" ? null : side === "home" ? g.fair : 1 - g.fair;

  const place = async () => {
    if (!quote || !m) return;
    const s = side;
    setPhase("placing"); setNote(null);
    try {
      const books = await booksFor(m.ev, m.homeIdx);
      if (sideRef.current !== s) return;
      setLoad({ state: "ready", m: { ...m, books, at: Date.now() } });
      const fresh = books[s];
      const q = fresh ? buyQuote(fresh.asks, usd, m.ev.feeRate) : null;
      if (!q || fresh?.ask == null || fresh.ask > MAX_PRICE || fresh.ask < MIN_PRICE) { setNote("The price moved and the book can't take that bet now. Check the new price."); setPhase("edit"); return; }
      if (q.price > quote.price + 0.01) { setMoved({ q, side: s }); setPhase("moved"); return; }
      commit(s, q, fresh);
    } catch { if (sideRef.current === s) { setNote("Couldn't reach Polymarket to confirm the price. Try again."); setPhase("edit"); } }
  };
  /** Records the bet on side `s` at quote `q`, only if `s` is still the side shown and the wallet still has the cash. */
  const commit = (s: PickSide, q: Quote, b: PmBook | null) => {
    if (!m || s !== sideRef.current) return;
    const token = s === "draw" ? m.ev.draw?.token ?? null : m.ev.tokens[s === "home" ? m.homeIdx : 1 - m.homeIdx];
    if (!token) { setNote("Polymarket's market for this pick is missing. Try again in a minute."); setPhase("edit"); return; }
    const bet = makeBet({ slug: g.slug, sport: g.sport, espnId: g.espnId, home: g.home, away: g.away, start: g.start, homeIdx: m.homeIdx }, s, q, midOf(b), Date.now(), started || m.ev.live, token);
    const error = placeBet(update, bet);
    if (error) { setNote(error); setMoved(null); setPhase("edit"); return; }
    setPlaced(bet); setPhase("done");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
        {head}
        <div className="px-4">
          <div className={`mt-3 grid gap-2 ${g.drawToken ? "grid-cols-3" : "grid-cols-2"}`} role="group" aria-label="Who you're backing">
            {((g.drawToken ? (awayFirst(g.sport) ? ["away", "draw", "home"] : ["home", "draw", "away"]) : awayFirst(g.sport) ? ["away", "home"] : ["home", "away"]) as PickSide[]).map(s => {
              const b = m?.books[s], a = b?.ask ?? null, on = side === s;
              return (
                <button key={s} type="button" aria-pressed={on} onClick={() => { setSide(s); setPhase("edit"); setNote(null); }}
                  className={`min-h-[68px] rounded-[12px] border px-3 py-2 text-left transition-colors ${on ? "border-bulb bg-bulb/10" : "border-line2 hover:border-mute"}`}>
                  <span className="block truncate text-[13px] font-semibold">{sideName(s, g)}</span>
                  <span className="mt-0.5 flex items-baseline gap-1.5 tnum"><span className="text-[20px] font-semibold leading-none">{a == null ? "—" : cents(a)}</span>{a != null && <span className="text-[12px] text-mute">{americanText(a)}</span>}</span>
                </button>
              );
            })}
          </div>
          {load.state === "loading" && <p className="py-4 text-center text-[13px] text-mute">Getting Polymarket&apos;s prices…</p>}
          {(load.state === "closed" || load.state === "error") && (
            <div className="py-3">
              <p className="text-[13.5px]">{load.why}</p>
              {load.state === "error" && <button type="button" className="btn mt-3" onClick={refresh}><RefreshCw size={14} aria-hidden />Try again</button>}
            </div>
          )}
          {m && (
            <>
              <label htmlFor="slip-usd" className="label mb-1.5 mt-3 block">Stake</label>
              <div className="grid grid-cols-6 gap-1">
                {CHIPS.map(c => <button key={c} type="button" className="chip justify-center px-0 tnum" aria-pressed={usd === c} disabled={c > cash} onClick={() => { setAmount(String(c)); setPhase("edit"); }}>${c}</button>)}
                <button type="button" className="chip justify-center px-0" aria-pressed={usd === Math.floor(max * 100) / 100 && !CHIPS.includes(usd)} disabled={max < MIN_STAKE} onClick={() => { setAmount(String(Math.floor(max * 100) / 100)); setPhase("edit"); }}>Max</button>
                <div className="relative col-span-6 mt-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute">$</span>
                  <input id="slip-usd" className="field w-full pl-6 tnum" inputMode="decimal" autoComplete="off" value={amount} onChange={e => { setAmount(e.target.value); setPhase("edit"); }} aria-describedby="slip-quote" />
                </div>
              </div>
              <div id="slip-quote" className="mt-3 rounded-[12px] border border-line bg-deck2/60 p-3" aria-live="polite">
                {phase === "moved" && moved && moved.side === side ? (
                  <p className="text-[13.5px]"><b>The price moved.</b> {team} is now about {cents(moved.q.price)} (it was {cents(quote?.price ?? moved.q.price)}), so {money(usd)} pays {money(moved.q.pays)}.</p>
                ) : quote && !problem ? (
                  <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px] tnum">
                    <dt className="text-mute">Shares</dt><dd className="text-right">{quote.shares.toFixed(2)} at {(quote.price * 100).toFixed(1)}¢</dd>
                    <dt className="text-mute">Polymarket fee</dt><dd className="text-right">{money(quote.fee)}</dd>
                    <dt className="text-mute">Stake</dt><dd className="text-right">{money(quote.cost)}</dd>
                    <dt className="mt-1 text-[15px] font-semibold">Pays if {winsText}</dt><dd className="mt-1 text-right text-[17px] font-semibold">{money(quote.pays)} <span className="text-[13px] text-win">{signedMoney(quote.profit)}</span></dd>
                  </dl>
                ) : (
                  <p className="text-[13px] text-mute">{problem ?? "Pick a stake."}</p>
                )}
                {note && <p className="mt-2 text-[12.5px] text-loss">{note}</p>}
              </div>
              <p className="mt-2 text-[12px] text-mute tnum">
                {midOf(m.books[side]) != null && <>The market gives {team} <b className="text-ink">{chance(midOf(m.books[side])!)}</b>. </>}
                {fair != null && <>The bot&apos;s fair chance: <b className="text-ink">{chance(fair)}</b>. </>}
                Cash after: {money(quote && !problem ? cash - quote.cost : cash)}.
              </p>
              <p className="mt-2 flex items-center gap-2 text-[11.5px] text-dim">
                <span>Polymarket&apos;s order book, {Math.max(0, Math.round((Date.now() - m.at) / 1000))} s ago.</span>
                <button type="button" className="link font-semibold" onClick={refresh}>Refresh</button>
              </p>
            </>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t border-line px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 lg:pb-3">
        {phase === "moved" && moved && moved.side === side ? (
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary min-h-[48px] flex-1 tnum" onClick={() => m && commit(moved.side, moved.q, m.books[moved.side])}>Bet at {cents(moved.q.price)}</button>
            <button type="button" className="btn min-h-[48px]" onClick={() => setPhase("edit")}>Back</button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary min-h-[48px] w-full tnum disabled:opacity-50" disabled={!quote || !!problem || phase === "placing"} onClick={place}>
            {phase === "placing" ? "Checking the price…" : quote && !problem ? `Bet ${money(usd)} to win ${money(quote.pays)}` : "Place bet"}
          </button>
        )}
        <p className="mt-2 text-center text-[11px] text-dim">Pretend money: nothing is sent to Polymarket.</p>
      </div>
    </div>
  );
}

const RESULT: Record<MyBet["status"], { word: string; cls: string }> = {
  open: { word: "Open", cls: "border border-line2" },
  won: { word: "Won", cls: "bg-win/15 text-win" },
  lost: { word: "Lost", cls: "bg-loss/15 text-loss" },
  void: { word: "Called off", cls: "border border-line text-mute" },
  sold: { word: "Cashed out", cls: "border border-line2" },
};

/** Your open bets, soonest first, then the last few settled ones. Settling runs on the lobby (useSettler). */
function OpenBets({ wallet }: { wallet: Wallet | null }) {
  if (!wallet) return <p className="px-4 py-6 text-[13px] text-mute">Opening your wallet…</p>;
  const open = wallet.bets.filter(b => b.status === "open").sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const recent = wallet.bets.filter(b => b.status !== "open").sort((a, b) => b.settledAt! - a.settledAt!).slice(0, 5);
  const s = summarize(wallet);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
      <p className="text-[12.5px] text-mute tnum">{money(s.cash)} to bet · {money(s.riding)} riding on {s.open} bet{s.open === 1 ? "" : "s"}</p>
      {open.length ? (
        <ul className="mt-2 divide-y divide-line">
          {open.map(b => (
            <li key={b.id} className="py-2.5" data-testid="slip-open-bet">
              <Link href={gameHref(b.slug)} className="link block">
                <span className="flex items-baseline justify-between gap-2"><b className="truncate text-[14px]"><SportTag sport={b.sport} />{b.team}</b><span className="shrink-0 text-[13px] tnum">{money(b.cost)} → <b>{money(b.shares)}</b></span></span>
                <span className="mt-0.5 block truncate text-[12px] text-mute tnum">at {cents(b.price)} · {matchLabel(b.sport, b.home, b.away)} · {Date.parse(b.start) > Date.now() ? clock(b.start) : "under way"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-[13px] text-mute">No open bets. Tap a price to make one.</p>}
      {recent.length > 0 && (
        <>
          <p className="label mt-5">Settled lately</p>
          <ul className="mt-1 divide-y divide-line">
            {recent.map(b => {
              const p = (b.payout ?? 0) - b.cost;
              return (
                <li key={b.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                  <span className="min-w-0 truncate"><b>{b.team}</b> <span className="text-mute">at {cents(b.price)}</span></span>
                  <span className="flex shrink-0 items-center gap-2 tnum"><span className={`rounded-full px-2 py-px text-[11px] font-semibold ${RESULT[b.status].cls}`}>{RESULT[b.status].word}</span><b className={tone(p)}>{signedMoney(p)}</b></span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="mt-5 text-[12px] text-mute">Cash out early, see every bet and your profit next to the bot&apos;s on <Link href="/bot/?tab=mine" className="link font-semibold underline">My bets</Link>.</p>
    </div>
  );
}

/**
 * Desktop: a sticky side panel. Phones: a bar above the tab bar (and above the site's pinned live-score bar when a
 * followed team is live: --pinned-live-h, src/components/pinned-live.tsx) and a drawer. Renders the slip in one place only.
 */
export function SlipDock(props: SlipProps & { drawer: boolean; setDrawer: (v: boolean) => void }) {
  const { pick, wallet, drawer, setDrawer } = props;
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => { if (wide) setDrawer(false); }, [wide, setDrawer]);
  const open = (wallet?.bets ?? []).filter(b => b.status === "open");
  if (wide == null) return null;
  if (wide) {
    return (
      <aside aria-label="Bet slip" className="deck sticky top-[72px] flex max-h-[calc(100dvh-88px)] flex-col overflow-hidden p-0 [&_.field]:!bg-deck2">
        <SlipPanel {...props} />
      </aside>
    );
  }
  return (
    <>
      <div className="fixed inset-x-0 z-30 px-3 lg:hidden" style={{ bottom: "calc(72px + env(safe-area-inset-bottom) + var(--pinned-live-h, 0px))" }}>
        <button type="button" onClick={() => setDrawer(true)} aria-haspopup="dialog" data-testid="slip-bar"
          className="mx-auto flex h-[52px] w-full max-w-[560px] items-center gap-3 rounded-2xl border border-line2 bg-deck/95 px-4 text-left shadow-[0_12px_32px_-12px_rgb(0_0_0/0.5)] backdrop-blur-xl">
          <span className={`grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[13px] font-bold tnum ${pick ? "bg-bulb text-scoreboard" : "bg-deck2 text-mute"}`}>{pick ? 1 : open.length}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold leading-tight">{pick ? "Bet slip" : "Open bets"}</span>
            <span className="block truncate text-[12px] text-mute tnum">{pick ? `${sideName(pick.side, pick.game)} · ${pick.game.label}` : wallet ? `${money(summarize(wallet).cash)} to bet · tap a price to start` : "Opening your wallet…"}</span>
          </span>
          <ChevronUp size={18} className="text-mute" aria-hidden />
        </button>
      </div>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Bet slip"><SlipPanel {...props} onClose={() => setDrawer(false)} /></Drawer>
    </>
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(<AnimatePresence>{open && <DrawerPanel onClose={onClose} title={title}>{children}</DrawerPanel>}</AnimatePresence>, document.body);
}

function DrawerPanel({ onClose, title, children }: { onClose: () => void; title: string; children: ReactNode }) {
  const reduce = useReducedMotion() ?? false;
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const body = document.body, prev = body.style.overflow;
    body.style.overflow = "hidden";
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); body.style.overflow = prev; opener?.focus?.({ preventScroll: true }); };
  }, []);
  const fade = reduce ? { duration: 0 } : { duration: 0.2, ease: EASE };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <motion.div className="absolute inset-0 bg-[rgba(3,5,14,0.72)]" onClick={onClose} aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} />
      <motion.div ref={panel} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} data-testid="slip-drawer"
        className="relative flex max-h-[88dvh] min-h-[50dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[18px] border border-b-0 border-line2 bg-deck outline-none [&_.field]:!bg-deck2"
        initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }} animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.26, ease: EASE }}>
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line2" aria-hidden />
        <h2 id={id} className="sr-only">{title}</h2>
        {children}
      </motion.div>
    </div>
  );
}
