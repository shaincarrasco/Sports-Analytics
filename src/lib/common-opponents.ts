// Common opponents: every team both sides of a matchup have already played, with each side's
// showing against that "control" team, so a reader can line the two up and pick the film to watch.
// Pure (no React, no fetching) so every rule can be tested.
//
// "Better showing" uses each game's adjusted rating (TeamGame.perf: efficiency margin after opponent
// and venue), so a road win and a home win against the same team compare fairly. When either side
// lacks it (non-D-I games, or games the efficiency feed hasn't filled in yet), the point margin
// decides instead, adjusted for site: the home edge is taken off a home win and added to a road one.
import type { TeamGame, Venue } from "./types";

export type Side = "a" | "b";
/** One completed game against the common opponent, from one side's point of view. */
export type CommonGame = {
  id: string; day: string; venue: Venue; pts: number; oppPts: number; result: "W" | "L";
  margin: number; /** Margin with the home edge removed (home: −edge, away: +edge, neutral: as is). */ siteMargin: number; perf: number | null; offEff: number | null; defEff: number | null; pace: number | null;
};
export type CommonOpponent = {
  key: string; name: string; slug: string | null; rank: number | null; conf: string | null;
  a: CommonGame[]; b: CommonGame[];
  /** Average adjusted rating (per 100), raw point margin and site-adjusted margin for each side against this team. */
  aPerf: number | null; bPerf: number | null; aMargin: number; bMargin: number; aSite: number; bSite: number;
  /** What decided the comparison, the gap (a − b, in that unit) and who came out ahead (null = about even). */
  basis: "perf" | "margin"; gap: number; edge: Side | null;
  /** Both sides played this team at the same kind of site (both home, both away or both neutral). */
  sameSite: boolean;
};
/** Record and averages against the common opponents (averaged per opponent, so a team met twice counts once). perf is null unless every one is rated. */
export type SideTotals = { w: number; l: number; margin: number; site: number; perf: number | null; better: number };
export type CommonReport = {
  opponents: CommonOpponent[];
  a: SideTotals; b: SideTotals; even: number;
  /** The common opponent where the two showings differ most (top-150 opponents first): the first film to compare (null if every one is about even). */
  watchFirst: string | null;
  /** Games the two teams have already played against each other (from A's point of view). */
  meetings: CommonGame[];
};

/** Adjusted ratings closer than this (points per 100) count as about even. */
export const EVEN_PERF = 4;
/** "Watch first" prefers common opponents ranked this high or better (DHR), when any differ. */
export const WATCH_MAX_RANK = 150;
/** Site-adjusted margins closer than this (points) count as about even, when no rating is available. */
export const EVEN_MARGIN = 4;

const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
const round1 = (v: number) => Math.round(v * 10) / 10;
const oppKey = (g: TeamGame) => g.oppSlug ?? (g.oppId ? `id:${g.oppId}` : `name:${g.opp.toLowerCase()}`);

function played(g: TeamGame): g is TeamGame & { pts: number; oppPts: number; result: "W" | "L" } {
  return g.result != null && g.pts != null && g.oppPts != null;
}
function toCommon(g: TeamGame & { pts: number; oppPts: number; result: "W" | "L" }, edge: number): CommonGame {
  const margin = g.pts - g.oppPts;
  const siteMargin = round1(g.venue === "H" ? margin - edge : g.venue === "A" ? margin + edge : margin);
  return { id: g.id, day: g.day, venue: g.venue, pts: g.pts, oppPts: g.oppPts, result: g.result, margin, siteMargin, perf: g.perf, offEff: g.offEff, defEff: g.defEff, pace: g.pace };
}
function group(games: TeamGame[], skip: Set<string>, edge: number) {
  const m = new Map<string, { g: TeamGame; list: CommonGame[] }>();
  for (const g of games) {
    if (!played(g)) continue;
    const k = oppKey(g);
    if (skip.has(k)) continue;
    const row = m.get(k) ?? { g, list: [] };
    row.list.push(toCommon(g, edge));
    m.set(k, row);
  }
  return m;
}
const avgPerf = (list: CommonGame[]) => (list.every(x => x.perf != null) ? round1(mean(list.map(x => x.perf!))) : null);

/**
 * Teams both sides have played (completed games only). `aKeys` / `bKeys` are each team's own
 * identifiers (slug, `id:<id>`), so games between the two sides are pulled out as `meetings`.
 * `homeEdge` is the home-court edge in points (Meta.model.homeEdgePointsPerGame) for the margin fallback.
 * Sorted with the strongest common opponent first (DHR rank), unranked last.
 */
export function commonOpponents(aGames: TeamGame[], bGames: TeamGame[], aKeys: string[], bKeys: string[], homeEdge = 0): CommonReport {
  const skip = new Set([...aKeys, ...bKeys]);
  const A = group(aGames, skip, homeEdge), B = group(bGames, skip, homeEdge);
  const bSet = new Set(bKeys);
  const meetings = aGames.filter(played).filter(g => bSet.has(oppKey(g))).map(g => toCommon(g, homeEdge));

  const opponents: CommonOpponent[] = [];
  for (const [key, ra] of A) {
    const rb = B.get(key);
    if (!rb) continue;
    const a = ra.list, b = rb.list;
    const aPerf = avgPerf(a), bPerf = avgPerf(b);
    const aMargin = round1(mean(a.map(x => x.margin))), bMargin = round1(mean(b.map(x => x.margin)));
    const aSite = round1(mean(a.map(x => x.siteMargin))), bSite = round1(mean(b.map(x => x.siteMargin)));
    const basis = aPerf != null && bPerf != null ? "perf" : "margin";
    const gap = round1(basis === "perf" ? aPerf! - bPerf! : aSite - bSite);
    const even = basis === "perf" ? EVEN_PERF : EVEN_MARGIN;
    const sites = (l: CommonGame[]) => [...new Set(l.map(x => x.venue))].sort().join();
    opponents.push({
      key, name: ra.g.opp, slug: ra.g.oppSlug, rank: ra.g.oppRank ?? rb.g.oppRank, conf: ra.g.oppConf ?? rb.g.oppConf,
      a, b, aPerf, bPerf, aMargin, bMargin, aSite, bSite, basis, gap,
      edge: Math.abs(gap) < even ? null : gap > 0 ? "a" : "b",
      sameSite: sites(a) === sites(b),
    });
  }
  opponents.sort((x, y) => (x.rank ?? 9999) - (y.rank ?? 9999) || x.name.localeCompare(y.name));

  const totals = (side: Side): SideTotals => {
    const games = opponents.flatMap(o => o[side]);
    const perOpp = opponents.map(o => (side === "a" ? o.aPerf : o.bPerf));
    return {
      w: games.filter(g => g.result === "W").length,
      l: games.filter(g => g.result === "L").length,
      margin: round1(mean(opponents.map(o => (side === "a" ? o.aMargin : o.bMargin)))),
      site: round1(mean(opponents.map(o => (side === "a" ? o.aSite : o.bSite)))),
      perf: perOpp.length && perOpp.every(v => v != null) ? round1(mean(perOpp as number[])) : null,
      better: opponents.filter(o => o.edge === side).length,
    };
  };
  // Rated gaps are per 100 possessions, margins per game (~70 possessions); scale so they compare.
  const size = (o: CommonOpponent) => Math.abs(o.basis === "perf" ? o.gap * 0.7 : o.gap);
  // Film of a blowout over a bottom team says little, so prefer opponents in the top WATCH_MAX_RANK.
  const differ = opponents.filter(o => o.edge);
  const quality = differ.filter(o => o.rank != null && o.rank <= WATCH_MAX_RANK);
  const rated = quality.length ? quality : differ;
  const watchFirst = rated.length ? rated.reduce((p, o) => (size(o) > size(p) ? o : p)).key : null;

  return { opponents, a: totals("a"), b: totals("b"), even: opponents.filter(o => !o.edge).length, watchFirst, meetings };
}

/** "vs" at home, "at" on the road, "vs" + neutral marker at a neutral site. */
export const siteWord = (v: Venue) => (v === "A" ? "at" : "vs");
export const siteLabel = (v: Venue) => (v === "H" ? "Home" : v === "A" ? "Away" : "Neutral");

/** One-line headline for the comparison, or null when there are no common opponents. */
export function commonHeadline(r: CommonReport, aName: string, bName: string): string | null {
  const n = r.opponents.length;
  if (!n) return null;
  const { a, b, even } = r;
  if (n === 1) {
    const o = r.opponents[0];
    const who = o.edge === "a" ? aName : o.edge === "b" ? bName : null;
    return `Both have played ${o.name}. ${who ? `${who} had the better showing.` : "The two showings were about even."}`;
  }
  if (!a.better && !b.better) return `Both have played ${n} teams. The showings were about even against all of them.`;
  const [lead, trail, lt, tt] = a.better >= b.better ? [aName, bName, a, b] : [bName, aName, b, a];
  const evenNote = even ? `, about even against ${even}` : "";
  if (lt.better === tt.better) return `Both have played ${n} teams. Each had the better showing against ${lt.better}${evenNote}.`;
  return `Both have played ${n} teams. ${lead} had the better showing against ${lt.better}, ${trail} against ${tt.better}${evenNote}.`;
}

/** A YouTube search for the game's film: "<team> vs <opponent> <Mon D, YYYY> basketball". */
export function filmSearch(team: string, opp: string, day: string): string {
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${team} vs ${opp} ${date} basketball`)}`;
}
