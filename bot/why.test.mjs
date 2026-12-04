import { describe, expect, it } from "vitest";
import { newState, watchGame } from "./engine.mjs";
import { betText, liveBets, whyFill, whyShort } from "./why.mjs";

const game = (s, slug, home, away) => watchGame(s, { slug, espnId: `e-${slug}`, start: "2026-12-02T23:00Z", home, away, homeIdx: 0, feeRate: 0.05, accepting: true });

describe("why each bet was placed", () => {
  it("explains a resting-bid fill as a coin flip filled at the bid", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    const why = whyFill(g, { strat: "maker_join", side: "away", price: 0.41, shares: 5, fee: 0, cost: 2.05, fair: 0.43, phase: "pre" });
    expect(why).toMatch(/A coin flip picked Florida/);
    expect(why).toMatch(/best bid, 41¢/);
    expect(why).toMatch(/fair price for Florida was 43¢/);
  });
  it("explains a live-model fill with its edge, the score and the clock", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    const why = whyFill(g, { strat: "live_blend", side: "home", price: 0.6, shares: 1.6, fee: 0.0192, cost: 1, fair: 0.7, phase: "live", score: -3, left: 754, twin: { side: "away", price: 0.4 } });
    expect(why).toMatch(/had Duke at 70% against an asking price of 60¢ plus a 1¢ fee: 9¢ of edge/);
    expect(why).toMatch(/Florida up 3, 12:34 left/);
    expect(why).toMatch(/coin-flip twin bought Florida/);
  });
});

describe("alert text", () => {
  it("names the side, the price and what it pays, for one side or both", () => {
    const s = newState(0), g = game(s, "a", "Vermont", "Princeton");
    g.fills = [{ t: 1, strat: "maker_join", side: "home", price: 0.42, shares: 5, fee: 0, cost: 2.1, fair: 0.43, phase: "pre" }];
    g.spent = 2.1;
    expect(betText(g)).toBe("Vermont at 42¢, pays $5.00 if Vermont wins (+$2.90)");
    expect(whyShort(g, g.fills[0])).toMatch(/Coin-flip side/);
    g.fills.push({ t: 2, strat: "live_blend", side: "away", price: 0.5, shares: 1.9, fee: 0.05, cost: 1, fair: 0.62, phase: "live" });
    g.spent = 3.1;
    expect(betText(g)).toBe("Vermont at 42¢, pays $5.00 if Vermont wins (+$1.90); Princeton at 53¢, pays $1.90 if Princeton wins (-$1.20)");
    expect(whyShort(g, g.fills[1])).toBe("Live model had Princeton at 62% against a 50¢ ask.");
  });
});

describe("live section", () => {
  it("lists positions with payouts by result, the current value, waiting bids, shouts and the parlay", () => {
    const s = newState(0);
    const g = game(s, "a", "Duke", "Florida");
    g.fills = [
      { t: 1, strat: "maker_join", side: "home", price: 0.5, shares: 5, fee: 0, cost: 2.5, fair: 0.5, phase: "pre" },
      { t: 2, strat: "every_game", side: "away", price: 0.4, shares: 2.4, fee: 0.01, cost: 1, fair: 0.42, phase: "live", score: 2, left: 900 },
    ];
    g.spent = 3.5;
    const w = game(s, "b", "Kansas", "Gonzaga");
    w.resting = { side: "away", price: 0.45, shares: 5, t: 3 };
    s.shouts = [{ gameId: "e-b", market: "moneyline", side: "home", home: "Kansas", away: "Gonzaga", start: "2026-12-03T01:00Z", american: 150, dec: 2.5, fair: 0.45, ev: 0.125, keep: 0.03, result: null }];
    const live = liveBets(s, { markOf: (_, side) => (side === "home" ? 0.6 : 0.38), liveOf: x => (x.slug === "a" ? { state: "in", period: 2, clock: 600, hs: 40, as: 38 } : null) });

    const p = live.positions[0];
    expect(p).toMatchObject({ home: "Duke", spent: 3.5, ifHome: { team: "Duke", pays: 5, profit: 1.5 }, ifAway: { team: "Florida", pays: 2.4, profit: -1.1 }, live: { hs: 40 } });
    expect(p.value).toBeCloseTo(5 * 0.6 + 2.4 * 0.38, 2);
    expect(p.fills.map(f => f.why)).toEqual([expect.stringMatching(/coin flip/), expect.stringMatching(/control/)]);
    expect(live.waiting).toEqual([expect.objectContaining({ kind: "bid", team: "Gonzaga", cost: 2.25, payout: 5 })]);
    expect(live.shouts[0]).toMatchObject({ text: "Kansas to win", payout: 2.5, profit: 1.5 });
    expect(live.shouts[0].why).toMatch(/breaks even at 40%/);
    expect(live.totals).toMatchObject({ games: 1, staked: 3.5, waiting: 2.25 });
  });
  it("leaves the value out when a book is missing rather than guessing", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    g.fills = [{ t: 1, strat: "maker_join", side: "home", price: 0.5, shares: 5, fee: 0, cost: 2.5, phase: "pre" }];
    g.spent = 2.5;
    expect(liveBets(s).positions[0].value).toBeNull();
    expect(liveBets(s).totals.value).toBeNull();
  });
});
