import type { PmBook } from "./edge.mjs";
export type EdgeTeam = { id: string; name: string; slug?: string | null };
export type EdgeGame = {
  espnId: string; slug: string; start: string; day?: string; home: EdgeTeam; away: EdgeTeam; ml: string;
  spreads: { line: number; token: string; flip: boolean }[]; totals: { line: number; token: string }[];
  /** Dollars near the touch when the page was built, by token (thin markets are not prices). */
  usd?: Record<string, number>;
};
export type EspnLine = { book: string | null; spread: number | null; total: number | null; homeML: number | null; awayML: number | null; homeSpreadOdds: number | null; awaySpreadOdds: number | null; overOdds: number | null; underOdds: number | null };
export type Leg = {
  id: string; gameId: string; slug: string; start: string; home: string; away: string; book: string | null;
  market: "moneyline" | "spread" | "total"; side: "home" | "away" | "over" | "under"; line: number | null; american: number;
  fair: number | null; why: string | null; ev: number | null; keep: number | null; dec: number | null;
};
export type LiveEvent = { id: string; period: number; clock: number; home: { short: string; score: number }; away: { short: string; score: number } };
export function parseEspnLine(odds: unknown, opts?: { flip?: boolean; which?: string }): EspnLine | null;
export function settleBet(bet: { market: string; side: string; line: number | null; price: number }, homeScore: number, awayScore: number): { result: "win" | "loss" | "push" | null; profit: number | null };
export function mirror(b: PmBook | null): PmBook | null;
export function tokensFor(g: EdgeGame, line: EspnLine | null): string[];
export function legsFor(g: EdgeGame, line: EspnLine | null, bookOf: (token: string) => PmBook | null | undefined): Leg[];
export function legText(l: Leg): string;
export function priceText(a: number | null): string;
export function liveAlerts(ev: LiveEvent, tipFair: number | null, stake?: number, bet?: string): { key: string; title: string; body: string }[];
