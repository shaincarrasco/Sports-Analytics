// The paper bot's settled bets as plain rows for the /bot/ page's All bets tab and its "Try your own rules" replay.
// Since 2026-12-13 (docs/bot-v2.md): Shain asked to sort the bets, see every win and the biggest ones, and try other
// betting rules. Pure functions only; src/app/bot/all-bets.tsx and src/app/bot/rules.tsx draw them.
//
// The bot publishes two shapes of history and the page has to read both while Shain's machine catches up:
// - v1 (before the bot is updated): tuples [settledAt, strat, sport, price, cost, pnl], no team names. The richer `games`
//   list (the last 120 traded games, with every fill) overlaps the newest of them, so a tuple that matches a fill there
//   (same settle time, strategy, price and cost) gets that game's teams, side, phase and reason.
// - v2: one object per bet with the teams, payout, result, edge, phase and reason already on it.

import { DEFAULT_RULES as BOT_DEFAULTS, FIELDS, diff as botDiff, merge as botMerge } from "../../bot/rules.mjs";

export type HistoryTuple = [number, string, string, number, number, number];
export type HistoryObject = {
  t: number; strat: string; sport: string; slug?: string | null; game?: string | null; team?: string | null; opp?: string | null;
  side?: "home" | "away" | null; price: number; cost: number; pnl: number; payout?: number | null; won?: boolean | null;
  fee?: number | null; edge?: number | null; phase?: "pre" | "live" | null; start?: string | null; why?: string | null; rules?: string | null;
  /** When the bet was filled (ms), when the bot publishes it; the replay's daily loss limit uses it. */
  placed?: number | null;
};
export type HistoryEntry = HistoryTuple | HistoryObject;
/** The part of a published finished game this file needs. */
export type GameLike = {
  slug: string; sport?: string; away: string; home: string; start: string; settledAt: number; result: "home" | "away" | "void";
  fills: { strat: string; side: "home" | "away"; team: string; price: number; cost: number; pnl: number | null; phase: string | null; why: string; t?: number }[];
};

export type BetRow = {
  id: string; t: number; day: string; strat: string; sport: string;
  price: number; cost: number; pnl: number; payout: number; won: boolean | null;
  edge: number | null; fee: number | null; phase: "pre" | "live" | null;
  game: string | null; team: string | null; opp: string | null; slug: string | null; start: string | null; why: string | null; rules: string | null;
  /** Fill time (ms) when known: v2 rows that carry `placed`, or v1 rows matched to a fill in the games list. */
  placed: number | null;
  /** False for a v1 bet the games list didn't cover: no teams, no reason. */
  detailed: boolean;
};

// ---------- v2 extras (rules, strategies) ----------
export type StrategyInfo = { key: string; label: string; plain?: string; on?: boolean; sports?: string[] };
export type StratRule = { on?: boolean; usd?: number | null; maxPerGame?: number | null; minPrice?: number | null; maxPrice?: number | null; minEdge?: number | null; usdUnproven?: number | null; kelly?: number | null; maxUsd?: number | null; maxTimes?: number | null; maxAgeHours?: number | null };
export type Rules = {
  paused?: boolean; sports?: Record<string, boolean>; dailyLossLimit?: number | null; maxOpenUsd?: number | null;
  strategies?: Record<string, StratRule>; version?: string; updatedAt?: number | null;
};
export type RulesLogEntry = { at: number; version: string; diff: string | string[] };

/** The bot's defaults and bounds, from bot/rules.mjs itself (pure, so the site imports it), so the page never drifts. */
export const DEFAULT_RULES = BOT_DEFAULTS as unknown as { paused: boolean; sports: Record<string, boolean>; dailyLossLimit: number | null; maxOpenUsd: number | null; strategies: Record<string, StratRule> };
const fieldAt = (...path: string[]) => FIELDS.find(f => f.path.join(".") === path.join("."));
const stakeFields = FIELDS.filter(f => f.kind === "usd" && f.path[0] === "strategies");
const lossField = fieldAt("dailyLossLimit");
/** Hard bounds: stakes are the tightest range every stake rule accepts; edges and prices as bot/rules.mjs checks them. */
export const BOUNDS = {
  usd: Math.min(...stakeFields.map(f => f.max ?? 25)),
  minUsd: Math.max(...stakeFields.map(f => f.min ?? 0.5)),
  loss: [lossField?.min ?? 1, lossField?.max ?? 1000] as const,
  edge: [0, 0.5] as const, price: [0.01, 0.99] as const,
};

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
      if (!hit) return { ...base, won: inferWon(price, cost, pnl), phase: PHASE_OF[strat] ?? null, game: null, team: null, opp: null, slug: null, start: null, why: null, placed: null, detailed: false };
      const { g, f } = hit, opp = f.side === "home" ? g.away : g.home;
      return {
        ...base, won: g.result === "void" ? null : g.result === f.side, phase: asPhase(f.phase) ?? PHASE_OF[strat] ?? null,
        game: `${g.away} at ${g.home}`, team: f.team, opp, slug: g.slug, start: g.start, why: f.why ?? null, placed: num(f.t), detailed: true,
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
      placed: num(o.placed), detailed: !!o.team,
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

/**
 * One CSV cell. Text a spreadsheet would run as a formula (starting =, +, -, @, tab or return) gets a leading ' so it
 * stays text; real numbers such as -2400 or -2.55 are left alone. Cells with a comma, quote or line break are quoted.
 */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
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
export type Replay = {
  mine: Side; actual: Side; dropped: { strategy: number; sport: number; price: number; edge: number; limit: number }; limitDays: number;
  /** True when the daily loss limit had to use settle times because the bets carry no fill time (`placed`). */
  approximate: boolean;
};
/**
 * Replays settled bets under `w`. It can only drop or resize bets the bot made, never add ones it didn't, and a
 * different stake is assumed to have filled at the same price.
 * The daily loss limit works like the bot's (bot/rules.mjs gate): a bet is skipped when, at the moment it was placed,
 * the bets already settled that Eastern day (under your rules) are down by the limit or more. That needs each bet's fill
 * time (`placed`); without it the limit is approximated by settle order (once a day's settled profit reaches minus the
 * limit, later bets settling that day are skipped) and `approximate` is set.
 */
export function replay(rows: BetRow[], w: WhatIf): Replay {
  const side = (): Side => ({ bets: 0, won: 0, lost: 0, staked: 0, profit: 0, roi: null, curve: [] });
  const mine = side(), actual = side();
  const dropped = { strategy: 0, sport: 0, price: 0, edge: 0, limit: 0 };
  const stopped = new Set<string>();
  const exact = w.dailyLossLimit == null || (rows.length > 0 && rows.every(r => r.placed != null));
  // Decide every bet first (in placement order when the limit needs it), then add up in settle order for the curves.
  const order = [...rows].sort(exact && w.dailyLossLimit != null ? (a, b) => a.placed! - b.placed! || a.t - b.t : (a, b) => a.t - b.t);
  const kept = new Map<BetRow, { stake: number; pnl: number }>();
  const settledOn = new Map<string, { t: number; pnl: number }[]>(), dayNet = new Map<string, number>();
  for (const r of order) {
    if (w.strats[r.strat] === false) { dropped.strategy++; continue; }
    if (w.sports[r.sport] === false) { dropped.sport++; continue; }
    if ((w.minPrice != null && r.price < w.minPrice) || (w.maxPrice != null && r.price > w.maxPrice)) { dropped.price++; continue; }
    if (w.minEdge != null && r.edge != null && r.edge < w.minEdge) { dropped.edge++; continue; }
    if (w.dailyLossLimit != null) {
      if (exact) {
        const at = r.placed!, day = etDay(at), net = (settledOn.get(day) ?? []).reduce((s, x) => s + (x.t < at ? x.pnl : 0), 0);
        if (-net >= w.dailyLossLimit - 1e-9) { dropped.limit++; stopped.add(day); continue; }
      } else if ((dayNet.get(r.day) ?? 0) <= -w.dailyLossLimit + 1e-9) { dropped.limit++; stopped.add(r.day); continue; }
    }
    const stake = stakeOf(r, w.stake), pnl = r.cost > 0 ? r.pnl * (stake / r.cost) : 0;
    kept.set(r, { stake, pnl });
    settledOn.set(r.day, [...(settledOn.get(r.day) ?? []), { t: r.t, pnl }]);
    dayNet.set(r.day, (dayNet.get(r.day) ?? 0) + pnl);
  }
  const add = (s: Side, r: BetRow, stake: number, pnl: number) => {
    s.bets++; if (r.won === true) s.won++; else if (r.won === false) s.lost++;
    s.staked += stake; s.profit += pnl; s.curve.push([r.t, r2(s.profit)]);
  };
  for (const r of [...rows].sort((a, b) => a.t - b.t)) {
    add(actual, r, r.cost, r.pnl);
    const k = kept.get(r);
    if (k) add(mine, r, k.stake, k.pnl);
  }
  for (const s of [mine, actual]) { s.staked = r2(s.staked); s.profit = r2(s.profit); s.roi = s.staked ? Math.round((s.profit / s.staked) * 1e4) / 1e4 : null; }
  return { mine, actual, dropped, limitDays: stopped.size, approximate: !exact };
}

// ---------- "Copy as bot settings" ----------
const clampUsd = (v: number) => Math.min(BOUNDS.usd, Math.max(BOUNDS.minUsd, r2(v)));
const clampPrice = (v: number) => Math.min(BOUNDS.price[1], Math.max(BOUNDS.price[0], Math.round(v * 100) / 100));
const clampEdge = (v: number) => Math.min(BOUNDS.edge[1], Math.max(BOUNDS.edge[0], Math.round(v * 1000) / 1000));
export const BOT_STRATS = ["maker_join", "picks", "learner", "live_blend", "deuce"];

export type RulesExport = { rules: Rules; notes: string[]; changes: string[]; fromDefaults: boolean };
/**
 * The what-if choices as the bot's full `rules` (docs/bot-v2.md), to import into its local dashboard or config.json.
 * It starts from the rules the bot published (`base`, minus version and updatedAt) and changes only what you changed in
 * the what-if from where it started (`start`), so paused, maxOpenUsd and every other knob carry over untouched and an
 * import never quietly un-pauses or resets anything. Without published rules (a v1 bot) it starts from the defaults.
 * `changes` is bot/rules.mjs's own plain diff against `base`; `notes` says what couldn't be carried or was adjusted.
 */
export function rulesFromWhatIf(w: WhatIf, base: Rules | null | undefined, start: WhatIf): RulesExport {
  const notes: string[] = [], fromDefaults = !base;
  const { version: _v, updatedAt: _u, ...given } = base ?? {};
  const from = botMerge((base ? given : {}) as never) as unknown as typeof DEFAULT_RULES;
  const out: typeof DEFAULT_RULES = JSON.parse(JSON.stringify(from));
  if (fromDefaults) notes.push("The bot hasn't published its rules yet (it's on the older version), so these start from its defaults.");
  for (const [k, on] of Object.entries(w.sports)) if (on !== start.sports[k] && k in out.sports) out.sports[k] = on;
  for (const k of BOT_STRATS) if (k in w.strats && w.strats[k] !== start.strats[k]) out.strategies[k].on = w.strats[k];
  let clamped = false;
  const usd = (v: number) => { const c = clampUsd(v); if (c !== r2(v)) clamped = true; return c; };
  if (w.stake.mode !== "same") {
    for (const k of BOT_STRATS) {
      const s = out.strategies[k];
      if (w.stake.mode === "flat") {
        if (k === "learner") { s.usdUnproven = usd(w.stake.usd); s.maxUsd = usd(w.stake.usd); }
        else s.usd = usd(w.stake.usd);
      } else {
        const x = w.stake.x;
        if (k === "learner") { s.usdUnproven = usd((s.usdUnproven ?? 1) * x); s.maxUsd = usd((s.maxUsd ?? 5) * x); }
        else if (s.usd != null) s.usd = usd(s.usd * x);
      }
    }
    if (w.stake.mode === "times") notes.push("Waiting bids buy 5 shares unless they have a dollar amount set, so “× the original stake” leaves them as they are.");
  }
  if (w.minPrice !== start.minPrice) out.strategies.picks.minPrice = w.minPrice == null ? null : clampPrice(w.minPrice);
  if (w.maxPrice !== start.maxPrice) out.strategies.picks.maxPrice = w.maxPrice == null ? null : clampPrice(w.maxPrice);
  if (w.minPrice != null || w.maxPrice != null) notes.push("The bot has a price range for Market favourite only; your range is carried there and nowhere else.");
  if (w.minEdge !== start.minEdge && w.minEdge != null) for (const k of EDGE_STRATS) out.strategies[k].minEdge = clampEdge(w.minEdge);
  if (w.dailyLossLimit !== start.dailyLossLimit) out.dailyLossLimit = w.dailyLossLimit == null ? null : Math.min(BOUNDS.loss[1], Math.max(BOUNDS.loss[0], r2(w.dailyLossLimit)));
  if (clamped) notes.push(`Stakes are kept within the bot's limits of ${money(BOUNDS.minUsd)} to ${money(BOUNDS.usd)} a bet.`);
  const changes = botDiff(from as never, out as never);
  return { rules: out as Rules, notes, changes, fromDefaults };
}

// ---------- plain words for the Rules and Forecasts tabs ----------
const usdWord = (v: number | null | undefined) => (v == null ? null : Number.isInteger(v) ? `$${v}` : money(v));
const centWord = (p: number | null | undefined) => (p == null ? null : `${Math.round(p * 100)}¢`);
/** One strategy's rule in plain words: "$2 a bet · prices 30¢ to 90¢". */
export function ruleWords(key: string, r: StratRule) {
  const out: (string | null)[] = [];
  if (key === "learner") out.push(`${usdWord(r.usdUnproven ?? 1)} a bet until proven, then up to ${usdWord(r.maxUsd ?? 5)}`);
  else if (key === "maker_join") out.push(r.usd != null ? `${usdWord(r.usd)} a bid` : "5 shares a bid");
  else if (r.usd != null) out.push(`${usdWord(r.usd)} a bet`);
  if (r.minEdge != null) out.push(`needs a ${centWord(r.minEdge)} edge`);
  if (r.minPrice != null || r.maxPrice != null) out.push(`prices ${centWord(r.minPrice) ?? "1¢"} to ${centWord(r.maxPrice) ?? "99¢"}`);
  if (r.maxTimes != null) out.push(`${r.maxTimes} times a game at most`);
  // maxPerGame counts bids filled, not dollars.
  if (r.maxPerGame != null) out.push(`${r.maxPerGame} bid${r.maxPerGame === 1 ? "" : "s"} a game at most`);
  if (r.maxAgeHours != null) out.push(`ignores Deuce forecasts older than ${r.maxAgeHours} hour${r.maxAgeHours === 1 ? "" : "s"}`);
  return out.filter(Boolean).join(" · ");
}

export type Predictor = { name: string; games: number; logLoss: number; gain: number | null; range: [number, number] | null };
/** The Forecasts tab's groups: each forecaster by when it forecasts, best (lowest log loss) first. */
export const FORECAST_GROUPS: { prefix: string; title: string }[] = [
  { prefix: "pregame ", title: "Before tip-off" }, { prefix: "live ", title: "During the game" }, { prefix: "tennis ", title: "Tennis" },
];
export function groupForecasts(preds: Predictor[]) {
  return FORECAST_GROUPS.map(g => ({ ...g, rows: preds.filter(p => p.name.startsWith(g.prefix)).sort((a, b) => a.logLoss - b.logLoss) })).filter(g => g.rows.length);
}
const signed4 = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(4)}`;
/** "0.0021 better than the price a game (plausibly −0.0040 to +0.0082): not proven yet", or null without a grade. */
export function gainWords(p: Pick<Predictor, "gain" | "range">): string | null {
  if (p.gain == null) return null;
  const head = `${Math.abs(p.gain).toFixed(4)} ${p.gain >= 0 ? "better" : "worse"} than the price a game in log loss`;
  if (!p.range) return head;
  const verdict = p.range[0] > 0 ? "the whole range is above zero, so the lead looks real" : p.range[1] < 0 ? "the whole range is below zero" : "the range includes zero, so it isn't proven yet";
  return `${head} (plausibly ${signed4(p.range[0])} to ${signed4(p.range[1])}): ${verdict}`;
}
