"use client";
// The Sportsbook's Record page (docs/sportsbook.md): you against the paper bot. Both balances over time on one chart (the
// bot's from bot.json, yours rebuilt from the wallet in this browser), both records side by side, the biggest wins on
// each side, then the two model backtests, kept apart and labelled as backtests in units, not wallets (backtests.tsx).
// Since 2026-12-13, when Shain asked for the paper bots to feel like a sportsbook with one record.
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ErrorState, Loading } from "@sports/ui/states";
import { gameHref, loadBook } from "@/lib/book-data";
import { normalizeBets, type GameLike, type HistoryEntry, type StrategyInfo } from "@/lib/bot-bets";
import { useSettler, useWallet } from "@/app/bot/wallet";
import { SportTag, americanText, cents, money, registerSnapshot, signedMoney, stratName, tone, when } from "@/app/bot/shared";
import css from "@/app/bot/viz.module.css";
import LineChart from "./line-chart";
import Backtests from "./backtests";
import { botRecord, botWins, clipCurve, myRecord, myWins, perDollarText, profitOf, walletCurve, type Point, type Tally } from "./record-data";

/** The part of bot.json this page reads; v1 and v2 both have it (v2 adds the object history and strategy names). */
type Snap = {
  v: number; at: number; startedAt: number; start: number; equity: number; curve: Point[];
  open?: { games: number; spent: number }; history?: HistoryEntry[]; games?: GameLike[];
  strategies?: StrategyInfo[]; sports?: { key: string; label: string; short: string }[];
};

const YOU = "var(--s2)", BOT = "var(--s1)";

/** bot.json once per page view; a failure is shown on the bot's side only, yours still works. */
function useBot() {
  const [state, setState] = useState<{ snap: Snap | null; error: string | null }>({ snap: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    loadBook(ctl.signal)
      .then(b => { const s = b.bot as Snap; if (!s || !Array.isArray(s.curve)) throw new Error("the snapshot has no balance history"); setState({ snap: s, error: null }); })
      .catch(e => { if (!ctl.signal.aborted) setState({ snap: null, error: e instanceof Error ? e.message : "could not load" }); });
    return () => ctl.abort();
  }, [attempt]);
  return { ...state, retry: () => { setState({ snap: null, error: null }); setAttempt(a => a + 1); } };
}

export default function RecordView() {
  const { snap, error, retry } = useBot();
  const { wallet, update } = useWallet();
  useSettler(wallet, update);
  const [range, setRange] = useState<"all" | "mine">("all");
  // One "now" per load, so the chart's right edge doesn't move on every render.
  const [now] = useState(() => Date.now());
  if (snap) registerSnapshot(snap);
  const rows = useMemo(() => (snap ? normalizeBets(snap.history, snap.games) : []), [snap]);
  const you = myRecord(wallet), bot = snap ? botRecord(rows, snap.open) : null;
  const mine = useMemo(() => walletCurve(wallet, now), [wallet, now]);
  const started = mine.length ? mine[0][0] : null;
  const canClip = started != null && snap != null && started > snap.curve[0]?.[0];
  const from = range === "mine" && canClip ? started! : null;
  // The curve is sampled; its last point can predate the snapshot, so end it on the balance the tile shows.
  const botCurve = useMemo<Point[]>(() => (!snap ? [] : snap.curve.length && snap.at > snap.curve.at(-1)![0] ? [...snap.curve, [snap.at, snap.equity]] : snap.curve), [snap]);
  const botLine = from ? clipCurve(botCurve, from) : botCurve;
  const yourLine = from ? clipCurve(mine, from) : mine;
  const yourBalance = wallet ? wallet.start + you.profit : null;

  return (
    <div className={css.viz}>
      <section aria-labelledby="vs-h">
        <h2 id="vs-h" className="h-section mb-3">You vs the bot</h2>
        <div className="grid grid-cols-2 gap-3">
          <Balance who="Your balance" color={YOU} value={yourBalance} start={wallet?.start ?? 1000}
            note={!wallet ? "Opening your wallet…" : !wallet.bets.length ? <>No bets yet. <Link href="/book/" className="link font-semibold">Pick a game</Link></> : <>{you.open ? `${money(wallet.start + you.profit - you.riding)} cash + ${money(you.riding)} on ${you.open} open bet${you.open === 1 ? "" : "s"}, at cost` : "All cash: nothing riding"}</>} />
          <Balance who={"The bot's balance"} color={BOT} value={snap?.equity ?? null} start={snap?.start ?? 1000}
            note={error ? "Couldn't load" : !snap ? "Loading…" : <>{snap.open?.games ? `${money(snap.open.spent)} riding on ${snap.open.games} game${snap.open.games === 1 ? "" : "s"}, at their bid` : "Nothing riding"}</>} />
        </div>

        <div className="deck mt-4 p-4 sm:p-5">
          {canClip && (
            <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Chart range">
              <button type="button" className="chip" aria-pressed={range === "all"} onClick={() => setRange("all")}>The bot&apos;s whole run</button>
              <button type="button" className="chip" aria-pressed={range === "mine"} onClick={() => setRange("mine")}>Since you started</button>
            </div>
          )}
          {error ? <ErrorState message={`The bot's record could not be loaded (${error}).`} retry={retry} />
            : !snap ? <Loading label="Loading the bot's balance" />
            : botCurve.length < 2 && yourLine.length < 2 ? <p className="text-sm text-mute">The balance chart starts after the bot&apos;s first few hours of trading.</p>
            : (
              <LineChart label="Balance over time" base={snap.start} baseLabel={money(snap.start, 0)} fmt={v => money(v)} tick={v => `$${Math.round(v).toLocaleString("en-US")}`}
                lines={[
                  { key: "bot", label: "The bot", color: BOT, points: botLine },
                  { key: "you", label: "You", color: YOU, points: yourLine, step: true },
                ]} />
            )}
          <p className="mt-3 text-[12px] text-mute">
            Both start with $1,000 of pretend money. The bot&apos;s line values its open bets at what they&apos;d sell for; yours counts them at what you paid until the game settles.
            {wallet && !wallet.bets.length ? " Your line starts with your first bet." : ""}
          </p>
        </div>

        <h3 className="mt-8 mb-2 text-[15px] font-semibold">Records</h3>
        <Records you={you} bot={bot} botError={!!error} />

        <h3 className="mt-8 mb-2 text-[15px] font-semibold">Biggest wins</h3>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <WinList title="Yours" color={YOU} empty={!wallet ? "Opening your wallet…" : you.bets ? "None of your settled bets made money yet." : "Nothing settled yet. Your winners show up here once Polymarket pays out."}>
            {myWins(wallet).map(b => {
              const other = b.side === "home" ? b.away : b.home;
              return (
                <WinRow key={b.id} href={gameHref(b.slug)} profit={profitOf(b)}
                  head={<><SportTag sport={b.sport} />{b.side === "draw" ? <><b>Draw</b> <span className="text-mute">in {b.home} vs {b.away}</span></> : <><b>{b.team}</b> <span className="text-mute">to beat {other}</span></>} <span className="tnum">at {cents(b.price)} <span className="text-mute">({americanText(b.price)})</span></span></>}
                  sub={`${money(b.cost)} → ${b.status === "sold" ? "cashed out" : "won"} ${money(b.payout ?? 0)} · ${when(b.settledAt!, false)}`} />
              );
            })}
          </WinList>
          <WinList title="The bot's" color={BOT} empty={error ? "Couldn't load the bot's bets." : !snap ? "Loading…" : "No winning bets yet."}>
            {botWins(rows).map(r => (
              <WinRow key={r.id} href={r.slug ? gameHref(r.slug) : null} profit={r.pnl}
                head={<><SportTag sport={r.sport} />{r.team ? <><b>{r.team}</b>{r.opp ? <span className="text-mute"> to beat {r.opp}</span> : null}</> : <b>{stratName(r.strat)} bet</b>} <span className="tnum">at {cents(r.price)} <span className="text-mute">({americanText(r.price)})</span></span></>}
                sub={`${money(r.cost)} → won ${money(r.payout)} · ${r.team ? `${stratName(r.strat)} · ` : ""}${when(r.t, false)}`} />
            ))}
          </WinList>
        </div>

        <nav aria-label="More of the record" className="mt-6 flex flex-wrap gap-2">
          <Link href="/bot/?tab=bets" className="btn min-h-[40px] px-4 text-[13.5px]">All the bot&apos;s bets</Link>
          <Link href="/bot/?tab=mine" className="btn min-h-[40px] px-4 text-[13.5px]">All your bets</Link>
          <Link href="/book/" className="btn btn-primary min-h-[40px] px-4 text-[13.5px]">Back to the Sportsbook</Link>
        </nav>
      </section>

      <Backtests />

      <footer className="mt-12 max-w-3xl space-y-2 border-t border-line pt-6 text-[12.5px] text-mute">
        <p>Your wallet lives in this browser only: another phone or browser starts its own $1,000. Bets pay out when Polymarket settles the game, the same way the bot is paid.</p>
        <p>Paper money, for information, not advice. Past results say little about the next ones. If betting stops being fun, call or text 1-800-GAMBLER.</p>
      </footer>
    </div>
  );
}

function Balance({ who, color, value, start, note }: { who: string; color: string; value: number | null; start: number; note: ReactNode }) {
  const diff = value == null ? null : Math.round((value - start) * 100) / 100;
  return (
    <div className="deck p-3.5 sm:p-4">
      <p className="label flex items-center gap-1.5"><span className="inline-block h-[3px] w-4 rounded" style={{ background: color }} aria-hidden />{who}</p>
      <p className="mt-1 font-display text-[30px] font-bold leading-none tnum sm:text-[52px]">{value == null ? "—" : money(value)}</p>
      <p className="mt-1.5 text-[13px] tnum"><b className={tone(diff)}>{signedMoney(diff)}</b> <span className="text-mute">from {money(start, 0)}</span></p>
      <p className="mt-1 text-[11.5px] leading-snug text-mute tnum">{note}</p>
    </div>
  );
}

function Records({ you, bot, botError }: { you: Tally; bot: Tally | null; botError: boolean }) {
  const cell = (t: Tally | null, f: (t: Tally) => ReactNode) => (t ? f(t) : botError ? "—" : "…");
  const rows: [string, (t: Tally) => ReactNode][] = [
    ["Bets settled", t => t.bets.toLocaleString("en-US")],
    ["Won–lost", t => <>{t.won.toLocaleString("en-US")}–{t.lost.toLocaleString("en-US")}{t.other ? <span className="block text-[11px] font-normal text-mute">+{t.other} refunded or cashed out</span> : null}</>],
    ["Staked", t => money(t.staked)],
    ["Profit", t => <span className={tone(t.profit)}>{signedMoney(t.profit)}</span>],
    ["Profit per $1 staked", t => <span className={tone(t.perDollar)}>{perDollarText(t.perDollar)}</span>],
    ["Open now", t => (t.open ? <>{t.open}<span className="block text-[11px] font-normal text-mute">{money(t.riding)} riding</span></> : "None")],
  ];
  return (
    <div className="deck max-w-3xl overflow-hidden">
      <table className="w-full table-fixed text-[13.5px] tnum">
        <caption className="sr-only">Your record and the bot&apos;s, settled bets only</caption>
        <thead>
          <tr className="border-b border-line text-[12px] text-mute">
            <th scope="col" className="w-[40%] px-4 py-2 text-left font-medium"><span className="sr-only">Measure</span></th>
            <th scope="col" className="px-3 py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="inline-block h-[3px] w-3 rounded" style={{ background: YOU }} aria-hidden />You</span></th>
            <th scope="col" className="px-4 py-2 text-right font-medium"><span className="inline-flex items-center gap-1.5"><span className="inline-block h-[3px] w-3 rounded" style={{ background: BOT }} aria-hidden />The bot</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f]) => (
            <tr key={label} className="border-b border-line last:border-0">
              <th scope="row" className="px-4 py-2.5 text-left font-normal text-mute">{label}</th>
              <td className="px-3 py-2.5 text-right font-semibold">{f(you)}</td>
              <td className="px-4 py-2.5 text-right font-semibold">{cell(bot, f)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WinList({ title, color, empty, children }: { title: string; color: string; empty: string; children: ReactNode[] }) {
  return (
    <section className="deck p-4" aria-label={`${title} biggest wins`}>
      <h4 className="label mb-1 flex items-center gap-1.5"><span className="inline-block h-[3px] w-4 rounded" style={{ background: color }} aria-hidden />{title}</h4>
      {children.length ? <ol>{children}</ol> : <p className="py-2 text-[13px] text-mute">{empty}</p>}
    </section>
  );
}

function WinRow({ href, head, sub, profit }: { href: string | null; head: ReactNode; sub: string; profit: number }) {
  const body = (
    <>
      <span className="min-w-0">
        <span className="block text-[14px] leading-snug">{head}</span>
        <span className="mt-0.5 block text-[12px] text-mute tnum">{sub}</span>
      </span>
      <span className="text-right text-[15px] font-semibold text-win tnum">{signedMoney(profit)}</span>
    </>
  );
  const cls = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5";
  return (
    <li className="border-b border-line last:border-0">
      {href ? <Link href={href} className={`${cls} -mx-2 rounded-lg px-2 outline-none hover:bg-deck2 focus-visible:ring-2 focus-visible:ring-bulb`}>{body}</Link> : <div className={cls}>{body}</div>}
    </li>
  );
}
