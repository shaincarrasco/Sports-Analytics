// Pure sums for the Sportsbook's Record page (/book/record/, docs/sportsbook.md): your paper wallet's balance over time,
// both records side by side, the biggest wins, and the shapes of the two backtest summaries the page reads.
// Since 2026-12-13, when Shain asked for one record of him against the paper bot.
import { summarize, type MyBet, type Wallet } from "@/lib/paper-wallet";
import { totals, type BetRow } from "@/lib/bot-bets";

const r2 = (v: number) => Math.round(v * 100) / 100;
export type Point = [number, number];

/**
 * Your balance over time, rebuilt from the wallet: the starting $1,000 when the wallet was opened, then a step at every
 * settled bet (payout minus stake). Open bets count at what you paid until they settle, so the line only moves when a
 * game is decided. Empty when you have never bet.
 */
export function walletCurve(w: Wallet | null, now: number): Point[] {
  if (!w || !w.bets.length) return [];
  const done = w.bets.filter(b => b.status !== "open" && b.settledAt != null).sort((a, b) => a.settledAt! - b.settledAt!);
  let v = w.start;
  const pts: Point[] = [[w.startedAt, w.start], ...done.map((b): Point => [b.settledAt!, r2((v += (b.payout ?? 0) - b.cost))])];
  if (pts.at(-1)![0] < now) pts.push([now, pts.at(-1)![1]]);
  return pts;
}

/** The value of a curve at time t: its last point at or before t, or null before it starts. */
export function valueAt(pts: Point[], t: number): number | null {
  let v: number | null = null;
  for (const p of pts) { if (p[0] > t) break; v = p[1]; }
  return v;
}

/** A curve from `from` on, starting with its value at that moment so the line doesn't jump in from nowhere. */
export function clipCurve(pts: Point[], from: number): Point[] {
  const before = valueAt(pts, from), after = pts.filter(p => p[0] > from);
  return before == null ? after : [[from, before], ...after];
}

export type Tally = { bets: number; won: number; lost: number; other: number; staked: number; profit: number; perDollar: number | null; open: number; riding: number };

/** Your settled record: cashed-out and called-off bets count as bets, neither won nor lost. */
export function myRecord(w: Wallet | null): Tally {
  if (!w) return { bets: 0, won: 0, lost: 0, other: 0, staked: 0, profit: 0, perDollar: null, open: 0, riding: 0 };
  const s = summarize(w);
  return { bets: s.settled, won: s.won, lost: s.lost, other: s.settled - s.won - s.lost, staked: s.staked, profit: s.pnl, perDollar: s.roi, open: s.open, riding: s.riding };
}

/** The bot's settled record from its published bets (both history shapes, src/lib/bot-bets.ts). */
export function botRecord(rows: BetRow[], open: { games: number; spent: number } | null | undefined): Tally {
  const t = totals(rows);
  return { bets: t.bets, won: t.won, lost: t.lost, other: t.refunded, staked: t.staked, profit: t.profit, perDollar: t.roi, open: open?.games ?? 0, riding: open?.spent ?? 0 };
}

/** "+3.1¢": profit per dollar staked, in cents. */
export const perDollarText = (roi: number | null) => (roi == null ? "—" : `${roi > 0 ? "+" : roi < 0 ? "−" : ""}${Math.abs(roi * 100).toFixed(1)}¢`);

export const profitOf = (b: MyBet) => r2((b.payout ?? 0) - b.cost);
/** Your biggest winners (won or cashed out at a profit), biggest first. */
export function myWins(w: Wallet | null, n = 5): MyBet[] {
  return (w?.bets ?? []).filter(b => b.status !== "open" && profitOf(b) > 0).sort((a, b) => profitOf(b) - profitOf(a) || b.settledAt! - a.settledAt!).slice(0, n);
}
/** The bot's biggest winners, biggest first. */
export function botWins(rows: BetRow[], n = 5): BetRow[] {
  return rows.filter(r => r.pnl > 0).sort((a, b) => b.pnl - a.pnl || b.t - a.t).slice(0, n);
}

// ---------- the backtest summaries (scripts/paper-bets.mjs siteSummary, engine/paper_bets.py build_summary) ----------
export type Stats = { bets: number; wins: number; losses: number; pushes: number; units: number | null; roi: number | null; roiCI: [number, number] | null; winPct: number | null; breakEvenPct: number | null; sample: string | null };
export type HoopsSummary = {
  v: number; what: string; updatedAt: string | null; since: string | null; book: string;
  live: Stats & { open: number; markets: Record3<Stats & { clv: { bets: number; avg: number | null; beatPct: number | null } }> };
  backfilled: Stats;
  coverage: { games: number | null; settled: number | null; open: number | null; noLine: number | null };
  curve: [string, number][];
  last: { day: string; game: string; score: string | null; market: string; pick: string; result: "win" | "loss" | "push"; units: number; backfilled?: boolean; text: string }[];
};
type Record3<T> = { moneyline: T; spread: T; total: T };
export type TennisSummary = {
  v: number; what: string; generated_at: string | null; model: { accuracy: number; n: number } | null;
} & (
  | { empty: true; reason: string }
  | {
    empty: false; odds_source: string | null; threshold: number; matches_with_odds: number | null; voided: number;
    traded: number; won: number; lost: number; profit: number; return: number | null; return_range: [number, number] | null; sample: string | null;
    by_level: { level: string; traded: number; won: number; profit: number; return: number | null }[];
    market_favourite: { traded: number; profit: number; return: number | null } | null;
    curve: [string, number][];
    last: { date: string; match: string; tournament: string | null; level: string | null; pick: string; odds: number; won: boolean; units: number; text: string }[];
  }
);

/** "+12.53u" */
export const unitsText = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}u`);
/** "−0.4%" */
export const signedPct = (v: number | null, d = 1) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d)}%`);
/** What a 95% range says in words. */
export function rangeWords(ci: [number, number] | null): string | null {
  if (!ci) return null;
  const span = `${signedPct(ci[0])} to ${signedPct(ci[1])}`;
  return ci[0] <= 0 && ci[1] >= 0 ? `Luck alone could give anything from ${span}, so this can't tell an edge from chance yet.` : ci[0] > 0 ? `Range ${span}: above zero even allowing for luck.` : `Range ${span}: below zero even allowing for luck.`;
}
/** Eastern-day strings to chart points at noon UTC. */
export const dayPoints = (curve: [string, number][], base = 0): Point[] => {
  if (!curve.length) return [];
  const t0 = Date.parse(`${curve[0][0]}T12:00:00Z`) - 864e5;
  return [[t0, base], ...curve.map(([d, v]): Point => [Date.parse(`${d}T12:00:00Z`), v])];
};

/** Where Baseline's (the tennis site's) data lives, from this site's own base path: they sit side by side on GitHub Pages. */
export function tennisRoot(base: string, fallback = "https://shaincarrasco.github.io/Sports-Analytics/tennis") {
  const cut = base.lastIndexOf("/");
  return cut > 0 ? `${base.slice(0, cut)}/tennis` : fallback;
}
