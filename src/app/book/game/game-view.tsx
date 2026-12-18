"use client";
// The Sportsbook's game page, /book/game/?slug=<Polymarket slug> (docs/sportsbook.md). Since 2026-12-13, when Shain asked
// for the paper bots to feel like a sportsbook with graphs and charts for every game. One game, top to bottom:
// the header (sides, start, status, ESPN's live score), the prices as tappable buttons, Polymarket's price over time with
// every bet marked, each forecaster's chance, the bot's plan and bets for every strategy, your own bets and the slip, and
// for tennis Deuce's Match Brief. A settled game shows the final, the result and how every bet came out.
//
// Data: bot.json (src/lib/book-data.ts loadBook, every 5 minutes) for the bot's side of things; Polymarket, ESPN and
// Baseline straight from the browser (src/components/book/use-game-feeds.ts), polled politely and paused while hidden.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Empty, ErrorState, Loading } from "@sports/ui/states";
import { useJson } from "@sports/ui/client-data";
import { payoutOf } from "../../../../scripts/lib/polymarket.mjs";
import { story } from "../../../../bot/story.mjs";
import { loadBook, type BookGame } from "@/lib/book-data";
import { summarize, type MyBet } from "@/lib/paper-wallet";
import { placeBet, useSettler, useWallet } from "@/app/bot/wallet";
import { SportTag, americanText, cents, chance, money, registerSnapshot, signedMoney, sportLabel, startWord, stratColor, stratName, tone, when } from "@/app/bot/shared";
import { Dots } from "@/components/dots";
import type { GameDay } from "@/lib/types";
import BotPlan from "@/components/book/bot-plan";
import DeuceBrief from "@/components/book/deuce-brief";
import Forecasters from "@/components/book/forecasters";
import GameSlip, { bookFor } from "@/components/book/game-slip";
import { awayFirst, matchLabel, shortTeam } from "@/lib/book-leagues";
import { leagueOfSlug } from "../../../../scripts/lib/leagues.mjs";
import PriceChart, { type Marker } from "@/components/book/price-chart";
import { etDay, findDeuce, gameDetail, homeIdxByName, pathPoints, phaseOf, sourceRows, strategyRows, type GameDetail, type Phase, type Point, type Side, type StrategyInfo } from "@/components/book/game-data";
import { DEUCE_ROOT, useDeuce, useEspnScore, useMarket, usePoll, usePriceHistory, type Market } from "@/components/book/use-game-feeds";
import css from "@/app/bot/viz.module.css";

export default function GameView() {
  const slug = useSearchParams().get("slug");
  if (!slug) {
    return (
      <Empty title="No game picked">
        <p>Open a game from the <Link href="/book/" className="link underline">Sportsbook</Link>.</p>
      </Empty>
    );
  }
  return <Game key={slug} slug={slug} />;
}

/** bot.json through the lobby's loader, every 5 minutes while the tab shows. */
function useBook() {
  const [st, setSt] = useState<{ book: Awaited<ReturnType<typeof loadBook>> | null; error: string | null }>({ book: null, error: null });
  usePoll("book", 5 * 60e3, async signal => {
    try { const book = await loadBook(signal); if (!signal.aborted) setSt({ book, error: null }); }
    catch (e) { if ((e as Error)?.name !== "AbortError") setSt(s => ({ ...s, error: (e as Error).message || "network error" })); }
  });
  return st;
}
function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/**
 * A game the bot's snapshot doesn't have, from Polymarket's event alone: any league Polymarket lists (scripts/lib/leagues.mjs),
 * named the league's way (US leagues list the away side first; tennis and most others the home side). The bot's tennis
 * keeps its "tennis" sport so Deuce's brief still shows.
 */
function fromMarket(slug: string, m: Market): GameDetail | null {
  if (m.state !== "ready" || m.event.teams.length !== 2) return null;
  const l = leagueOfSlug(slug), sport = !l ? "cbb" : l.id === "atp" || l.id === "wta" ? "tennis" : l.id, homeIdx = awayFirst(sport) ? 1 : 0;
  return {
    slug, sport, home: shortTeam(m.event.teams[homeIdx]), away: shortTeam(m.event.teams[1 - homeIdx]), start: m.event.start, espnId: null, deuceId: null, homeIdx, tokens: null,
    path: [], plan: [], skip: null, fair: null, ask: null, sources: {}, fills: [], score: null, final: null, result: null, settledAt: null, pnl: null, settled: null, where: [],
  };
}
const until = (t: number, now: number) => { const m = Math.round((t - now) / 60e3); return m <= 0 ? "starting" : m < 60 ? `in ${m} min` : m < 48 * 60 ? `in ${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}` : `in ${Math.round(m / 1440)} days`; };
const dayTime = (t: string) => new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const homeIdxFromTokens = (outcomeTokens: string[], tokens: [string, string] | null) => { const i = tokens ? outcomeTokens.indexOf(tokens[0]) : -1; return i === 0 || i === 1 ? i : null; };
const midOf = (b: { bid: number | null; ask: number | null } | null) => (b?.ask == null ? null : b.bid == null ? b.ask : (b.bid + b.ask) / 2);

function Game({ slug }: { slug: string }) {
  const { book, error } = useBook();
  const now = useNow(30e3);
  const { wallet, update } = useWallet();
  useSettler(wallet, update);
  const snapDetail = useMemo(() => (book ? gameDetail(book.bot, slug) : null), [book, slug]);
  const bookGame: BookGame | null = book?.games.find(g => g.slug === slug) ?? null;
  const settledKnown = snapDetail?.settledAt != null || snapDetail?.result != null;
  const startGuess = snapDetail?.start ?? bookGame?.start ?? null;
  const underWay = startGuess != null && Date.parse(startGuess) <= now && !settledKnown;
  const market = useMarket(slug, underWay);
  const d = snapDetail ?? (book ? fromMarket(slug, market) : null);
  // Which outcome is home: the bot's homeIdx, else its v2 tokens, else the names when they settle it safely. When none
  // does, the slip refuses bets (a bet on the wrong side is worse than no bet).
  const homeIdx = d ? d.homeIdx ?? (market.state === "ready" ? homeIdxFromTokens(market.event.tokens, d.tokens) ?? homeIdxByName(market.event.teams, d.home, d.away) : null) : null;
  const espn = useEspnScore(d?.sport ?? "cbb", d?.espnId ?? null, d?.start ?? new Date(0).toISOString(), !!d && !settledKnown);
  const pmEnded = market.state === "ready" && (market.event.ended || market.event.closed);
  const phase: Phase = d ? phaseOf(d, now, espn?.state ?? d.score?.state ?? null, pmEnded) : "upcoming";
  const token = d?.tokens?.[0] ?? (market.state === "ready" && homeIdx != null ? market.event.tokens[homeIdx] : null);
  const history = usePriceHistory(token, d?.start ?? "1970-01-01T00:00:00Z", d?.settledAt ?? null, phase === "live");
  const tennis = d?.sport === "tennis";
  const deuceAll = useDeuce(tennis, null);
  const deuce = useMemo(() => (d && tennis && deuceAll.matches ? findDeuce(deuceAll.matches, d) : null), [d, tennis, deuceAll.matches]);
  const deuceId = d?.deuceId ?? deuce?.m.id ?? null;
  const brief = useDeuce(tennis && !!deuceId, deuceId);
  const siteDay = useJson<GameDay>(d?.sport === "cbb" && d.espnId ? `games/${etDay(d.start)}.json` : null);
  const siteGame = d?.espnId && siteDay.status === "ready" ? siteDay.data.games.find(g => g.espnId === d.espnId) ?? null : null;
  const [side, setSide] = useState<Side | null>(null);

  useEffect(() => {
    if (!d) return;
    const label = matchLabel(d.sport, d.home, d.away);
    document.title = `${label} · Sportsbook · D1 Hoops`;
  }, [d]);

  if (!book) return error ? <ErrorState message={`The bot's record could not be loaded (${error}).`} /> : <Loading label="Loading the game" />;
  if (!d) {
    if (market.state === "loading") return <Loading label="Looking the game up on Polymarket" />;
    return (
      <Empty title="This game isn't on the board">
        <p>The bot&apos;s latest snapshot doesn&apos;t have it and Polymarket doesn&apos;t list it as a single game. Back to the <Link href="/book/" className="link underline">Sportsbook</Link>.</p>
      </Empty>
    );
  }
  registerSnapshot(book.bot as { strategies?: StrategyInfo[] });
  const strategies = (book.bot as { strategies?: StrategyInfo[] }).strategies ?? null;
  const watched = d.where.length > 0;

  // The result: the bot's when it has been paid, else Polymarket's payout once the market closes.
  const pay = market.state === "ready" ? payoutOf(market.event) : null;
  const result: Side | "void" | null = d.result ?? (pay && homeIdx != null ? (pay[0] === 0.5 ? "void" : pay[homeIdx] === 1 ? "home" : pay[1 - homeIdx] === 1 ? "away" : null) : null);
  const winner = result === "home" || result === "away" ? result : null;
  const settled = phase === "final" || (phase === "over" && result != null);

  // Price over time: Polymarket's history, the live midpoint on the end; else the bot's own looks.
  const homeBook = bookFor(market, "home", homeIdx), awayBook = bookFor(market, "away", homeIdx);
  const threeWay = market.state === "ready" && !!market.event.draw;
  const liveMid = midOf(homeBook) ?? (threeWay || midOf(awayBook) == null ? null : 1 - midOf(awayBook)!);
  let points: Point[] = history.points && history.points.length >= 2 ? history.points : [];
  const fromHistory = points.length >= 2;
  if (!fromHistory) points = pathPoints(d.path);
  if (points.length && liveMid != null && market.state === "ready" && !pmEnded && market.at > points.at(-1)![0]) points = [...points, [market.at, liveMid]];
  const mine = (wallet?.bets ?? []).filter(b => b.slug === slug);
  const markers: Marker[] = [
    ...d.fills.filter(f => f.t != null && f.side).map(f => ({ t: f.t!, side: f.side!, price: f.price, color: stratColor(f.strat), label: `Bot, ${stratName(f.strat)}: ${money(f.cost)} on ${f.team} at ${cents(f.price)}` })),
    ...mine.flatMap(b => (b.side === "draw" ? [] : [{ t: b.at, side: b.side, price: b.price, color: "rgb(var(--bulb-rgb))", ring: true, label: `You: ${money(b.cost)} on ${b.team} at ${cents(b.price)}` }])),
  ];
  const chartSource = fromHistory
    ? `From Polymarket's price history${market.state === "ready" && !pmEnded ? ", with the order book's live midpoint at the end" : ""}. Dots mark bets: the bot's in its strategy colour, yours ringed.`
    : history.points == null && token && !history.failed ? "Loading Polymarket's price history…"
    : `From the bot's own looks at Polymarket's price${history.failed ? " (Polymarket's price history didn't answer)" : ""}. Dots mark bets: the bot's in its strategy colour, yours ringed.`;

  const rows = strategyRows(d, strategies);
  const srcRows = sourceRows(d.sources);
  const label = matchLabel(d.sport, d.home, d.away);
  const tournament = bookGame?.tournament ?? deuce?.m.tournament ?? null;
  const level = bookGame?.level ?? deuce?.m.level ?? null;
  const pickSide = (s: Side) => {
    setSide(s);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const el = document.getElementById("slip");
      el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  };
  const place = (b: MyBet) => placeBet(update, b);
  const cash = wallet ? summarize(wallet).cash : null;
  const started = Date.parse(d.start) <= now;

  return (
    <div className={`${css.viz} pb-6`}>
      <nav className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" aria-label="Sportsbook">
        <Link href="/book/" className="link inline-flex min-h-[44px] items-center gap-1.5 font-semibold"><ArrowLeft size={15} aria-hidden />Sportsbook</Link>
        <Link href="/bot/" className="link inline-flex min-h-[44px] items-center text-mute">Paper bot</Link>
      </nav>

      <div className="grid gap-2 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
        <Header d={d} label={label} phase={phase} now={now} espn={espn} winner={winner} result={result} tournament={tournament} level={level} deuceScore={deuce?.m.score ?? null} />
        <Prices d={d} market={market} homeIdx={homeIdx} phase={phase} winner={winner} result={result} side={side} onPick={pickSide} fair={d.fair} />
      </div>

      {!watched && <p className="note mt-4 text-[13px]">The bot isn&apos;t watching this game, so there is no plan or forecasts here: just Polymarket&apos;s prices and your own bets.</p>}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8">
        <section aria-labelledby="g-price" className="min-w-0 lg:col-start-1">
          <h2 id="g-price" className="h-section mb-1">Price over time</h2>
          <p className="mb-3 max-w-2xl text-[12.5px] text-mute">A price is the market&apos;s chance: 70¢ means traders think the side wins 70 times in 100.</p>
          <div className="deck p-4 sm:p-5">
            {points.length >= 2 || !(history.points == null && token && !history.failed)
              ? <PriceChart points={points} home={d.home} away={d.away} start={d.start} markers={markers} source={chartSource} result={settled ? result : null} initialSide={mine.find(b => b.side !== "draw")?.side as "home" | "away" | undefined ?? d.fills.find(f => f.side)?.side ?? "home"} order={(awayFirst(d.sport) ? ["away", "home"] : ["home", "away"])} homeOnly={market.state === "ready" && !!market.event.draw} />
              : <p className="text-[13px] text-mute">Loading Polymarket&apos;s price history…</p>}
          </div>
        </section>

        <aside className="min-w-0 space-y-6 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Your bets and the bet slip">
          <div id="slip" className="scroll-mt-20">
            {settled
              ? <section className="deck p-4" aria-labelledby="g-closed"><h2 id="g-closed" className="h-section">Bet slip</h2><p className="mt-2 text-[13px] text-mute">This game is over. Betting is closed.</p></section>
              : <GameSlip id="g-slip" game={{ slug: d.slug, sport: d.sport, espnId: d.espnId, home: d.home, away: d.away, start: d.start, homeIdx }} market={market} side={side} onSide={setSide} cash={cash} started={started} onPlace={place} onRefresh={market.refresh} order={(awayFirst(d.sport) ? ["away", "home"] : ["home", "away"])} />}
            {market.state === "ready" && market.event.draw && !settled && (
              <p className="mt-3 px-1 text-[12.5px] text-mute" data-testid="draw-note">This game can end in a draw{market.event.draw.price > 0 && market.event.draw.price < 1 ? <> (the draw last traded at {cents(market.event.draw.price)})</> : null}. A side only pays if it wins. To back the draw, tap its price on the <Link href={`/book/?sport=${encodeURIComponent(d.sport)}`} className="link font-semibold underline">Sportsbook board</Link>.</p>
            )}
          </div>
          <YourBets bets={mine} closed={settled} />
        </aside>

        <div className="min-w-0 space-y-10 lg:col-start-1">
          {settled && d.settled && <Story game={d.settled} />}

          <section aria-labelledby="g-src">
            <h2 id="g-src" className="h-section mb-1">Who wins, by forecaster</h2>
            <p className="mb-3 max-w-2xl text-[12.5px] text-mute">Each forecaster&apos;s chance for both sides, {settled ? "as the game started" : "at the bot's latest look"}. The dot sits between the two sides; the line in the middle is a coin flip.</p>
            <div className="deck p-4 sm:p-5"><Forecasters rows={srcRows} home={d.home} away={d.away} fair={d.fair} winner={winner} sport={d.sport} when={settled ? "as the game started" : "at the bot's latest look"} /></div>
          </section>

          {watched && (
            <section aria-labelledby="g-plan">
              <h2 id="g-plan" className="h-section mb-1">{settled ? "The bot's bets" : "The bot's plan"}</h2>
              <BotSummary d={d} settled={settled} />
              <BotPlan rows={rows} skip={d.skip} settled={settled} />
            </section>
          )}

          {tennis && <TennisBrief deuceId={deuceId} brief={brief} names={deuce ? { p1: deuce.m.p1.name, p2: deuce.m.p2.name } : { p1: d.home, p2: d.away }} found={!!deuce || !!d.deuceId} loading={deuceAll.matches == null} />}

          <MoreLinks d={d} siteGame={siteGame ? { day: etDay(d.start), id: siteGame.id } : null} deuceId={deuceId} />

          <p className="max-w-3xl border-t border-line pt-4 text-[12px] text-dim">
            Paper money only: no wallet, no keys, no orders. Prices come from Polymarket&apos;s public order book and history, scores from ESPN, tennis forecasts from Deuce on Baseline. The bot&apos;s side is its snapshot from {when(book.at)}{book.v < 2 ? " (the bot hasn't been updated to its newest version yet, so some details are missing)" : ""}. A finished game&apos;s story is hindsight, not a forecast.
          </p>
        </div>
      </div>
    </div>
  );
}

function Header({ d, label, phase, now, espn, winner, result, tournament, level, deuceScore }: {
  d: GameDetail; label: string; phase: Phase; now: number; espn: ReturnType<typeof useEspnScore>; winner: Side | null; result: Side | "void" | null;
  tournament: string | null; level: string | null; deuceScore: string | null;
}) {
  const sc = espn && espn.state !== "pre" ? { home: espn.home, away: espn.away, state: espn.state } : d.final ? { ...d.final, state: "post" as const } : d.score && d.score.state !== "pre" ? d.score : null;
  const status = phase === "final" ? "Final" : phase === "over" ? "Over, waiting for Polymarket to pay out" : phase === "live" ? "Live" : `${until(Date.parse(d.start), now)}`;
  const sub = [sportLabel(d.sport), tournament, level && level !== tournament ? level : null].filter(Boolean).join(" · ");
  const sideOrder: Side[] = (awayFirst(d.sport) ? ["away", "home"] : ["home", "away"]);
  return (
    <header className="deck p-4 sm:p-6" aria-labelledby="g-title">
      <p className="text-[12.5px] text-mute"><SportTag sport={d.sport} />{sub}</p>
      <h1 id="g-title" className="mt-2 font-display text-[34px] font-bold leading-[1.02] sm:text-[48px]">{label}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13.5px]">
        {phase === "live" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-hot/15 px-2 py-0.5 text-[12px] font-semibold text-hot"><span className="live-dot" aria-hidden />LIVE</span>
          : <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${phase === "final" ? "bg-ink text-night" : "border border-line2"}`}>{phase === "upcoming" ? "Upcoming" : phase === "final" ? "Final" : "Over"}</span>}
        <span className="text-mute tnum">{dayTime(d.start)} {startWord(d.sport)}{phase === "upcoming" ? ` · ${status}` : ""}{phase === "live" && espn?.detail ? ` · ${espn.detail}` : ""}</span>
      </div>
      {(sc || winner || result === "void" || deuceScore) && (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {sc && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2" role="group" aria-label={`Score: ${sideOrder.map(x => `${d[x]} ${sc[x]}`).join(", ")}${sc.state === "in" ? ", in progress" : ", final"}`}>
              {sideOrder.map(s => (
                <div key={s} className="flex items-center gap-2.5">
                  <span className={`max-w-[9rem] truncate text-[14px] font-semibold ${winner && winner !== s ? "text-mute" : ""}`}>{d[s]}</span>
                  <span className="plate px-2.5 py-1.5" aria-hidden><Dots glow dim={!!winner && winner !== s} className="text-[30px] font-black">{sc[s]}</Dots></span>
                </div>
              ))}
            </div>
          )}
          {deuceScore && phase !== "upcoming" && <p className="font-display text-[22px] font-bold tnum">{deuceScore}</p>}
          {(winner || result === "void") && <p className="text-[15px] font-semibold">{result === "void" ? "Called off: stakes returned." : `${d[winner!]} won.`}{d.pnl != null && d.fills.length > 0 && <span className="ml-2 text-[13.5px] font-normal text-mute">The bot: <b className={tone(d.pnl)}>{signedMoney(d.pnl)}</b></span>}</p>}
        </div>
      )}
    </header>
  );
}

/** The two sides as price buttons: the live asking price in cents and American odds, the market's chance, and the bot's. Tapping one opens it in the slip. */
function Prices({ d, market, homeIdx, phase, winner, result, side, onPick, fair }: {
  d: GameDetail; market: Market; homeIdx: number | null; phase: Phase; winner: Side | null; result: Side | "void" | null; side: Side | null; onPick: (s: Side) => void; fair: number | null;
}) {
  const order: Side[] = (awayFirst(d.sport) ? ["away", "home"] : ["home", "away"]);
  const closed = phase === "final" || (market.state === "ready" && (market.event.closed || market.event.ended));
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-1 lg:grid-rows-2" role="group" aria-label="Prices">
      {order.map(s => {
        const b = bookFor(market, s, homeIdx), ask = b?.ask ?? (closed ? null : d.ask?.[s] ?? null), mid = midOf(b);
        const botFair = fair == null ? null : s === "home" ? fair : 1 - fair;
        if (closed) {
          const won = winner === s;
          return (
            <div key={s} className={`deck flex min-h-[84px] flex-col justify-center px-3.5 py-3 ${won ? "ring-1 ring-win/60" : ""}`}>
              <span className="truncate text-[14px] font-semibold">{d[s]}</span>
              <span className={`mt-1 text-[13px] font-semibold ${result === "void" ? "text-mute" : won ? "text-win" : "text-mute"}`}>{result === "void" ? "Called off" : result ? (won ? "Won · paid $1 a share" : "Lost") : "Waiting for the payout"}</span>
            </div>
          );
        }
        return (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => onPick(s)} aria-controls="slip"
            aria-label={`Bet on ${d[s]}${ask != null ? `, ${cents(ask)}, ${americanText(ask)}` : ""}`}
            className={`deck min-h-[84px] px-3.5 py-3 text-left transition-colors hover:ring-1 hover:ring-line2 ${side === s ? "!ring-2 !ring-bulb" : ""}`}>
            <span className="block truncate text-[14px] font-semibold">{d[s]}</span>
            <span className="mt-1 flex items-baseline gap-2"><span className="font-display text-[30px] font-bold leading-none tnum">{ask == null ? "—" : cents(ask)}</span><span className="text-[13px] text-mute tnum">{ask == null ? "" : americanText(ask)}</span></span>
            <span className="mt-1 block text-[11.5px] text-mute tnum">{mid != null ? `Market ${chance(mid)}` : market.state === "loading" ? "Getting prices…" : "No live price"}{botFair != null ? ` · bot ${chance(botFair)}` : ""}</span>
          </button>
        );
      })}
    </div>
  );
}

function BotSummary({ d, settled }: { d: GameDetail; settled: boolean }) {
  const money0 = (v: number) => money(Math.round(v * 100) / 100);
  const bought = d.fills.filter(f => f.status !== "waiting"), waiting = d.fills.filter(f => f.status === "waiting");
  const staked = bought.reduce((s, f) => s + f.cost, 0), bid = waiting.reduce((s, f) => s + f.cost, 0);
  const planned = d.plan.filter(b => b.status === "planned").reduce((s, b) => s + (b.usd ?? 0), 0);
  const paysIf = (s: Side) => bought.filter(f => f.side === s).reduce((t, f) => t + (f.pays ?? 0), 0);
  const parts: string[] = [];
  if (settled) parts.push(bought.length ? `${money0(staked)} on ${bought.length} bet${bought.length === 1 ? "" : "s"}, ${d.pnl != null ? `${signedMoney(d.pnl)} in all` : "settled"}.` : "No money on this game.");
  else {
    if (staked) parts.push(`${money0(staked)} bought: pays ${money0(paysIf("home"))} if ${d.home} wins, ${money0(paysIf("away"))} if ${d.away} wins.`);
    if (bid) parts.push(`${money0(bid)} in bids waiting to fill.`);
    if (planned) parts.push(`About ${money0(planned)} more planned before the start.`);
    if (!parts.length) parts.push("No money on this game yet.");
  }
  return <p className="mb-3 max-w-2xl text-[13px] tnum">{parts.join(" ")}</p>;
}

function Story({ game }: { game: Record<string, unknown> }) {
  const s = story(game);
  return (
    <section aria-labelledby="g-story">
      <h2 id="g-story" className="h-section mb-1">How it went</h2>
      <div className="deck p-4 sm:p-5">
        <p className={`text-[11.5px] font-semibold uppercase tracking-wide ${s.tone === "win" ? "text-win" : s.tone === "loss" ? "text-loss" : "text-mute"}`}>{s.tag}</p>
        <p className="mt-1 text-[15px] font-semibold">{s.headline}</p>
        {s.lines.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-snug">{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      </div>
    </section>
  );
}

const RESULT: Record<MyBet["status"], { word: string; cls: string }> = {
  open: { word: "Open", cls: "border border-line2" }, won: { word: "Won", cls: "bg-win/15 text-win" }, lost: { word: "Lost", cls: "bg-loss/15 text-loss" },
  void: { word: "Called off", cls: "border border-line text-mute" }, sold: { word: "Cashed out", cls: "border border-line2" },
};
function YourBets({ bets, closed }: { bets: MyBet[]; closed: boolean }) {
  const s = summarize({ v: 1, start: 0, startedAt: 0, bets });
  return (
    <section aria-labelledby="g-mine" className="deck p-4">
      <h2 id="g-mine" className="h-section">Your bets here</h2>
      {!bets.length ? <p className="mt-2 text-[13px] text-mute">{closed ? "You had no bets on this game." : "None yet. Tap a price to bet pretend money on this game."}</p> : (
        <>
          <ul className="mt-2 divide-y divide-line">
            {bets.map(b => {
              const p = b.payout == null ? null : b.payout - b.cost;
              return (
                <li key={b.id} className="py-2.5 text-[13px] tnum">
                  <p className="flex items-start justify-between gap-2"><span><b>{money(b.cost)} on {b.team}</b> at {cents(b.price)}</span><span className={`shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ${RESULT[b.status].cls}`}>{RESULT[b.status].word}</span></p>
                  <p className="mt-0.5 text-[12px] text-mute">
                    {b.status === "open" ? <>Pays {money(b.shares)} if {b.team} wins ({signedMoney(b.shares - b.cost)})</> : <>{money(b.cost)} → {money(b.payout ?? 0)} <b className={tone(p)}>{signedMoney(p)}</b></>}
                    {` · ${when(b.at)}`}{b.live ? ", during the game" : ""}
                  </p>
                </li>
              );
            })}
          </ul>
          {s.settled > 0 && <p className="mt-2 border-t border-line pt-2 text-[12.5px] tnum">Settled here: <b className={tone(s.pnl)}>{signedMoney(s.pnl)}</b> on {money(s.staked)}</p>}
          <p className="mt-2 text-[12px]"><Link href="/bot/?tab=mine" className="link font-semibold underline">All your bets and cash-outs</Link></p>
        </>
      )}
    </section>
  );
}

function TennisBrief({ deuceId, brief, names, found, loading }: { deuceId: string | null; brief: ReturnType<typeof useDeuce>; names: { p1: string; p2: string }; found: boolean; loading: boolean }) {
  return (
    <section aria-labelledby="g-brief">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="g-brief" className="h-section">Deuce&apos;s Match Brief</h2>
        {deuceId && <a href={`${DEUCE_ROOT}/predictions/?m=${encodeURIComponent(deuceId)}`} className="link inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold">Open on Baseline Predictions<ExternalLink size={13} aria-hidden /></a>}
      </div>
      <p className="mb-3 max-w-2xl text-[12.5px] text-mute">Deuce is Baseline&apos;s tennis model. Its brief weighs fitness, motivation and conditions for each player, using only matches played before this one.</p>
      <div className="deck p-4 sm:p-5">
        {brief.brief ? <DeuceBrief brief={brief.brief} names={names} />
          : loading || brief.briefState === "loading" ? <p className="text-[13px] text-mute">Loading Deuce&apos;s brief…</p>
          : !found ? <p className="text-[13px] text-mute">Deuce doesn&apos;t cover this match: it forecasts tour events and WTA 125s, and Challenger and ITF matches need data it doesn&apos;t have yet.</p>
          : <p className="text-[13px] text-mute">Deuce hasn&apos;t written a brief for this match yet. Briefs appear with its next hourly update.</p>}
      </div>
    </section>
  );
}

function MoreLinks({ d, siteGame, deuceId }: { d: GameDetail; siteGame: { day: string; id: string } | null; deuceId: string | null }) {
  const links: { href: string; label: string; ext?: boolean }[] = [];
  if (siteGame) links.push({ href: `/games/?d=${siteGame.day}&g=${encodeURIComponent(siteGame.id)}`, label: "The full game on D1 Hoops: box score, play-by-play and our projection" });
  if (d.sport === "tennis" && deuceId) links.push({ href: `${DEUCE_ROOT}/predictions/?m=${encodeURIComponent(deuceId)}`, label: "This match on Baseline Predictions", ext: true });
  links.push({ href: "/bot/", label: "The paper bot: its balance, every bet and its rules" });
  links.push({ href: `https://polymarket.com/event/${encodeURIComponent(d.slug)}`, label: "This market on Polymarket", ext: true });
  return (
    <section aria-labelledby="g-more">
      <h2 id="g-more" className="h-section mb-2">More on this game</h2>
      <ul className="divide-y divide-line rounded-[14px] border border-line text-[13.5px]">
        {links.map(l => (
          <li key={l.href}>
            {l.ext
              ? <a href={l.href} className="link flex min-h-[48px] items-center justify-between gap-3 px-4 py-2.5" target={l.href.startsWith("https://polymarket") ? "_blank" : undefined} rel="noreferrer">{l.label}<ExternalLink size={14} aria-hidden className="shrink-0 text-dim" /></a>
              : <Link href={l.href} className="link flex min-h-[48px] items-center justify-between gap-3 px-4 py-2.5">{l.label}<span aria-hidden className="text-dim">→</span></Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

