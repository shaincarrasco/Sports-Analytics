import { describe, expect, it } from "vitest";
import { betResult, betWhat, botActivity, hoopsRoot, sportsbookHref, type BotSnap } from "./paper-bot";

const settled: BotSnap = {
  v: 2,
  strategies: [{ key: "deuce", label: "Deuce tennis model" }],
  games: [{
    slug: "atp-maia-tien-mensik", sport: "tennis", deuceId: "401", result: "away",
    fills: [
      { strat: "deuce", side: "away", team: "Learner Tien", price: 0.42, cost: 1, pnl: 1.3762 },
      { strat: "picks", side: "home", team: "Jakub Mensik", price: 0.59, cost: 2, pnl: -2 },
    ],
  }],
};

describe("botActivity", () => {
  it("shows nothing for a v1 snapshot or a match the bot never paired", () => {
    expect(botActivity({ ...settled, v: 1 }, "401")).toBeNull();
    expect(botActivity(settled, "999")).toBeNull();
    expect(botActivity(null, "401")).toBeNull();
  });
  it("reads a settled match's bets with their results", () => {
    const a = botActivity(settled, "401")!;
    expect(a.slug).toBe("atp-maia-tien-mensik");
    expect(a.bets.map(b => `${betWhat(b)} · ${betResult(b)}`)).toEqual(["$1.00 on Learner Tien at 42¢ · won +$1.38", "$2.00 on Jakub Mensik at 59¢ · lost −$2.00"]);
    expect(a.bets[0].label).toBe("Deuce tennis model");
    expect(a.bets[1].label).toBe("Market favourite");
  });
  it("reads open positions and waiting bids (matched by slug) before the match is over", () => {
    const snap: BotSnap = {
      v: 2,
      upcoming: [{ slug: "wta-x", sport: "tennis", deuceId: "77", bets: [{ strat: "deuce", status: "placed", side: "home", team: "A", price: 0.4, usd: 1 }] }],
      live: {
        positions: [{ slug: "wta-x", sport: "tennis", deuceId: "77", fills: [{ strat: "deuce", side: "away", team: "Emma Navarro", price: 0.4, cost: 1 }] }],
        waiting: [{ slug: "wta-x", strat: "maker_join", team: "Linda Noskova", price: 0.55, cost: 0.6 }],
      },
    };
    const a = botActivity(snap, "77")!;
    expect(a.bets.map(b => `${betWhat(b)} · ${betResult(b)}`)).toEqual(["$1.00 on Emma Navarro at 40¢ · waiting", "Bid $0.60 on Linda Noskova at 55¢ · not filled yet"]);
  });
  it("falls back to the plan's placed bets, and ignores bets only planned", () => {
    const snap: BotSnap = { v: 2, upcoming: [{ slug: "atp-y", sport: "tennis", deuceId: "5", bets: [
      { strat: "deuce", status: "placed", team: "Arthur Fils", price: 0.47, usd: 1 },
      { strat: "picks", status: "planned", team: "Joao Fonseca", price: 0.55, usd: 2 },
    ] }] };
    expect(botActivity(snap, "5")!.bets.map(betWhat)).toEqual(["$1.00 on Arthur Fils at 47¢"]);
    expect(botActivity({ v: 2, upcoming: [{ slug: "z", sport: "tennis", deuceId: "6", bets: [{ strat: "picks", status: "planned", team: "B", price: 0.5, usd: 2 }] }] }, "6")).toBeNull();
  });
  it("calls a void match a refund", () => {
    const snap: BotSnap = { v: 2, games: [{ slug: "s", sport: "tennis", deuceId: "8", result: "void", fills: [{ strat: "deuce", side: "home", team: "C", price: 0.5, cost: 1, pnl: 0 }] }] };
    expect(betResult(botActivity(snap, "8")!.bets[0])).toBe("match void, refunded");
  });
});

describe("sportsbookHref", () => {
  it("builds the D1 Hoops address from this site's base path", () => {
    expect(hoopsRoot("/Sports-Analytics/tennis")).toBe("/Sports-Analytics/d1-hoops");
    expect(sportsbookHref("atp-a b", "/Sports-Analytics/tennis")).toBe("/Sports-Analytics/d1-hoops/book/game/?slug=atp-a%20b");
    expect(sportsbookHref("x", "")).toBe("https://shaincarrasco.github.io/Sports-Analytics/d1-hoops/book/game/?slug=x");
  });
});
