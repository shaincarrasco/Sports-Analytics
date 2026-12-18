"use client";
// The My bets tab: your own $1,000 of pretend money, bet on the same games the bot trades (since 2026-12-07, when Shain
// asked to bet imaginary money of his own). Your balance and record, your profit next to the bot's since you started,
// your open bets with live scores and a cash-out at the current bids, every game you can bet on now, and your settled
// bets. Everything stays in this browser; src/lib/paper-wallet.ts has the sums and wallet.ts the prices and payouts.
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { type SportKey } from "../../../bot/sports.mjs";
import { matchLabel } from "@/lib/book-leagues";
import { leagueOf } from "../../../scripts/lib/leagues.mjs";
import { betToken, freshWallet, profitPoints, sellBet, sellQuote, summarize, type MyBet, type Sale, type Wallet } from "@/lib/paper-wallet";
import { ProfitLines } from "./charts";
import { fetchBook, fetchMarket } from "./wallet";
import { SportTag, cents, chance, clock, gameLine, money, pct, signedMoney, tone, useScores, when, type Betable, type HistoryRow, type OnNow, type Plan } from "./shared";
import type { SlipTarget } from "./bet-sheet";

const RESULT: Record<MyBet["status"], { word: string; cls: string }> = {
  open: { word: "Open", cls: "border border-line2" },
  won: { word: "Won", cls: "bg-win/15 text-win" },
  lost: { word: "Lost", cls: "bg-loss/15 text-loss" },
  void: { word: "Called off", cls: "border border-line text-mute" },
  sold: { word: "Cashed out", cls: "border border-line2" },
};

type Props = { wallet: Wallet | null; update: (f: (w: Wallet) => Wallet) => void; upcoming: Plan[]; onNow: OnNow[]; history: HistoryRow[]; sport: SportKey | null; onBet: (t: SlipTarget) => void };

export default function MyBets({ wallet, update, upcoming, onNow, history, sport, onBet }: Props) {
  if (!wallet) return <p className="text-sm text-mute">Opening your wallet…</p>;
  const mine = sport ? wallet.bets.filter(b => b.sport === sport) : wallet.bets;
  const view = { ...wallet, bets: mine };
  const s = summarize(view), all = summarize(wallet);
  const open = mine.filter(b => b.status === "open").sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const settled = mine.filter(b => b.status !== "open").sort((a, b) => b.settledAt! - a.settledAt!);
  return (
    <div className="space-y-10">
      <section aria-labelledby="mb-h">
        <h2 id="mb-h" className="sr-only">Your wallet</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Your balance" value={money(all.cash + all.riding)} note={`${money(all.cash)} cash · ${signedMoney(all.pnl)} settled since ${when(wallet.startedAt, false)}, from ${money(wallet.start, 0)}`} big />
          <Tile label={sport ? "Profit, this sport" : "Profit"} value={signedMoney(s.pnl)} tone={tone(s.pnl)} note={s.staked ? `${pct(s.roi)} back on ${money(s.staked)} settled` : "Nothing settled yet"} />
          <Tile label="Record" value={`${s.won}–${s.lost}`} note={[s.sold && `${s.sold} cashed out`, s.settled - s.won - s.lost - s.sold > 0 && `${s.settled - s.won - s.lost - s.sold} called off`].filter(Boolean).join(", ") || "won–lost"} />
          <Tile label="Riding" value={money(s.riding)} note={`on ${s.open} open bet${s.open === 1 ? "" : "s"}`} />
        </div>
        <p className="mt-3 max-w-3xl text-[12.5px] text-mute">Pretend money on the same games the bot trades, at the prices Polymarket&apos;s order book offers when you bet, Polymarket&apos;s fee included. Bets pay $1 a share when Polymarket settles the game, the same way the bot is paid. Your wallet lives in this browser only.</p>
      </section>

      <VsBot wallet={view} history={history} sport={sport} />

      <section aria-labelledby="mb-open">
        <h2 id="mb-open" className="h-section mb-3">Open bets</h2>
        {open.length ? <OpenBets bets={open} update={update} /> : <p className="text-sm text-mute">No open bets. Pick a game below, or tap Bet on any card in Up next.</p>}
      </section>

      <Board upcoming={upcoming} onNow={onNow} sport={sport} wallet={wallet} onBet={onBet} />

      {settled.length > 0 && (
        <section aria-labelledby="mb-done">
          <h2 id="mb-done" className="h-section mb-3">Settled</h2>
          <Settled bets={settled} />
        </section>
      )}

      <StartOver onReset={() => update(() => freshWallet(Date.now()))} count={wallet.bets.length} />
    </div>
  );
}

function Tile({ label, value, note, tone: t = "", big = false }: { label: string; value: string; note: string; tone?: string; big?: boolean }) {
  return (
    <div className="deck p-3.5">
      <p className="label">{label}</p>
      <p className={`mt-1 font-semibold tnum ${big ? "text-[28px] leading-tight" : "text-[22px] leading-tight"} ${t}`}>{value}</p>
      <p className="mt-1 text-[11.5px] text-mute tnum">{note}</p>
    </div>
  );
}

/** Your settled profit next to the bot's over the same stretch: both start at $0 the moment you started betting. */
function VsBot({ wallet, history, sport }: { wallet: Wallet; history: HistoryRow[]; sport: SportKey | null }) {
  const you = profitPoints(wallet);
  const bot = useMemo(() => {
    let v = 0;
    return history.filter(r => r[0] >= wallet.startedAt && (!sport || r[2] === sport)).sort((a, b) => a[0] - b[0]).map(r => [r[0], Math.round((v += r[5]) * 100) / 100] as [number, number]);
  }, [history, wallet.startedAt, sport]);
  // Two moments at least, or the lines have no length to run along.
  if (!you.length || new Set([...you, ...bot].map(p => p[0])).size < 2) return null;
  return (
    <section aria-labelledby="mb-vs">
      <h2 id="mb-vs" className="h-section mb-1">You vs the bot</h2>
      <p className="mb-3 text-[12.5px] text-mute">Settled profit since you started on {when(wallet.startedAt, false)}. The bot bets $1 to $5 a game; your stakes are your call, so compare the direction more than the size.</p>
      <ProfitLines series={[{ key: "you", label: "You", color: "rgb(var(--bulb-rgb))", points: you }, { key: "bot", label: "The bot", color: "var(--mute)", points: bot }]} />
    </section>
  );
}

function OpenBets({ bets, update }: { bets: MyBet[]; update: Props["update"] }) {
  const scores = useScores(bets.map(b => ({ start: b.start, sport: b.sport as SportKey })));
  return (
    <ul className="grid items-start gap-3 lg:grid-cols-2">
      {bets.map(b => {
        const sc = b.espnId ? scores.get(`${b.sport}:${b.espnId}`) ?? null : null;
        const ahead = sc && sc.state !== "pre" && b.side !== "draw" ? (b.side === "home" ? sc.hs - sc.as : sc.as - sc.hs) : null;
        return (
          <li key={b.id} className="deck p-4" data-testid="my-open-bet">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <b className="text-[15px]"><SportTag sport={b.sport as SportKey} />{b.team}</b>
              <span className="text-[12.5px] text-mute tnum">{money(b.cost)} at {cents(b.price)}{b.live ? " · during the game" : ""}</span>
            </div>
            <p className="mt-1 text-[12.5px] text-mute tnum">{matchLabel(b.sport, b.home, b.away)} · {gameLine({ ...b, sport: b.sport as SportKey }, sc)}</p>
            {ahead != null && sc?.state === "in" && <p className={`mt-1 text-[12.5px] font-semibold ${ahead > 0 ? "text-win" : ahead < 0 ? "text-loss" : "text-mute"}`}>{ahead > 0 ? `${b.team} up ${ahead}` : ahead < 0 ? `${b.team} down ${-ahead}` : "Tied"}</p>}
            <p className="mt-2 text-[13.5px] tnum">Pays <b>{money(b.shares)}</b> if {b.side === "draw" ? "it's a draw" : `${b.team} wins`} <span className="text-win">({signedMoney(b.shares - b.cost)})</span>{b.chance != null ? <span className="text-mute"> · the market gave {b.team} {chance(b.chance)} when you bet</span> : null}</p>
            <CashOut bet={b} update={update} />
          </li>
        );
      })}
    </ul>
  );
}

/** Sell every share back into the bids now, Polymarket's fee taken, the way you'd cash out there. Asks the book twice: once to show the offer, once to take it. */
function CashOut({ bet, update }: { bet: MyBet; update: Props["update"] }) {
  const [st, setSt] = useState<{ k: "idle" } | { k: "loading" } | { k: "offer"; sale: Sale; fee: number; token: string; note?: string } | { k: "msg"; text: string }>({ k: "idle" });
  const ask = async () => {
    setSt({ k: "loading" });
    try {
      const g = await fetchMarket(bet.slug);
      if (!g || g.closed || g.ended) { setSt({ k: "msg", text: "The market has closed: this bet pays out when Polymarket settles the game." }); return; }
      const token = betToken(bet, g);
      if (!token) { setSt({ k: "msg", text: "Polymarket no longer lists this pick's market, so there is no price to cash out at. It pays out when the game settles." }); return; }
      const sale = sellQuote((await fetchBook(token)).bids, bet.shares, g.feeRate);
      setSt(sale ? { k: "offer", sale, fee: g.feeRate, token } : { k: "msg", text: "Not enough buyers in the book to take all your shares right now. Try again in a minute." });
    } catch { setSt({ k: "msg", text: "Couldn't reach Polymarket for a price. Try again." }); }
  };
  const take = async () => {
    if (st.k !== "offer") return;
    try {
      const fresh = sellQuote((await fetchBook(st.token)).bids, bet.shares, st.fee);
      if (!fresh) { setSt({ k: "msg", text: "The buyers have gone. Try again in a minute." }); return; }
      if (fresh.price < st.sale.price - 0.01) { setSt({ ...st, sale: fresh, note: "The price dropped. Here's the new offer." }); return; }
      update(w => ({ ...w, bets: w.bets.map(b => (b.id === bet.id ? sellBet(b, fresh, Date.now()) : b)) }));
    } catch { setSt({ k: "msg", text: "Couldn't reach Polymarket to confirm. Try again." }); }
  };
  if (st.k === "idle" || st.k === "loading") return <button type="button" className="link mt-3 text-[12.5px] font-semibold" disabled={st.k === "loading"} onClick={ask}>{st.k === "loading" ? "Asking the book…" : "Cash out?"}</button>;
  if (st.k === "msg") return <p className="mt-3 text-[12.5px] text-mute">{st.text} <button type="button" className="link font-semibold" onClick={() => setSt({ k: "idle" })}>OK</button></p>;
  const p = st.sale.net - bet.cost;
  return (
    <div className="mt-3 rounded-[10px] border border-line bg-deck2/60 p-3 text-[13px]" aria-live="polite">
      {st.note && <p className="mb-1 text-[12.5px] text-loss">{st.note}</p>}
      <p className="tnum">Sell now for <b>{money(st.sale.net)}</b> <span className={tone(p)}>({signedMoney(p)})</span> <span className="text-mute">· about {cents(st.sale.price)} a share, {money(st.sale.fee)} fee</span></p>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn btn-primary min-h-[40px] px-3.5 text-[13px] tnum" onClick={take}>Cash out {money(st.sale.net)}</button>
        <button type="button" className="btn min-h-[40px] px-3.5 text-[13px]" onClick={() => setSt({ k: "idle" })}>Keep it</button>
      </div>
    </div>
  );
}

/** Every game you can bet on: the ones under way first, then the next 24 hours. Prices here are the bot's last look; the slip gets live ones. */
function Board({ upcoming, onNow, sport, wallet, onBet }: { upcoming: Plan[]; onNow: OnNow[]; sport: SportKey | null; wallet: Wallet; onBet: (t: SlipTarget) => void }) {
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const now = Date.now();
  const rows: (Betable & { live: boolean; ask?: Plan["ask"] })[] = [
    ...onNow.map(g => ({ ...g, live: true })),
    ...upcoming.filter(p => Date.parse(p.start) > now - 60e3).map(p => ({ slug: p.slug, sport: p.sport, espnId: p.espnId, home: p.home, away: p.away, start: p.start, homeIdx: p.homeIdx ?? null, fair: p.fair, sources: p.sources, ask: p.ask, live: false })),
  ].filter(g => (!sport || g.sport === sport) && (!q.trim() || `${g.home} ${g.away}`.toLowerCase().includes(q.trim().toLowerCase())));
  const held = new Map<string, MyBet[]>();
  for (const b of wallet.bets) if (b.status === "open") held.set(b.slug, [...(held.get(b.slug) ?? []), b]);
  const shown = more ? rows : rows.slice(0, 20);
  const priceOf = (g: (typeof rows)[number], s: "home" | "away") => {
    const a = g.ask?.[s];
    if (a != null) return cents(a);
    return g.fair == null ? null : chance(s === "home" ? g.fair : 1 - g.fair);
  };
  return (
    <section aria-labelledby="mb-board">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="mb-board" className="h-section">Place a bet</h2>
          <p className="mt-1 text-[12.5px] text-mute">{onNow.length ? `${onNow.length} game${onNow.length === 1 ? "" : "s"} under way and ` : ""}{upcoming.length} in the next 24 hours. Prices here are from the bot&apos;s last look; the slip shows the live price.</p>
        </div>
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Find a team</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" aria-hidden />
          <input className="field w-full pl-9" placeholder="Find a team" value={q} onChange={e => setQ(e.target.value)} />
        </label>
      </div>
      {!rows.length ? <p className="text-sm text-mute">{q ? "No games match." : "No games to bet on right now. Polymarket lists most games the day before."}</p> : (
        <ul className="divide-y divide-line rounded-[14px] border border-line">
          {shown.map(g => {
            const mine = held.get(g.slug);
            return (
              <li key={g.slug} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-3" data-testid="bet-row">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-[14px] font-semibold"><SportTag sport={g.sport} />{g.away} at {g.home}</p>
                  <p className="mt-0.5 text-[12px] text-mute tnum">
                    {g.live ? <span className="mr-1.5 rounded-full bg-loss/15 px-1.5 py-px text-[10.5px] font-semibold text-loss">LIVE</span> : null}
                    {g.live ? `started ${clock(g.start)}` : clock(g.start)}
                    {mine ? ` · you have ${mine.map(b => `${money(b.cost)} on ${b.team}`).join(", ")}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  {(["away", "home"] as const).map(s => {
                    const p = priceOf(g, s);
                    return (
                      <button key={s} type="button" className="btn min-h-[40px] max-w-[11rem] px-3 text-[13px]" aria-haspopup="dialog" onClick={() => onBet({ game: g, side: s })} aria-label={`Bet on ${g[s]}${p ? `, ${p}` : ""}`}>
                        <span className="truncate">{g[s]}</span>{p && <span className="text-mute tnum">{p}</span>}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 20 && <button type="button" className="link mt-3 text-[13px] font-semibold" onClick={() => setMore(m => !m)}>{more ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </section>
  );
}

function Settled({ bets }: { bets: MyBet[] }) {
  const [n, setN] = useState(20);
  return (
    <>
      <ul className="divide-y divide-line rounded-[14px] border border-line">
        {bets.slice(0, n).map(b => {
          const p = (b.payout ?? 0) - b.cost;
          // A lost bet on a game that could end in a draw doesn't say who won (the draw may have), so no winner is named.
          const winner = b.status === "won" ? b.team : b.status === "lost" && b.side !== "draw" && !b.token && leagueOf(b.sport)?.group !== "Soccer" ? (b.side === "home" ? b.away : b.home) : null;
          return (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-[14px]"><SportTag sport={b.sport as SportKey} /><b>{b.team}</b> <span className="text-mute">at {cents(b.price)}</span></p>
                <p className="mt-0.5 text-[12px] text-mute tnum">{b.away} at {b.home} · {when(b.start, false)}{winner ? ` · ${winner} won` : ""}</p>
              </div>
              <span className={`rounded-full px-2 py-px text-[11px] font-semibold ${RESULT[b.status].cls}`}>{RESULT[b.status].word}</span>
              <span className="w-40 text-right text-[13px] tnum">{money(b.cost)} → {money(b.payout ?? 0)} <b className={tone(p)}>{signedMoney(p)}</b></span>
            </li>
          );
        })}
      </ul>
      {bets.length > n && <button type="button" className="link mt-3 text-[13px] font-semibold" onClick={() => setN(v => v + 20)}>Show more</button>}
    </>
  );
}

function StartOver({ onReset, count }: { onReset: () => void; count: number }) {
  const [sure, setSure] = useState(false);
  if (!count) return null;
  return (
    <section className="border-t border-line pt-4 text-[12.5px] text-mute">
      {sure ? (
        <p className="flex flex-wrap items-center gap-2">
          <span>This clears all {count} of your bets in this browser and can&apos;t be undone.</span>
          <button type="button" className="btn min-h-[40px] px-3.5 text-[13px] text-loss" onClick={() => { onReset(); setSure(false); }}>Yes, start over with $1,000</button>
          <button type="button" className="btn min-h-[40px] px-3.5 text-[13px]" onClick={() => setSure(false)}>Cancel</button>
        </p>
      ) : (
        <p>Want a clean slate? <button type="button" className="link font-semibold" onClick={() => setSure(true)}>Start over with $1,000</button></p>
      )}
    </section>
  );
}
