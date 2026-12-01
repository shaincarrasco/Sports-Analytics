export type PmBook = { bid: number | null; ask: number | null; bidUsd?: number; askUsd?: number };
export type SlipLeg = { id: string; gameId: string; fair: number; american: number };
export type SlipVerdict =
  | { ok: false; reason: string }
  | { ok: true; prob: number; dec: number; ev: number; keep: number; breakEven: number; fairAmerican: number | null; american: number | null; stake: number; weakest: { id: string; ev: number }; without: number | null };
export type Parlay<L extends SlipLeg = SlipLeg> = Extract<SlipVerdict, { ok: true }> & { legs: L[] };
export const PM_TAKER_RATE: number;
export const EDGE_HAIRCUT: number;
export const MAX_SPREAD: number;
export const MIN_DEPTH: number;
export function americanToDecimal(a: number | null): number | null;
export function decimalToAmerican(d: number): number | null;
export function devig(a: number | null, b: number | null): { a: number; b: number; overround: number } | null;
export function takerFee(p: number, rate?: number): number;
export function allIn(p: number, rate?: number): number;
export function pmFair(book: PmBook | null | undefined, opts?: { maxSpread?: number; minDepth?: number }): { fair: number | null; why: string | null };
export function bookEdge(fair: number | null, american: number | null): { dec: number; ev: number; keep: number; fairAmerican: number | null } | null;
export function stakeShare(keep: number, dec: number): number;
export function judgeSlip(legs: SlipLeg[], payout?: number | null): SlipVerdict;
export function buildParlays<L extends SlipLeg>(legs: L[], opts?: { maxLegs?: number; top?: number; minEv?: number; minProb?: number; pool?: number }): Parlay<L & { ev: number }>[];
export function liveWinProb(margin: number, remaining: number, pregameMargin?: number): number;
export function impliedMargin(p: number): number;
export function secondsLeft(period: number, clock: number): number;
export const LIVE_WEIGHTS: number[];
export function liveBlend(x: { price: number; tipPrice: number; margin: number; remaining: number; period: number }): number;
export function bestPregame(x: { pm?: number | null; spread?: number | null; dhr?: number | null }): { p: number; from: "Polymarket" | "DraftKings spread" | "DHR" } | null;
