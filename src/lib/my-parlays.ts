// Your own parlays, followed live. Each leg points at an ESPN event, and scores come from ESPN's public scoreboards
// (they send Access-Control-Allow-Origin: *). Nothing leaves the browser: saved parlays live in localStorage, and a share
// link carries one parlay in the URL fragment (#p=...), which browsers never send to a server.
// Pure functions only; the page keeps the storage and polling (src/app/my-parlays/).

export type LeagueKey = "cbb" | "wcbb" | "nba" | "nfl" | "cfb" | "epl" | "efl" | "ucl";
export const LEAGUES: Record<LeagueKey, { label: string; path: string; query: string; soccer?: boolean }> = {
  cbb: { label: "Men's college basketball", path: "basketball/mens-college-basketball", query: "groups=50&limit=400" },
  wcbb: { label: "Women's college basketball", path: "basketball/womens-college-basketball", query: "groups=50&limit=400" },
  nba: { label: "NBA", path: "basketball/nba", query: "" },
  nfl: { label: "NFL", path: "football/nfl", query: "" },
  cfb: { label: "College football", path: "football/college-football", query: "groups=80&limit=300" },
  epl: { label: "Premier League", path: "soccer/eng.1", query: "", soccer: true },
  efl: { label: "Carabao Cup", path: "soccer/eng.league_cup", query: "", soccer: true },
  ucl: { label: "Champions League", path: "soccer/uefa.champions", query: "", soccer: true },
};
const isLeague = (v: unknown): v is LeagueKey => typeof v === "string" && v in LEAGUES;

/** ESPN's scoreboard for one league on one day (YYYY-MM-DD, US Eastern, the way ESPN files games). */
export const scoreboardUrl = (league: LeagueKey, day: string) =>
  `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[league].path}/scoreboard?dates=${day.replaceAll("-", "")}${LEAGUES[league].query ? `&${LEAGUES[league].query}` : ""}`;

/** `advance` is ESPN's own flag for who went through a cup tie, penalties and two-legged ties included. */
export type Side = { id: string; name: string; short: string; score: number; place?: string; advance?: boolean };
/** `extra`: a soccer match that went past 90 minutes, so it was level in regulation. */
export type Event = { id: string; start: string; state: "pre" | "in" | "post"; done: boolean; void: boolean; extra?: boolean; detail: string; home: Side; away: Side };

type RawCompetitor = { homeAway?: string; score?: string | number; advance?: boolean | null; team?: { location?: string; id?: string | number; displayName?: string; shortDisplayName?: string; abbreviation?: string } };
type RawStatus = { type?: { state?: string; completed?: boolean; name?: string; shortDetail?: string } };
type RawEvent = { id?: string | number; date?: string; status?: RawStatus; competitions?: { status?: RawStatus; competitors?: RawCompetitor[] }[] };
const VOID = new Set(["STATUS_CANCELED", "STATUS_POSTPONED", "STATUS_FORFEIT", "STATUS_ABANDONED"]);
const EXTRA = /_(AET|PEN|OVERTIME|EXTRA_TIME|SHOOTOUT)$|HALFTIME_ET/;

/** The fields a leg needs from one scoreboard response, in ESPN's own home/away orientation. */
export function compactEvents(data: { events?: RawEvent[] } | null | undefined): Event[] {
  const out: Event[] = [];
  for (const ev of data?.events ?? []) {
    const c = ev.competitions?.[0], home = c?.competitors?.find(x => x.homeAway === "home"), away = c?.competitors?.find(x => x.homeAway === "away");
    if (!home || !away || ev.id == null || !ev.date) continue;
    const t = (ev.status ?? c?.status)?.type ?? {};
    const side = (x: RawCompetitor): Side => ({ id: String(x.team?.id ?? ""), name: x.team?.displayName ?? "?", short: x.team?.shortDisplayName ?? x.team?.abbreviation ?? x.team?.displayName ?? "?", score: Number(x.score ?? 0) || 0, ...(x.team?.location ? { place: x.team.location } : {}), ...(typeof x.advance === "boolean" ? { advance: x.advance } : {}) });
    const state = t.state === "in" || t.state === "post" ? t.state : "pre";
    out.push({ id: String(ev.id), start: ev.date, state, done: !!t.completed && state === "post", void: VOID.has(t.name ?? ""), ...(EXTRA.test(t.name ?? "") ? { extra: true } : {}), detail: t.shortDetail ?? "", home: side(home), away: side(away) });
  }
  return out;
}

export type Market = "ml" | "spread" | "total" | "advance";
export type Pick = "home" | "away" | "over" | "under";
export type Leg = {
  league: LeagueKey; day: string; event: string; start: string; home: string; away: string;
  market: Market; pick: Pick; line: number | null; american: number | null;
  /** The leg's chance as a prediction market prices it (0.61 for 61% or 61¢). Can be updated after the bet. */
  price?: number;
};
/** A leg whose game isn't on ESPN's schedule: its price counts towards the chance, but there's no score to follow. */
export const NO_EVENT = "0";
export type MyParlay = {
  id: string; name: string; stake: number | null; american: number | null; legs: Leg[]; at: number;
  /** Legs of the same slip that had already won when it was added, so they aren't listed. */
  hit?: number;
  /** The slip's own "to win" total in dollars, when it gave one. */
  pays?: number;
};

export const decimalOf = (a: number) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
/** "+264", "-110", "264" or "−110" to a number; null for anything that isn't American odds. */
export function parseAmerican(s: string): number | null {
  const v = Number(s.trim().replace(/^\+/, "").replace(/^[−–]/, "-"));
  return Number.isFinite(v) && Math.abs(v) >= 100 && Math.abs(v) <= 100000 ? Math.round(v) : null;
}
const toAmerican = (d: number) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
/**
 * Odds in whatever form the slip shows them: Polymarket's "61%", "61¢", "61" or "0.61", a multiple like "77.22x", or
 * American "-110". `price` is set only for the market-price forms.
 */
export function parseOdds(s: string): { american: number; price?: number } | null {
  const t = s.trim().toLowerCase().replace(/,/g, "");
  const m = t.match(/^(\d*\.?\d+)\s*(%|¢|c|x)?$/);
  if (m) {
    const v = Number(m[1]), unit = m[2];
    if (unit === "x") return v > 1 && v <= 1001 ? { american: toAmerican(v) } : null;
    const p = !unit && v < 1 ? v : v / 100;
    if (unit || v < 100) return p > 0.0009 && p < 1 ? { american: toAmerican(1 / p), price: Math.round(p * 1e4) / 1e4 } : null;
  }
  const a = parseAmerican(s);
  return a != null ? { american: a } : null;
}
/** A spread or total: "-4.5", "−4.5", "+3", "145.5". Whole or half points only. */
export function parseLine(s: string): number | null {
  const v = Number(s.trim().replace(/^\+/, "").replace(/^[−–]/, "-"));
  return s.trim() !== "" && Number.isFinite(v) && Math.abs(v) < 1000 && Number.isInteger(v * 2) ? v : null;
}
export const signedLine = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "PK");
export const americanText = (a: number) => (a > 0 ? `+${a}` : `−${Math.abs(a)}`);

export function legText(l: Leg): string {
  if (l.market === "total") return `${l.pick === "over" ? "Over" : "Under"} ${l.line}`;
  const team = l.pick === "home" ? l.home : l.away;
  return l.market === "advance" ? `${team} to advance` : l.market === "ml" ? `${team} to win` : `${team} ${signedLine(l.line ?? 0)}`;
}

export type LegState = "pre" | "live" | "won" | "lost" | "push" | "void" | "unknown";
export type LegStatus = { state: LegState; ahead: boolean | null; note: string };

/** Where one leg stands. Over and under settle early once the total passes the line, because points only go up. */
export function legStatus(l: Leg, ev: Event | undefined): LegStatus {
  if (l.event === NO_EVENT) return { state: "unknown", ahead: null, note: "Not on ESPN's schedule, so there's no score to follow" };
  if (!ev) return { state: "unknown", ahead: null, note: "Waiting for the score" };
  if (ev.void) return { state: "void", ahead: null, note: `${ev.detail || "Called off"}: books usually void this leg` };
  if (ev.state === "pre") return { state: "pre", ahead: null, note: "Not started" };
  const hs = ev.home.score, as = ev.away.score, done = ev.done, soccer = !!LEAGUES[l.league].soccer, unit = soccer ? "goals" : "points";
  if (l.market === "total") {
    const line = l.line ?? 0, tot = hs + as, over = l.pick === "over";
    if (tot > line) return { state: over ? "won" : "lost", ahead: over, note: `${tot} ${unit}, past ${line}${done ? "" : " already"}` };
    if (done) return tot === line ? { state: "push", ahead: null, note: `${tot} ${unit}, right on the line` } : { state: over ? "lost" : "won", ahead: !over, note: `${tot} ${unit}, under ${line}` };
    return over
      ? { state: "live", ahead: false, note: `${tot} ${unit} so far: needs ${Math.floor(line - tot) + 1} more` }
      : { state: "live", ahead: true, note: `${tot} ${unit} so far: ${Math.ceil(line - tot) - 1} to spare` };
  }
  const team = l.pick === "home" ? l.home : l.away, m = l.pick === "home" ? hs - as : as - hs;
  const lead = done ? (m > 0 ? `${team} won by ${m}` : m < 0 ? `${team} lost by ${-m}` : "Tied") : m > 0 ? `${team} up ${m}` : m < 0 ? `${team} down ${-m}` : "Tied";
  if (l.market === "advance") {
    const mine = l.pick === "home" ? ev.home : ev.away, other = l.pick === "home" ? ev.away : ev.home;
    if (!done) return { state: "live", ahead: m === 0 ? null : m > 0, note: lead };
    if (mine.advance || other.advance) return { state: mine.advance ? "won" : "lost", ahead: !!mine.advance, note: `${team} ${mine.advance ? "went through" : "went out"}` };
    return { state: "unknown", ahead: null, note: "Final, waiting for who went through" };
  }
  // "To win" in soccer is over 90 minutes: a draw loses, and a match that reached extra time was a draw.
  if (soccer && l.market === "ml" && (ev.extra || (done && m === 0))) return { state: "lost", ahead: false, note: ev.extra ? "Level after 90 minutes" : "Drawn" };
  const v = l.market === "ml" ? m : m + (l.line ?? 0);
  let note = lead;
  if (l.market === "spread") note += done ? (v > 0 ? `: covered by ${v}` : v < 0 ? `: missed by ${-v}` : ": right on the number") : v > 0 ? `: covering by ${v}` : v < 0 ? `: ${-v} short of covering` : ": right on the number";
  if (done) return { state: v > 0 ? "won" : v < 0 ? "lost" : "push", ahead: v === 0 ? null : v > 0, note };
  return { state: "live", ahead: v === 0 ? null : v > 0, note };
}

export type ParlayState = "pending" | "live" | "won" | "lost" | "push";
export type ParlayStatus = { state: ParlayState; won: number; live: number; left: number; onTrack: boolean; decimal: number | null; payout: number | null; note: string };

/**
 * The whole slip. A pushed or voided leg drops out and the rest pay at their own odds, the usual sportsbook rule; the
 * book's own total odds are used only while no leg has dropped out, since boosts and same-game pricing can't be rebuilt.
 */
export function parlayStatus(p: MyParlay, st: LegStatus[]): ParlayStatus {
  const hit = p.hit ?? 0, won = hit + st.filter(s => s.state === "won").length, live = st.filter(s => s.state === "live").length;
  const dropped = st.filter(s => s.state === "push" || s.state === "void").length, lost = st.some(s => s.state === "lost");
  const left = st.filter(s => s.state === "live" || s.state === "pre" || s.state === "unknown").length;
  const kept = p.legs.filter((_, i) => st[i]?.state !== "push" && st[i]?.state !== "void");
  const legOdds = !hit && kept.every(l => l.american != null) && kept.length ? kept.reduce((d, l) => d * decimalOf(l.american!), 1) : null;
  const decimal = !dropped && p.american != null ? decimalOf(p.american) : legOdds;
  const payout = !dropped && p.pays != null ? p.pays : p.stake != null && decimal != null ? Math.round(p.stake * decimal * 100) / 100 : null;
  const onTrack = !lost && st.every(s => s.state !== "live" || s.ahead === true);
  if (lost) return { state: "lost", won, live, left, onTrack, decimal, payout, note: `Lost: ${st.filter(s => s.state === "lost").length} leg${st.filter(s => s.state === "lost").length === 1 ? "" : "s"} missed` };
  if (won + dropped === st.length + hit) {
    if (!won) return { state: "push", won, live, left, onTrack, decimal: 1, payout: p.stake, note: "Every leg pushed or was voided: the stake comes back" };
    return { state: "won", won, live, left, onTrack, decimal, payout, note: dropped ? `Won, with ${dropped} leg${dropped === 1 ? "" : "s"} dropped out` : "Won" };
  }
  const state: ParlayState = live || won ? "live" : "pending";
  const note = `${won} of ${st.length + hit - dropped} won${live ? `, ${live} live${onTrack ? ", all ahead" : ""}` : ""}${left - live > 0 ? `, ${left - live} to start` : ""}`;
  return { state, won, live, left, onTrack, decimal, payout, note };
}

/** One leg's chance: the market price if there is one, otherwise what its odds imply (the book's cut included). */
export const legChance = (l: Leg) => l.price ?? (l.american != null ? 1 / decimalOf(l.american) : null);

export type Chance = {
  /** Chance that every leg still open lands; null until each has a price. */
  chance: number | null;
  /** Open legs with no price. */
  missing: number;
  /** True when two open legs share a game, so they were priced together rather than multiplied. */
  linked: boolean;
};
/**
 * The chance of the whole slip from its legs' prices. Settled legs count as certain, and different games are multiplied.
 * Two legs on one game's result are not independent: "Texas to win" and "Memphis +19.5" both land only when Texas wins by
 * 1 to 19, so the joint chance is P(win) + P(cover) - 1, exactly what the two prices imply. Legs pointing the same way
 * are worth the harder one. Totals are treated as independent of the result.
 */
export function comboChance(legs: Leg[], st: LegStatus[]): Chance {
  if (st.some(s => s.state === "lost")) return { chance: 0, missing: 0, linked: false };
  const open = legs.filter((_, i) => st[i]?.state === "pre" || st[i]?.state === "live" || st[i]?.state === "unknown");
  const missing = open.filter(l => legChance(l) == null).length;
  const games = new Map<string, Leg[]>();
  open.forEach((l, i) => { const k = l.event === NO_EVENT ? `solo${i}` : `${l.league}:${l.event}`; games.set(k, [...(games.get(k) ?? []), l]); });
  let chance = 1, linked = false;
  for (const g of games.values()) {
    if (g.length > 1) linked = true;
    const p = (l: Leg) => legChance(l) ?? 1;
    // Each result leg is "home margin above x" or "home margin below x".
    const above = g.filter(l => l.pick === "home"), below = g.filter(l => l.pick === "away");
    const floor = Math.max(...above.map(l => (l.market === "spread" ? -(l.line ?? 0) : 0))), cap = Math.min(...below.map(l => (l.market === "spread" ? (l.line ?? 0) : 0)));
    const pa = Math.min(1, ...above.map(p)), pb = Math.min(1, ...below.map(p));
    chance *= above.length && below.length ? (floor < cap ? Math.max(0, pa + pb - 1) : 0) : pa * pb;
    const overs = g.filter(l => l.pick === "over"), unders = g.filter(l => l.pick === "under");
    const po = Math.min(1, ...overs.map(p)), pu = Math.min(1, ...unders.map(p));
    chance *= overs.length && unders.length ? (Math.max(...overs.map(l => l.line ?? 0)) < Math.min(...unders.map(l => l.line ?? 0)) ? Math.max(0, po + pu - 1) : 0) : po * pu;
  }
  return { chance: missing ? null : chance, missing, linked };
}

const b64 = {
  enc: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""),
  dec: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))),
};
/** One parlay for a share link's fragment. */
export function encodeParlay(p: MyParlay): string {
  return b64.enc(JSON.stringify({
    n: p.name, s: p.stake, a: p.american, ...(p.hit ? { h: p.hit } : {}), ...(p.pays != null ? { w: p.pays } : {}),
    l: p.legs.map(l => [l.league, l.day, l.event, l.start, l.home, l.away, l.market, l.pick, l.line, l.american, ...(l.price != null ? [l.price] : [])]),
  }));
}
const str = (v: unknown, max = 80) => (typeof v === "string" && v.length <= max ? v : null);
const numOr = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Reads a share link back. Anything malformed gives null: the link may come from anyone. */
export function decodeParlay(s: string, now = Date.now()): MyParlay | null {
  try {
    const o = JSON.parse(b64.dec(s));
    if (!o || !Array.isArray(o.l) || !o.l.length || o.l.length > 25) return null;
    const legs: Leg[] = [];
    for (const r of o.l) {
      if (!Array.isArray(r) || (r.length !== 10 && r.length !== 11)) return null;
      const [league, day, event, start, home, away, market, pick, line, american, price] = r;
      if (!isLeague(league) || !/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || !/^\d{1,12}$/.test(String(event)) || !str(start, 40) || !str(home) || !str(away)) return null;
      if (!["ml", "spread", "total", "advance"].includes(market) || !["home", "away", "over", "under"].includes(pick)) return null;
      if ((market === "total") !== (pick === "over" || pick === "under")) return null;
      const lined = market === "spread" || market === "total";
      if (lined && numOr(line) == null) return null;
      const a = numOr(american);
      legs.push({ league, day, event, start, home, away, market, pick, line: lined ? line : null, american: a != null && Math.abs(a) >= 100 ? a : null, ...(numOr(price) != null && price > 0 && price < 1 ? { price } : {}) });
    }
    const stake = numOr(o.s), a = numOr(o.a), pays = numOr(o.w), hit = Number.isInteger(o.h) && o.h > 0 && o.h <= 25 ? (o.h as number) : 0;
    return { id: `p${now.toString(36)}`, name: str(o.n) ?? "", stake: stake != null && stake > 0 ? stake : null, american: a != null && Math.abs(a) >= 100 ? a : null, legs, at: now, ...(hit ? { hit } : {}), ...(pays != null && pays > 0 ? { pays } : {}) };
  } catch { return null; }
}
