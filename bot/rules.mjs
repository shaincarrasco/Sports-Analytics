// The bot's rules: what Shain can change without touching code, from the local dashboard's Settings panel or by editing
// `rules` in ~/.hoops-bot/config.json (the bot re-reads the file when it changes, no restart). Since 2026-12-13.
// Every rule is optional; a missing rule is today's behaviour, so a config.json without `rules` trades exactly as before.
// Hard bounds keep a typo from betting the bank: at most $10 a bet (the engine's cap per game, so every allowed stake can
// actually be placed), edges 0 to 50 cents, prices 1 to 99 cents, and
// unknown keys are refused rather than ignored. Pure (no clock, no network, no Node APIs): the site can import it too.

/** The most one bet may stake: the engine's limit per game (LIMITS.perGame), so a larger stake could never be placed. */
export const PER_BET_MAX = 10;
// Every sport the bot can trade (bot/sports.mjs). A sport added here defaults to on, and a config.json from before it existed
// still loads: merge() lays the defaults under whatever the file says.
export const SPORT_KEYS = ["cbb", "cwbb", "cfb", "nfl", "tennis", "nba", "nhl", "wnba", "mlb", "ncaahockey"];
export const SPORT_NAMES = { cbb: "Men's college basketball", cwbb: "Women's college basketball", cfb: "College football", nfl: "NFL", tennis: "Tennis", nba: "NBA", nhl: "NHL", wnba: "WNBA", mlb: "MLB", ncaahockey: "Men's college hockey" };
/** The sports the strategies that run in every sport trade (not live_blend, cbb only; not deuce, tennis only; not every_game). */
const EVERY_SPORT = [...SPORT_KEYS];

/** Plain names for every strategy, for the dashboard, the alerts and the site. */
export const STRATEGY_INFO = {
  maker_join: { label: "Waiting bids", plain: "Before the start, waits at the best bid on a side picked by coin flip, paying no fee; fills only if a seller comes down to it.", sports: EVERY_SPORT },
  picks: { label: "Market favourite", plain: "30 to 10 minutes before the start, backs the side Polymarket's price makes the favourite (the Picks page's pick).", sports: EVERY_SPORT },
  learner: { label: "Learning model", plain: "12 to 3 minutes before the start, backs its own chance when it beats the price plus fee; each sport's model learns from every finished game.", sports: EVERY_SPORT },
  live_blend: { label: "Live model", plain: "During men's college basketball games, backs a side when the live model (price, score, clock) beats the asking price on two looks in a row.", sports: ["cbb"] },
  deuce: { label: "Deuce tennis model", plain: "60 to 5 minutes before a tennis match, backs a player when Deuce, the site's tennis model, beats the price plus fee (not on matches where Deuce has few past results, or forecasts older than the limit below).", sports: ["tennis"] },
  every_game: { label: "Every game (retired)", plain: "Retired on 2026-12-07: a $1 control bet on games nothing else traded.", sports: ["cbb", "cwbb", "cfb", "nfl"] },
};

export const DEFAULT_RULES = Object.freeze({
  paused: false,
  sports: { cbb: true, cwbb: true, cfb: true, nfl: true, tennis: true, nba: true, nhl: true, wnba: true, mlb: true, ncaahockey: true },
  dailyLossLimit: null,
  maxOpenUsd: null,
  strategies: {
    maker_join: { on: true, usd: null, maxPerGame: null },
    picks: { on: true, usd: 2, minPrice: null, maxPrice: null },
    learner: { on: true, minEdge: 0.03, usdUnproven: 1, kelly: 0.25, maxUsd: 5 },
    live_blend: { on: true, minEdge: 0.05, usd: 1, maxTimes: 3 },
    deuce: { on: true, minEdge: 0.04, usd: 1, maxAgeHours: 18 },
  },
});

// What a null means where null is allowed: the behaviour before rules existed.
export const NULL_MEANS = { makerShares: 5, makerMaxPerGame: 1, minPrice: 0.03, maxPrice: 0.97 };

/**
 * Every rule: where it lives, its kind, its bounds and its plain label. kind: bool, usd (dollars), edge (0..0.5, shown in
 * cents), price (0.01..0.99, shown in cents), frac (0..1, shown in %), int.
 */
const S = (strat, key, kind, label, extra = {}) => ({ path: ["strategies", strat, key], group: STRATEGY_INFO[strat].label, kind, label, ...extra });
export const FIELDS = [
  { path: ["paused"], group: "Overall", kind: "bool", label: "Paused: no new bets (open bets still settle)", short: "Paused" },
  { path: ["dailyLossLimit"], group: "Overall", kind: "usd", label: "Daily loss limit: stop for the day after losing this much (Eastern time)", short: "Daily loss limit", nullable: true, nullText: "no limit", min: 1, max: 1000 },
  { path: ["maxOpenUsd"], group: "Overall", kind: "usd", label: "Most money riding at once: no new bets while this much is out", short: "Most money riding", nullable: true, nullText: "no limit", min: 1, max: 1000 },
  ...SPORT_KEYS.map(k => ({ path: ["sports", k], group: "Sports", kind: "bool", label: SPORT_NAMES[k], short: SPORT_NAMES[k] })),
  S("maker_join", "on", "bool", "On", { short: "on" }),
  S("maker_join", "usd", "usd", "Dollars per bid", { short: "dollars per bid", nullable: true, nullText: "5 shares at the bid", min: 0.5, max: PER_BET_MAX }),
  S("maker_join", "maxPerGame", "int", "Bids filled per game", { short: "bids filled per game", nullable: true, nullText: "1", min: 1, max: 5 }),
  S("picks", "on", "bool", "On", { short: "on" }),
  S("picks", "usd", "usd", "Stake per bet", { short: "stake", min: 0.5, max: PER_BET_MAX }),
  S("picks", "minPrice", "price", "Skip favourites priced under", { short: "lowest price", nullable: true, nullText: "3¢" }),
  S("picks", "maxPrice", "price", "Skip favourites priced over", { short: "highest price", nullable: true, nullText: "97¢" }),
  S("learner", "on", "bool", "On", { short: "on" }),
  S("learner", "minEdge", "edge", "Minimum edge over the price plus fee", { short: "minimum edge" }),
  S("learner", "usdUnproven", "usd", "Stake while the model is unproven", { short: "stake while unproven", min: 0.5, max: PER_BET_MAX }),
  S("learner", "kelly", "frac", "Share of the Kelly stake once proven (a standard sizing rule)", { short: "share of Kelly", min: 0, max: 1 }),
  S("learner", "maxUsd", "usd", "Largest stake once proven", { short: "largest stake", min: 0.5, max: PER_BET_MAX }),
  S("live_blend", "on", "bool", "On", { short: "on" }),
  S("live_blend", "minEdge", "edge", "Minimum edge over the asking price", { short: "minimum edge" }),
  S("live_blend", "usd", "usd", "Stake per bet", { short: "stake", min: 0.5, max: PER_BET_MAX }),
  S("live_blend", "maxTimes", "int", "Bets per game", { short: "bets per game", min: 1, max: 10 }),
  S("deuce", "on", "bool", "On", { short: "on" }),
  S("deuce", "minEdge", "edge", "Minimum edge over the price plus fee", { short: "minimum edge" }),
  S("deuce", "usd", "usd", "Stake per bet", { short: "stake", min: 0.5, max: PER_BET_MAX }),
  S("deuce", "maxAgeHours", "int", "Ignore Deuce forecasts older than this many hours", { short: "ignore forecasts older than (hours)", min: 1, max: 48 }),
];
const BOUNDS = { usd: [0.5, PER_BET_MAX], edge: [0, 0.5], price: [0.01, 0.99], frac: [0, 1], int: [1, 10] };

const get = (o, path) => path.reduce((v, k) => (v == null ? undefined : v[k]), o);
const clone = o => JSON.parse(JSON.stringify(o));
const isObj = v => v != null && typeof v === "object" && !Array.isArray(v);

/**
 * Check a `rules` object (any subset of DEFAULT_RULES). Returns { ok, errors }: unknown keys, wrong types and values
 * outside the hard bounds are errors, in plain words.
 */
export function validate(input) {
  const errors = [];
  if (input == null) return { ok: true, errors };
  if (!isObj(input)) return { ok: false, errors: ["Rules must be an object."] };
  const walk = (val, def, at) => {
    for (const k of Object.keys(val)) {
      const path = [...at, k], name = path.join(".");
      if (!Object.prototype.hasOwnProperty.call(def, k)) { errors.push(`Unknown rule "${name}".`); continue; }
      if (isObj(def[k])) { if (!isObj(val[k])) errors.push(`"${name}" must be an object.`); else walk(val[k], def[k], path); continue; }
      const f = FIELDS.find(x => x.path.join(".") === name), v = val[k];
      if (!f) { errors.push(`Unknown rule "${name}".`); continue; }
      if (v === null) { if (!f.nullable) errors.push(`${f.group}: ${f.short} can't be empty.`); continue; }
      if (f.kind === "bool") { if (typeof v !== "boolean") errors.push(`${f.group}: ${f.short} must be true or false.`); continue; }
      if (typeof v !== "number" || !Number.isFinite(v)) { errors.push(`${f.group}: ${f.short} must be a number.`); continue; }
      const [lo, hi] = [f.min ?? BOUNDS[f.kind][0], f.max ?? BOUNDS[f.kind][1]];
      if (f.kind === "int" && !Number.isInteger(v)) errors.push(`${f.group}: ${f.short} must be a whole number.`);
      else if (v < lo - 1e-9 || v > hi + 1e-9) errors.push(`${f.group}: ${f.short} must be between ${fmt(f, lo)} and ${fmt(f, hi)}.`);
    }
  };
  walk(input, DEFAULT_RULES, []);
  if (!errors.length) {
    const m = merge(input), p = m.strategies.picks;
    if (p.minPrice != null && p.maxPrice != null && p.minPrice > p.maxPrice) errors.push("Market favourite: the lowest price must be under the highest.");
  }
  return { ok: !errors.length, errors };
}

/** The full rules: `input` laid over the defaults (input is assumed valid; unknown keys are dropped). */
export function merge(input) {
  const out = clone(DEFAULT_RULES);
  const lay = (dst, src) => { if (!isObj(src)) return; for (const k of Object.keys(dst)) if (k in src) { if (isObj(dst[k])) lay(dst[k], src[k]); else dst[k] = src[k]; } };
  lay(out, input);
  return out;
}

/** A stable short id for a set of rules: the same rules give the same id on every machine, whatever the key order. */
export function version(rules) {
  const canon = v => (isObj(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v));
  const s = canon(merge(rules));
  // Two 32-bit FNV-1a hashes with different seeds: 16 hex digits, no Node or browser crypto needed.
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 13); }
  return ((a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0")).slice(0, 12);
}

/** One value as the dashboard and the change log show it. */
export function fmt(f, v) {
  if (v == null) return f.nullText ?? "none";
  if (f.kind === "bool") return f.path[0] === "paused" ? (v ? "yes" : "no") : v ? "on" : "off";
  if (f.kind === "usd") return `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
  if (f.kind === "edge" || f.kind === "price") return `${Math.round(v * 1000) / 10}¢`;
  if (f.kind === "frac") return `${Math.round(v * 100)}%`;
  return String(v);
}

/** What changed from rules a to rules b, one plain line per rule: "Learning model: minimum edge over the price plus fee 3¢ → 5¢". */
export function diff(a, b) {
  const A = merge(a), B = merge(b), out = [];
  for (const f of FIELDS) {
    const x = get(A, f.path), y = get(B, f.path);
    if (x === y) continue;
    const name = f.group === "Overall" || f.group === "Sports" ? `${f.short}:` : f.path.at(-1) === "on" ? `${f.group}:` : `${f.group}: ${f.short}`;
    out.push(`${name} ${fmt(f, x)} → ${fmt(f, y)}`);
  }
  return out;
}

/** The numbers the engine uses, with every null turned into what it means. Cached per rules object. */
const cache = new WeakMap();
export function resolve(rules = DEFAULT_RULES) {
  if (cache.has(rules)) return cache.get(rules);
  const r = merge(rules), s = r.strategies;
  const out = {
    paused: r.paused, sports: r.sports, dailyLossLimit: r.dailyLossLimit, maxOpenUsd: r.maxOpenUsd,
    on: Object.fromEntries(Object.keys(s).map(k => [k, s[k].on])),
    maker: { usd: s.maker_join.usd, maxPerGame: s.maker_join.maxPerGame ?? NULL_MEANS.makerMaxPerGame },
    picks: { usd: s.picks.usd, minPrice: s.picks.minPrice ?? NULL_MEANS.minPrice, maxPrice: s.picks.maxPrice ?? NULL_MEANS.maxPrice },
    learner: { minEdge: s.learner.minEdge, unprovenUsd: s.learner.usdUnproven, kelly: s.learner.kelly, maxUsd: s.learner.maxUsd },
    live_blend: { minEdge: s.live_blend.minEdge, usd: s.live_blend.usd, maxTimes: s.live_blend.maxTimes },
    deuce: { minEdge: s.deuce.minEdge, usd: s.deuce.usd, maxAgeHours: s.deuce.maxAgeHours },
  };
  cache.set(rules, out);
  return out;
}

const etDay = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
/** Profit and loss of the games settled since midnight Eastern (negative is a loss). */
export function settledToday(state, now) {
  const day = etDay(now);
  return Math.round(Object.values(state.games).reduce((s, g) => s + (g.status === "settled" && g.fills.length && g.settledAt != null && etDay(g.settledAt) === day ? g.pnl ?? 0 : 0), 0) * 1e4) / 1e4;
}
/** Money riding: spent on games not yet paid out, plus bids and orders waiting. */
export function riding(state) {
  return Object.values(state.games).reduce((s, g) => s + (g.status === "watch" ? g.spent + (g.resting ? g.resting.shares * g.resting.price : 0) + (g.pending ? g.pending.usd : 0) : 0), 0);
}

/**
 * Whether new bets are stopped right now, and why, in plain words: { reason, kind } or null. kind is paused, loss or open.
 * paused stops everything new; loss stops for the rest of the Eastern day; open stops while the money riding is at the cap.
 */
export function gate(state, rules, now) {
  const r = merge(rules);
  if (r.paused) return { kind: "paused", reason: "paused in the rules" };
  if (r.dailyLossLimit != null) { const pnl = settledToday(state, now); if (-pnl >= r.dailyLossLimit - 1e-9) return { kind: "loss", reason: `daily loss limit reached (lost $${(-pnl).toFixed(2)} today, limit $${r.dailyLossLimit})` }; }
  if (r.maxOpenUsd != null) { const out = riding(state); if (out >= r.maxOpenUsd - 1e-9) return { kind: "open", reason: `most money riding reached ($${out.toFixed(2)} out, limit $${r.maxOpenUsd})` }; }
  return null;
}
