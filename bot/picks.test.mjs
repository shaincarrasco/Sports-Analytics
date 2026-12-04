import { describe, expect, it } from "vitest";
import { SHOUT_EV, grade, shout, voidGame } from "./picks.mjs";
import { PER_HOUR, gate } from "./notify.mjs";
import { gameMarkets, legText, legsFor as legsOf, liveAlerts, tokensFor as tokensOf } from "../scripts/lib/legs.mjs";
import { newState } from "./engine.mjs";

const legsFor = (p, l, b) => legsOf(gameMarkets(p), l, t => b.get(t)), tokensFor = (p, l) => tokensOf(gameMarkets(p), l);
const pair = { pm: { slug: "s", tokens: ["A", "H"], spreads: [{ team: 1, line: -3.5, tokens: ["S", "S2"] }], totals: [{ line: 140.5, tokens: ["O", "U"] }] }, homeIdx: 1, espn: { id: "1", date: "2026-12-02T00:00:00Z", home: { short: "Home" }, away: { short: "Away" } } };
const line = { homeML: -150, awayML: 130, spread: -3.5, homeSpreadOdds: -110, awaySpreadOdds: -110, total: 140.5, overOdds: 100, underOdds: -120 };
const b = (bid, ask) => ({ bid, ask, bidUsd: 900, askUsd: 900 });
const books = new Map([["H", b(0.6, 0.62)], ["S", b(0.5, 0.52)], ["O", b(0.53, 0.55)]]);

describe("legs", () => {
  it("prices every side against the right Polymarket outcome", () => {
    const L = Object.fromEntries(legsFor(pair, line, books).map(l => [`${l.market}:${l.side}`, l]));
    expect(L["moneyline:home"].fair).toBeCloseTo(0.61); expect(L["moneyline:away"].fair).toBeCloseTo(0.39);
    expect(L["spread:home"]).toMatchObject({ line: -3.5 }); expect(L["spread:home"].fair).toBeCloseTo(0.51); expect(L["spread:away"]).toMatchObject({ line: 3.5 });
    expect(L["total:over"].ev).toBeCloseTo(0.08); expect(legText(L["spread:away"])).toBe("Away +3.5");
    expect(tokensFor(pair, line).sort()).toEqual(["H", "O", "S"]);
  });
  it("uses the away team's ladder when the away team lays the points", () => {
    const p = { ...pair, pm: { ...pair.pm, spreads: [{ team: 0, line: -2.5, tokens: ["S", "S2"] }] } };
    const L = legsFor(p, { ...line, spread: 2.5 }, books).filter(l => l.market === "spread");
    expect(L.find(l => l.side === "away")).toMatchObject({ line: -2.5 }); expect(L.find(l => l.side === "away").fair).toBeCloseTo(0.51); expect(L.find(l => l.side === "home").fair).toBeCloseTo(0.49);
  });
  it("skips numbers Polymarket doesn't list and whole numbers that can push", () => {
    expect(legsFor(pair, { ...line, spread: -4.5, total: 140 }, books).map(l => l.market)).toEqual(["moneyline", "moneyline"]);
  });
});

describe("shouts and parlays", () => {
  const legs = legsFor(pair, line, books), now = Date.parse("2026-12-01T20:00:00Z");
  it("calls each edge once, before the tip only", () => {
    const s = newState(0); expect(shout(s, legs, now, "d").fresh.map(x => x.side)).toEqual(["over"]); expect(shout(s, legs, now, "d").fresh).toEqual([]);
    expect(shout(newState(0), legs, now + 864e5, "d").fresh).toEqual([]); expect(SHOUT_EV).toBeGreaterThan(0);
  });
  it("makes no parlay from one good game, one a day from two, and grades it", () => {
    const s = newState(0); expect(shout(s, legs, now, "d").parlay).toBeNull();
    const two = [...legs, ...legsFor({ ...pair, espn: { ...pair.espn, id: "2" } }, line, books)];
    const p = shout(s, two, now, "d").parlay; expect(p.legs.length).toBe(2); expect(shout(s, two, now, "d").parlay).toBeNull();
    grade(s, "1", 80, 70); expect(p.result).toBeNull(); grade(s, "2", 80, 70); expect(p).toMatchObject({ result: "win" }); expect(p.profit).toBeCloseTo(3);
    expect(s.shouts.map(x => x.result)).toEqual(["win", "win"]);
    const t = newState(0); shout(t, two, now, "d"); grade(t, "1", 50, 40); expect(t.parlays[0]).toMatchObject({ result: "loss", profit: -1 });
    const v = newState(0); shout(v, two, now, "d"); voidGame(v, "1"); expect(v.shouts.find(x => x.gameId === "1").result).toBe("void"); grade(v, "2", 80, 70); expect(v.parlays[0].profit).toBeCloseTo(1);
  });
});

describe("notifications", () => {
  it("sends a key once, holds a flood, always lets priority through", () => {
    const sent = {}; expect(gate(sent, "a", 1e12)).toBe("send"); expect(gate(sent, "a", 1e12)).toBe("dup");
    for (let i = 0; i < PER_HOUR - 1; i++) expect(gate(sent, `k${i}`, 1e12)).toBe("send");
    expect(gate(sent, "z", 1e12)).toBe("held"); expect(gate(sent, "p", 1e12, true)).toBe("send"); expect(gate(sent, "later", 1e12 + 3601e3)).toBe("send");
  });
  it("spots close finishes, overtime and upsets", () => {
    const ev = (period, clock, h, a) => ({ id: "1", period, clock, home: { short: "H", score: h }, away: { short: "A", score: a } });
    expect(liveAlerts(ev(2, 200, 70, 68), 0.5, 0)[0].title).toMatch(/Close/); expect(liveAlerts(ev(3, 280, 80, 80), 0.5, 0)[0].title).toMatch(/Overtime/);
    expect(liveAlerts(ev(2, 500, 60, 50), 0.2, 0)[0].title).toMatch(/Upset/); expect(liveAlerts(ev(2, 500, 50, 60), 0.2, 0)).toEqual([]); expect(liveAlerts(ev(1, 1100, 2, 0), 0.5, 0)).toEqual([]);
    expect(liveAlerts(ev(1, 1150, 2, 0), 0.5, 4)[0].title).toBe("Game on");
    expect(liveAlerts(ev(1, 1150, 2, 0), 0.5, 2.1, "H at 42¢, pays $5.00 if H wins (+$2.90)")[0].body).toBe("A at H. Bot has $2.10 in: H at 42¢, pays $5.00 if H wins (+$2.90).");
  });
});
