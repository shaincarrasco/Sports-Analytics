// The sports the bot trades: Polymarket's series for each, ESPN's scoreboard for scores and start times, and ESPN's
// own model (BPI for basketball, FPI for football) as a forecaster for the learner.
// Tennis (since 2026-12-13) has no ESPN scoreboard: Polymarket's ATP and WTA series (tours) are paired with Deuce, the
// site's tennis model, in bot/tennis.mjs, and settle on Polymarket's own result. espn is null and it has no scoreboard URLs.
// Since 2026-12-18 the two-way leagues from the shared leagues block (scripts/lib/leagues.mjs) are watched too: NBA, NHL,
// WNBA, MLB and men's college hockey. Their series and ESPN paths come from leagueOf(), never copied here. The five
// original entries stay hardcoded: the running bot's stored state is keyed by them.
import { leagueOf } from "../scripts/lib/leagues.mjs";

const fromLeague = (id, label, short) => {
  const l = leagueOf(id);
  if (!l?.espn || l.series == null) throw new Error(`leagues block has no ESPN path or series for ${id}`);
  return { label, short, series: l.series, espn: l.espn, queries: [""] };
};

export const SPORTS = {
  cbb: { label: "Men's college basketball", short: "CBB", series: 10470, espn: "basketball/mens-college-basketball", queries: ["groups=50&limit=400"] },
  cwbb: { label: "Women's college basketball", short: "WCBB", series: 10471, espn: "basketball/womens-college-basketball", queries: ["groups=50&limit=400"] },
  cfb: { label: "College football", short: "CFB", series: 12756, espn: "football/college-football", queries: ["groups=80&limit=300", "groups=81&limit=300"] },
  nfl: { label: "NFL", short: "NFL", series: 12185, espn: "football/nfl", queries: [""] },
  tennis: { label: "Tennis", short: "TEN", series: 10365, tours: { ATP: 10365, WTA: 10366 }, espn: null, queries: [] },
  nba: fromLeague("nba", "NBA", "NBA"),
  nhl: fromLeague("nhl", "NHL", "NHL"),
  wnba: fromLeague("wnba", "WNBA", "WNBA"),
  mlb: fromLeague("mlb", "MLB", "MLB"),
  ncaahockey: fromLeague("ncaahockey", "Men's college hockey", "CHKY"),
};
/** A game's sport: stored on games watched since 2026-12-07; older ones were all men's college basketball. */
export const sportOf = g => g.sport ?? (String(g.slug ?? "").split("-")[0] in SPORTS ? String(g.slug).split("-")[0] : "cbb");

/** ESPN scoreboard URLs for one sport and day: none for a sport ESPN doesn't cover (tennis) or one the bot doesn't know. */
export const scoreboardUrls = (sport, day) => (SPORTS[sport]?.espn ? SPORTS[sport].queries.map(q => `https://site.api.espn.com/apis/site/v2/sports/${SPORTS[sport].espn}/scoreboard?dates=${day.replaceAll("-", "")}${q ? `&${q}` : ""}`) : []);
export const summaryUrl = (sport, id) => (SPORTS[sport]?.espn && id != null ? `https://site.api.espn.com/apis/site/v2/sports/${SPORTS[sport].espn}/summary?event=${id}` : null);
/** "Duke at UConn", or for tennis "Player A vs Player B" (home slot first: Polymarket's own order). */
export const gameName = g => (sportOf(g) === "tennis" ? `${g.home} vs ${g.away}` : `${g.away} at ${g.home}`);

/**
 * The game's Polymarket moneyline for the site's Sportsbook (docs/sportsbook.md): its slug, CLOB token ids and outcome names,
 * reordered home first by homeIdx. run.mjs stores them in Polymarket's own order (g.pmTokens, g.pmOutcomes) as it watches a
 * game; null for a game stored before 2026-12-13 or with no homeIdx.
 */
export function pmOf(g) {
  const h = g?.homeIdx, t = g?.pmTokens, o = g?.pmOutcomes;
  if ((h !== 0 && h !== 1) || t?.length !== 2 || o?.length !== 2) return null;
  return { slug: g.slug, tokens: [String(t[h]), String(t[1 - h])], outcomes: [String(o[h]), String(o[1 - h])] };
}

/** ESPN's model's chance for the home side from a game summary, or null. */
export function espnPredictor(summary) {
  const h = Number(summary?.predictor?.homeTeam?.gameProjection), a = Number(summary?.predictor?.awayTeam?.gameProjection);
  if (!Number.isFinite(h) || !Number.isFinite(a) || h + a <= 0) return null;
  return Math.round((h / (h + a)) * 1e4) / 1e4;
}

const american = v => { const s = String(v ?? "").trim().toUpperCase(); if (s === "EVEN") return 100; const n = Number(s.replace(/^\+/, "")); return Number.isFinite(n) && Math.abs(n) >= 100 ? n : null; };
const implied = a => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
/** DraftKings' moneyline from ESPN's odds, margin removed: the home side's chance, or null when either price is missing. */
export function bookHome(odds) {
  const h = american(odds?.moneyline?.home?.close?.odds ?? odds?.moneyline?.home?.open?.odds ?? odds?.homeTeamOdds?.moneyLine);
  const a = american(odds?.moneyline?.away?.close?.odds ?? odds?.moneyline?.away?.open?.odds ?? odds?.awayTeamOdds?.moneyLine);
  if (h == null || a == null) return null;
  const ph = implied(h), pa = implied(a);
  return Math.round((ph / (ph + pa)) * 1e4) / 1e4;
}
