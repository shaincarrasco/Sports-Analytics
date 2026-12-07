export const SOURCES: { key: "pm" | "espn" | "book" | "dhr" | "lp"; name: string }[];
export function sourcesOf(game: { f?: Record<string, number | null> | null; lp?: number | null }): { key: string; name: string; home: number }[];
export function story(game: unknown): { tag: string; tone: "win" | "loss" | "void" | "none"; headline: string; lines: string[]; side?: "home" | "away"; price?: number };
