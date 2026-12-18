"use client";
// One game on the lobby board, sportsbook-style: both sides as price buttons (Polymarket's live asking price in cents and
// American odds), the bot's fair chance for each side, the bot's money on the game and yours, and for tennis the
// tournament. The names open the game page; a price opens the bet slip on that side.
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { MAX_PRICE, MIN_PRICE, sideName, type MyBet } from "@/lib/paper-wallet";
import { americanText } from "@/lib/bot-bets";
import { botHolding, gameHref, type BookGame, type PickSide, type Prices } from "@/lib/book-data";
import { awayFirst } from "@/lib/book-leagues";
import { SportTag, chance, clock, money, when } from "@/app/bot/shared";
import type { Market } from "./lobby-prices";

export type CardProps = {
  g: BookGame; live: boolean; now: number; dated: boolean;
  prices: Prices | undefined; prev: Prices | undefined; market: Market | undefined;
  score: { home: number; away: number; text: string } | null;
  mine: MyBet[]; picked: PickSide | null; onPick: (s: PickSide) => void;
  observe: (el: HTMLElement | null) => void;
};

const SOURCE_NAMES: [keyof BookGame["sources"], string][] = [["pm", "Polymarket"], ["espn", "ESPN"], ["dhr", "DHR"], ["book", "DraftKings"], ["model", "Learning model"], ["deuce", "Deuce"]];

/** "In 25 min", a clock time under the Today and Tomorrow headings, a date and time further out. */
function startText(g: BookGame, live: boolean, now: number, dated: boolean) {
  if (live) return null;
  const mins = Math.round((Date.parse(g.start) - now) / 60e3);
  if (mins <= 0) return "Starting";
  if (mins < 60) return `In ${mins} min`;
  return dated ? when(g.start) : clock(g.start);
}

export default function LobbyCard({ g, live, now, dated, prices, prev, market, score, mine, picked, onPick, observe }: CardProps) {
  const hold = botHolding(g);
  const tennis = g.sport === "tennis";
  // "Away at Home" reads top to bottom in US leagues; elsewhere, and in tennis, the home side (or first player) comes first.
  // A 3-way game (soccer) gets the draw between the two sides, the way books list 1 X 2.
  const two: PickSide[] = awayFirst(g.sport) ? ["away", "home"] : ["home", "away"];
  const sides: PickSide[] = g.drawToken ? [two[0], "draw", two[1]] : two;
  const nameOf = (s: PickSide) => sideName(s, g);
  const myUsd = mine.reduce((s, b) => s + b.cost, 0);
  const mySides = [...new Set(mine.map(b => b.side))];
  const botText = hold.placed > 0 ? `Bot ${money(hold.placed)}${hold.sides.length === 1 ? ` on ${g[hold.sides[0]]}` : " both sides"}` : hold.waiting > 0 ? `Bot bid ${money(hold.waiting)} waiting` : null;
  const fairOf = (s: PickSide) => (g.fair == null || s === "draw" ? null : s === "home" ? g.fair : 1 - g.fair);
  const st = startText(g, live, now, dated);
  // The bot's column only where the bot has a number: games from leagues it doesn't watch have none.
  const botCol = g.fair != null;
  const srcs = SOURCE_NAMES.filter(([k]) => g.sources[k] != null && k !== "pm");
  return (
    <article ref={observe} data-slug={g.slug} data-testid="book-card" className="deck flex min-w-0 flex-col p-0" aria-label={g.label}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 pt-3 text-[12px] text-mute">
        <SportTag sport={g.sport} />
        {live ? <span className="flex items-center gap-1.5 font-semibold text-hot"><span className="live-dot" aria-hidden />LIVE{score?.text ? <span className="font-normal text-mute">· {score.text}</span> : null}</span>
          : <span className="font-semibold text-ink tnum">{st}</span>}
        {tennis && (g.tournament || g.level || g.tour) && <span className="truncate">{[g.tournament, g.level, g.tour].filter(Boolean).join(" · ")}</span>}
        <span className="ml-auto flex min-w-0 flex-wrap justify-end gap-1.5">
          {botText && <span className="max-w-full truncate rounded-full border border-line2 px-2 py-px text-[11px] font-semibold text-ink tnum" title="The paper bot's money on this game">{botText}</span>}
          {mine.length > 0 && <span className="max-w-full truncate rounded-full bg-bulb/15 px-2 py-px text-[11px] font-semibold text-bulb-ink tnum" title="Your paper bets on this game">You {money(myUsd)}{mySides.length === 1 ? ` on ${nameOf(mySides[0])}` : ""}</span>}
        </span>
      </header>
      <div className={`grid items-center gap-x-2.5 gap-y-1.5 px-3.5 pb-3 pt-2 ${botCol ? "grid-cols-[minmax(0,1fr)_auto_auto]" : "grid-cols-[minmax(0,1fr)_auto]"}`}>
        <span aria-hidden />{botCol && <span className="text-right text-[10.5px] font-semibold uppercase tracking-wide text-dim" aria-hidden>Bot</span>}<span className="text-center text-[10.5px] font-semibold uppercase tracking-wide text-dim" aria-hidden>{live ? "Live price" : "Price"}</span>
        {sides.map((s, i) => {
          const cur = prices?.[s]?.ask ?? null, fallback = s === "draw" ? null : g.ask?.[s] ?? null, p = cur ?? fallback, stale = cur == null && fallback != null;
          const was = prev?.[s]?.ask ?? null, move = cur != null && was != null && cur !== was ? (cur > was ? "up" : "down") : null;
          const fair = fairOf(s), off = market === null || p == null || p < MIN_PRICE || p > MAX_PRICE;
          const sc = score && s !== "draw" ? (s === "home" ? score.home : score.away) : null;
          return [
            s === "draw" ? <span key={`${s}n`} className="py-1 text-[15px] font-semibold text-mute">Draw</span> : (
            <Link key={`${s}n`} href={gameHref(g.slug)} className="link flex min-w-0 items-center gap-2 py-1" tabIndex={i ? -1 : 0} aria-label={i ? undefined : `${g.label}: game page`}>
              <span className="truncate font-display text-[18px] font-bold leading-tight tracking-[0.01em]">{g[s]}</span>
              {sc != null && <span className="dots ml-auto text-[17px]" aria-label={`Score ${sc}`}>{sc}</span>}
            </Link>),
            botCol ? <span key={`${s}f`} className="w-10 text-right text-[12.5px] text-mute tnum" title="The bot's fair chance">{fair == null ? "—" : chance(fair)}</span> : null,
            <button key={`${s}b`} type="button" disabled={off} aria-pressed={picked === s} onClick={() => onPick(s)}
              aria-label={off ? `${nameOf(s)}: no price` : `Bet on ${s === "draw" ? "a draw" : g[s]} at ${Math.round(p! * 100)} cents, ${americanText(p!)}`}
              className={`flex h-12 w-[104px] items-center justify-between gap-1 rounded-[10px] border px-2.5 tnum transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${picked === s ? "border-bulb bg-bulb/15" : "border-line2 bg-deck2 hover:border-mute"}`}
              title={stale ? "The bot's last look; the live price is loading" : undefined}>
              {off ? <span className="w-full text-center text-[13px] text-mute">—</span> : (
                <>
                  <span className={`flex items-center font-display text-[19px] font-bold ${stale ? "text-mute" : ""}`}>{Math.round(p! * 100)}¢{move && <span className={move === "up" ? "text-win" : "text-loss"} aria-hidden>{move === "up" ? <ArrowUp size={12} strokeWidth={2.6} /> : <ArrowDown size={12} strokeWidth={2.6} />}</span>}</span>
                  <span className="text-[12px] text-mute">{americanText(p!)}</span>
                </>
              )}
            </button>,
          ];
        })}
      </div>
      {(srcs.length > 0 || market === null) && (
        <footer className="flex items-center gap-2 border-t border-line px-3.5 py-2 text-[11.5px] text-mute tnum">
          <span className="min-w-0 truncate">{market === null ? "Not listed on Polymarket as a single game right now." : <>{g.home}: {srcs.map(([k, name]) => `${name} ${chance(g.sources[k]!)}`).join(" · ")}</>}</span>
          <Link href={gameHref(g.slug)} className="link ml-auto flex shrink-0 items-center font-semibold text-ink" tabIndex={-1} aria-hidden>Game<ChevronRight size={14} /></Link>
        </footer>
      )}
    </article>
  );
}
