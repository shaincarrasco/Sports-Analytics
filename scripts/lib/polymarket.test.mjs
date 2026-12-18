import { describe, expect, it } from "vitest";
import { compactEvent, payoutOf } from "./polymarket.mjs";

const yesNo = (title, question, yes, closed = false, token = title) => ({
  sportsMarketType: "moneyline", question, groupItemTitle: title, outcomes: '["Yes", "No"]', clobTokenIds: JSON.stringify([`${token}-yes`, `${token}-no`]),
  outcomePrices: JSON.stringify([String(yes), String(1 - yes)]), closed, acceptingOrders: true, feesEnabled: true, feeSchedule: { rate: 0.03 }, orderMinSize: 5,
});
// Shaped like Polymarket's epl-ast-lee-2026-12-26 (fetched 2026-12-18).
const soccer = (a = 0.42, d = 0.275, b = 0.305, closed = false) => ({
  slug: "epl-ast-lee-2026-12-26", startTime: "2026-12-26T12:30:00Z",
  markets: [
    yesNo("Aston Villa FC", "Will Aston Villa FC win on 2026-12-26?", a, closed, "avl"),
    yesNo("Draw (Aston Villa FC vs. Leeds United FC)", "Will Aston Villa FC vs. Leeds United FC end in a draw?", d, closed, "draw"),
    yesNo("Leeds United FC", "Will Leeds United FC win on 2026-12-26?", b, closed, "lee"),
  ],
});
const nba = (p = 0.4, closed = false) => ({
  slug: "nba-chi-cha-2026-11-25", startTime: "2026-11-26T00:00:00Z",
  markets: [{ sportsMarketType: "moneyline", question: "Bulls vs. Hornets", outcomes: '["Bulls", "Hornets"]', clobTokenIds: '["b", "h"]', outcomePrices: JSON.stringify([String(p), String(1 - p)]), closed, acceptingOrders: true }],
});

describe("compactEvent", () => {
  it("reads a two-way game as before, with no draw", () => {
    const g = compactEvent(nba());
    expect(g.teams).toEqual(["Bulls", "Hornets"]);
    expect(g.tokens).toEqual(["b", "h"]);
    expect(g.draw).toBeNull();
  });
  it("reads a soccer game's three markets: both teams' Yes and the draw", () => {
    const g = compactEvent(soccer());
    expect(g.teams).toEqual(["Aston Villa FC", "Leeds United FC"]);
    expect(g.tokens).toEqual(["avl-yes", "lee-yes"]);
    expect(g.prices).toEqual([0.42, 0.305]);
    expect(g.draw).toEqual({ token: "draw-yes", price: 0.275 });
    expect(g.feeRate).toBe(0.03);
    expect(g.closed).toBe(false);
  });
  it("skips events that are neither shape (player props, more markets)", () => {
    expect(compactEvent({ slug: "x", startTime: "2026-12-26T12:30:00Z", markets: [yesNo("Someone", "Someone: Anytime Goalscorer", 0.2)].map(m => ({ ...m, sportsMarketType: "soccer_anytime_goalscorer" })) })).toBeNull();
    const two = soccer(); two.markets.pop();
    expect(compactEvent(two)).toBeNull();
  });
});

describe("payoutOf", () => {
  it("pays a two-way game as before", () => {
    expect(payoutOf(compactEvent(nba(1, true)))).toEqual([1, 0]);
    expect(payoutOf(compactEvent(nba(0.6, true)))).toBeNull();
  });
  it("pays a settled 3-way game per market, draw last", () => {
    expect(payoutOf(compactEvent(soccer(0, 1, 0, true)))).toEqual([0, 0, 1]);
    expect(payoutOf(compactEvent(soccer(1, 0, 0, true)))).toEqual([1, 0, 0]);
    expect(payoutOf(compactEvent(soccer(0.5, 0.5, 0.5, true)))).toEqual([0.5, 0.5, 0.5]);
  });
  it("waits while a 3-way game is open or its markets disagree", () => {
    expect(payoutOf(compactEvent(soccer(1, 0, 0, false)))).toBeNull();
    expect(payoutOf(compactEvent(soccer(1, 1, 0, true)))).toBeNull();
    expect(payoutOf(compactEvent(soccer(0.8, 0.1, 0.1, true)))).toBeNull();
  });
});
