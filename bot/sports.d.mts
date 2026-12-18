export type SportKey = "cbb" | "cwbb" | "cfb" | "nfl" | "tennis" | "nba" | "nhl" | "wnba" | "mlb" | "ncaahockey";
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
/** bot.json's `pm` on every game: Polymarket slug, CLOB token ids and outcome names, home first; null when unknown. */
export type PmMarket = { slug: string; tokens: [string, string]; outcomes: [string, string] };
export function pmOf(g: { slug: string; homeIdx?: number | null; pmTokens?: string[]; pmOutcomes?: string[] }): PmMarket | null;
