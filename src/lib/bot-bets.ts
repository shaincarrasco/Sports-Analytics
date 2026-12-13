// The paper bot's settled bets as plain rows for the /bot/ page's All bets tab and its "Try your own rules" replay.
// Since 2026-12-13 (docs/bot-v2.md): Shain asked to sort the bets, see every win and the biggest ones, and try other
// betting rules. Pure functions only; src/app/bot/all-bets.tsx and src/app/bot/rules.tsx draw them.
//
// The bot publishes two shapes of history and the page has to read both while Shain's machine catches up:
// - v1 (before the bot is updated): tuples [settledAt, strat, sport, price, cost, pnl], no team names. The richer `games`
//   list (the last 120 traded games, with every fill) overlaps the newest of them, so a tuple that matches a fill there
//   (same settle time, strategy, price and cost) gets that game's teams, side, phase and reason.
// - v2: one object per bet with the teams, payout, result, edge, phase and reason already on it.

export type HistoryTuple = [number, string, string, number, number, number];
export type HistoryObject = {
  t: number; strat: string; sport: string; slug?: string | null; game?: string | null; team?: string | null; opp?: string | null;
  side?: "home" | "away" | null; price: number; cost: number; pnl: number; payout?: number | null; won?: boolean | null;
  fee?: number | null; edge?: number | null; phase?: "pre" | "live" | null; start?: string | null; why?: string | null; rules?: string | null;
};
export type HistoryEntry = HistoryTuple | HistoryObject;
/** The part of a published finished game this file needs. */
export type GameLike = {
  slug: string; sport?: string; away: string; home: string; start: string; settledAt: number; result: "home" | "away" | "void";
  fills: { strat: string; side: "home" | "away"; team: string; price: number; cost: number; pnl: number | null; phase: string | null; why: string }[];
};

export type BetRow = {
  id: string; t: number; day: string; strat: string; sport: string;
  price: number; cost: number; pnl: number; payout: number; won: boolean | null;
  edge: number | null; fee: number | null; phase: "pre" | "live" | null;
  game: string | null; team: string | null; opp: string | null; slug: string | null; start: string | null; why: string | null; rules: string | null;
  /** False for a v1 bet the games list didn't cover: no teams, no reason. */
  detailed: boolean;
};

// ---------- v2 extras (rules, strategies) ----------
export type StrategyInfo = { key: string; label: string; plain?: string; on?: boolean; sports?: string[] };
export type StratRule = { on?: boolean; usd?: number | null; maxPerGame?: number | null; minPrice?: number | null; maxPrice?: number | null; minEdge?: number | null; usdUnproven?: number | null; kelly?: number | null; maxUsd?: number | null; maxTimes?: number | null };
export type Rules = {
  paused?: boolean; sports?: Record<string, boolean>; dailyLossLimit?: number | null; maxOpenUsd?: number | null;
  strategies?: Record<string, StratRule>; version?: string; updatedAt?: number | null;
};
export type RulesLogEntry = { at: number; version: string; diff: string | string[] };

/** The bot's defaults (docs/bot-v2.md): what it does when config.json has no `rules`. */
export const DEFAULT_RULES: Required<Pick<Rules, "paused" | "sports" | "dailyLossLimit" | "maxOpenUsd">> & { strategies: Record<string, StratRule> } = {
  paused: false,
  sports: { cbb: true, cwbb: true, cfb: true, nfl: true, tennis: true },
  dailyLossLimit: null,
  maxOpenUsd: null,
  strategies: {
    maker_join: { on: true, usd: null, maxPerGame: null },
    picks: { on: true, usd: 2, minPrice: null, maxPrice: null },
    learner: { on: true, minEdge: 0.03, usdUnproven: 1, kelly: 0.25, maxUsd: 5 },
    live_blend: { on: true, minEdge: 0.05, usd: 1, maxTimes: 3 },
    deuce: { on: true, minEdge: 0.04, usd: 1 },
  },
};
/** The bot's hard bounds on a rule (bot/rules.mjs validates the same). */
export const BOUNDS = { usd: 25, minUsd: 0.5, edge: [0, 0.5] as const, price: [0.01, 0.99] as const };

/** Plain strategy names, used until the bot publishes its own list (v2 `strategies`). */
export const STRAT_NAMES: Record<string, string> = {
  maker_join: "Waiting bids", picks: "Market favourite", learner: "Learning model", live_blend: "Live model",
  every_game: "Every game (retired)", deuce: "Deuce tennis model",
};
export const STRAT_ORDER = ["picks", "learner", "deuce", "live_blend", "maker_join", "every_game"];
export const stratName = (key: string, list?: StrategyInfo[] | null) => list?.find(s => s.key === key)?.label ?? STRAT_NAMES[key] ?? key;
/** Strategies whose rules have a minimum edge: only their bets record one. */
export const EDGE_STRATS = ["learner", "live_blend", "deuce"];

// ---------- formats ----------
const r2 = (v: number) => Math.round(v * 100) / 100;
const MINUS = "−";
export const money = (v: number) => `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const signedMoney = (v: number) => `${v > 0.004 ? "+" : v < -0.004 ? MINUS : ""}${money(v)}`;
export const centsOf = (p: number) => Math.min(99, Math.max(1, Math.round(p * 100)));
/** American odds for a price, from the price in whole cents (so 96¢ reads −2400, the way it's shown). */
export function americanOf(p: number): number | null {
  const c = centsOf(p) / 100;
  if (c === 0.5) return 100;
  return c > 0.5 ? -Math.round((100 * c) / (1 - c)) : Math.round((100 * (1 - c)) / c);
}
/** Odds rounded the way a sportsbook would quote them: to 5 under 1000, to 100 above. */
export function roundAmerican(a: number) {
  const step = Math.abs(a) >= 1000 ? 100 : 5, v = Math.round(a / step) * step;
  return v === 0 ? (a > 0 ? 100 : -100) : v;
}
export const americanText = (p: number) => { const a = americanOf(p); if (a == null) return ""; const v = roundAmerican(a); return v > 0 ? `+${v}` : `${MINUS}${-v}`; };
/** "96¢ (about −2400)" */
export const oddsText = (p: number) => `${centsOf(p)}¢ (about ${americanText(p)})`;

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
/** The Eastern date, YYYY-MM-DD, of a moment. */
export const etDay = (t: number) => ET.format(new Date(t));

/** Drops the sentence about the comparison bet from a reason; the page explains that once instead of on every bet. */
export function cleanWhy(why: string | null | undefined): string | null {
  if (!why) return null;
  const kept = why.split(/(?<=[.!?])\s+/).filter(s => !/coin[- ]flip twin/i.test(s));
  return kept.join(" ").trim() || null;
}

// ---------- normalising ----------
/** What a bet returned and whether it won, from its numbers alone (v1 bets outside the games list). */
function inferWon(price: number, cost: number, pnl: number): boolean | null {
  const payout = cost + pnl;
  if (payout <= 0.005) return false;
  if (pnl > 0) return true;
  // A winning share pays $1, so a win returns about cost / price; a called-off game returns less (Polymarket pays 50¢).
  return price > 0 && payout >= (cost / price) * 0.9 ? true : null;
}
/** A v1 strategy's phase when it only ever bets at one time. */
const PHASE_OF: Record<string, "pre" | "live"> = { picks: "pre", learner: "pre", deuce: "pre", live_blend: "live" };
const keyOf = (t: number, strat: string, price: number, cost: number) => `${t}|${strat}|${price}|${r2(cost)}`;
const asPhase = (p: unknown): "pre" | "live" | null => (p === "pre" || p === "live" ? p : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Every settled bet as a row, newest first, from either history shape. */
export function normalizeBets(history: HistoryEntry[] | null | undefined, games: GameLike[] | null | undefined = []): BetRow[] {
  if (!history?.length) return [];
  const pool = new Map<string, { g: GameLike; f: GameLike["fills"][number] }[]>();
  for (const g of games ?? []) for (const f of g.fills ?? []) {
    const k = keyOf(g.settledAt, f.strat, f.price, f.cost);
    pool.set(k, [...(pool.get(k) ?? []), { g, f }]);
  }
  const rows = history.map((h, i): BetRow | null => {
    if (Array.isArray(h)) {
      const [t, strat, sport, price, cost, pnl] = h;
      if (![t, price, cost, pnl].every(v => num(v) != null)) return null;
      const hit = pool.get(keyOf(t, strat, price, cost))?.shift();
      const base = { id: `${t}-${i}`, t, day: etDay(t), strat, sport, price, cost, pnl, payout: r2(cost + pnl), edge: null, fee: null, rules: null };
      if (!hit) return { ...base, won: inferWon(price, cost, pnl), phase: PHASE_OF[strat] ?? null, game: null, team: null, opp: null, slug: null, start: null, why: null, detailed: false };
      const { g, f } = hit, opp = f.side === "home" ? g.away : g.home;
      return {
        ...base, won: g.result === "void" ? null : g.result === f.side, phase: asPhase(f.phase) ?? PHASE_OF[strat] ?? null,
        game: `${g.away} at ${g.home}`, team: f.team, opp, slug: g.slug, start: g.start, why: f.why ?? null, detailed: true,
      };
    }
    const o = h as HistoryObject;
    const t = num(o.t), price = num(o.price), cost = num(o.cost), pnl = num(o.pnl);
    if (t == null || price == null || cost == null || pnl == null) return null;
    const payout = num(o.payout) ?? r2(cost + pnl);
    return {
      id: `${t}-${i}`, t, day: etDay(t), strat: o.strat, sport: o.sport, price, cost, pnl, payout,
      won: o.won === true || o.won === false ? o.won : o.won === null ? null : inferWon(price, cost, pnl),
      edge: num(o.edge), fee: num(o.fee), phase: asPhase(o.phase) ?? PHASE_OF[o.strat] ?? null,
      game: o.game ?? null, team: o.team ?? null, opp: o.opp ?? null, slug: o.slug ?? null, start: o.start ?? null, why: o.why ?? null, rules: o.rules ?? null,
      detailed: !!o.team,
    };
  });
  return rows.filter((r): r is BetRow => r !== null).sort((a, b) => b.t - a.t);
}

// ---------- words ----------
export const resultWord = (r: Pick<BetRow, "won">) => (r.won === true ? "won" : r.won === false ? "lost" : "refunded");
/** "Bought FGCU to beat Alcorn St at 96¢ (about −2400)" */
export const betHead = (r: Pick<BetRow, "team" | "opp" | "price">) => (r.team ? `Bought ${r.team}${r.opp ? ` to beat ${r.opp}` : ""} at ${oddsText(r.price)}` : `Bet at ${oddsText(r.price)}`);
/** "$2.00 → won $2.08, +$0.08" */
export const betTail = (r: Pick<BetRow, "cost" | "payout" | "pnl" | "won">) => `${money(r.cost)} → ${r.won === true ? `won ${money(r.payout)}` : r.won === false ? "lost" : `refunded ${money(r.payout)}`}, ${signedMoney(r.pnl)}`;
/** The whole bet in one line: "Bought FGCU to beat Alcorn St at 96¢ (about −2400), $2.00 → won $2.08, +$0.08". */
export const betSentence = (r: BetRow) => `${betHead(r)}, ${betTail(r)}`;

// ---------- views, filters, sorting, totals ----------
export type SortKey = "t" | "pnl" | "cost" | "price" | "payout" | "edge";
export type SortDir = "asc" | "desc";
export type View = "all" | "wins" | "losses" | "big_wins" | "big_losses" | "longshots";
/** A longshot is a bet bought under this price. */
export const LONGSHOT = 0.35;
export const VIEWS: { id: View; label: string; sort?: [SortKey, SortDir] }[] = [
  { id: "all", label: "All" },
  { id: "wins", label: "Wins" },
  { id: "losses", label: "Losses" },
  { id: "big_wins", label: "Biggest wins", sort: ["pnl", "desc"] },
  { id: "big_losses", label: "Biggest losses", sort: ["pnl", "asc"] },
  { id: "longshots", label: "Longshots that hit", sort: ["pnl", "desc"] },
];
export function inView(r: BetRow, v: View) {
  if (v === "wins" || v === "big_wins") return r.won === true;
  if (v === "losses" || v === "big_losses") return r.won === false;
  if (v === "longshots") return r.won === true && r.price < LONGSHOT;
  return true;
}

export type Filters = { view: View; sport: string | null; strat: string | null; phase: "pre" | "live" | null; from: string | null; to: string | null; q: string };
export const NO_FILTERS: Filters = { view: "all", sport: null, strat: null, phase: null, from: null, to: null, q: "" };
export function filterBets(rows: BetRow[], f: Partial<Filters>): BetRow[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter(r =>
    inView(r, f.view ?? "all")
    && (!f.sport || r.sport === f.sport)
    && (!f.strat || r.strat === f.strat)
    && (!f.phase || r.phase === f.phase)
    && (!f.from || r.day >= f.from)
    && (!f.to || r.day <= f.to)
    && (!q || `${r.team ?? ""} ${r.opp ?? ""} ${r.game ?? ""}`.toLowerCase().includes(q)));
}

/** Sorted copy. Missing values (an edge the strategy didn't have) always go last; ties go newest first. */
export function sortBets(rows: BetRow[], key: SortKey, dir: SortDir): BetRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null && y == null) return b.t - a.t;
    if (x == null) return 1;
    if (y == null) return -1;
    return x === y ? b.t - a.t : (x - y) * sign;
  });
}

export type Totals = { bets: number; won: number; lost: number; refunded: number; staked: number; payout: number; profit: number; roi: number | null; best: BetRow | null; worst: BetRow | null };
export function totals(rows: BetRow[]): Totals {
  let won = 0, lost = 0, staked = 0, payout = 0, profit = 0, best: BetRow | null = null, worst: BetRow | null = null;
  for (const r of rows) {
    if (r.won === true) won++; else if (r.won === false) lost++;
    staked += r.cost; payout += r.payout; profit += r.pnl;
    if (!best || r.pnl > best.pnl) best = r;
    if (!worst || r.pnl < worst.pnl) worst = r;
  }
  return { bets: rows.length, won, lost, refunded: rows.length - won - lost, staked: r2(staked), payout: r2(payout), profit: r2(profit), roi: staked ? Math.round((profit / staked) * 1e4) / 1e4 : null, best, worst };
}

const csvCell = (v: string | number | null) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
/** The rows as CSV, one bet a line, with the plain sentence and the reason. */
export function toCsv(rows: BetRow[], names: (k: string) => string = k => STRAT_NAMES[k] ?? k): string {
  const head = ["settled_et", "sport", "strategy", "when", "bet", "team", "opponent", "game", "price_cents", "american_odds", "stake", "payout", "result", "profit", "edge_cents", "reason"];
  const lines = rows.map(r => [
    r.day, r.sport, names(r.strat), r.phase === "live" ? "during" : r.phase === "pre" ? "before" : "", betSentence(r), r.team, r.opp, r.game,
    centsOf(r.price), americanText(r.price).replace(MINUS, "-"), r.cost.toFixed(2), r.payout.toFixed(2), resultWord(r), r.pnl.toFixed(2),
    r.edge == null ? null : Math.round(r.edge * 1000) / 10, cleanWhy(r.why),
  ].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n");
}

// ---------- "Try your own rules": a hindsight replay ----------
export type Stake = { mode: "same" } | { mode: "flat"; usd: number } | { mode: "times"; x: number };
export type WhatIf = {
  strats: Record<string, boolean>; sports: Record<string, boolean>;
  /** Prices 0..1; null is no limit. */
  minPrice: number | null; maxPrice: number | null;
  /** Applies only to bets that recorded an edge (strategies with an edge rule); null is off. */
  minEdge: number | null;
  stake: Stake; dailyLossLimit: number | null;
};
export const defaultWhatIf = (rows: BetRow[]): WhatIf => ({
  strats: Object.fromEntries([...new Set(rows.map(r => r.strat))].map(k => [k, true])),
  sports: Object.fromEntries([...new Set(rows.map(r => r.sport))].map(k => [k, true])),
  minPrice: null, maxPrice: null, minEdge: null, stake: { mode: "same" }, dailyLossLimit: null,
});
export const stakeOf = (r: BetRow, s: Stake) => (s.mode === "flat" ? s.usd : s.mode === "times" ? r2(r.cost * s.x) : r.cost);

export type Side = { bets: number; won: number; lost: number; staked: number; profit: number; roi: number | null; curve: [number, number][] };
export type Replay = { mine: Side; actual: Side; dropped: { strategy: number; sport: number; price: number; edge: number; limit: number }; limitDays: number };
/**
 * Replays settled bets oldest first under `w`. It can only drop or resize bets the bot made, never add ones it didn't,
 * and a different stake is assumed to have filled at the same price. The daily loss limit counts the Eastern day each
 * bet settled on: once that day's settled profit reaches minus the limit, later bets settling that day are skipped.
 */
export function replay(rows: BetRow[], w: WhatIf): Replay {
  const asc = [...rows].sort((a, b) => a.t - b.t);
  const side = (): Side => ({ bets: 0, won: 0, lost: 0, staked: 0, profit: 0, roi: null, curve: [] });
  const mine = side(), actual = side();
  const dropped = { strategy: 0, sport: 0, price: 0, edge: 0, limit: 0 };
  const dayNet = new Map<string, number>(), stopped = new Set<string>();
  const add = (s: Side, r: BetRow, stake: number, pnl: number) => {
    s.bets++; if (r.won === true) s.won++; else if (r.won === false) s.lost++;
    s.staked += stake; s.profit += pnl; s.curve.push([r.t, r2(s.profit)]);
  };
  for (const r of asc) {
    add(actual, r, r.cost, r.pnl);
    if (w.strats[r.strat] === false) { dropped.strategy++; continue; }
    if (w.sports[r.sport] === false) { dropped.sport++; continue; }
    if ((w.minPrice != null && r.price < w.minPrice) || (w.maxPrice != null && r.price > w.maxPrice)) { dropped.price++; continue; }
    if (w.minEdge != null && r.edge != null && r.edge < w.minEdge) { dropped.edge++; continue; }
    const net = dayNet.get(r.day) ?? 0;
    if (w.dailyLossLimit != null && net <= -w.dailyLossLimit) { dropped.limit++; stopped.add(r.day); continue; }
    const stake = stakeOf(r, w.stake), pnl = r.cost > 0 ? r.pnl * (stake / r.cost) : 0;
    dayNet.set(r.day, net + pnl);
    add(mine, r, stake, pnl);
  }
  for (const s of [mine, actual]) { s.staked = r2(s.staked); s.profit = r2(s.profit); s.roi = s.staked ? Math.round((s.profit / s.staked) * 1e4) / 1e4 : null; }
  return { mine, actual, dropped, limitDays: stopped.size };
}

// ---------- "Copy as bot settings" ----------
const clampUsd = (v: number) => Math.min(BOUNDS.usd, Math.max(BOUNDS.minUsd, r2(v)));
const clampPrice = (v: number) => Math.min(BOUNDS.price[1], Math.max(BOUNDS.price[0], Math.round(v * 100) / 100));
const clampEdge = (v: number) => Math.min(BOUNDS.edge[1], Math.max(BOUNDS.edge[0], Math.round(v * 1000) / 1000));
export const BOT_STRATS = ["maker_join", "picks", "learner", "live_blend", "deuce"];

/**
 * The what-if choices as the bot's `rules` (docs/bot-v2.md), for its local dashboard's Settings. Only choices the bot
 * has a setting for are carried; `notes` says what was left out or adjusted. `base` is the bot's current rules (v2) so
 * "× the original stake" scales the stakes it uses today.
 */
export function rulesFromWhatIf(w: WhatIf, base?: Rules | null): { rules: Rules; notes: string[] } {
  const notes: string[] = [];
  const cur = (k: string): StratRule => ({ ...DEFAULT_RULES.strategies[k], ...(base?.strategies?.[k] ?? {}) });
  const sports = { ...DEFAULT_RULES.sports, ...(base?.sports ?? {}) };
  for (const [k, on] of Object.entries(w.sports)) sports[k] = on;
  const strategies: Record<string, StratRule> = {};
  let clamped = false;
  const usd = (v: number) => { const c = clampUsd(v); if (c !== r2(v)) clamped = true; return c; };
  for (const k of BOT_STRATS) {
    const c = cur(k), s: StratRule = { on: w.strats[k] ?? c.on ?? true };
    if (w.stake.mode === "flat") {
      if (k === "learner") { s.usdUnproven = usd(w.stake.usd); s.maxUsd = usd(w.stake.usd); }
      else s.usd = usd(w.stake.usd);
    } else if (w.stake.mode === "times") {
      const x = w.stake.x;
      if (k === "learner") { s.usdUnproven = usd((c.usdUnproven ?? 1) * x); s.maxUsd = usd((c.maxUsd ?? 5) * x); }
      else if (c.usd != null) s.usd = usd(c.usd * x);
    }
    if (k === "picks") {
      if (w.minPrice != null) s.minPrice = clampPrice(w.minPrice);
      if (w.maxPrice != null) s.maxPrice = clampPrice(w.maxPrice);
    }
    if (EDGE_STRATS.includes(k) && w.minEdge != null) s.minEdge = clampEdge(w.minEdge);
    strategies[k] = s;
  }
  if (w.stake.mode === "times") notes.push("Waiting bids buy 5 shares rather than a dollar amount, so “× the original stake” leaves them as they are.");
  if (clamped) notes.push(`Stakes are kept within the bot's limits of 50¢ to $${BOUNDS.usd} a bet.`);
  if (w.minPrice != null || w.maxPrice != null) notes.push("The bot has a price range for Market favourite only; your range is carried there and nowhere else.");
  const rules: Rules = { sports, dailyLossLimit: w.dailyLossLimit == null ? null : Math.max(0, r2(w.dailyLossLimit)), strategies };
  return { rules, notes };
}
