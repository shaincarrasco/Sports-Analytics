import { describe, expect, it } from "vitest";
import { compactEvent } from "../../scripts/lib/polymarket.mjs";
import { leagueOf } from "../../scripts/lib/leagues.mjs";
import { DEFAULT_PINS, gameFromEvent, inLeague, leagueKeyOf, matchLabel, mergeGames, readPins, shortTeam, togglePin } from "./book-leagues";
import type { BookGame } from "./book-data";

const NOW = Date.parse("2026-12-18T14:00:00Z");
const yesNo = (title: string, q: string, yes: number, token: string) => ({ sportsMarketType: "moneyline", question: q, groupItemTitle: title, outcomes: '["Yes", "No"]', clobTokenIds: JSON.stringify([`${token}-y`, `${token}-n`]), outcomePrices: JSON.stringify([String(yes), String(1 - yes)]), acceptingOrders: true });
const epl = compactEvent({ slug: "epl-ast-lee-2026-12-19", startTime: "2026-12-19T12:30:00Z", markets: [yesNo("Aston Villa FC", "Will Aston Villa FC win?", 0.42, "a"), yesNo("Draw (Aston Villa FC vs. Leeds United FC)", "Will it end in a draw?", 0.27, "d"), yesNo("Leeds United FC", "Will Leeds United FC win?", 0.31, "l")] })!;
const nba = compactEvent({ slug: "nba-chi-cha-2026-12-18", startTime: "2026-12-19T00:00:00Z", markets: [{ sportsMarketType: "moneyline", question: "Bulls vs. Hornets", outcomes: '["Bulls", "Hornets"]', clobTokenIds: '["b", "h"]', outcomePrices: '["0.4", "0.6"]', acceptingOrders: true }] })!;

describe("gameFromEvent", () => {
  it("reads a US game away-first: Bulls at Hornets, tokens home first", () => {
    const g = gameFromEvent(leagueOf("nba")!, nba, NOW)!;
    expect(g.label).toBe("Bulls at Hornets");
    expect([g.home, g.away, g.homeIdx]).toEqual(["Hornets", "Bulls", 1]);
    expect(g.tokens).toEqual(["h", "b"]);
    expect(g.ask).toEqual({ home: 0.6, away: 0.4 });
    expect(g.drawToken).toBeNull();
    expect(g.status).toBe("upcoming");
  });
  it("reads a soccer game home-first with its draw", () => {
    const g = gameFromEvent(leagueOf("epl")!, epl, NOW)!;
    expect(g.label).toBe("Aston Villa vs Leeds United");
    expect(g.tokens).toEqual(["a-y", "l-y"]);
    expect(g.drawToken).toBe("d-y");
    expect(g.sport).toBe("epl");
  });
  it("drops games that are over or outside the window", () => {
    expect(gameFromEvent(leagueOf("nba")!, { ...nba, closed: true }, NOW)).toBeNull();
    expect(gameFromEvent(leagueOf("nba")!, { ...nba, start: "2026-12-30T00:00:00Z" }, NOW)).toBeNull();
    expect(gameFromEvent(leagueOf("nba")!, { ...nba, start: "2026-12-17T00:00:00Z" }, NOW)).toBeNull();
    expect(gameFromEvent(leagueOf("nba")!, { ...nba, start: "2026-12-18T12:00:00Z" }, NOW)?.status).toBe("live");
  });
});

describe("mergeGames", () => {
  const pm = gameFromEvent(leagueOf("nba")!, nba, NOW)!;
  it("keeps the bot's game and fills in Polymarket's tokens", () => {
    const bot: BookGame = { ...pm, sport: "nba", home: "Charlotte", away: "Chicago", tokens: null, homeIdx: 1, fair: 0.58, ask: null };
    const [g] = mergeGames([bot], [pm]);
    expect([g.home, g.fair, g.tokens]).toEqual(["Charlotte", 0.58, ["h", "b"]]);
  });
  it("flips Polymarket's tokens when the bot's home side is the other team", () => {
    const bot: BookGame = { ...pm, tokens: null, homeIdx: 0, ask: null };
    const [g] = mergeGames([bot], [pm]);
    expect(g.tokens).toEqual(["b", "h"]);
    expect(g.ask).toEqual({ home: 0.4, away: 0.6 });
  });
  it("adds Polymarket games the bot doesn't watch", () => {
    expect(mergeGames([], [pm])).toHaveLength(1);
  });
});

describe("leagues on the tabs", () => {
  it("splits the bot's tennis by tour and keeps old 'tennis' links working", () => {
    expect(leagueKeyOf({ sport: "tennis", slug: "wta-sab-gau-2026-12-18" })).toBe("wta");
    expect(leagueKeyOf({ sport: "tennis", slug: "atp-x-y" })).toBe("atp");
    expect(inLeague({ sport: "tennis", slug: "wta-a-b" }, "tennis")).toBe(true);
    expect(inLeague({ sport: "wta", slug: "wta-a-b" }, "tennis")).toBe(true);
    expect(inLeague({ sport: "nba", slug: "nba-a-b" }, "nba")).toBe(true);
  });
  it("names games the league's way and trims club suffixes", () => {
    expect(matchLabel("cbb", "Duke", "UNC")).toBe("UNC at Duke");
    expect(matchLabel("tennis", "Sinner", "Alcaraz")).toBe("Sinner vs Alcaraz");
    expect(shortTeam("AFC Bournemouth")).toBe("Bournemouth");
    expect(shortTeam("Aston Villa FC")).toBe("Aston Villa");
    expect(shortTeam("FC")).toBe("FC");
  });
  it("reads and toggles pins", () => {
    expect(readPins(null)).toEqual(DEFAULT_PINS);
    expect(readPins("not json")).toEqual(DEFAULT_PINS);
    expect(readPins('["epl","f1","nope","epl"]')).toEqual(["epl"]);
    expect(readPins("[]")).toEqual([]);
    expect(togglePin(["nba", "epl"], "nfl")).toEqual(["nfl", "nba", "epl"]);
    expect(togglePin(["nba", "epl"], "nba")).toEqual(["epl"]);
    expect(togglePin(["nba"], "bkligend")).toEqual(["nba", "bkligend"]);
  });
});
