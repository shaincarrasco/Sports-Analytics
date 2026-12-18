// Your own parlays, followed live. Each leg points at an ESPN event, and scores come from ESPN's public scoreboards
// (they send Access-Control-Allow-Origin: *). Nothing leaves the browser: saved parlays live in localStorage, and a share
// link carries one parlay in the URL fragment (#p=...), which browsers never send to a server.
// Pure functions only; the page keeps the storage and polling (src/app/my-parlays/).

import { ESPN_PATHS, leagueOf } from "../../scripts/lib/leagues.mjs";

// The five original keys are frozen: saved parlays and share links store them. New keys come from the shared leagues block.
// wcbb is the shared block's cwbb (same ESPN path), so it maps across by hand.
const ADDED = ["wnba", "nhl", "ncaahockey", "mlb", "epl", "elc", "efa", "efl", "lal", "cdr", "sea", "bun", "fl1", "ere", "por", "mls", "mex", "ucl", "uel", "col"] as const;
type Added = (typeof ADDED)[number];
export type LeagueKey = "cbb" | "wcbb" | "nba" | "nfl" | "cfb" | Added;
type Entry = { label: string; path: string; query: string };
const OLD: Record<"cbb" | "wcbb" | "nba" | "nfl" | "cfb", Entry> = {
  cbb: { label: "Men's college basketball", path: "basketball/mens-college-basketball", query: "groups=50&limit=400" },
  wcbb: { label: "Women's college basketball", path: "basketball/womens-college-basketball", query: "groups=50&limit=400" },
  nba: { label: "NBA", path: "basketball/nba", query: "" },
  nfl: { label: "NFL", path: "football/nfl", query: "" },
  cfb: { label: "College football", path: "football/college-football", query: "groups=80&limit=300" },
};
const fromBlock = (id: Added): Entry => ({ label: leagueOf(id)?.name ?? id, path: ESPN_PATHS[id] ?? "", query: "" });
export const LEAGUES: Record<LeagueKey, Entry> = { ...OLD, ...(Object.fromEntries(ADDED.map(id => [id, fromBlock(id)])) as Record<Added, Entry>) };
/** The sport group a league is picked under: Basketball, Football, Hockey, Baseball or Soccer. */
export const sportOf = (k: LeagueKey): string => leagueOf(k === "wcbb" ? "cwbb" : k)?.group ?? "Other";
/** The picker's sport order; the five original leagues fall in Basketball and Football, so they stay first. */
export const SPORT_ORDER = ["Basketball", "Football", "Hockey", "Baseball", "Soccer"];
/** What a total counts: goals in soccer and hockey, runs in baseball, points otherwise. */
export const unitOf = (k: LeagueKey) => ({ Soccer: "goals", Hockey: "goals", Baseball: "runs" } as Record<string, string>)[sportOf(k)] ?? "points";
/** Soccer's draw is a real result, so a moneyline with no draw option loses on it. */
export const hasDraws = (k: LeagueKey) => sportOf(k) === "Soccer";
const isLeague = (v: unknown): v is LeagueKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(LEAGUES, v);

/** ESPN's scoreboard for one league on one day (YYYY-MM-DD, US Eastern, the way ESPN files games). */
export const scoreboardUrl = (league: LeagueKey, day: string) =>
  `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[league].path}/scoreboard?dates=${day.replaceAll("-", "")}${LEAGUES[league].query ? `&${LEAGUES[league].query}` : ""}`;

export type Side = { id: string; name: string; short: string; score: number };
export type Event = { id: string; start: string; state: "pre" | "in" | "post"; done: boolean; void: boolean; detail: string; home: Side; away: Side };

type RawCompetitor = { homeAway?: string; score?: string | number; team?: { id?: string | number; displayName?: string; shortDisplayName?: string; abbreviation?: string } };
type RawStatus = { type?: { state?: string; completed?: boolean; name?: string; shortDetail?: string } };
type RawEvent = { id?: string | number; date?: string; status?: RawStatus; competitions?: { status?: RawStatus; competitors?: RawCompetitor[] }[] };
const VOID = new Set(["STATUS_CANCELED", "STATUS_POSTPONED", "STATUS_FORFEIT", "STATUS_ABANDONED"]);

/** The fields a leg needs from one scoreboard response, in ESPN's own home/away orientation. */
export function compactEvents(data: { events?: RawEvent[] } | null | undefined): Event[] {
  const out: Event[] = [];
  for (const ev of data?.events ?? []) {
    const c = ev.competitions?.[0], home = c?.competitors?.find(x => x.homeAway === "home"), away = c?.competitors?.find(x => x.homeAway === "away");
    if (!home || !away || ev.id == null || !ev.date) continue;
    const t = (ev.status ?? c?.status)?.type ?? {};
    const side = (x: RawCompetitor): Side => ({ id: String(x.team?.id ?? ""), name: x.team?.displayName ?? "?", short: x.team?.shortDisplayName ?? x.team?.abbreviation ?? x.team?.displayName ?? "?", score: Number(x.score ?? 0) || 0 });
    const state = t.state === "in" || t.state === "post" ? t.state : "pre";
    out.push({ id: String(ev.id), start: ev.date, state, done: !!t.completed && state === "post", void: VOID.has(t.name ?? ""), detail: t.shortDetail ?? "", home: side(home), away: side(away) });
  }
  return out;
}

export type Market = "ml" | "spread" | "total";
export type Pick = "home" | "away" | "over" | "under";
export type Leg = {
  league: LeagueKey; day: string; event: string; start: string; home: string; away: string;
  market: Market; pick: Pick; line: number | null; american: number | null;
};
export type MyParlay = { id: string; name: string; stake: number | null; american: number | null; legs: Leg[]; at: number };

export const decimalOf = (a: number) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
/** "+264", "-110", "264" or "−110" to a number; null for anything that isn't American odds. */
export function parseAmerican(s: string): number | null {
  const v = Number(s.trim().replace(/^\+/, "").replace(/^[−–]/, "-"));
  return Number.isFinite(v) && Math.abs(v) >= 100 && Math.abs(v) <= 100000 ? Math.round(v) : null;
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
  return l.market === "ml" ? `${team} to win` : `${team} ${signedLine(l.line ?? 0)}`;
}

export type LegState = "pre" | "live" | "won" | "lost" | "push" | "void" | "unknown";
export type LegStatus = { state: LegState; ahead: boolean | null; note: string };

/** Where one leg stands. Over and under settle early once the total passes the line, because points only go up. */
export function legStatus(l: Leg, ev: Event | undefined): LegStatus {
  if (!ev) return { state: "unknown", ahead: null, note: "Waiting for the score" };
  if (ev.void) return { state: "void", ahead: null, note: `${ev.detail || "Called off"}: books usually void this leg` };
  if (ev.state === "pre") return { state: "pre", ahead: null, note: "Not started" };
  const hs = ev.home.score, as = ev.away.score, done = ev.done;
  if (l.market === "total") {
    const line = l.line ?? 0, tot = hs + as, over = l.pick === "over", u = unitOf(l.league);
    if (tot > line) return { state: over ? "won" : "lost", ahead: over, note: `${tot} ${u}, past ${line}${done ? "" : " already"}` };
    if (done) return tot === line ? { state: "push", ahead: null, note: `${tot} ${u}, right on the line` } : { state: over ? "lost" : "won", ahead: !over, note: `${tot} ${u}, under ${line}` };
    return over
      ? { state: "live", ahead: false, note: `${tot} ${u} so far: needs ${Math.floor(line - tot) + 1} more` }
      : { state: "live", ahead: true, note: `${tot} ${u} so far: ${Math.ceil(line - tot) - 1} to spare` };
  }
  const team = l.pick === "home" ? l.home : l.away, m = l.pick === "home" ? hs - as : as - hs;
  const lead = done ? (m > 0 ? `${team} won by ${m}` : m < 0 ? `${team} lost by ${-m}` : "Tied") : m > 0 ? `${team} up ${m}` : m < 0 ? `${team} down ${-m}` : "Tied";
  const v = l.market === "ml" ? m : m + (l.line ?? 0);
  let note = lead;
  if (l.market === "spread") note += done ? (v > 0 ? `: covered by ${v}` : v < 0 ? `: missed by ${-v}` : ": right on the number") : v > 0 ? `: covering by ${v}` : v < 0 ? `: ${-v} short of covering` : ": right on the number";
  // A soccer moneyline has no draw option: the pick only wins with more goals, so a draw loses it.
  if (done && l.market === "ml" && v === 0 && hasDraws(l.league)) return { state: "lost", ahead: false, note: `${lead}: a draw loses a win-only pick` };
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
  const won = st.filter(s => s.state === "won").length, live = st.filter(s => s.state === "live").length;
  const dropped = st.filter(s => s.state === "push" || s.state === "void").length, lost = st.some(s => s.state === "lost");
  const left = st.filter(s => s.state === "live" || s.state === "pre" || s.state === "unknown").length;
  const kept = p.legs.filter((_, i) => st[i]?.state !== "push" && st[i]?.state !== "void");
  const legOdds = kept.every(l => l.american != null) && kept.length ? kept.reduce((d, l) => d * decimalOf(l.american!), 1) : null;
  const decimal = !dropped && p.american != null ? decimalOf(p.american) : legOdds;
  const payout = p.stake != null && decimal != null ? Math.round(p.stake * decimal * 100) / 100 : null;
  const onTrack = !lost && st.every(s => s.state !== "live" || s.ahead === true);
  if (lost) return { state: "lost", won, live, left, onTrack, decimal, payout, note: `Lost: ${st.filter(s => s.state === "lost").length} leg${st.filter(s => s.state === "lost").length === 1 ? "" : "s"} missed` };
  if (won + dropped === st.length) {
    if (!won) return { state: "push", won, live, left, onTrack, decimal: 1, payout: p.stake, note: "Every leg pushed or was voided: the stake comes back" };
    return { state: "won", won, live, left, onTrack, decimal, payout, note: dropped ? `Won, with ${dropped} leg${dropped === 1 ? "" : "s"} dropped out` : "Won" };
  }
  const state: ParlayState = live || won ? "live" : "pending";
  const note = `${won} of ${st.length - dropped} won${live ? `, ${live} live${onTrack ? ", all ahead" : ""}` : ""}${left - live > 0 ? `, ${left - live} to start` : ""}`;
  return { state, won, live, left, onTrack, decimal, payout, note };
}

const b64 = {
  enc: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""),
  dec: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))),
};
/** One parlay for a share link's fragment. */
export function encodeParlay(p: MyParlay): string {
  return b64.enc(JSON.stringify({ n: p.name, s: p.stake, a: p.american, l: p.legs.map(l => [l.league, l.day, l.event, l.start, l.home, l.away, l.market, l.pick, l.line, l.american]) }));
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
      if (!Array.isArray(r) || r.length !== 10) return null;
      const [league, day, event, start, home, away, market, pick, line, american] = r;
      if (!isLeague(league) || !/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || !/^\d{1,12}$/.test(String(event)) || !str(start, 40) || !str(home) || !str(away)) return null;
      if (!["ml", "spread", "total"].includes(market) || !["home", "away", "over", "under"].includes(pick)) return null;
      if ((market === "total") !== (pick === "over" || pick === "under")) return null;
      if (market !== "ml" && numOr(line) == null) return null;
      const a = numOr(american);
      legs.push({ league, day, event, start, home, away, market, pick, line: market === "ml" ? null : line, american: a != null && Math.abs(a) >= 100 ? a : null });
    }
    const stake = numOr(o.s), a = numOr(o.a);
    return { id: `p${now.toString(36)}`, name: str(o.n) ?? "", stake: stake != null && stake > 0 ? stake : null, american: a != null && Math.abs(a) >= 100 ? a : null, legs, at: now };
  } catch { return null; }
}
