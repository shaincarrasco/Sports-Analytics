import { describe, expect, it } from "vitest";
import { leagueOf } from "../scripts/lib/leagues.mjs";
import { SPORTS, gameName, scoreboardUrls, sportOf, summaryUrl } from "./sports.mjs";
import { SPORT_KEYS, SPORT_NAMES } from "./rules.mjs";

describe("SPORTS: the leagues block is the source of series and ESPN paths", () => {
  it("keeps the five original entries exactly, and their series match the leagues block", () => {
    expect(Object.keys(SPORTS).slice(0, 5)).toEqual(["cbb", "cwbb", "cfb", "nfl", "tennis"]);
    expect(SPORTS.cbb).toEqual({ label: "Men's college basketball", short: "CBB", series: 10470, espn: "basketball/mens-college-basketball", queries: ["groups=50&limit=400"] });
    expect(SPORTS.cfb.queries).toEqual(["groups=80&limit=300", "groups=81&limit=300"]);
    for (const k of ["cbb", "cwbb", "cfb", "nfl"]) expect(SPORTS[k].series).toBe(leagueOf(k).series);
    expect(SPORTS.tennis.series).toBe(leagueOf("atp").series);
  });
  it("adds the two-way leagues with series and espn from leagueOf", () => {
    for (const k of ["nba", "nhl", "wnba", "mlb", "ncaahockey"]) {
      expect(SPORTS[k].series).toBe(leagueOf(k).series);
      expect(SPORTS[k].espn).toBe(leagueOf(k).espn);
      expect(SPORTS[k].queries).toEqual([""]);
    }
    expect(SPORTS.nba).toMatchObject({ label: "NBA", short: "NBA", espn: "basketball/nba" });
    expect(SPORTS.nhl).toMatchObject({ label: "NHL", short: "NHL", espn: "hockey/nhl" });
    expect(SPORTS.wnba).toMatchObject({ label: "WNBA", short: "WNBA", espn: "basketball/wnba" });
    expect(SPORTS.mlb).toMatchObject({ label: "MLB", short: "MLB", espn: "baseball/mlb" });
    expect(SPORTS.ncaahockey).toMatchObject({ label: "Men's college hockey", short: "CHKY", espn: "hockey/mens-college-hockey" });
  });
  it("has a rules sport key and name for every SPORTS entry, and no extra ones", () => {
    expect([...SPORT_KEYS].sort()).toEqual(Object.keys(SPORTS).sort());
    for (const k of SPORT_KEYS) expect(SPORT_NAMES[k]).toBeTruthy();
  });
});

describe("ESPN URLs for the new sports", () => {
  it("scoreboardUrls returns the NBA scoreboard for the day", () => {
    expect(scoreboardUrls("nba", "2026-12-18")).toEqual(["https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261218"]);
  });
  it("gives every new sport one scoreboard URL and a summary URL", () => {
    expect(scoreboardUrls("nhl", "2026-12-18")).toEqual(["https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=20261218"]);
    expect(scoreboardUrls("ncaahockey", "2026-12-18")).toEqual(["https://site.api.espn.com/apis/site/v2/sports/hockey/mens-college-hockey/scoreboard?dates=20261218"]);
    expect(summaryUrl("mlb", "401")).toBe("https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary?event=401");
  });
  it("names an NBA game away at home and reads a game's sport from its own field", () => {
    expect(gameName({ sport: "nba", home: "Celtics", away: "Knicks" })).toBe("Knicks at Celtics");
    expect(sportOf({ sport: "nhl", slug: "nhl-bos-nyr-2026-12-18" })).toBe("nhl");
    expect(sportOf({ slug: "nba-bos-nyr-2026-12-18" })).toBe("nba");
  });
});
