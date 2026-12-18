// Pieces the /bot/ page's tabs share: number formats, strategy names and colours, the sport tag, and the types of the
// snapshot sections added on 2026-12-07 (the Up next plans, finished-game breakdowns and the chart tables; bot/publish.mjs).
import { useEffect, useState } from "react";
import { compactScoreboard } from "../../../scripts/lib/polymarket.mjs";
import { SPORTS, scoreboardUrls, type SportKey } from "../../../bot/sports.mjs";
import { americanText } from "@/lib/bot-bets";
import { leagueOf, leagueShort } from "../../../scripts/lib/leagues.mjs";

export type Side = "home" | "away";
export type Path = [number, number, number | null][];
export type Bet = { strat: string; status: "placed" | "waiting" | "planned" | "none" | "missed" | "maybe"; side?: Side | null; team?: string | null; price?: number; usd?: number | null; pays?: number; chance?: number; edge?: number; at: number; until?: number; why: string };
export type Plan = {
  slug: string; sport: SportKey; espnId: string | null; home: string; away: string; start: string; homeIdx?: number | null; lookAt: number | null;
  fair: number | null; ask: { home: number | null; away: number | null }; skip: string | null;
  sources: { pm: number | null; espn: number | null; dhr: number | null; book: number | null; model: number | null; deuce?: number | null };
  bets: Bet[]; committed: number; path: Path;
};
/** A game under way (bot/plan.mjs inPlay), for your own bets during it. */
export type OnNow = { slug: string; sport: SportKey; espnId: string | null; home: string; away: string; start: string; homeIdx: number | null; fair: number | null };
/** Anything you can open the bet slip on: a game still to start (with the forecasters) or one under way. */
export type Betable = OnNow & { sources?: Plan["sources"] };
export type GameFill = { strat: string; side: Side; team: string; price: number; cost: number; pnl: number | null; t: number; phase: string | null; left: number | null; score: number | null; why: string };
export type Game = {
  slug: string; sport: SportKey; espnId: string | null; game?: string; away: string; home: string; start: string; settledAt: number; result: Side | "void";
  final: [number, number] | null; spent: number; pnl: number; skip: string | null; tip: number | null; lp: number | null;
  f: { pm: number | null; espn: number | null; dhr: number | null; book: number | null } | null; fills: GameFill[]; path: Path;
};
/** Every settled bet: settled at, strategy, sport, price, cost, profit. */
export type HistoryRow = [number, string, SportKey, number, number, number];
/** Every graded forecast: settled at, sport, then the home side's chance by Polymarket, ESPN, DHR, DraftKings, the learning model, and 1 if home won. */
export type CalibRow = [number, SportKey, number, number | null, number | null, number | null, number | null, 0 | 1];

export const STRATS: Record<string, { label: string; desc: string; color: string }> = {
  picks: { label: "Market favourite", color: "var(--s2)", desc: "30 to 10 minutes before the start it puts $2 on the market favourite (the Picks page's pick) in every game of every sport, so the picks you see are played and graded." },
  learner: { label: "Learning model", color: "var(--s3)", desc: "Each sport's model learns from every finished game how much to trust ESPN's model, DHR and DraftKings when they disagree with the price. $1 when it beats the price by 3¢, more once it has proven itself." },
  deuce: { label: "Deuce tennis model", color: "var(--s6)", desc: "60 to 5 minutes before a tennis match, $1 when Deuce's chance beats the asking price by 4¢ and the match has enough data." },
  live_blend: { label: "Live model", color: "var(--s4)", desc: "During men's college basketball games, $1 when price, tip-off price, score and clock together beat the asking price by 5¢ twice in a row, three times a game at most." },
  maker_join: { label: "Waiting bids", color: "var(--s1)", desc: "Before the start it bids at the best price on a coin-flip side and pays no fee. It only fills if the price comes down to it." },
  every_game: { label: "Every game (retired)", color: "var(--s5)", desc: "$1 on any game nothing else touched. Retired Dec 7 after losing $19.84 on 179 games, mostly on longshots; Market favourite now bets every game." },
};
/** Said once wherever reasons are shown, instead of in every bet's reason. */
export const COMPARISON_NOTE = "Every bet that pays the asking price has a pretend comparison bet: the same dollars at the same moment on a random side. A strategy has to beat those, not just zero.";

// Since 2026-12-13 (docs/bot-v2.md) a v2 snapshot carries the bot's own strategy names and its sports (tennis among
// them). BotView registers them on load so every tab says the same names; v1 snapshots fall back to the names above.
const names = new Map<string, string>(), descs = new Map<string, string>(), shorts = new Map<string, string>(), sportLabels = new Map<string, string>();
export function registerSnapshot(s: { strategies?: { key: string; label: string; plain?: string }[] | null; sports?: { key: string; label: string; short: string }[] | null }) {
  for (const x of s.strategies ?? []) { names.set(x.key, x.label); if (x.plain) descs.set(x.key, x.plain); }
  for (const x of s.sports ?? []) { shorts.set(x.key, x.short); sportLabels.set(x.key, x.label); }
}
export const stratName = (k: string) => names.get(k) ?? STRATS[k]?.label ?? k;
export const stratDesc = (k: string) => descs.get(k) ?? STRATS[k]?.desc ?? "";
export const stratColor = (k: string) => STRATS[k]?.color ?? "rgb(var(--ink-rgb))";
const SHORT_FALLBACK: Record<string, string> = { tennis: "TEN" };
export const sportShort = (k: string) => shorts.get(k) ?? SPORTS[k as SportKey]?.short ?? SHORT_FALLBACK[k] ?? leagueShort(k);
export const sportLabel = (k: string) => sportLabels.get(k) ?? SPORTS[k as SportKey]?.label ?? (k === "tennis" ? "Tennis" : leagueOf(k)?.name ?? k);
/** "96¢ (−2400)": the price and its American odds, rounded the way a book quotes them. */
export const odds = (p: number) => `${cents(p)} (${americanText(p)})`;
export { americanText };

export const money = (v: number, digits = 2) => `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const signedMoney = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(v)}`);
export const pct = (v: number | null, digits = 1) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(digits)}%`);
export const chance = (p: number) => (p > 0 && p < 0.005 ? "<1%" : p > 0.995 && p < 1 ? ">99%" : `${Math.round(p * 100)}%`);
export const tone = (v: number | null) => (v == null || v === 0 ? "" : v > 0 ? "text-win" : "text-loss");
export const when = (t: number | string, time = true) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) });
export const clock = (t: number | string) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} hr ago` : when(t, false); };
export const cents = (p: number) => `${Math.round(p * 100)}¢`;
export const american = (a: number) => (a > 0 ? `+${a}` : `${a}`);
export const football = (s?: string) => s === "nfl" || s === "cfb";
/** "Alcorn St at FGCU"; a tennis match has no home court: "Emma Navarro vs Linda Noskova". */
export const matchup = (g: { away: string; home: string; sport?: string | null; game?: string | null }) => g.game ?? (g.sport === "tennis" ? `${g.home} vs ${g.away}` : `${g.away} at ${g.home}`);
/** What the start is called: kickoff, tip-off, or a tennis match's start. */
/** The word for a game's start in its sport: tip-off, kickoff, puck drop, first pitch, or plain "start". */
export const startWord = (s?: string | null) => {
  if (football(s ?? undefined)) return "kickoff";
  if (!s || s === "cbb" || s === "cwbb") return "tip-off";
  const g = s === "tennis" ? "Tennis" : leagueOf(s)?.group;
  return g === "Basketball" ? "tip-off" : g === "Soccer" || g === "Rugby" || g === "Aussie rules" ? "kickoff" : g === "Hockey" ? "puck drop" : g === "Baseball" ? "first pitch" : "start";
};

export function SportTag({ sport }: { sport?: string | null }) {
  if (!sport) return null;
  return <span className="mr-2 inline-block rounded border border-line px-1.5 py-px align-[2px] text-[10.5px] font-semibold tracking-wide text-mute">{sportShort(sport)}</span>;
}

/** A row of chips that picks one value: the filter row above a tab's charts. */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {options.map(o => <button key={o.id} type="button" className="chip" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

export type LiveState = { state: "pre" | "in" | "post"; period: number; clock: number; hs: number; as: number };

export const etDay = (t: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
/** Live scores for the open games' days, straight from ESPN every minute, so the tab doesn't wait for the next snapshot. */
export function useScores(games: { start: string; sport?: SportKey }[]) {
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

export function gameLine(g: { home: string; away: string; start: string; sport?: SportKey | string }, s: LiveState | null) {
  if (!s || s.state === "pre") return `${when(g.start)} ${startWord(g.sport)}`;
  if (s.state === "post") return `Final ${g.away} ${s.as}, ${g.home} ${s.hs} · waiting for Polymarket to pay out`;
  // Men's college basketball plays halves; the women's game and football play quarters.
  const half = g.sport && g.sport !== "cbb" ? (s.period > 4 ? "OT" : `Q${s.period}`) : s.period > 2 ? "OT" : s.period === 2 ? "2nd half" : "1st half";
  return `Live: ${g.away} ${s.as}, ${g.home} ${s.hs} · ${half} ${Math.floor(s.clock / 60)}:${String(Math.floor(s.clock % 60)).padStart(2, "0")}`;
}
