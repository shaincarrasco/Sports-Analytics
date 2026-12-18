// The leagues block: every league Polymarket lists, as one plain shape the Sportsbook, the paper bot and My parlays share.
// Since 2026-12-18, when Shain asked for the building blocks to be applied to every sport so the site becomes his main
// betting tool. Pure: the list itself is a committed snapshot (leagues-data.mjs, refreshed by scripts/refresh-leagues.mjs).
//
// A league is { id, name, series, group, kind, espn, ordering }:
// - id        Polymarket's league code ("nba", "epl", "cbb"). Used in URLs (?league=), so never rename one.
// - series    Polymarket's series id: GET gamma-api /events?series_id=<series> lists its games.
// - group     the sport ("Basketball", "Soccer", "Esports"...), for the picker.
// - kind      "games" (head-to-head games with a moneyline, 2-way or 3-way with a draw) or "outright" (races, golf and
//             other events with many entrants, which have no game card and are left off the board).
// - espn      ESPN's site-API path for scores and DraftKings odds ("basketball/nba"), or null where ESPN has none.
// - ordering  which side Polymarket names first ("away" for US leagues: "Bulls vs. Hornets" is Bulls at Hornets).
// Whether a game has a draw is read from the game's own markets (scripts/lib/polymarket.mjs), not assumed per league.
import { LEAGUE_ROWS } from "./leagues-data.mjs";

/** ESPN site-API paths for the leagues ESPN covers with scores and odds. Checked 2026-12-18 (HTTP 200 on /scoreboard). */
export const ESPN_PATHS = {
  cbb: "basketball/mens-college-basketball", cwbb: "basketball/womens-college-basketball", nba: "basketball/nba", wnba: "basketball/wnba",
  nfl: "football/nfl", cfb: "football/college-football",
  nhl: "hockey/nhl", ncaahockey: "hockey/mens-college-hockey",
  mlb: "baseball/mlb",
  ufc: "mma/ufc",
  epl: "soccer/eng.1", elc: "soccer/eng.2", efa: "soccer/eng.fa", efl: "soccer/eng.league_cup",
  lal: "soccer/esp.1", cdr: "soccer/esp.copa_del_rey", sea: "soccer/ita.1", bun: "soccer/ger.1", fl1: "soccer/fra.1",
  ere: "soccer/ned.1", por: "soccer/por.1", mls: "soccer/usa.1", mex: "soccer/mex.1",
  ucl: "soccer/uefa.champions", uel: "soccer/uefa.europa", col: "soccer/uefa.europa.conf",
};

/** Leagues shown first, in this order, before everything else alphabetically within its group. */
export const FEATURED = ["nfl", "nba", "cbb", "nhl", "cfb", "cwbb", "epl", "ucl", "mlb", "wnba", "ufc", "atp", "wta", "lal", "sea", "bun", "fl1", "mls", "ncaahockey"];

/** The sport groups in picker order. */
export const GROUPS = ["Football", "Basketball", "Hockey", "Soccer", "Baseball", "Tennis", "Fighting", "Esports", "Cricket", "Rugby", "Aussie rules", "Volleyball", "Handball", "Table tennis", "Lacrosse", "Darts", "Pickleball", "Motorsport", "Golf", "Other"];
const OUTRIGHT_GROUPS = new Set(["Motorsport", "Golf"]);
const OUTRIGHT_IDS = new Set(["chess", "poker", "rodeo", "cycling"]);

const SETS = {
  Football: ["nfl", "cfb", "cfl", "ufl"],
  Basketball: ["nba", "wnba", "cbb", "cwbb", "ncaab", "euroleague", "nbasl"],
  Hockey: ["nhl", "ahl", "khl", "shl", "liiga", "dehl", "cehl", "snhl", "hockeychl", "ncaahockey", "wjc", "wch", "mwoh", "wwoh"],
  Baseball: ["mlb", "kbo", "npb", "cpbl", "lmp", "lmb", "lidom", "lvbp", "cuba", "wbc", "ncaabaseball"],
  Tennis: ["atp", "wta", "itf", "utr", "daviscup", "bjkcup", "wimbledon", "atp-doubles", "wta-doubles"],
  Fighting: ["ufc", "zuffa", "boxing", "powerslap"],
  Esports: ["lol", "lol-wild-rift", "dota2", "cs2", "val", "codmw", "ow", "r6siege", "rl", "pubg", "sc", "sc1", "sc2", "hok", "mlbb", "fifa"],
  Cricket: ["abb", "odi", "t20", "test", "ipl", "she", "sasa", "csa", "lpl"],
  Rugby: ["rlsuper", "rlnrl", "rlchallenge"],
  "Aussie rules": ["afl", "aflw"],
  "Table tennis": ["wtt", "wttmen", "wttwom", "czechligapro"],
  Lacrosse: ["ncaalax", "ncaawlax", "pll", "wll"],
  Darts: ["darts", "pdcdarts", "modus"],
  Pickleball: ["mlp", "ppa-singles", "ppa-doubles"],
  Motorsport: ["f1", "nascar", "nascar-xfinity", "nascar-truck", "indycar", "motogp", "moto2", "moto3", "wsbk", "formulae"],
  Golf: ["pga", "lpga", "liv", "dpwt", "kft"],
  Other: ["chess", "poker", "rodeo", "cycling"],
};
const BY_ID = new Map(Object.entries(SETS).flatMap(([g, ids]) => ids.map(id => [id, g])));
const PREFIX = [[/^bk/, "Basketball"], [/^cr/, "Cricket"], [/^ru/, "Rugby"], [/^vb/, "Volleyball"], [/^hb/, "Handball"], [/^(tt|setka)/, "Table tennis"]];

/** A league code's sport group: named sets first, then code prefixes, and soccer for everything else (most of the list). */
export function groupOf(id) {
  const g = BY_ID.get(id);
  if (g) return g;
  for (const [re, name] of PREFIX) if (re.test(id)) return name;
  return "Soccer";
}

/** Every league, featured first, then by group and name. */
export const LEAGUES = LEAGUE_ROWS.map(([id, name, series, ordering]) => {
  const group = groupOf(id);
  return { id, name, series, group, kind: OUTRIGHT_GROUPS.has(group) || OUTRIGHT_IDS.has(id) ? "outright" : "games", espn: ESPN_PATHS[id] ?? null, ordering };
}).sort((a, b) => {
  const fa = FEATURED.indexOf(a.id), fb = FEATURED.indexOf(b.id);
  if (fa >= 0 || fb >= 0) return (fa < 0 ? 1e3 : fa) - (fb < 0 ? 1e3 : fb);
  return GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.name.localeCompare(b.name);
});

const byId = new Map(LEAGUES.map(l => [l.id, l]));
const bySeries = new Map(LEAGUES.map(l => [l.series, l]));
/** A league by its code, or null. The paper bot's "tennis" stands for both tours and answers with the ATP's. */
export const leagueOf = id => byId.get(id === "tennis" ? "atp" : id) ?? null;
export const leagueBySeries = series => bySeries.get(Number(series)) ?? null;
/** Leagues with head-to-head games, the only ones the board can show. */
export const GAME_LEAGUES = LEAGUES.filter(l => l.kind === "games");
/** A game's league from its Polymarket slug ("nba-chi-cha-2026-11-25" → nba), or null. Longest code wins ("atp-doubles"). */
export function leagueOfSlug(slug) {
  const s = String(slug ?? "").toLowerCase();
  let best = null;
  for (const l of LEAGUES) if (s.startsWith(`${l.id}-`) && (!best || l.id.length > best.id.length)) best = l;
  return best;
}
/** Leagues grouped by sport in picker order, each group's leagues featured-first: [[group, leagues[]], ...]. */
export function grouped(leagues = GAME_LEAGUES) {
  const m = new Map(GROUPS.map(g => [g, []]));
  for (const l of leagues) m.get(l.group)?.push(l);
  return [...m].filter(([, ls]) => ls.length);
}
/** Case- and accent-blind search on name, code and group. */
export function searchLeagues(q, leagues = GAME_LEAGUES) {
  const n = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const t = n(q).trim();
  return t ? leagues.filter(l => n(l.name).includes(t) || l.id.includes(t) || n(l.group).includes(t)) : leagues;
}
/** ESPN scoreboard URL for a league and day (YYYY-MM-DD), or null where ESPN has none. */
export const espnScoreboardUrl = (id, day) => {
  const p = leagueOf(id)?.espn;
  return p ? `https://site.api.espn.com/apis/site/v2/sports/${p}/scoreboard?dates=${String(day).replaceAll("-", "")}` : null;
};

/** Short tab labels where the code alone would be unclear ("sea" is Serie A, not Seattle). */
const SHORTS = { cbb: "CBB", cwbb: "WCBB", cfb: "CFB", ncaahockey: "College hockey", ncaab: "March Madness", lal: "LaLiga", sea: "Serie A", bun: "Bundesliga", fl1: "Ligue 1", ucl: "Champions League", uel: "Europa League", col: "Conference League", elc: "Championship", efa: "FA Cup", efl: "EFL Cup", cdr: "Copa del Rey", ere: "Eredivisie", por: "Primeira Liga", mex: "Liga MX", cs2: "CS2", lol: "LoL", val: "Valorant", dota2: "Dota 2" };
/** A league's short label for chips and tags: a set short name, the name when it is short, else the code in capitals. */
export function leagueShort(id) {
  if (SHORTS[id]) return SHORTS[id];
  const l = byId.get(id);
  if (!l) return String(id).toUpperCase();
  return l.name.length <= 12 ? l.name : l.id.toUpperCase();
}
