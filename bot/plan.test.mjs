import { describe, expect, it } from "vitest";
import { newState, settle, step, watchGame } from "./engine.mjs";
import { inPlay, plan, plans, thinPath } from "./plan.mjs";

const T0 = Date.parse("2026-12-08T00:00:00Z");
const mk = (bid, ask) => ({ bid, ask, bidUsd: 5000, askUsd: 5000, asks: [[ask, 5000], [ask + 0.01, 5000]] });
const books = (bid, ask) => ({ home: mk(bid, ask), away: mk(+(1 - ask).toFixed(4), +(1 - bid).toFixed(4)) });
const game = (s, slug = "cbb-a", sport) => watchGame(s, { slug, sport, start: new Date(T0).toISOString(), home: "Duke", away: "Army", feeRate: 0.05, accepting: true });
const pre = (mins, b, extra = {}) => ({ now: T0 - mins * 60e3, phase: "pre", books: b, rnd: () => 0.1, ...extra });
const bet = (p, strat) => p.bets.find(b => b.strat === strat);

describe("the plan for games not started yet", () => {
  it("says hours ahead which side each strategy would back, how much and when", () => {
    const s = newState(0), g = game(s);
    step(s, g, pre(300, books(0.71, 0.72), { espn: 0.74, book: 0.73 }));
    const p = plan(s, g, T0 - 300 * 60e3);
    expect(p.sources).toMatchObject({ pm: 0.715, espn: 0.74, book: 0.73 });
    expect(bet(p, "picks")).toMatchObject({ status: "planned", side: "home", team: "Duke", usd: 2, price: 0.72 });
    expect(bet(p, "picks").at).toBe(T0 - 30 * 60e3);
    expect(bet(p, "picks").until).toBe(T0 - 10 * 60e3);
    expect(bet(p, "maker_join")).toMatchObject({ status: "planned", side: null });
    expect(bet(p, "live_blend").status).toBe("maybe");
    expect(p.committed).toBe(2);
  });
  it("matches what the engine then does: the planned pick is the one that fills", () => {
    const s = newState(0), g = game(s); g.makerSide = "away";
    step(s, g, pre(60, books(0.3, 0.31)));
    expect(bet(plan(s, g, T0 - 60 * 60e3), "picks")).toMatchObject({ status: "planned", side: "away", team: "Army" });
    step(s, g, pre(20, books(0.3, 0.31))); step(s, g, pre(19.5, books(0.3, 0.31)));
    expect(bet(plan(s, g, T0 - 19.5 * 60e3), "picks")).toMatchObject({ status: "placed", side: "away", usd: 2 });
  });
  it("shows a waiting bid and an order in, and says plainly when nothing will happen and why", () => {
    const s = newState(0), g = game(s); g.makerSide = "home";
    step(s, g, pre(90, books(0.5, 0.51)));
    expect(bet(plan(s, g, T0 - 90 * 60e3), "maker_join")).toMatchObject({ status: "waiting", side: "home", price: 0.5 });
    const h = game(s, "cbb-b");
    step(s, h, pre(200, { home: { ...mk(0.4, 0.5), bid: null }, away: mk(0.5, 0.6) }));
    expect(bet(plan(s, h, T0 - 200 * 60e3), "picks")).toMatchObject({ status: "none" });
    expect(bet(plan(s, h, T0 - 200 * 60e3), "picks").why).toMatch(/two-sided/);
  });
  it("runs the learner on today's numbers: a bet only where its model beats the price", () => {
    const s = newState(0), g = game(s, "nfl-a", "nfl");
    s.models = { nfl: { rows: [], w: [0, 1, 0.6, 0, 0], games: 0, range: null } };
    step(s, g, pre(120, books(0.49, 0.5), { espn: 0.5 }));
    expect(bet(plan(s, g, T0 - 120 * 60e3), "learner")).toMatchObject({ status: "none" });
    expect(bet(plan(s, g, T0 - 120 * 60e3), "live_blend")).toBeUndefined();
    step(s, g, pre(110, books(0.49, 0.5), { espn: 0.75 }));
    expect(bet(plan(s, g, T0 - 110 * 60e3), "learner")).toMatchObject({ status: "planned", side: "home", usd: 1 });
  });
  it("lists only games still to start, soonest first, and drops the look once a game settles", () => {
    const s = newState(0), a = game(s, "cbb-a"), b = watchGame(s, { slug: "cbb-b", start: new Date(T0 - 3600e3).toISOString(), home: "X", away: "Y", feeRate: 0.05 });
    step(s, a, pre(100, books(0.6, 0.61))); step(s, b, pre(160, books(0.6, 0.61)));
    expect(plans(s, T0 - 100 * 60e3).map(p => p.slug)).toEqual(["cbb-b", "cbb-a"]);
    expect(plans(s, T0 - 30 * 60e3).map(p => p.slug)).toEqual(["cbb-a"]);
    settle(s, a, [1, 0], T0 + 3 * 3600e3);
    expect(a.look).toBeUndefined();
  });
});

describe("games under way, for a visitor's own bets", () => {
  it("lists started, unsettled games from the last 5 hours with which outcome is home and the latest price", () => {
    const s = newState(0), a = game(s, "cbb-a"), b = game(s, "cbb-b"), c = game(s, "cbb-c");
    a.homeIdx = 1; b.homeIdx = 0;
    step(s, a, pre(20, books(0.6, 0.61)));
    step(s, a, { now: T0 + 10 * 60e3, phase: "live", books: books(0.7, 0.71), margin: 4, period: 1, clock: 900, rnd: () => 0.1 });
    settle(s, c, [1, 0], T0 + 2 * 3600e3);
    const now = T0 + 30 * 60e3;
    expect(inPlay(s, now).map(g => g.slug)).toEqual(["cbb-a", "cbb-b"]);
    expect(inPlay(s, now)[0]).toMatchObject({ slug: "cbb-a", homeIdx: 1, home: "Duke", away: "Army", fair: 0.705 });
    expect(inPlay(s, now)[1].fair).toBeNull();
    expect(inPlay(s, T0 - 60e3)).toEqual([]);
    expect(inPlay(s, T0 + 6 * 3600e3)).toEqual([]);
    expect(plan(s, a, T0 - 20 * 60e3).homeIdx).toBe(1);
  });
});

describe("the price path", () => {
  it("samples every 15 minutes before the start and every 2 during it, with the score, and stays short", () => {
    const s = newState(0), g = game(s);
    for (let m = 600; m > 0; m -= 1) step(s, g, pre(m, books(0.6, 0.61)));
    expect(g.path.length).toBe(40);
    expect(g.path.every(p => p[2] === null)).toBe(true);
    for (let m = 0; m < 90; m += 0.5) step(s, g, { now: T0 + m * 60e3, phase: "live", period: 1, clock: 600, margin: 4, books: books(0.7, 0.71), rnd: () => 0.1 });
    expect(g.path.filter(p => p[2] === 4).length).toBe(45);
    expect(g.path.length).toBeLessThanOrEqual(240);
    expect(thinPath(g.path, 20)).toHaveLength(20);
  });
});

describe("plans follow the rules and cover tennis", () => {
  const tennis = s => watchGame(s, { slug: "wta-a", sport: "tennis", start: new Date(T0).toISOString(), home: "Emma Lene", away: "Maria Timofeeva", homeIdx: 0, feeRate: 0.05, accepting: true, tour: "WTA", tournament: "Limoges" });
  it("plans the Deuce bet when Deuce beats the price, and says why not when it doesn't", async () => {
    const { merge } = await import("./rules.mjs");
    const s = newState(0), g = tennis(s);
    step(s, g, pre(130, books(0.4, 0.41), { deuce: 0.6 }));
    expect(bet(plan(s, g, T0 - 130 * 60e3), "deuce")).toMatchObject({ status: "none", why: expect.stringMatching(/more than 15¢ from the market/) });
    step(s, g, pre(120, books(0.5, 0.51), { deuce: 0.6 }));
    const p = plan(s, g, T0 - 120 * 60e3);
    expect(p).toMatchObject({ game: "Emma Lene vs Maria Timofeeva", tour: "WTA", tournament: "Limoges", sources: { deuce: 0.6 } });
    expect(bet(p, "deuce")).toMatchObject({ status: "planned", side: "home", usd: 1, at: T0 - 60 * 60e3, until: T0 - 5 * 60e3 });
    expect(bet(p, "live_blend")).toBeUndefined();
    expect(bet(plan(s, g, T0 - 120 * 60e3, merge({ strategies: { deuce: { minEdge: 0.3 } } })), "deuce")).toMatchObject({ status: "none", why: expect.stringMatching(/needs a 30¢ edge/) });
    expect(bet(plan(s, g, T0 - 120 * 60e3, merge({ strategies: { picks: { on: false } } })), "picks")).toMatchObject({ status: "none", why: "Turned off in the rules." });
    step(s, g, pre(110, books(0.5, 0.51), { deuce: 0.6, lowData: true }));
    expect(bet(plan(s, g, T0 - 110 * 60e3), "deuce").why).toMatch(/too few past matches/);
    const u = tennis(s); u.slug = "atp-b"; s.games["atp-b"] = u;
    step(s, u, pre(100, books(0.4, 0.41), { noTrade: "no Deuce forecast" }));
    expect(plan(s, u, T0 - 100 * 60e3).bets.every(b => b.status === "none")).toBe(true);
  });
  it("uses the rules' stakes in the plan", async () => {
    const { merge } = await import("./rules.mjs");
    const s = newState(0), g = game(s);
    step(s, g, pre(300, books(0.71, 0.72)));
    expect(bet(plan(s, g, T0 - 300 * 60e3, merge({ strategies: { picks: { usd: 4 } } })), "picks")).toMatchObject({ status: "planned", usd: 4 });
    expect(bet(plan(s, g, T0 - 300 * 60e3, merge({ strategies: { live_blend: { usd: 2, maxTimes: 1 } } })), "live_blend").why).toMatch(/\$2 when .* up to 1 times/);
  });
});
