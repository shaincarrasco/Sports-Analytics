import { describe, expect, it } from "vitest";
import { LIMITS, equity, evalue, newState, predictorBoard, scoreboard, settle, step, watchGame } from "./engine.mjs";

const T0 = Date.parse("2026-12-01T22:00:00Z");
const mk = (bid, ask) => ({ bid, ask, bidUsd: 5000, askUsd: 5000, asks: [[ask, 5000], [ask + 0.01, 5000]] });
const books = (bid, ask) => ({ home: mk(bid, ask), away: mk(+(1 - ask).toFixed(4), +(1 - bid).toFixed(4)) });
const setup = (slug = "g") => { const s = newState(0); const g = watchGame(s, { slug, start: new Date(T0).toISOString(), home: "H", away: "A", feeRate: 0.05, accepting: true }); return { s, g }; };
const pre = (mins, b, extra = {}) => ({ now: T0 - mins * 60e3, phase: "pre", books: b, rnd: () => 0.1, ...extra });
const live = (min, period, clock, margin, b, extra = {}) => ({ now: T0 + min * 60e3, phase: "live", period, clock, margin, books: b, rnd: () => 0.1, ...extra });

describe("sizing rules", () => {
  it("never spends more than $10 on a game or two pieces within 6 minutes, whatever the signals say", () => {
    const { s, g } = setup();
    step(s, g, pre(30, books(0.49, 0.5)));
    let last = -Infinity, fills = 0;
    for (let m = 0; m < 120; m += 0.3) {
      const b = books(0.2, 0.21);
      for (const e of step(s, g, live(m, m < 60 ? 1 : 2, Math.max(1, 1200 - (m % 60) * 20), 25, b))) if (e.type === "fill") { expect(e.fill.t - last).toBeGreaterThanOrEqual(LIMITS.gapMs); last = e.fill.t; fills++; }
      expect(g.spent).toBeLessThanOrEqual(LIMITS.perGame);
    }
    expect(fills).toBeGreaterThan(1);
  });
  it("holds cash back: cash never goes below zero with many games at once", () => {
    const s = newState(0); s.cash = 3;
    const gs = Array.from({ length: 30 }, (_, i) => watchGame(s, { slug: `g${i}`, start: new Date(T0).toISOString(), feeRate: 0.05, accepting: true }));
    for (let m = 60; m > 6; m -= 1) for (const g of gs) step(s, g, pre(m, books(0.49, 0.5)));
    expect(s.cash).toBeGreaterThanOrEqual(0);
  });
});

describe("fills are pessimistic", () => {
  // A home team up 12 that the market still prices at a coin flip: the combined model wants it.
  const want = (s, g) => { step(s, g, pre(30, books(0.5, 0.51))); g.resting = null; step(s, g, live(50, 2, 700, 20, books(0.5, 0.51))); expect(g.pending).toBeNull(); return step(s, g, live(50.3, 2, 690, 20, books(0.5, 0.51))); };
  it("a taker order decided now fills at a later look, at that look's price, with the fee inside the stake", () => {
    const { s, g } = setup();
    expect(want(s, g).filter(e => e.type === "fill")).toEqual([]);
    expect(g.pending).toMatchObject({ strat: "live_blend", side: "home", usd: 1 });
    const [e] = step(s, g, live(50.7, 2, 680, 20, books(0.51, 0.52)));
    expect(e.fill).toMatchObject({ strat: "live_blend", role: "taker", side: "home", price: 0.52, cost: 1 });
    expect(e.fill.shares * (0.52 + 0.05 * 0.52 * 0.48)).toBeCloseTo(1, 2);
    expect(s.cash).toBe(999);
  });
  it("misses when the price ran away", () => {
    const { s, g } = setup(); want(s, g);
    expect(step(s, g, live(50.7, 2, 680, 20, books(0.6, 0.61)))[0]).toMatchObject({ type: "miss", why: "price moved away" });
    expect(s.cash).toBe(1000);
  });
  it("a resting bid fills only when the ask comes down to it, and is pulled before the tip", () => {
    const { s, g } = setup();
    step(s, g, pre(60, books(0.48, 0.52)));
    expect(g.resting).toMatchObject({ shares: 5 });
    const { side, price } = g.resting;
    step(s, g, pre(59, books(0.48, 0.52))); expect(g.fills.length).toBe(0);
    const b = books(0.48, 0.52); b[side] = mk(price - 0.02, price);
    step(s, g, pre(58, b));
    expect(g.fills[0]).toMatchObject({ strat: "maker_join", role: "maker", fee: 0, price });
    const t = setup("x"); step(t.s, t.g, pre(60, books(0.48, 0.52))); step(t.s, t.g, pre(4, books(0.48, 0.52))); expect(t.g.resting).toBeNull();
  });
});

describe("every game gets traded", () => {
  it("no longer buys the $1 every_game control (retired 2026-12-07), in the second half or before the tip", () => {
    const { s, g } = setup(); step(s, g, pre(30, books(0.5, 0.51)));
    g.resting = null; g.seen = {};
    step(s, g, live(60, 2, 1190, 0, books(0.49, 0.51))); step(s, g, live(60.5, 2, 1180, 0, books(0.49, 0.51)));
    expect(g.fills.map(f => f.strat)).not.toContain("every_game");
    const h = setup("h"); step(h.s, h.g, pre(1.8, books(0.95, 0.96))); step(h.s, h.g, pre(1.2, books(0.95, 0.96)));
    expect(h.g.fills.map(f => f.strat)).not.toContain("every_game");
  });
  it("bets $2 on the Picks page's pick, the market favourite, 30 to 10 minutes out, with a coin-flip twin", () => {
    const { s, g } = setup(); g.makerSide = "home";
    step(s, g, pre(20, books(0.3, 0.31))); step(s, g, pre(19.5, books(0.3, 0.31)));
    const f = g.fills.find(x => x.strat === "picks");
    expect(f).toMatchObject({ side: "away", cost: 2 });
    expect(f.twin).toBeTruthy();
  });
  it("lets the learner bet only where its model beats the price, in any sport", () => {
    const s = newState(0);
    const g = watchGame(s, { slug: "nfl-a", sport: "nfl", start: new Date(T0).toISOString(), home: "SEA", away: "DAL", feeRate: 0.05, accepting: true });
    g.fills.push({ t: T0 - 40 * 60e3, strat: "picks", side: "home", cost: 0, shares: 0, fee: 0 }); // the pick is already in
    s.models = { nfl: { rows: [], w: [0, 1, 0.6, 0, 0], games: 0, range: null } };
    step(s, g, pre(8, books(0.49, 0.5), { espn: 0.5 })); step(s, g, pre(7.5, books(0.49, 0.5), { espn: 0.5 }));
    expect(g.fills.filter(x => x.strat === "learner")).toEqual([]);
    step(s, g, pre(7, books(0.49, 0.5), { espn: 0.75 })); step(s, g, pre(6.5, books(0.49, 0.5), { espn: 0.75 }));
    expect(g.fills.filter(x => x.strat === "learner").map(x => [x.side, x.cost])).toEqual([["home", 1]]);
  });
  it("keeps the live strategies to men's college basketball", () => {
    const s = newState(0);
    const g = watchGame(s, { slug: "nfl-b", sport: "nfl", start: new Date(T0).toISOString(), home: "SEA", away: "DAL", feeRate: 0.05, accepting: true });
    g.tipFair = 0.5;
    for (let m = 1; m < 40; m += 0.5) step(s, g, live(m, 2, 600, 21, books(0.2, 0.21)));
    expect(g.fills).toEqual([]);
  });
  it("teaches the sport's learner from every finished game, bet on or not", () => {
    const s = newState(0);
    const g = watchGame(s, { slug: "nfl-c", sport: "nfl", start: new Date(T0).toISOString(), home: "SEA", away: "DAL", feeRate: 0.05, accepting: true });
    step(s, g, pre(8, books(0.6, 0.61), { espn: 0.7 }));
    settle(s, g, [1, 0], T0 + 4 * 3600e3);
    expect(s.models.nfl.rows).toHaveLength(1);
    expect(s.models.nfl.rows[0]).toMatchObject({ y: 1, f: { espn: 0.7 } });
  });
  it("does nothing without a two-sided market or with a wide one", () => {
    const { s, g } = setup();
    step(s, g, pre(1, { home: { ...mk(0.4, 0.5), bid: null }, away: mk(0.5, 0.6) })); expect(g.skip).toMatch(/two-sided/);
    step(s, g, pre(1, books(0.4, 0.5))); expect(g.pending).toBeNull(); expect(g.fills).toEqual([]);
  });
});

describe("predictors are graded on the same games", () => {
  it("keeps the last pregame look, samples live every 3 minutes, and scores both at the end", () => {
    const { s, g } = setup();
    step(s, g, pre(9, books(0.6, 0.61), { line: { spread: -3.5 }, dhr: 0.7 })); step(s, g, pre(6, books(0.64, 0.65), { line: { spread: -4.5 }, dhr: 0.7 }));
    expect(g.forecast.pm).toBeCloseTo(0.645); expect(g.forecast).toMatchObject({ spread: -4.5, dhr: 0.7 });
    for (let m = 1; m < 10; m += 1) step(s, g, live(m, 1, 1200 - m * 30, 2, books(0.66, 0.67)));
    expect(g.samples.length).toBe(3);
    settle(s, g, [1, 0], 9);
    const b = Object.fromEntries(predictorBoard(s).map(r => [r.name, r]));
    expect(Object.keys(b)).toEqual(["pregame Polymarket", "pregame DraftKings spread", "pregame DHR", "live Polymarket price", "live combined model"]);
    expect(b["pregame Polymarket"].logLoss).toBeCloseTo(-Math.log(0.645), 3); expect(b["live combined model"].gain).toBeCloseTo(b["live Polymarket price"].logLoss - b["live combined model"].logLoss, 3);
    expect(g.samples).toBeUndefined();
  });
  it("uses the fallback chain when Polymarket has no price, and grades no cancelled game", () => {
    const { s, g } = setup(); step(s, g, pre(8, { home: { ...mk(0.4, 0.5), bid: null }, away: mk(0.5, 0.6) }, { line: { spread: -6.5 }, dhr: 0.6 })); settle(s, g, [1, 0], 1);
    expect(predictorBoard(s).map(r => r.name)).toEqual(["fallback DraftKings spread"]);
    const v = setup("v"); step(v.s, v.g, pre(8, books(0.5, 0.51), { line: { spread: -1.5 }, dhr: 0.5 })); settle(v.s, v.g, [0.5, 0.5], 1); expect(predictorBoard(v.s)).toEqual([]);
  });
});

describe("settlement", () => {
  it("pays winners, charges losers, splits cancelled games and settles once", () => {
    const { s, g } = setup(); s.cash = 998;
    g.fills = [{ t: 1, strat: "live_blend", side: "home", shares: 4, cost: 2, fee: 0.05, price: 0.49, twin: { side: "away", shares: 4 } }]; g.spent = 2;
    expect(equity(s, () => ({ bid: 0.4 }))).toBeCloseTo(999.6);
    expect(settle(s, g, [1, 0], 5)).toMatchObject({ pnl: 2 });
    expect(s.cash).toBe(1002); expect(s.twinCash).toBe(-2); expect(settle(s, g, [1, 0], 6)).toBeNull(); expect(s.cash).toBe(1002);
    const v = setup("v"); v.s.cash = 998; v.g.fills = [{ t: 1, strat: "live_blend", side: "home", shares: 4, cost: 2, fee: 0 }]; settle(v.s, v.g, [0.5, 0.5], 1); expect(v.s.cash).toBe(1000); expect(v.g.result).toBe("void");
    expect(scoreboard(s)[0]).toMatchObject({ fills: 1, pnl: 2, verdict: "too few games" });
  });
  it("the test calls a real edge and a real loser, and not a coin flip", () => {
    // Exact win rates in a fixed interleaved order, so the check tests the statistic and not a seed's luck.
    const play = (pct, n) => Array.from({ length: n }, (_, i) => ((i * 37) % 100 < pct ? 1 : -1));
    expect(evalue(play(62, 400)).good).toBeGreaterThan(20);
    expect(evalue(play(38, 400)).bad).toBeGreaterThan(20);
    const c = evalue(play(50, 400)); expect(c.good).toBeLessThan(20); expect(c.bad).toBeLessThan(20);
  });
});
