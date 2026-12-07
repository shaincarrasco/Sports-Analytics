import { describe, expect, it } from "vitest";
import { backfill, describe as describeModel, featurize, fit, learn, learnerBet, predict, proven, skill } from "./learner.mjs";

// A seeded random source, so the simulated seasons are the same on every run.
const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const logit = p => Math.log(p / (1 - p)), sig = z => 1 / (1 + Math.exp(-z));
const allIn = a => a + 0.01;

/** Games where the truth is a mix of the price and ESPN's number: ESPN's disagreement really carries `weight` of the truth. */
function season(n, weight, seed = 7) {
  const r = rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const truth = (r() - 0.5) * 3, noise = () => (r() - 0.5) * 1.6;
    const pm = sig(truth + noise()), espn = sig(truth + noise());
    const pTrue = sig(logit(pm) + weight * (logit(espn) - logit(pm)));
    out.push({ f: { pm, espn, dhr: null, book: null }, y: r() < pTrue ? 1 : 0, t: i });
  }
  return out;
}

describe("the learner", () => {
  it("starts out agreeing with the price and gives missing forecasters no say", () => {
    expect(featurize({ pm: 0.5, espn: null, dhr: null, book: null })).toEqual([1, 0, 0, 0, 0]);
    expect(predict([0, 1, 0, 0, 0], { pm: 0.7, espn: 0.9 })).toBeCloseTo(0.7, 6);
    expect(fit([])).toEqual([0, 1, 0, 0, 0]);
  });
  it("learns to lean on a forecaster whose disagreements are right, and to ignore one whose are noise", () => {
    const helpful = fit(season(3000, 0.6)), useless = fit(season(3000, 0, 11));
    expect(helpful[2]).toBeGreaterThan(0.35);
    expect(Math.abs(useless[2])).toBeLessThan(0.12);
    expect(helpful[1]).toBeGreaterThan(0.8);
  });
  it("grades each game before learning from it, so a useless forecaster can't look good", () => {
    const s = {};
    for (const g of season(400, 0, 3)) learn(s, "nfl", g.f, g.y, g.t);
    const m = s.models.nfl;
    expect(m.games).toBe(400);
    expect(m.range[0]).toBeLessThan(0);
    expect(proven(m)).toBe(false);
  });
  it("proves itself only after enough games where it beat the price", () => {
    const s = {};
    backfill(s, "cbb", season(1500, 0.7, 5));
    const m = s.models.cbb;
    expect(m.gain).toBeGreaterThan(0);
    expect(proven(m)).toBe(true);
    expect(skill([]).games).toBe(0);
  });
  it("bets $1 on an edge while unproven, nothing without one, and sizes up once proven", () => {
    const s = { models: { nfl: { rows: [], w: [0, 1, 0.5, 0, 0], games: 10, range: [-0.01, 0.02] } } };
    const f = { pm: 0.5, espn: 0.8 };
    const b = learnerBet(s, "nfl", f, { home: 0.51, away: 0.51 }, allIn);
    expect(b).toMatchObject({ side: "home", usd: 1 });
    expect(learnerBet(s, "nfl", { pm: 0.5, espn: 0.5 }, { home: 0.51, away: 0.51 }, allIn)).toBeNull();
    s.models.nfl = { ...s.models.nfl, games: 200, range: [0.001, 0.02] };
    expect(learnerBet(s, "nfl", f, { home: 0.51, away: 0.51 }, allIn).usd).toBeGreaterThan(1);
    expect(learnerBet(s, "cfb", f, { home: 0.51, away: 0.51 }, allIn)).toBeNull();
  });
  it("says what it learned in plain words", () => {
    const d = describeModel("nfl", { rows: [{ f: { pm: 0.5, espn: 0.6, dhr: null, book: null }, y: 1 }], w: [0, 0.98, 0.31, 0, 0], games: 1, gain: 0.01, range: null });
    expect(d.words).toBe("ESPN's model gets 31% of its disagreement with the price");
    expect(d.weights).toEqual({ price: 0.98, espn: 0.31 });
  });
});
