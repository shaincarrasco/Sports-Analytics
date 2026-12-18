// Types for bot/rules.mjs (the bot's rules; the site can import it to build or check a rules JSON).
export type SportKey = "cbb" | "cwbb" | "cfb" | "nfl" | "tennis" | "nba" | "nhl" | "wnba" | "mlb" | "ncaahockey";
export type StrategyKey = "maker_join" | "picks" | "learner" | "live_blend" | "deuce" | "every_game";
export type Rules = {
  paused: boolean;
  sports: Record<SportKey, boolean>;
  dailyLossLimit: number | null;
  maxOpenUsd: number | null;
  strategies: {
    maker_join: { on: boolean; usd: number | null; maxPerGame: number | null };
    picks: { on: boolean; usd: number; minPrice: number | null; maxPrice: number | null };
    learner: { on: boolean; minEdge: number; usdUnproven: number; kelly: number; maxUsd: number };
    live_blend: { on: boolean; minEdge: number; usd: number; maxTimes: number };
    deuce: { on: boolean; minEdge: number; usd: number; maxAgeHours: number };
  };
};
type DeepPartial<T> = { [K in keyof T]?: T[K] extends object | null ? DeepPartial<NonNullable<T[K]>> | (null extends T[K] ? null : never) : T[K] };
export type RulesInput = DeepPartial<Rules>;
export type Field = { path: string[]; group: string; kind: "bool" | "usd" | "edge" | "price" | "frac" | "int"; label: string; short: string; nullable?: boolean; nullText?: string; min?: number; max?: number };
export const PER_BET_MAX: number;
export const SPORT_KEYS: SportKey[];
export const SPORT_NAMES: Record<SportKey, string>;
export const STRATEGY_INFO: Record<StrategyKey, { label: string; plain: string; sports: SportKey[] }>;
export const DEFAULT_RULES: Readonly<Rules>;
export const NULL_MEANS: { makerShares: number; makerMaxPerGame: number; minPrice: number; maxPrice: number };
export const FIELDS: Field[];
export function validate(input: unknown): { ok: boolean; errors: string[] };
export function merge(input?: RulesInput | null): Rules;
export function version(rules?: RulesInput | null): string;
export function fmt(f: Field, v: unknown): string;
export function diff(a?: RulesInput | null, b?: RulesInput | null): string[];
export function resolve(rules?: RulesInput): unknown;
export function settledToday(state: unknown, now: number): number;
export function riding(state: unknown): number;
export function gate(state: unknown, rules: RulesInput | null | undefined, now: number): { kind: "paused" | "loss" | "open"; reason: string } | null;
