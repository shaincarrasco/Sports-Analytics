export type BoardTeam = { id: string; name: string; short: string; score: number };
export type BoardEvent = { id: string; date: string; neutral: boolean; state: "pre" | "in" | "post"; done: boolean; name: string; period: number; clock: number; odds: unknown; home: BoardTeam; away: BoardTeam };
export function compactScoreboard(data: unknown): BoardEvent[];
export const CLOB: string;
