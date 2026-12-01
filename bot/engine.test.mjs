import { describe, expect, it } from "vitest";
import { LIMITS, equity, evalue, newState, scoreboard, settle, step, watchGame } from "./engine.mjs";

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
    for (let m = 60; m > 6; m -= 1) for (const g of gs) step(s, g, pre(m, books(0.49, 0.5), { line: { homeML: -200, awayML: 170 } }));
    expect(s.cash).toBeGreaterThanOrEqual(0);
  });
});

describe("fills are pessimistic", () => {
  it("a taker order decided now fills at a later look, at that look's price, with the fee inside the stake", () => {
    const { s, g } = setup(), line = { homeML: -200, awayML: 170 };
    expect(step(s, g, pre(30, books(0.49, 0.5), { line })).filter(e => e.type === "fill")).toEqual([]);
    expect(g.pending.strat).toBe("book_gap");
    const [e] = step(s, g, pre(29, books(0.5, 0.51), { line }));
    expect(e.fill).toMatchObject({ strat: "book_gap", role: "taker", side: "home", price: 0.51, cost: 2 });
    expect(e.fill.shares * (0.51 + 0.05 * 0.51 * 0.49)).toBeCloseTo(2, 2);
    expect(s.cash).toBe(998);
  });
  it("misses when the price ran away", () => {
    const { s, g } = setup(), line = { homeML: -200, awayML: 170 };
    step(s, g, pre(30, books(0.49, 0.5), { line }));
    const ev = step(s, g, pre(29, books(0.55, 0.56), { line }));
    expect(ev[0]).toMatchObject({ type: "miss", why: "price moved away" });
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
  it("live swing needs the same edge on two looks", () => {
    const { s, g } = setup(); step(s, g, pre(30, books(0.5, 0.51)));
    step(s, g, live(10, 1, 600, 15, books(0.5, 0.51))); expect(g.pending).toBeNull();
    step(s, g, live(10.3, 1, 590, 15, books(0.5, 0.51))); expect(g.pending).toMatchObject({ strat: "live_swing", side: "home", usd: 1 });
  });
});

describe("every game gets traded", () => {
  it("buys $1 in the second half when nothing else filled", () => {
    const { s, g } = setup(); step(s, g, pre(30, books(0.5, 0.51)));
    g.resting = null; g.seen = {};
    step(s, g, live(60, 2, 1190, 0, books(0.49, 0.51))); step(s, g, live(60.5, 2, 1180, 0, books(0.49, 0.51)));
    expect(g.fills.map(f => f.strat)).toEqual(["every_game"]);
    expect(g.fills[0].twin).toBeTruthy();
  });
  it("buys a heavy favourite's game before the tip", () => {
    const { s, g } = setup(); step(s, g, pre(1.8, books(0.95, 0.96))); step(s, g, pre(1.2, books(0.95, 0.96)));
    expect(g.fills.map(f => f.strat)).toEqual(["every_game"]);
  });
  it("does nothing without a two-sided market or with a wide one", () => {
    const { s, g } = setup();
    step(s, g, pre(1, { home: { ...mk(0.4, 0.5), bid: null }, away: mk(0.5, 0.6) })); expect(g.skip).toMatch(/two-sided/);
    step(s, g, pre(1, books(0.4, 0.5))); expect(g.pending).toBeNull(); expect(g.fills).toEqual([]);
  });
});

describe("settlement", () => {
  it("pays winners, charges losers, splits cancelled games and settles once", () => {
    const { s, g } = setup(); s.cash = 998;
    g.fills = [{ t: 1, strat: "book_gap", side: "home", shares: 4, cost: 2, fee: 0.05, price: 0.49, twin: { side: "away", shares: 4 } }]; g.spent = 2;
    expect(equity(s, () => ({ bid: 0.4 }))).toBeCloseTo(999.6);
    expect(settle(s, g, [1, 0], 5)).toMatchObject({ pnl: 2 });
    expect(s.cash).toBe(1002); expect(s.twinCash).toBe(-2); expect(settle(s, g, [1, 0], 6)).toBeNull(); expect(s.cash).toBe(1002);
    const v = setup("v"); v.s.cash = 998; v.g.fills = [{ t: 1, strat: "book_gap", side: "home", shares: 4, cost: 2, fee: 0 }]; settle(v.s, v.g, [0.5, 0.5], 1); expect(v.s.cash).toBe(1000); expect(v.g.result).toBe("void");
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
