export type SportKey = "cbb" | "cwbb" | "cfb" | "nfl" | "tennis";
/** espn is null for tennis (no ESPN scoreboard; paired with Deuce instead), and then queries is empty. */
export const SPORTS: Record<SportKey, { label: string; short: string; series: number; espn: string | null; queries: string[]; tours?: Record<string, number> }>;
export function sportOf(g: { sport?: string; slug?: string }): SportKey;
/** Empty for a sport without an ESPN scoreboard (tennis). */
export function scoreboardUrls(sport: SportKey, day: string): string[];
export function summaryUrl(sport: SportKey, id: string): string | null;
export function espnPredictor(summary: unknown): number | null;
export function bookHome(odds: unknown): number | null;
/** "Away at Home", or "Home vs Away" for tennis. */
export function gameName(g: { sport?: string; slug?: string; home: string; away: string }): string;
