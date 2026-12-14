// The Sportsbook game page's data (docs/sportsbook.md, /book/game/?slug=): everything bot.json says about one game, as
// plain shapes the page's blocks draw. Since 2026-12-13, when Shain asked for graphs and charts for every game and for the
// bot's plan to read like a sportsbook's. Pure functions only (no fetch, no clock): game-view.tsx fetches and ticks.
//
// bot.json comes in two shapes while the bot on Shain's machine catches up (docs/bot-v2.md): v1 has no tennis, no `pm`
// tokens and no `strategies`; v2 adds them. Every function here reads both and treats a missing field as null.

export type Side = "home" | "away";
export type SourceKey = "pm" | "espn" | "dhr" | "book" | "model" | "deuce";
export type Point = [number, number];

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sideOf = (v: unknown): Side | null => (v === "home" || v === "away" ? v : null);

// ---------- the forecasters ----------

/** Every forecaster a game can carry, in display order, with what it is in one plain line. */
export const SOURCE_INFO: { key: SourceKey; name: string; what: string }[] = [
  { key: "pm", name: "Polymarket", what: "The market's price: what traders pay for a share that pays $1 if the side wins." },
  { key: "espn", name: "ESPN's model", what: "ESPN's own matchup predictor (BPI for basketball, FPI for football)." },
  { key: "book", name: "DraftKings", what: "The sportsbook's moneyline odds with its cut taken out." },
  { key: "dhr", name: "DHR", what: "This site's team ratings turned into a chance for this game." },
  { key: "model", name: "Learning model", what: "The bot's model for this sport: it learns from every finished game how far to trust the others over the price." },
  { key: "deuce", name: "Deuce", what: "Baseline's tennis model: ratings by surface, form, fatigue and head-to-head." },
];
export const sourceName = (k: SourceKey) => SOURCE_INFO.find(s => s.key === k)?.name ?? k;

export type SourceRow = { key: SourceKey; name: string; what: string; home: number; diff: number | null };
/**
 * The forecasters a game has, each with its chance for the home side and how far it sits from Polymarket's
 * (points of chance, + when it likes the home side more than the market does). Missing forecasters are left out.
 */
export function sourceRows(sources: Partial<Record<SourceKey, number | null>>): SourceRow[] {
  const pm = sources.pm ?? null;
  return SOURCE_INFO.flatMap(s => {
    const p = sources[s.key];
    if (p == null || !Number.isFinite(p)) return [];
    return [{ ...s, home: p, diff: s.key === "pm" || pm == null ? null : Math.round((p - pm) * 1000) / 1000 }];
  });
}

/** Both sides' chances as whole percents that add up to 100 ("52%", "48%"), with <1% and >99% at the ends. */
export function pctPair(home: number): [string, string] {
  const h = Math.round(home * 100);
  const f = (p: number, raw: number) => (raw > 0 && p === 0 ? "<1%" : raw < 1 && p === 100 ? ">99%" : `${p}%`);
  return [f(h, home), f(100 - h, 1 - home)];
}

// ---------- the game in bot.json ----------

export type PlanBet = {
  strat: string; status: "placed" | "waiting" | "planned" | "none" | "missed" | "maybe";
  side: Side | null; team: string | null; price: number | null; usd: number | null; pays: number | null;
  chance: number | null; edge: number | null; at: number | null; until: number | null; why: string;
};
/** Money the bot has put on the game: an open position's fill, a settled game's fill, or a bid waiting to fill. */
export type BotFill = {
  strat: string; side: Side | null; team: string; price: number; cost: number;
  /** When it filled (ms), null for a waiting bid. */
  t: number | null; phase: "pre" | "live" | null;
  /** What it pays if the side wins, and the settled profit (null until settled). */
  pays: number | null; pnl: number | null;
  status: "waiting" | "open" | "won" | "lost" | "void"; why: string;
};
export type GameDetail = {
  slug: string; sport: string; home: string; away: string; start: string; espnId: string | null; deuceId: string | null;
  /** Which of Polymarket's two outcomes is the home side, null when the snapshot doesn't say. */
  homeIdx: number | null;
  /** [home, away] CLOB token ids when the snapshot has them (v2), else null. */
  tokens: [string, string] | null;
  /** The bot's own looks at the price: [time ms, home chance, home lead or null]. */
  path: [number, number, number | null][];
  plan: PlanBet[]; skip: string | null; fair: number | null; ask: { home: number | null; away: number | null } | null;
  sources: Partial<Record<SourceKey, number>>;
  fills: BotFill[];
  /** The snapshot's score for a game under way (ESPN), and a settled game's final [home, away]. */
  score: { state: "pre" | "in" | "post"; period: number | null; clock: number | null; home: number; away: number } | null;
  final: { home: number; away: number } | null;
  result: Side | "void" | null; settledAt: number | null; pnl: number | null;
  /** The raw settled game, for bot/story.mjs. */
  settled: Raw | null;
  where: ("upcoming" | "onNow" | "position" | "waiting" | "games")[];
};

function planBet(b: Raw): PlanBet {
  const s = b.status;
  const status = s === "placed" || s === "waiting" || s === "planned" || s === "missed" || s === "maybe" ? s : "none";
  return {
    strat: str(b.strat) ?? "?", status, side: sideOf(b.side), team: str(b.team), price: num(b.price), usd: num(b.usd), pays: num(b.pays),
    chance: num(b.chance), edge: num(b.edge), at: num(b.at), until: num(b.until), why: str(b.why) ?? "",
  };
}
const sideByTeam = (x: Raw, home: string, away: string): Side | null => sideOf(x.side) ?? (x.team === home ? "home" : x.team === away ? "away" : null);
function sourcesOf(v: unknown, lp?: unknown): Partial<Record<SourceKey, number>> {
  const out: Partial<Record<SourceKey, number>> = {};
  if (isObj(v)) for (const s of SOURCE_INFO) { const n = num(v[s.key]); if (n != null) out[s.key] = n; }
  const l = num(lp);
  if (l != null && out.model == null) out.model = l;
  return out;
}
function pathOf(v: unknown): GameDetail["path"] {
  if (!Array.isArray(v)) return [];
  return v.flatMap(p => (Array.isArray(p) && num(p[0]) != null && num(p[1]) != null ? [[p[0] as number, p[1] as number, num(p[2])] as [number, number, number | null]] : []))
    .sort((a, b) => a[0] - b[0]);
}
function tokensOf(g: Raw): [string, string] | null {
  const pm = isObj(g.pm) ? g.pm : null, t = pm && Array.isArray(pm.tokens) ? pm.tokens : null;
  return t && t.length === 2 && typeof t[0] === "string" && typeof t[1] === "string" && t[0] && t[1] ? [t[0], t[1]] : null;
}

/** Everything one bot.json snapshot (v1 or v2) holds about one game, or null when the bot never saw it. */
export function gameDetail(snap: unknown, slug: string): GameDetail | null {
  const s = isObj(snap) ? snap : {};
  const live = isObj(s.live) ? s.live : {};
  const lists: [GameDetail["where"][number], Raw[]][] = [
    ["upcoming", arr(s.upcoming)], ["onNow", arr(s.onNow)], ["position", arr(live.positions)], ["waiting", arr(live.waiting)], ["games", arr(s.games)],
  ];
  const hits = lists.flatMap(([w, xs]) => xs.filter(x => x.slug === slug).map(x => [w, x] as const));
  if (!hits.length) return null;
  const first = hits[0][1];
  const home = str(first.home) ?? "Home", away = str(first.away) ?? "Away";
  const pick = <T,>(f: (x: Raw) => T | null) => { for (const [, x] of hits) { const v = f(x); if (v != null) return v; } return null; };
  const d: GameDetail = {
    slug, sport: pick(x => str(x.sport)) ?? (/^(atp|wta)-/.test(slug) ? "tennis" : "cbb"), home, away, start: pick(x => str(x.start)) ?? new Date(0).toISOString(),
    espnId: pick(x => str(x.espnId)), deuceId: pick(x => (x.deuceId == null ? null : String(x.deuceId))),
    homeIdx: pick(x => (x.homeIdx === 0 || x.homeIdx === 1 ? (x.homeIdx as number) : null)), tokens: pick(tokensOf),
    path: [], plan: [], skip: null, fair: pick(x => num(x.fair)), ask: null, sources: {}, fills: [], score: null, final: null,
    result: null, settledAt: null, pnl: null, settled: null, where: [...new Set(hits.map(h => h[0]))],
  };
  for (const [w, x] of hits) {
    const p = pathOf(x.path);
    if (p.length > d.path.length) d.path = p;
    if (w === "upcoming") {
      d.plan = arr(x.bets).map(planBet); d.skip = str(x.skip);
      d.ask = isObj(x.ask) ? { home: num(x.ask.home), away: num(x.ask.away) } : null;
      d.sources = { ...sourcesOf(x.sources), ...d.sources };
    }
    if (w === "position") {
      const sc = isObj(x.live) ? x.live : null;
      if (sc && num(sc.hs) != null && num(sc.as) != null && (sc.state === "pre" || sc.state === "in" || sc.state === "post")) {
        d.score = { state: sc.state, period: num(sc.period), clock: num(sc.clock), home: sc.hs as number, away: sc.as as number };
      }
      for (const f of arr(x.fills)) {
        const side = sideByTeam(f, home, away);
        d.fills.push({ strat: str(f.strat) ?? "?", side, team: str(f.team) ?? (side ? (side === "home" ? home : away) : "?"), price: num(f.price) ?? 0, cost: num(f.cost) ?? 0, t: num(f.t), phase: f.phase === "live" ? "live" : f.phase === "pre" ? "pre" : null, pays: num(f.payout), pnl: null, status: "open", why: str(f.why) ?? "" });
      }
    }
    if (w === "waiting") {
      const side = sideByTeam(x, home, away);
      d.fills.push({ strat: str(x.strat) ?? "?", side, team: str(x.team) ?? "?", price: num(x.price) ?? 0, cost: num(x.cost) ?? 0, t: null, phase: "pre", pays: num(x.payout), pnl: null, status: "waiting", why: str(x.why) ?? "" });
    }
    if (w === "games" && !d.settled) {
      d.settled = x;
      d.result = x.result === "void" ? "void" : sideOf(x.result);
      d.settledAt = num(x.settledAt); d.pnl = num(x.pnl);
      const fin = Array.isArray(x.final) && x.final.length === 2 ? x.final.map(num) : null; // [home, away]
      d.final = fin && fin[0] != null && fin[1] != null ? { home: fin[0], away: fin[1] } : null;
      if (!Object.keys(d.sources).length) d.sources = sourcesOf(x.f, x.lp);
      // A settled game's fills replace any open ones the snapshot still lists for it.
      d.fills = arr(x.fills).map(f => {
        const side = sideByTeam(f, home, away), cost = num(f.cost) ?? 0, pnl = num(f.pnl), price = num(f.price) ?? 0;
        const status: BotFill["status"] = d.result === "void" ? "void" : side && d.result ? (side === d.result ? "won" : "lost") : pnl == null ? "open" : pnl > 0 ? "won" : "lost";
        return { strat: str(f.strat) ?? "?", side, team: str(f.team) ?? "?", price, cost, t: num(f.t), phase: f.phase === "live" ? "live" : f.phase === "pre" ? "pre" : null, pays: price > 0 ? Math.round((cost / price) * 100) / 100 : null, pnl, status, why: str(f.why) ?? "" };
      });
    }
  }
  return d;
}

// ---------- the bot's strategies for this game ----------

export type StrategyInfo = { key: string; label: string; plain?: string; on?: boolean; sports?: string[] };
/** Which sports each strategy plays when the snapshot doesn't say (v1): docs/bot-v2.md. */
const FALLBACK_SPORTS: Record<string, string[] | "all"> = {
  picks: "all", learner: ["cbb", "cwbb", "cfb", "nfl"], deuce: ["tennis"], live_blend: ["cbb"], maker_join: ["cbb", "cwbb", "cfb", "nfl"], every_game: [],
};
export const STRAT_ORDER = ["picks", "learner", "deuce", "live_blend", "maker_join", "every_game"];

export type StrategyRow = { key: string; on: boolean | null; plan: PlanBet[]; fills: BotFill[] };
/**
 * One row per strategy that plays this sport (or touched this game), in the site's usual order: what it plans, what it
 * has bought or is bidding, and whether it is switched on (v2 only; null when the snapshot doesn't say).
 */
export function strategyRows(d: Pick<GameDetail, "sport" | "plan" | "fills">, strategies: StrategyInfo[] | null | undefined): StrategyRow[] {
  const plays = (k: string) => {
    const s = strategies?.find(x => x.key === k);
    if (s?.sports) return s.sports.includes(d.sport);
    const f = FALLBACK_SPORTS[k];
    return f === "all" || (Array.isArray(f) && f.includes(d.sport));
  };
  const keys = new Set<string>([...(strategies?.map(s => s.key) ?? STRAT_ORDER)].filter(plays));
  for (const b of d.plan) keys.add(b.strat);
  for (const f of d.fills) keys.add(f.strat);
  const rank = (k: string) => { const i = STRAT_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  return [...keys].sort((a, b) => rank(a) - rank(b)).map(k => ({
    key: k, on: strategies?.find(s => s.key === k)?.on ?? null,
    plan: d.plan.filter(b => b.strat === k), fills: d.fills.filter(f => f.strat === k),
  }));
}

// ---------- Polymarket's price history ----------

/**
 * The window to ask Polymarket's price history for (data-api.polymarket.com/v2/prices-history, epoch seconds): from a
 * day and a half before the start up to now, or up to the settle for a finished game. Explicit ranges may span 15 days
 * at most; 10-minute buckets are kept 60 days, so older games ask for 3-hour buckets and fall back to the bot's path.
 */
export function historyWindow(startIso: string, now: number, endMs: number | null): { start: number; end: number; bucket: number } {
  const startMs = Date.parse(startIso);
  const end = Math.min(now, endMs ?? Math.max(now, startMs + 8 * 3600e3));
  const from = Math.max(Math.min(startMs - 36 * 3600e3, end - 6 * 3600e3), end - 14.5 * 86400e3);
  const span = end - from, old = now - end > 55 * 86400e3;
  return { start: Math.floor(from / 1000), end: Math.ceil(end / 1000), bucket: old ? 10800 : span > 3 * 86400e3 ? 1800 : 600 };
}
/** Polymarket's price-history rows as [ms, chance] points, oldest first, prices clamped to 0..1. */
export function historyPoints(rows: unknown): Point[] {
  const list = isObj(rows) && Array.isArray(rows.data) ? rows.data : Array.isArray(rows) ? rows : isObj(rows) && Array.isArray(rows.history) ? rows.history : [];
  const out = new Map<number, number>();
  for (const r of list) {
    if (!isObj(r)) continue;
    const t = num(r.timestamp) ?? num(r.t), p = num(r.price) ?? num(r.p);
    if (t == null || p == null) continue;
    out.set(t < 1e12 ? t * 1000 : t, Math.min(1, Math.max(0, p)));
  }
  return [...out].sort((a, b) => a[0] - b[0]);
}
/** The bot's path as home-chance points. */
export const pathPoints = (path: GameDetail["path"]): Point[] => path.map(([t, p]) => [t, p]);

// ---------- names: Polymarket outcomes and Deuce players ----------

/** Lowercase, accents stripped, punctuation to spaces, tokens sorted: the bot's (and Deuce's) name rule. */
export const nameKey = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean).sort().join(" ");
const squash = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/**
 * Which of Polymarket's two outcomes is the home side, by name (Polymarket says "Houston Cougars" where the bot says
 * "Houston"). Null when the names don't settle it.
 */
export function homeIdxByName(outcomes: string[], home: string, away: string): number | null {
  if (outcomes.length !== 2) return null;
  const n = outcomes.map(squash), h = squash(home), a = squash(away);
  const hit = (o: string, x: string) => !!x && (o === x || o.startsWith(x) || x.startsWith(o));
  const hi = n.findIndex(o => hit(o, h)), ai = n.findIndex(o => hit(o, a));
  if (hi >= 0 && hi !== ai) return hi;
  if (ai >= 0) return 1 - ai;
  return null;
}

export type DeuceMatch = {
  id: string; date: string; status: string; tour: string; level: string | null; tournament: string; surface: string | null; round: string | null;
  score: string | null; winner: string | null; p1: { name: string }; p2: { name: string }; p1_prob: number | null; p2_prob: number | null; low_data: boolean; brief?: boolean;
};
/**
 * The Deuce match for a Polymarket one: the bot's deuceId when it has one, else the same two players (name rule above)
 * within 36 hours of the start. Also says which Deuce player is in the home slot.
 */
export function findDeuce(matches: DeuceMatch[], g: { deuceId: string | null; home: string; away: string; start: string }): { m: DeuceMatch; homeIs: "p1" | "p2" } | null {
  const hk = nameKey(g.home), ak = nameKey(g.away);
  const orient = (m: DeuceMatch) => (nameKey(m.p1.name) === hk || nameKey(m.p2.name) === ak ? "p1" : nameKey(m.p2.name) === hk || nameKey(m.p1.name) === ak ? "p2" : null);
  if (g.deuceId) {
    const m = matches.find(x => String(x.id) === String(g.deuceId));
    if (m) return { m, homeIs: orient(m) ?? "p1" };
  }
  const t = Date.parse(g.start);
  for (const m of matches) {
    if (Math.abs(Date.parse(m.date) - t) > 36 * 3600e3) continue;
    const o = orient(m);
    if (o && ((o === "p1" && nameKey(m.p2.name) === ak) || (o === "p2" && nameKey(m.p1.name) === ak))) return { m, homeIs: o };
  }
  return null;
}

// ---------- status ----------

export type Phase = "upcoming" | "live" | "over" | "final";
/**
 * Where the game stands: settled (the bot was paid), over (ESPN or Polymarket says it ended, payout pending), live
 * (started), or upcoming.
 */
export function phaseOf(d: Pick<GameDetail, "start" | "settledAt" | "result">, now: number, espn: "pre" | "in" | "post" | null, pmEnded = false): Phase {
  if (d.settledAt != null || d.result != null) return "final";
  if (espn === "post" || pmEnded) return "over";
  if (espn === "in" || Date.parse(d.start) <= now) return "live";
  return "upcoming";
}

/** Eastern date of a start, "YYYY-MM-DD": the day ESPN's scoreboard and the site's games files are keyed by. */
export const etDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(iso));
