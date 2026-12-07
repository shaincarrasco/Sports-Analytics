export type SportKey = "cbb" | "cwbb" | "cfb" | "nfl";
export const SPORTS: Record<SportKey, { label: string; short: string; series: number; espn: string; queries: string[] }>;
export function sportOf(g: { sport?: string; slug?: string }): SportKey;
export function scoreboardUrls(sport: SportKey, day: string): string[];
export function summaryUrl(sport: SportKey, id: string): string;
export function espnPredictor(summary: unknown): number | null;
export function bookHome(odds: unknown): number | null;
