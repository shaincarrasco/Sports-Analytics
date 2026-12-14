// The Sportsbook's shared data layer (docs/sportsbook.md): every game the paper bot knows about as one plain shape, with
// the bot's position on it, and Polymarket's live prices for it. Since 2026-12-13, when Shain asked for the paper bots to
// feel like a sportsbook. The lobby (/book/), the game page (/book/game/) and the record (/book/record/) all read this.
//
// - loadBook reads bot.json (the same file the /bot/ page reads) and works with both v1 (today's running bot: no tennis,
//   no Polymarket tokens) and v2 (docs/bot-v2.md, plus `pm` tokens and `deuceId` per game).
// - resolveTokens / resolveMany find a game's two CLOB token ids from Gamma by slug when the snapshot has none (v1).
// - livePrices / livePricesMany read the best bid and ask straight from Polymarket's public CLOB books.
// Every Polymarket request goes through one pacer: at most about one request a second for the whole page, with a growing
// pause after errors. Nothing is ever sent to Polymarket but slugs and token ids; no orders exist anywhere in this repo.
import { CLOB, GAMMA, compactBook, compactEvent, type PmBook, type PmEvent } from "../../scripts/lib/polymarket.mjs";
import { fetchMarket } from "@/app/bot/wallet";

export type BookSide = "home" | "away";
export type BotEntry = { status: "none" | "waiting" | "placed"; side: BookSide | null; usd: number | null; price: number | null; strat: string | null; why: string | null };
export type BookGame = {
  slug: string; sport: string; label: string;          // label: "Alcorn St at FGCU" | "Player A vs Player B"
  home: string; away: string; start: string; status: "upcoming" | "live" | "final";
  espnId: string | null; deuceId: string | null; tournament: string | null; level: string | null;
  tokens: [string, string] | null;                       // [home, away] CLOB token ids, null until resolved
  fair: number | null;                                   // bot's fair chance for home
  sources: Partial<Record<"pm" | "espn" | "dhr" | "book" | "model" | "deuce", number>>;
  bot: BotEntry[];
  final: { home: number; away: number } | null; result: BookSide | "void" | null;
  // Extras beyond the contract (all optional to read):
  /** Which of Polymarket's two outcomes is the home side (what the paper wallet records), null when unknown. */
  homeIdx: number | null;
  /** The bot's last look at the asking prices (cents as 0..1), shown until live prices arrive. */
  ask: { home: number | null; away: number | null } | null;
  /** The last score the bot saw for a game under way or just over (ESPN), null for tennis and games it doesn't hold. */
  score: { home: number; away: number; state: "pre" | "in" | "post" } | null;
  /** Tennis: the tour (ATP, WTA) when the bot or the slug says so. */
  tour: string | null;
  /** Settled games: when the bot was paid, and its profit on the game. */
  settledAt: number | null; pnl: number | null;
};
export type Book = { games: BookGame[]; bot: unknown; v: 1 | 2; at: number };
export type Quote = { bid: number | null; ask: number | null };
export type Prices = { home: Quote; away: Quote; at: number };

// NEXT_PUBLIC_BOT_URL lets a local build preview a snapshot the bot hasn't published yet (the /bot/ page reads the same).
export const BOT_URL = process.env.NEXT_PUBLIC_BOT_URL || "https://raw.githubusercontent.com/shaincarrasco/Sports-Analytics/bot-data/bot.json";
export const gameHref = (slug: string) => `/book/game/?slug=${encodeURIComponent(slug)}`;

// ---------- reading bot.json ----------

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sideOf = (v: unknown): BookSide | null => (v === "home" || v === "away" ? v : null);
const SOURCES = ["pm", "espn", "dhr", "book", "model", "deuce"] as const;

function sourcesOf(v: unknown): BookGame["sources"] {
  const out: BookGame["sources"] = {};
  if (isObj(v)) for (const k of SOURCES) { const n = num(v[k]); if (n != null) out[k] = n; }
  return out;
}
const labelOf = (g: Raw, sport: string, home: string, away: string) => str(g.game) ?? (sport === "tennis" ? `${home} vs ${away}` : `${away} at ${home}`);
const tourOf = (g: Raw, slug: string) => str(g.tour)?.toUpperCase() ?? (/^(atp|wta)-/i.exec(slug)?.[1].toUpperCase() ?? null);

/** v2 games carry `pm: {slug, tokens: [home, away], outcomes: [home, away]}`; v1 games have none. */
function tokensOf(g: Raw): [string, string] | null {
  const pm = isObj(g.pm) ? g.pm : null;
  const t = pm && Array.isArray(pm.tokens) ? pm.tokens : null;
  return t && t.length === 2 && typeof t[0] === "string" && typeof t[1] === "string" && t[0] && t[1] ? [t[0], t[1]] : null;
}

function base(g: Raw, status: BookGame["status"]): BookGame | null {
  const slug = str(g.slug), home = str(g.home), away = str(g.away), start = str(g.start);
  if (!slug || !home || !away || !start) return null;
  const sport = str(g.sport) ?? (/^(atp|wta)-/.test(slug) ? "tennis" : "cbb");
  const homeIdx = g.homeIdx === 0 || g.homeIdx === 1 ? g.homeIdx : null;
  const ask = isObj(g.ask) ? { home: num(g.ask.home), away: num(g.ask.away) } : null;
  return {
    slug, sport, label: labelOf(g, sport, home, away), home, away, start, status,
    espnId: str(g.espnId), deuceId: g.deuceId == null ? null : String(g.deuceId), tournament: str(g.tournament), level: str(g.level),
    tokens: tokensOf(g), fair: num(g.fair), sources: sourcesOf(g.sources ?? g.f), bot: [], final: null, result: null,
    homeIdx, ask: ask && (ask.home != null || ask.away != null) ? ask : null, score: null, tour: sport === "tennis" ? tourOf(g, slug) : null,
    settledAt: null, pnl: null,
  };
}

/** A plan's bet ("placed", "waiting", "planned", "none", "missed", "maybe") as the lobby's three states. */
function planEntry(b: Raw): BotEntry {
  const s = b.status === "placed" ? "placed" : b.status === "waiting" ? "waiting" : "none";
  return { status: s, side: sideOf(b.side), usd: num(b.usd), price: num(b.price), strat: str(b.strat), why: str(b.why) };
}
function scoreOf(v: unknown): BookGame["score"] {
  if (!isObj(v)) return null;
  const st = v.state === "in" || v.state === "post" || v.state === "pre" ? v.state : null, hs = num(v.hs), as = num(v.as);
  return st && hs != null && as != null ? { home: hs, away: as, state: st } : null;
}
/** Which side a fill or a waiting bid is on, from its side field or by matching the team name. */
const sideByTeam = (x: Raw, g: BookGame): BookSide | null => sideOf(x.side) ?? (x.team === g.home ? "home" : x.team === g.away ? "away" : null);

/** Every game in a bot.json snapshot (v1 or v2) as BookGames: under way, still to start, and settled. Pure; loadBook fetches. */
export function bookFromSnapshot(snap: unknown): Book {
  const s = isObj(snap) ? snap : {};
  const v: 1 | 2 = num(s.v) != null && (s.v as number) >= 2 ? 2 : 1;
  const at = num(s.at) ?? Date.now();
  const bySlug = new Map<string, BookGame>();
  const put = (g: BookGame | null) => {
    if (!g) return;
    const old = bySlug.get(g.slug);
    if (!old) { bySlug.set(g.slug, g); return; }
    // Merge: keep the richer fields from whichever list had them.
    bySlug.set(g.slug, {
      ...old,
      tokens: old.tokens ?? g.tokens, homeIdx: old.homeIdx ?? g.homeIdx, fair: old.fair ?? g.fair, ask: old.ask ?? g.ask,
      sources: Object.keys(old.sources).length ? old.sources : g.sources, espnId: old.espnId ?? g.espnId, deuceId: old.deuceId ?? g.deuceId,
      tournament: old.tournament ?? g.tournament, level: old.level ?? g.level, tour: old.tour ?? g.tour,
    });
  };

  // Games under way (bot/plan.mjs inPlay): the slip can bet on these during the game.
  for (const g of arr(s.onNow)) put(base(g, "live"));
  // Games still to start, each with the bot's plan for every strategy.
  for (const g of arr(s.upcoming)) {
    const b = base(g, "upcoming");
    if (b) { b.bot = arr(g.bets).map(planEntry); put(b); }
  }
  // Open positions and waiting bids (live.*): the bot's money on games not yet settled. These replace the plan's
  // placed/waiting entries for the same game, which describe the same money.
  const live = isObj(s.live) ? s.live : {};
  const positions = arr(live.positions), waiting = arr(live.waiting);
  const held = new Set([...positions, ...waiting].map(p => str(p.slug)).filter((x): x is string => !!x));
  for (const g of bySlug.values()) if (held.has(g.slug)) g.bot = g.bot.filter(e => e.status === "none");
  for (const p of positions) {
    const sc = scoreOf(p.live);
    put(base(p, sc?.state === "post" ? "final" : sc?.state === "in" ? "live" : "upcoming"));
    const g = bySlug.get(str(p.slug) ?? "");
    if (!g) continue;
    if (sc) { g.score = sc; if (sc.state === "post") g.status = "final"; else if (sc.state === "in") g.status = "live"; }
    for (const f of arr(p.fills)) g.bot.push({ status: "placed", side: sideByTeam(f, g), usd: num(f.cost), price: num(f.price), strat: str(f.strat), why: str(f.why) });
  }
  for (const w of waiting) {
    put(base(w, "upcoming"));
    const g = bySlug.get(str(w.slug) ?? "");
    if (!g) continue;
    g.score ??= scoreOf(w.live);
    g.bot.push({ status: "waiting", side: sideByTeam(w, g), usd: num(w.cost), price: num(w.price), strat: str(w.strat), why: str(w.why) });
  }
  // Settled games, newest first in the snapshot.
  for (const g of arr(s.games)) {
    const b = base(g, "final");
    if (!b || bySlug.has(b.slug)) continue;
    const fin = Array.isArray(g.final) && g.final.length === 2 ? g.final.map(num) : null; // [home, away]
    b.final = fin && fin[0] != null && fin[1] != null ? { home: fin[0], away: fin[1] } : null;
    b.result = g.result === "void" ? "void" : sideOf(g.result);
    b.settledAt = num(g.settledAt); b.pnl = num(g.pnl);
    b.bot = arr(g.fills).map(f => ({ status: "placed" as const, side: sideByTeam(f, b), usd: num(f.cost), price: num(f.price), strat: str(f.strat), why: str(f.why) }));
    put(b);
  }
  const order = { live: 0, upcoming: 1, final: 2 } as const;
  const games = [...bySlug.values()].sort((a, b) => order[a.status] - order[b.status] || (a.status === "final" ? Date.parse(b.start) - Date.parse(a.start) : Date.parse(a.start) - Date.parse(b.start)));
  return { games, bot: snap, v, at };
}

/** bot.json from the bot-data branch, as BookGames. Throws on a network or HTTP error. */
export async function loadBook(signal?: AbortSignal): Promise<Book> {
  const r = await fetch(BOT_URL, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return bookFromSnapshot(await r.json());
}

// ---------- pacing every Polymarket request ----------

const GAP_MS = 1000, MAX_BACKOFF_MS = 60e3;
let nextAt = 0, backoff = 0;
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  if (signal?.aborted) { rej(signal.reason ?? new DOMException("Aborted", "AbortError")); return; }
  const id = setTimeout(() => { signal?.removeEventListener("abort", stop); res(); }, ms);
  const stop = () => { clearTimeout(id); rej(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
  signal?.addEventListener("abort", stop, { once: true });
});
/**
 * Runs one Polymarket request in turn: one start a second at most for the whole page, and after an error a pause that
 * doubles (2 s, 4 s … up to a minute) until a request succeeds again.
 */
export async function paced<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const now = Date.now(), at = Math.max(now, nextAt);
  nextAt = at + GAP_MS;
  if (at > now) await sleep(at - now, signal);
  try {
    const out = await fn();
    backoff = 0;
    return out;
  } catch (e) {
    if ((e as Error)?.name !== "AbortError") { backoff = Math.min(MAX_BACKOFF_MS, backoff ? backoff * 2 : 2000); nextAt = Math.max(nextAt, Date.now() + backoff); }
    throw e;
  }
}
/** For tests: forget the pacer's state. */
export const resetPacer = () => { nextAt = 0; backoff = 0; };

// ---------- tokens ----------

export type Resolved = { tokens: [string, string]; outcomes: [string, string] };
const resolvedOf = (e: PmEvent | null): Resolved | null =>
  e && e.tokens.length === 2 && e.teams.length === 2 ? { tokens: [e.tokens[0], e.tokens[1]], outcomes: [e.teams[0], e.teams[1]] } : null;
const tokenCache = new Map<string, Resolved | null>();

/** A game's moneyline token ids and outcome names from Gamma, in Polymarket's order (see orderTokens for home/away). */
export async function resolveTokens(slug: string, signal?: AbortSignal): Promise<Resolved | null> {
  if (tokenCache.has(slug)) return tokenCache.get(slug)!;
  const r = resolvedOf(await paced(() => fetchMarket(slug, signal), signal));
  tokenCache.set(slug, r);
  return r;
}
/** Many slugs at once (Gamma takes up to 20 slug parameters a request). Slugs Polymarket doesn't list come back null. */
export async function resolveMany(slugs: string[], signal?: AbortSignal): Promise<Map<string, Resolved | null>> {
  const out = new Map<string, Resolved | null>();
  const todo = [...new Set(slugs)].filter(s => { if (tokenCache.has(s)) { out.set(s, tokenCache.get(s)!); return false; } return true; });
  for (let i = 0; i < todo.length; i += 20) {
    const part = todo.slice(i, i + 20);
    const list = await paced(async () => {
      const r = await fetch(`${GAMMA}/events?${part.map(s => `slug=${encodeURIComponent(s)}`).join("&")}`, { signal, cache: "no-store" });
      if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
      return (await r.json()) as unknown;
    }, signal);
    const found = new Map<string, Resolved | null>();
    for (const e of Array.isArray(list) ? list : []) { const c = compactEvent(e); if (c) found.set(c.slug, resolvedOf(c)); }
    for (const s of part) { const r = found.get(s) ?? null; tokenCache.set(s, r); out.set(s, r); }
  }
  return out;
}
/**
 * Resolved tokens in the game's [home, away] order, with homeIdx: the bot's homeIdx when it has one, else by name
 * (Polymarket says "Houston Cougars" where the bot says "Houston"). Null when neither settles it.
 */
/** Names compared the way scripts/lib/polymarket.mjs's norm does: lowercase letters and digits only, accents dropped. */
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
export function orderTokens(g: Pick<BookGame, "home" | "away" | "homeIdx">, r: Resolved): { tokens: [string, string]; homeIdx: number } | null {
  let i = g.homeIdx;
  if (i == null) {
    const n = r.outcomes.map(norm), h = norm(g.home), a = norm(g.away);
    const hit = (o: string, x: string) => !!x && (o === x || o.startsWith(x) || x.startsWith(o));
    const hi = n.findIndex(o => hit(o, h)), ai = n.findIndex(o => hit(o, a));
    i = hi >= 0 && hi !== ai ? hi : ai >= 0 ? 1 - ai : null;
  }
  return i === 0 || i === 1 ? { tokens: [r.tokens[i], r.tokens[1 - i]], homeIdx: i } : null;
}

// ---------- prices ----------

/** Best bid and ask for many tokens in one request per 100 (CLOB POST /books), keyed by token id. */
export async function livePricesMany(tokens: string[], signal?: AbortSignal): Promise<Map<string, PmBook>> {
  const out = new Map<string, PmBook>(), list = [...new Set(tokens)];
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    const page = await paced(async () => {
      const r = await fetch(`${CLOB}/books`, { method: "POST", signal, cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(part.map(token_id => ({ token_id }))) });
      if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
      return (await r.json()) as unknown;
    }, signal);
    for (const b of Array.isArray(page) ? page : []) if (isObj(b) && typeof b.asset_id === "string") out.set(b.asset_id, compactBook(b));
  }
  return out;
}
const quoteOf = (b: PmBook | undefined): Quote => ({ bid: b?.bid ?? null, ask: b?.ask ?? null });
/** One game's best bid and ask on each side, from [home, away] tokens. */
export async function livePrices(tokens: [string, string], signal?: AbortSignal): Promise<Prices> {
  const m = await livePricesMany(tokens, signal);
  return { home: quoteOf(m.get(tokens[0])), away: quoteOf(m.get(tokens[1])), at: Date.now() };
}
/** The same from a batch already fetched. */
export const pricesFrom = (m: Map<string, PmBook>, tokens: [string, string], at = Date.now()): Prices | null =>
  m.has(tokens[0]) || m.has(tokens[1]) ? { home: quoteOf(m.get(tokens[0])), away: quoteOf(m.get(tokens[1])), at } : null;

// ---------- small helpers every Sportsbook page shares ----------

/** Has the game started by `now` (a v1 "upcoming" game whose start has passed counts as under way until it settles)? */
export const isUnderWay = (g: Pick<BookGame, "status" | "start">, now: number) => g.status === "live" || (g.status === "upcoming" && Date.parse(g.start) <= now);
/** The bot's money on a game: what is placed and what is waiting, in dollars, and on which side. */
export function botHolding(g: Pick<BookGame, "bot">): { placed: number; waiting: number; sides: BookSide[] } {
  let placed = 0, waiting = 0;
  const sides = new Set<BookSide>();
  for (const e of g.bot) {
    if (e.status === "placed") placed += e.usd ?? 0;
    else if (e.status === "waiting") waiting += e.usd ?? 0;
    else continue;
    if (e.side) sides.add(e.side);
  }
  return { placed: Math.round(placed * 100) / 100, waiting: Math.round(waiting * 100) / 100, sides: [...sides] };
}
