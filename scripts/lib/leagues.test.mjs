import { describe, expect, it } from "vitest";
import { ESPN_PATHS, FEATURED, GAME_LEAGUES, LEAGUES, espnScoreboardUrl, groupOf, grouped, leagueBySeries, leagueOf, leagueOfSlug, searchLeagues } from "./leagues.mjs";

describe("leagues block", () => {
  it("lists every league once, with a unique code and series", () => {
    expect(LEAGUES.length).toBeGreaterThan(300);
    expect(new Set(LEAGUES.map(l => l.id)).size).toBe(LEAGUES.length);
    expect(new Set(LEAGUES.map(l => l.series)).size).toBe(LEAGUES.length);
  });
  it("keeps the paper bot's league codes and series ids", () => {
    expect(leagueOf("cbb")?.series).toBe(10470);
    expect(leagueOf("cwbb")?.series).toBe(10471);
    expect(leagueOf("cfb")?.series).toBe(12756);
    expect(leagueOf("nfl")?.series).toBe(12185);
    expect(leagueOf("tennis")?.id).toBe("atp");
    expect(leagueOf("wta")?.series).toBe(10366);
  });
  it("puts the featured leagues first, in order", () => {
    const first = LEAGUES.slice(0, FEATURED.length).map(l => l.id);
    expect(first).toEqual(FEATURED.filter(id => leagueOf(id)));
  });
  it("sorts codes into sports", () => {
    expect(groupOf("nba")).toBe("Basketball");
    expect(groupOf("bkligend")).toBe("Basketball");
    expect(groupOf("rl")).toBe("Esports"); // Rocket League, not rugby league
    expect(groupOf("rlnrl")).toBe("Rugby");
    expect(groupOf("cricipl")).toBe("Cricket");
    expect(groupOf("epl")).toBe("Soccer");
    expect(groupOf("ufc")).toBe("Fighting");
  });
  it("leaves outright events (races, golf) off the board", () => {
    expect(leagueOf("f1")?.kind).toBe("outright");
    expect(leagueOf("pga")?.kind).toBe("outright");
    expect(GAME_LEAGUES.some(l => l.id === "f1")).toBe(false);
    expect(GAME_LEAGUES.some(l => l.id === "nba")).toBe(true);
  });
  it("maps every ESPN path to a listed league", () => {
    for (const id of Object.keys(ESPN_PATHS)) expect(leagueOf(id)?.espn).toBe(ESPN_PATHS[id]);
    expect(espnScoreboardUrl("nhl", "2026-12-18")).toBe("https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=20261218");
    expect(espnScoreboardUrl("lol", "2026-12-18")).toBeNull();
  });
  it("finds a game's league from its slug, longest code first", () => {
    expect(leagueOfSlug("nba-chi-cha-2026-11-25")?.id).toBe("nba");
    expect(leagueOfSlug("epl-ast-lee-2026-12-26")?.id).toBe("epl");
    expect(leagueOfSlug("atp-doubles-smith-jones-2026-12-18")?.id).toBe("atp-doubles");
    expect(leagueOfSlug("nope")).toBeNull();
    expect(leagueBySeries("10345")?.id).toBe("nba");
  });
  it("groups and searches", () => {
    const g = grouped();
    expect(g[0][0]).toBe("Football");
    expect(g.find(([name]) => name === "Golf")).toBeUndefined();
    expect(searchLeagues("premier").some(l => l.id === "epl")).toBe(true);
    expect(searchLeagues("brasileirao").some(l => l.id === "bra")).toBe(true);
    expect(searchLeagues("")).toHaveLength(GAME_LEAGUES.length);
  });
});
