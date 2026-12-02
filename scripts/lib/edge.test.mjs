import { describe, expect, it } from "vitest";
import { allIn, bestPregame, bookEdge, buildParlays, impliedMargin, liveBlend, judgeSlip, liveWinProb, pmFair, secondsLeft, stakeShare } from "./edge.mjs";
import { compactBook, compactEvent, pairGames, walkAsks } from "./polymarket.mjs";
import { remainingAt, elapsedFrom, winProb } from "../../src/lib/win-prob.ts";

const leg = (gameId, fair, american) => ({ id: `${gameId}${american}`, gameId, fair, american });

describe("prices", () => {
  it("charges the taker fee", () => { expect(allIn(0.5)).toBeCloseTo(0.5125); expect(allIn(0.5, 0)).toBe(0.5); });
  it("only trusts a tight, deep, two-sided market", () => {
    expect(pmFair({ bid: 0.59, ask: 0.61 }).fair).toBeCloseTo(0.6);
    expect(pmFair({ bid: null, ask: 0.99 }).fair).toBeNull();
    expect(pmFair({ bid: 0.45, ask: 0.55 }).why).toMatch(/10 cents/);
    expect(pmFair({ bid: 0.59, ask: 0.61, bidUsd: 10, askUsd: 5000 }).why).toMatch(/thin/);
    expect(pmFair(null).fair).toBeNull();
  });
  it("cuts a claimed edge and leaves a negative one alone", () => {
    const e = bookEdge(0.55, 100); expect(e.ev).toBeCloseTo(0.1); expect(e.keep).toBeCloseTo(0.023);
    expect(bookEdge(0.5, -110).keep).toBeCloseTo(bookEdge(0.5, -110).ev);
    expect(bookEdge(0.5, null)).toBeNull(); expect(bookEdge(null, -110)).toBeNull();
  });
  it("never stakes without an edge and caps at 1%", () => { expect(stakeShare(-0.02, 2)).toBe(0); expect(stakeShare(0, 2)).toBe(0); expect(stakeShare(5, 2)).toBe(0.01); });
});

describe("parlays", () => {
  it("refuses to build from losing legs", () => expect(buildParlays([leg("a", 0.5, -110), leg("b", 0.5, -110), leg("c", 0.52, 100)])).toEqual([]));
  it("uses one leg per game and ranks by kept edge", () => {
    const p = buildParlays([leg("a", 0.55, 100), leg("a", 0.56, 100), leg("b", 0.55, 100), leg("c", 0.51, 100)]);
    expect(p[0].legs.map(l => l.gameId)).toEqual(expect.arrayContaining(["a", "b"]));
    for (const x of p) expect(new Set(x.legs.map(l => l.gameId)).size).toBe(x.legs.length);
    expect(p[0].keep).toBeGreaterThanOrEqual(p.at(-1).keep);
  });
  it("prices a slip and names the weakest leg", () => {
    const j = judgeSlip([leg("a", 0.55, 100), leg("b", 0.45, 100)]);
    expect(j.prob).toBeCloseTo(0.2475); expect(j.dec).toBe(4); expect(j.ev).toBeCloseTo(-0.01); expect(j.weakest.id).toBe("b100"); expect(j.without).toBeCloseTo(0.1);
    expect(judgeSlip([leg("a", 0.55, 100), leg("a", 0.5, 110)]).ok).toBe(false);
    expect(judgeSlip([]).ok).toBe(false);
    expect(judgeSlip([leg("a", 0.55, 100), leg("b", 0.55, 100)], 3.6).ev).toBeCloseTo(0.089);
  });
});

describe("live win probability matches the site's", () => {
  it("same numbers as src/lib/win-prob.ts", () => {
    for (const [m, per, clk, pm] of [[0, 1, 1200, 5], [12, 2, 300, -3], [-4, 2, 20, 8], [2, 3, 120, 0], [0, 2, 0, 0]])
      expect(liveWinProb(m, secondsLeft(per, clk), pm)).toBeCloseTo(winProb(m, per <= 2 ? remainingAt(elapsedFrom(per, clk)) : clk, pm), 5);
  });
  it("inverts at the tip", () => { for (const p of [0.1, 0.5, 0.77, 0.95]) expect(liveWinProb(0, 2400, impliedMargin(p))).toBeCloseTo(p, 3); });
});

describe("Polymarket parsing", () => {
  it("reads levels in any order and walks the asks", () => {
    const b = compactBook({ bids: [{ price: "0.1", size: "5" }, { price: "0.4", size: "10" }], asks: [{ price: "0.9", size: "1" }, { price: "0.42", size: "10" }], timestamp: "1" });
    expect([b.bid, b.ask]).toEqual([0.4, 0.42]); expect(b.bidUsd).toBeCloseTo(4);
    expect(walkAsks(b.asks, 4.2).price).toBeCloseTo(0.42); expect(walkAsks(b.asks, 50)).toBeNull();
  });
  it("keeps spreads and totals with the right side first", () => {
    const m = (sportsMarketType, question, outs) => ({ sportsMarketType, question, outcomes: JSON.stringify(outs), clobTokenIds: '["1","2"]', outcomePrices: '["0.5","0.5"]' });
    const g = compactEvent({ slug: "s", startTime: "2026-12-01T22:00:00Z", markets: [m("moneyline", "A vs. B", ["A", "B"]), m("spreads", "Spread: B (-10.5)", ["B", "A"]), m("totals", "A vs. B: O/U 140.5", ["Over", "Under"])] });
    expect(g.spreads[0]).toMatchObject({ team: 1, line: -10.5 }); expect(g.totals[0].line).toBe(140.5);
    expect(compactEvent({ slug: "f", markets: [] })).toBeNull();
  });
  it("pairs games in either order and never guesses between two", () => {
    const ev = (id, h, a) => ({ id, date: "2026-12-01T22:00:00Z", home: { name: h }, away: { name: a } });
    const pm = { teams: ["San José State Spartans", "Duke Blue Devils"], start: "2026-12-01T22:00:00Z" };
    const [p] = pairGames([pm], [ev("1", "Duke Blue Devils", "San Jose State Spartans"), ev("2", "X", "Y")]);
    expect(p).toMatchObject({ homeIdx: 1, espn: { id: "1" } });
    expect(pairGames([{ ...pm, teams: ["Nobody", "Duke Blue Devils"] }], [ev("1", "Duke Blue Devils", "Q"), ev("3", "Duke Blue Devils", "Z")])).toEqual([]);
  });
});

describe("signals together", () => {
  it("gives the numbers the Python fit gave (bot/research/round2.py)", () => {
    for (const [tipPrice, price, margin, remaining, period, want] of [[0.6, 0.7, 5, 1500, 1, 0.725033], [0.3, 0.55, 4, 300, 2, 0.61121], [0.8, 0.5, -6, 600, 2, 0.459351], [0.5, 0.4, -2, 120, 3, 0.349696], [0.9, 0.97, 20, 900, 2, 0.983451]])
      expect(liveBlend({ tipPrice, price, margin, remaining, period })).toBeCloseTo(want, 4);
  });
  it("is the same game seen from either bench", () => {
    const h = liveBlend({ price: 0.62, tipPrice: 0.55, margin: 3, remaining: 700, period: 2 }), a = liveBlend({ price: 0.38, tipPrice: 0.45, margin: -3, remaining: 700, period: 2 });
    expect(h + a).toBeCloseTo(1, 6);
  });
  it("falls back in the order the data ranked them", () => {
    expect(bestPregame({ pm: 0.6, spread: -3, dhr: 0.7 })).toEqual({ p: 0.6, from: "Polymarket" });
    expect(bestPregame({ spread: -5.5, dhr: 0.7 }).from).toBe("DraftKings spread"); expect(bestPregame({ spread: -5.5 }).p).toBeGreaterThan(0.65);
    expect(bestPregame({ dhr: 0.7 })).toEqual({ p: 0.7, from: "DHR" }); expect(bestPregame({})).toBeNull();
  });
});
