import { describe, expect, it } from "vitest";
import { coachLine, midTags, pickFor, playLine, type Coach, type Factors, type PickGame, type PicksModel, type Side, type Style } from "./reasons";

const quiet: Factors = { games: 8, rest: 3, b2b: 0, g4: 0, g7: 1, road: 0, lastLoss: 0, lastMargin: 5, lastMiss: 0, upsetLoss: 0, upsetWin: 0, form3: 2, streak: 1, lastOpp: "Somebody", last: { day: "2026-11-28", margin: 5, site: "home", expWp: 0.6 } };
const m = (points: number, test: number) => ({ points, se: 0.3, t: points / 0.3, test, testSe: 0.6, sameSign: Math.sign(points) === Math.sign(test) });
const model: PicksModel = {
  homeEdge: 3.86, factors: [], trainGames: 5584, testGames: 1280,
  points: { rest: m(0.1, -1.4), b2b: m(-0.2, -2.7), g4: m(0.5, -1.8), g7: m(0, 0), road: m(-0.4, -0.2), lastLoss: m(0.7, -2.9), lastMargin: m(0.04, 0.05), lastMiss: m(0, 0), upsetLoss: m(0.3, 0.1), upsetWin: m(0.6, -1.5), form3: m(0.02, -0.01), streak: m(0.03, -0.6), altitude: m(0.1, 1.7) },
  T12: { gain: -0.0005, range: [-0.002, 0.001], pass: false }, T13: { gain: -0.0003, range: [-0.001, 0.0005], pass: false },
};
const side = (name: string, rank: number, more: Partial<Side> = {}): Side => ({ id: name, slug: name.toLowerCase(), name, short: name, logo: null, rank, adjEM: null, record: null, conf: "ACC", oRank: rank, dRank: rank, streak: null, mid: false, style: null, coach: null, ...more });
const game = (more: Partial<PickGame> = {}): PickGame => ({
  id: "g1", espnId: "1", start: "2026-12-03T00:00:00Z", neutral: false, venue: null, city: null, state: null, confGame: false,
  home: side("Home U", 20), away: side("Away St", 60), dhr: { wp: 0.75, margin: 7 }, situation: { home: quiet, away: quiet }, x: [], sitPoints: 0.4,
  out: { home: [], away: [] }, outPoints: 0, ...more,
});

describe("pickFor", () => {
  it("follows the market price when there is one, even against our ratings", () => {
    const p = pickFor(game(), 0.4, model);
    expect(p.side).toBe("away");
    expect(p.prob).toBeCloseTo(0.6);
    expect(p.source).toBe("market");
    expect(p.agree).toBe(false);
    expect(p.reasons[0].text).toMatch(/Polymarket has Away St at 60%/);
  });
  it("falls back to our ratings without a price, and flags a toss-up", () => {
    const p = pickFor(game({ dhr: { wp: 0.48, margin: -0.5 } }), null, model);
    expect(p.side).toBe("away");
    expect(p.source).toBe("ratings");
    expect(p.tossUp).toBe(true);
    expect(p.agree).toBeNull();
  });
  it("labels situation factors with what they measured and never lets them change the side", () => {
    const tired: Factors = { ...quiet, b2b: 1, g4: 3, road: 3 };
    const a = pickFor(game({ situation: { home: tired, away: quiet }, sitPoints: -3 }), null, model);
    expect(a.side).toBe("home");
    const legs = a.reasons.find(r => r.kind === "legs");
    expect(legs?.text).toMatch(/Home U/);
    expect(legs?.note).toMatch(/flips sign: noise/);
  });
});

const coach = (more: Partial<Coach>): Coach => ({ name: "Pat Example Jr.", start: 2017, capped: true, own: 9, avgRank: 35, ncaa: 8, best: "Final Four", before: null, nowVsLast: 0, ...more });
describe("coachLine", () => {
  it("states tenure as a range, since ESPN can date a hire a season early, and uses the surname", () => {
    const line = coachLine(side("Indiana", 30, { coach: coach({ start: 2025, capped: false, own: 1, avgRank: 36, ncaa: 0, best: null, before: { season: 2024, rank: 100 }, nowVsLast: 45 }) }))!;
    expect(line).toMatch(/in year 2 or 3 here/);
    expect(line).toMatch(/Under Example, Indiana has ranked No\. 36 nationally on average over 1 full season, with no NCAA trips; it was No\. 100 in 2023-24, before Example\./);
    expect(line).toMatch(/45 spots ahead of where last season's finish pointed/);
    expect(line).not.toMatch(/\b(he|his|him)\b/);
  });
  it("says 'at least' for coaches who predate the data, and year 1 for new ones", () => {
    expect(coachLine(side("Michigan State", 10, { coach: coach({}) }))).toMatch(/here at least 10 seasons/);
    expect(coachLine(side("Newbie", 10, { coach: coach({ start: 2027, capped: false, own: 0, avgRank: null, ncaa: 0, before: { season: 2026, rank: 200 } }) }))).toMatch(/in year 1 here\. Newbie was No\. 200 in 2025-26, before Example\./);
  });
});

const stats = (v: Partial<Record<string, number>>) => ({ efg: null, tov: null, orb: null, ftr: null, threeRate: null, threePct: null, paintShare: null, fastBreakShare: null, ...v });
const style = (tRank: number, off: Record<string, number>, def: Record<string, number>, offVal: Record<string, number> = {}): Style => ({ tempo: 70, tRank, off: stats(offVal), offRanks: stats(off), def: stats({}), defRanks: stats(def) });
describe("playLine", () => {
  it("names a pace clash and the biggest strength-against-weakness matchups", () => {
    const g = game({
      home: side("Fast U", 20, { style: style(10, { orb: 5 }, { efg: 300 }) }),
      away: side("Slow St", 60, { style: style(340, { efg: 12 }, { orb: 320 }) }),
    });
    const line = playLine(g)!;
    expect(line).toMatch(/Pace clash: Fast U plays fast \(No\. 10 in tempo\), Slow St slow \(No\. 340\)/);
    expect(line).toMatch(/Slow St shoots it well \(No\. 12\) and Fast U gives up good looks \(No\. 300\)/);
    expect(line).toMatch(/Fast U crashes the offensive glass \(No\. 5\) and Slow St gives up offensive rebounds \(No\. 320\)/);
  });
  it("says nothing when there is nothing notable", () => {
    expect(playLine(game({ home: side("A", 1, { style: style(150, {}, {}) }), away: side("B", 2, { style: style(160, {}, {}) }) }))).toBeNull();
  });
});

describe("midTags", () => {
  it("flags a mid-major with a real shot at a power team, and top-50 mid-majors", () => {
    const g = game({ home: side("Big U", 30), away: side("Little St", 45, { mid: true, conf: "MVC" }) });
    expect(midTags(g, 0.6)).toEqual(["Upset watch: Little St 40%", "Top-50 mid-major: Little St"]);
    expect(midTags(g, 0.45)).toContain("Little St favoured over a power team");
  });
  it("flags showdowns between two top-100 mid-majors and nothing for power games", () => {
    expect(midTags(game({ home: side("A", 80, { mid: true }), away: side("B", 90, { mid: true }) }), 0.5)).toEqual(["Mid-major showdown"]);
    expect(midTags(game({ home: side("A", 130, { mid: true }), away: side("B", 140, { mid: true }) }), 0.5)).toEqual(["Solid mid-major matchup"]);
    expect(midTags(game(), 0.5)).toEqual([]);
  });
  it("skips a top-50 mid-major's guarantee game and long shots against power teams", () => {
    expect(midTags(game({ home: side("Good Mid", 40, { mid: true }), away: side("Cupcake", 350, { mid: true }) }), 0.99)).toEqual([]);
    expect(midTags(game({ home: side("Power", 5), away: side("Mid", 120, { mid: true }) }), 0.9)).toEqual([]);
  });
});
