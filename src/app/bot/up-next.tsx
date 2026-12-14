"use client";
// The Up next tab: every game the bot is watching that hasn't started, who the forecasters think wins, and what each
// strategy plans to bet, when. Since 2026-12-07: Shain couldn't see the bets planned for later games, because the bot
// only decides 2 hours to 3 minutes before each start. The plans come from bot/plan.mjs at the bot's latest look.
import { useEffect, useState } from "react";
import { type SportKey } from "../../../bot/sports.mjs";
import type { MyBet } from "@/lib/paper-wallet";
import type { SlipTarget } from "./bet-sheet";
import { PathChart, Slate, SourceRows, SplitBar, type SlateGame } from "./charts";
import { cleanWhy } from "@/lib/bot-bets";
import { Chips, SportTag, chance, clock, matchup, money, startWord, odds, stratColor, stratName, type Bet, type Plan } from "./shared";

const STATUS: Record<Bet["status"], { word: string; cls: string }> = {
  placed: { word: "Placed", cls: "bg-ink text-night" },
  waiting: { word: "Waiting to fill", cls: "border border-ink" },
  planned: { word: "Planned", cls: "border border-line2" },
  maybe: { word: "If it comes up", cls: "border border-line text-mute" },
  none: { word: "No bet", cls: "text-mute" },
  missed: { word: "Missed", cls: "text-mute" },
};
const SOURCE_NAMES: [keyof Plan["sources"], string][] = [["pm", "Polymarket"], ["espn", "ESPN's model"], ["book", "DraftKings"], ["dhr", "DHR"], ["model", "Learning model"], ["deuce", "Deuce"]];
const money0 = (v: number) => (Number.isInteger(v) ? `$${v}` : money(v));

/** "in 3 hr 20 min" until the start, ticking every 30 seconds. */
function useNow(ms = 30e3) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}
const until = (t: number, now: number) => { const m = Math.round((t - now) / 60e3); return m <= 0 ? "starting" : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`; };
const windowText = (b: Bet) => (b.until ? `${clock(b.at)}–${clock(b.until)}` : clock(b.at));
const live = (b: Bet) => b.status === "placed" || b.status === "waiting" || b.status === "planned";

/** Numbers first: "$2 on Houston at 84¢ (−525) → pays $2.38", then the strategy. */
function betLine(b: Bet) {
  const name = stratName(b.strat);
  const pays = b.pays ?? (b.usd != null && b.price ? b.usd / b.price : null);
  if (b.status === "placed" || b.status === "waiting") {
    return <><b>{money(b.usd ?? 0)} on {b.team}</b> at {odds(b.price ?? 0)}{pays != null ? <> → pays {money(pays)}</> : null}<span className="text-mute"> · {name}</span></>;
  }
  if (b.status === "planned") {
    return <><b>{b.usd != null ? `${money0(b.usd)} on ` : "5 shares of "}{b.team ?? "a coin-flip side"}</b>{b.price != null ? <> at about {odds(b.price)}</> : null}{pays != null && b.price != null ? <> → pays about {money(pays)}</> : null}<span className="text-mute"> · {name}, {windowText(b)}</span></>;
  }
  if (b.status === "maybe") return <>{name}: maybe, during the game</>;
  return <>{name}: {b.status === "missed" ? "missed" : "no bet at these numbers"}</>;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "29 market-favourite bets at $2 and 1 Deuce tennis bet; no learning-model bets so far" */
function planWords(picks: number, learner: number, deuce: number) {
  const parts = [`${plural(picks, "market-favourite bet")} at $2`, learner ? plural(learner, "learning-model bet") : null, deuce ? plural(deuce, "Deuce tennis bet") : null].filter(Boolean) as string[];
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return learner ? list : `${list}; no learning-model bets so far`;
}

/** The slip's view of a planned game: who plays, which outcome is home, and the forecasters for the slip to show. */
export const betable = (p: Plan) => ({ slug: p.slug, sport: p.sport, espnId: p.espnId, home: p.home, away: p.away, start: p.start, homeIdx: p.homeIdx ?? null, fair: p.fair, sources: p.sources });

// Since 2026-12-07 every card also opens the bet slip for your own pretend money (my-bets.tsx), and says what you hold.
export default function UpNext({ plans, sport, at, onBet, held }: { plans: Plan[]; sport: SportKey | null; at: number; onBet?: (t: SlipTarget) => void; held?: Map<string, MyBet[]> }) {
  const now = useNow();
  const [show, setShow] = useState<"all" | "money" | "close">("all");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const mine = plans.filter(p => (!sport || p.sport === sport) && Date.parse(p.start) > now - 60e3);
  const hasMoney = (p: Plan) => p.bets.some(b => live(b) && b.strat !== "maker_join");
  const close = (p: Plan) => p.fair != null && Math.abs(p.fair - 0.5) < 0.1;
  const list = mine.filter(p => show === "all" || (show === "money" ? hasMoney(p) : close(p)));
  const toggle = (slug: string, force?: boolean) => setOpen(s => { const n = new Set(s); if (force ?? !n.has(slug)) n.add(slug); else n.delete(slug); return n; });
  const jump = (slug: string) => { toggle(slug, true); requestAnimationFrame(() => document.getElementById(`plan-${slug}`)?.scrollIntoView({ behavior: "smooth", block: "start" })); };

  if (!mine.length) return <p className="text-sm text-mute">No games coming up in the next 24 hours that Polymarket lists. This fills in as markets open, usually the day before.</p>;
  const picks = mine.flatMap(p => p.bets).filter(b => b.strat === "picks" && live(b)), learner = mine.flatMap(p => p.bets).filter(b => b.strat === "learner" && live(b)), deuce = mine.flatMap(p => p.bets).filter(b => b.strat === "deuce" && live(b));
  const total = mine.reduce((s, p) => s + p.committed, 0);
  const slate: SlateGame[] = mine.map(p => {
    const lead = p.bets.find(b => b.strat === "picks");
    return { id: p.slug, t: Date.parse(p.start), fav: p.fair == null ? null : Math.max(p.fair, 1 - p.fair), planned: hasMoney(p), label: matchup(p), detail: `${clock(p.start)} · ${p.fair == null ? "no price yet" : `${p.fair >= 0.5 ? p.home : p.away} ${chance(Math.max(p.fair, 1 - p.fair))}`}${lead && live(lead) ? ` · $2 on ${lead.team}` : ""}` };
  });

  return (
    <div className="space-y-6">
      <div className="max-w-3xl space-y-2 text-[13px] text-mute">
        <p><b className="text-ink">{mine.length} game{mine.length === 1 ? "" : "s"} in the next 24 hours.</b> At the latest prices the bot plans <b className="text-ink tnum">{money0(Math.round(total * 100) / 100)}</b>: {planWords(picks.length, learner.length, deuce.length)}.</p>
        <p>Nothing is bought until close to the start: waiting bids go up 2 hours out, the market favourite 30 to 10 minutes out, the learning model 12 to 3 minutes out{mine.some(p => p.sport === "tennis") ? ", the Deuce tennis model 60 to 5 minutes out" : ""}. Until then this shows what each one would do at the bot&apos;s latest look ({clock(at)}), so a planned bet can still change if the price moves.</p>
        {onBet && <p>Want in yourself? Tap <b className="text-ink">Bet</b> on any game to put your own pretend money on it at Polymarket&apos;s live price; it shows up in My bets.</p>}
      </div>

      <Slate games={slate} onPick={jump} />

      <Chips label="Which games" value={show} onChange={setShow} options={[{ id: "all", label: `All (${mine.length})` }, { id: "money", label: `Money planned (${mine.filter(hasMoney).length})` }, { id: "close", label: `Close games (${mine.filter(close).length})` }]} />

      <ul className="grid items-start gap-3 lg:grid-cols-2">
        {list.map(p => {
          const isOpen = open.has(p.slug), t = Date.parse(p.start);
          const rows = SOURCE_NAMES.filter(([k]) => p.sources[k] != null).map(([k, name]) => ({ name, home: p.sources[k]! }));
          const follow = p.bets.find(b => b.strat === "picks" && b.side)?.side ?? (p.fair != null && p.fair < 0.5 ? "away" : "home");
          const mineHere = held?.get(p.slug);
          return (
            <li key={p.slug} id={`plan-${p.slug}`} className="deck scroll-mt-28 p-4" data-testid="plan">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <b className="text-[15px]"><SportTag sport={p.sport} />{matchup(p)}</b>
                <span className="text-[12.5px] text-mute tnum">{clock(p.start)} {startWord(p.sport)} · {until(t, now)}</span>
              </div>
              <div className="mt-3">
                {p.fair != null ? <SplitBar away={p.away} home={p.home} pHome={p.fair} /> : <p className="text-[12.5px] text-mute">No Polymarket price yet{p.skip ? ` (${p.skip})` : ""}.</p>}
              </div>
              <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
                {p.bets.map(b => (
                  <li key={b.strat} className="flex items-start gap-2.5 text-[13px]">
                    <span className="mt-[5px] inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: live(b) ? stratColor(b.strat) : "transparent", boxShadow: live(b) ? undefined : `inset 0 0 0 2px ${stratColor(b.strat)}` }} aria-hidden />
                    <span className="min-w-0 flex-1 tnum"><span className={live(b) ? "" : "text-mute"}>{betLine(b)}</span></span>
                    <span className={`shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ${STATUS[b.status].cls}`}>{STATUS[b.status].word}</span>
                  </li>
                ))}
              </ul>
              {mineHere && <p className="mt-3 text-[12.5px] font-semibold tnum">You have {mineHere.map(b => `${money(b.cost)} on ${b.team} at ${odds(b.price)} → pays ${money(b.shares)}`).join(", ")}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                {onBet && <button type="button" className="btn min-h-[40px] px-4 text-[13px]" aria-haspopup="dialog" onClick={() => onBet({ game: betable(p) })} data-testid="plan-bet">Bet</button>}
                <button type="button" className="link text-[12.5px] font-semibold" aria-expanded={isOpen} aria-controls={`plan-more-${p.slug}`} onClick={() => toggle(p.slug)}>{isOpen ? "Hide details" : "Who wins, the price so far, and why"}</button>
              </div>
              {isOpen && (
                <div id={`plan-more-${p.slug}`} className="mt-3 space-y-4 border-t border-line pt-3">
                  {rows.length > 0 && (
                    <section>
                      <h4 className="label mb-2">Who the forecasters pick</h4>
                      <SourceRows rows={rows} away={p.away} home={p.home} />
                      {rows.length < 3 && <p className="mt-2 text-[11.5px] text-mute">ESPN&apos;s model appears within 12 hours of the start; DHR covers men&apos;s college basketball only.</p>}
                    </section>
                  )}
                  <section><PathChart path={p.path} side={follow} home={p.home} away={p.away} start={p.start} compact /></section>
                  <section>
                    <h4 className="label mb-1.5">Why</h4>
                    <ul className="space-y-1.5 text-[12.5px] leading-snug text-mute">{p.bets.map(b => <li key={b.strat}><b className="text-ink">{stratName(b.strat)}.</b> {cleanWhy(b.why)}</li>)}</ul>
                  </section>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="text-sm text-mute">No games match.</p>}
    </div>
  );
}
