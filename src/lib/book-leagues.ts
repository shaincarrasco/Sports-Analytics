// Any league on the Sportsbook (docs/sportsbook.md, "Every league"): since 2026-12-18, when Shain asked for the building
// blocks to be applied to every sport so the site is his main betting tool. The lobby used to show only the games the
// paper bot watches (bot.json). Now any league Polymarket lists (scripts/lib/leagues.mjs) can be put on the board: its
// games come straight from Polymarket's public Gamma API through the page's pacer, and merge with the bot's games by slug
// so the bot's plans and money still show where it has them. Read-only, no key, no orders.
import { GAMMA, compactEvent, type PmEvent } from "../../scripts/lib/polymarket.mjs";
import { FEATURED, leagueOf, leagueOfSlug, type League } from "../../scripts/lib/leagues.mjs";
import { paced } from "./pm-pace";
import type { BookGame } from "./book-data";

/** How far ahead the board looks for a league's games. */
export const AHEAD_MS = 4 * 24 * 3600e3;
/** A game is left on the board this long after its start while Polymarket still lists it open (it may be under way). */
export const BEHIND_MS = 6 * 3600e3;
/** Leagues on the tab row until the reader picks their own (localStorage PIN_KEY). Off-season ones simply show 0 games. */
export const DEFAULT_PINS = ["nfl", "nba", "cbb", "nhl", "cfb", "cwbb", "epl", "ucl", "atp", "wta"];
export const PIN_KEY = "book-leagues";

/**
 * The league a board game belongs to, for the tabs: its sport, except the paper bot's "tennis", which covers both tours
 * and is split by the slug's "atp-" or "wta-" (the ATP when the slug says neither).
 */
export function leagueKeyOf(g: Pick<BookGame, "sport" | "slug">): string {
  if (g.sport !== "tennis") return g.sport;
  const l = leagueOfSlug(g.slug);
  return l?.id === "wta" ? "wta" : "atp";
}
/** Does a board game belong to the chosen tab? "tennis" (an old shared link) still means both tours. */
export const inLeague = (g: Pick<BookGame, "sport" | "slug">, id: string) => (id === "tennis" ? g.sport === "tennis" || ["atp", "wta"].includes(leagueKeyOf(g)) : leagueKeyOf(g) === id);

/** Which side a league names first: "away" in US leagues ("Bulls at Hornets"), home elsewhere and for tennis ("A vs B"). */
export const awayFirst = (sport: string) => sport !== "tennis" && (leagueOf(sport)?.ordering ?? "away") === "away";
/** A game's name the league's way: "Bulls at Hornets", or "Aston Villa vs Leeds" where the home side is named first. */
export const matchLabel = (sport: string, home: string, away: string) => (awayFirst(sport) ? `${away} at ${home}` : `${home} vs ${away}`);

/** Polymarket's long club names, trimmed for cards: "Aston Villa FC" → "Aston Villa", "AFC Bournemouth" → "Bournemouth". */
export const shortTeam = (s: string) => s.replace(/\s+(FC|CF|SC|AFC|SK|FK|BK|AC)$/i, "").replace(/^(AFC|FC|CF|AC|SC|FK|SK)\s+/i, "").trim() || s;

/** One Polymarket game as a board game, or null when it is over. Pure. */
export function gameFromEvent(l: League, ev: PmEvent, now: number): BookGame | null {
  if (ev.closed || ev.ended || ev.teams.length !== 2 || ev.tokens.length !== 2) return null;
  const t = Date.parse(ev.start);
  if (!Number.isFinite(t) || t < now - BEHIND_MS || t > now + AHEAD_MS) return null;
  const homeIdx = l.ordering === "away" ? 1 : 0;
  const home = shortTeam(ev.teams[homeIdx]), away = shortTeam(ev.teams[1 - homeIdx]);
  const px = (i: number) => (Number.isFinite(ev.prices[i]) && ev.prices[i] > 0 && ev.prices[i] < 1 ? ev.prices[i] : null);
  const tennis = l.group === "Tennis";
  return {
    slug: ev.slug, sport: l.id, label: matchLabel(l.id, home, away), home, away, start: ev.start,
    status: ev.live || t <= now ? "live" : "upcoming",
    espnId: null, deuceId: null, tournament: null, level: null,
    tokens: [ev.tokens[homeIdx], ev.tokens[1 - homeIdx]], drawToken: ev.draw?.token ?? null,
    fair: null, sources: {}, bot: [], final: null, result: null, homeIdx,
    // Polymarket's last prices, shown greyed until the live order books load.
    ask: px(homeIdx) != null || px(1 - homeIdx) != null ? { home: px(homeIdx), away: px(1 - homeIdx) } : null,
    score: null, tour: tennis ? l.id.toUpperCase() : null, settledAt: null, pnl: null,
  };
}

/** A league's games for the next few days, soonest first: at most 3 pages of 50 Polymarket events. */
export async function fetchLeague(l: League, now: number, signal?: AbortSignal): Promise<BookGame[]> {
  const out = new Map<string, BookGame>(), since = new Date(now - BEHIND_MS).toISOString();
  for (let offset = 0; offset < 150; offset += 50) {
    const page = await paced(async () => {
      const r = await fetch(`${GAMMA}/events?series_id=${l.series}&closed=false&limit=50&offset=${offset}&order=startTime&ascending=true&end_date_min=${encodeURIComponent(since)}`, { signal, cache: "no-store" });
      if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
      return (await r.json()) as unknown;
    }, signal);
    const list = Array.isArray(page) ? page : [];
    for (const e of list) { const ev = compactEvent(e); const g = ev && gameFromEvent(l, ev, now); if (g) out.set(g.slug, g); }
    const last = Date.parse((list.at(-1) as { startTime?: string } | undefined)?.startTime ?? "");
    if (list.length < 50 || !(last <= now + AHEAD_MS)) break;
  }
  return [...out.values()];
}

/**
 * The bot's games and Polymarket's, one per slug: the bot's entry wins (its plan, money and forecasters), filled in with
 * Polymarket's tokens and draw where the bot has none. Pure.
 */
export function mergeGames(bot: BookGame[], pm: BookGame[]): BookGame[] {
  const by = new Map(bot.map(g => [g.slug, g]));
  for (const p of pm) {
    const b = by.get(p.slug);
    if (!b) { by.set(p.slug, p); continue; }
    // The bot's homeIdx (from ESPN) can differ from the league's naming order, e.g. at a neutral site: then flip.
    const same = b.homeIdx == null || b.homeIdx === p.homeIdx;
    const tokens = b.tokens ?? (p.tokens ? (same ? p.tokens : [p.tokens[1], p.tokens[0]] as [string, string]) : null);
    by.set(p.slug, { ...b, tokens, homeIdx: b.homeIdx ?? p.homeIdx, drawToken: b.drawToken ?? p.drawToken, ask: b.ask ?? (same ? p.ask : p.ask && { home: p.ask.away, away: p.ask.home }) });
  }
  return [...by.values()];
}

/** The reader's pinned leagues from storage (known game leagues only, in their order), or the defaults. */
export function readPins(raw: string | null): string[] {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (Array.isArray(v)) { const ok = [...new Set(v.filter((x): x is string => typeof x === "string" && leagueOf(x)?.kind === "games"))]; if (ok.length || v.length === 0) return ok.slice(0, 24); }
  } catch { /* fall through */ }
  return DEFAULT_PINS.filter(id => leagueOf(id));
}
/** Pin or unpin a league, keeping the featured order for new pins. */
export function togglePin(pins: string[], id: string): string[] {
  if (pins.includes(id)) return pins.filter(p => p !== id);
  const rank = (x: string) => { const i = FEATURED.indexOf(x); return i < 0 ? 1e3 : i; };
  return [...pins, id].sort((a, b) => rank(a) - rank(b));
}
