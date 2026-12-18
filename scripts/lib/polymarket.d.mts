export type BoardTeam = { id: string; name: string; short: string; score: number };
export type BoardEvent = { id: string; date: string; neutral: boolean; state: "pre" | "in" | "post"; done: boolean; name: string; period: number; clock: number; odds: unknown; home: BoardTeam; away: BoardTeam };
export function compactScoreboard(data: unknown): BoardEvent[];
export const CLOB: string;
export const GAMMA: string;
export type PmLevel = [number, number];
/** draw: a 3-way game's draw ("Yes" token and price); then teams/tokens/prices are the two team "Yes" markets, which do not add up to 1. */
export type PmDraw = { token: string; price: number };
export type PmEvent = { slug: string; start: string; live: boolean; ended: boolean; closed: boolean; teams: string[]; tokens: string[]; prices: number[]; minShares: number; feeRate: number; accepting: boolean; draw?: PmDraw | null };
export type PmBook = { bid: number | null; ask: number | null; bidUsd: number; askUsd: number; asks: PmLevel[]; bids: PmLevel[]; t: number | null };
export function compactEvent(e: unknown): PmEvent | null;
export function compactBook(b: unknown): PmBook;
export function walkAsks(asks: PmLevel[] | null | undefined, usd: number): { shares: number; price: number } | null;
export function walkBids(bids: PmLevel[] | null | undefined, shares: number): { usd: number; price: number } | null;
/** [team 0, team 1] for a two-way game, [team 0, team 1, draw] for a 3-way one; null until settled. */
export function payoutOf(g: PmEvent | null | undefined): [number, number] | [number, number, number] | null;
export function threeWay(e: unknown): unknown;
export function openGames(until: number, series?: number, opts?: { draws?: boolean }): Promise<(PmEvent & { spreads: unknown[]; totals: unknown[] })[]>;
