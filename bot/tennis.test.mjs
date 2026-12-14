import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compactTennis, coverage, deuceMatches, nameKey, openTennis, pairTennis, tennisState } from "./tennis.mjs";
import { newState, predictorBoard, settle, step, watchGame } from "./engine.mjs";
import { merge } from "./rules.mjs";
import { SPORTS, gameName, scoreboardUrls, summaryUrl } from "./sports.mjs";

// Real Polymarket events and Deuce's real predictions.json, both fetched on 2026-12-13 (trimmed to the fields used).
const fx = JSON.parse(readFileSync(new URL("./fixtures/tennis-gamma.json", import.meta.url), "utf8"));
const deuceFile = JSON.parse(readFileSync(new URL("./fixtures/deuce-predictions.json", import.meta.url), "utf8"));
const pm = [...fx.atp.map(e => compactTennis(e, "ATP")), ...fx.wta.map(e => compactTennis(e, "WTA"))].filter(Boolean);

describe("Polymarket tennis events", () => {
  it("reads players in Polymarket's order, the tournament, start, tokens and fee", () => {
    const g = pm.find(x => x.slug === "wta-lene-timofee-2026-12-14");
    expect(g).toMatchObject({ tour: "WTA", tournament: "Limoges", players: ["Emma Lene", "Maria Timofeeva"], start: "2026-12-14T12:00:00Z", feeRate: 0.05, accepting: true, closed: false });
    expect(g.tokens).toHaveLength(2);
    expect(fx.wta[1].teams.map(t => t.ordering)).toEqual(["home", "away"]); // outcome 0 is Polymarket's home player
  });
  it("lists both tours and keeps going when one fails", async () => {
    const pages = { 10365: fx.atp, 10366: fx.wta };
    const { games, errors } = await openTennis(Date.parse("2026-12-16T00:00:00Z"), async url => pages[/series_id=(\d+)/.exec(url)[1]]);
    expect(games.length).toBe(fx.atp.length + fx.wta.length);
    expect(games.map(g => g.start)).toEqual([...games.map(g => g.start)].sort());
    const half = await openTennis(Date.parse("2026-12-16T00:00:00Z"), async url => { if (url.includes("10365")) throw new Error("HTTP 500"); return fx.wta; });
    expect(half.errors).toEqual(["ATP: HTTP 500"]);
    expect(half.games.every(g => g.tour === "WTA")).toBe(true);
  });
});

describe("pairing Polymarket with Deuce", () => {
  const pairs = pairTennis(pm, deuceMatches(deuceFile));
  const by = slug => pairs.find(p => p.pm.slug === slug);
  it("pairs by tour and normalised names within 36 hours, whatever the name order", () => {
    expect(nameKey("Zhang Shuai")).toBe(nameKey("Shuai Zhang"));
    expect(nameKey("Anna-Lena Friedsam")).toBe("anna friedsam lena");
    expect(nameKey("Ségolène  O'Brien")).toBe("brien o segolene");
    // Deuce lists "Zhang Shuai" vs "Julia Avdeeva" 28 hours before Polymarket's start.
    expect(by("wta-zhang-avdeeva-2026-12-14")).toMatchObject({ deuce: { p1: "Zhang Shuai", p2: "Julia Avdeeva" }, deuceHome: 0.8309, homeIdx: 0 });
    expect(coverage(pairs)).toMatchObject({ pm: 18, paired: 12 });
    expect(coverage(pairs).note).toMatch(/Deuce covers 12 of 18 Polymarket tennis matches. Challenger and ITF/);
  });
  it("gives Deuce's chance for the home slot when Deuce lists the players the other way round", () => {
    const g = { ...pm.find(x => x.slug === "wta-lene-timofee-2026-12-14") };
    g.players = ["Maria Timofeeva", "Emma Lene"]; g.slug = "flipped";
    expect(pairTennis([g], deuceMatches(deuceFile))[0].deuceHome).toBeCloseTo(1 - 0.1335, 4);
  });
  it("leaves Challenger and ITF matches Deuce doesn't cover unpaired, and won't cross tours or 36 hours", () => {
    expect(by("atp-ilkel-perego-2026-12-13").deuce).toBeNull();
    const d = deuceMatches(deuceFile), g = { ...pm.find(x => x.slug === "wta-lene-timofee-2026-12-14") };
    expect(pairTennis([{ ...g, tour: "ATP" }], d)[0].deuce).toBeNull();
    expect(pairTennis([{ ...g, start: "2026-12-16T00:00:00Z" }], d)[0].deuce).toBeNull();
  });
  it("falls back to surname and first initial only when exactly one match fits", () => {
    const d = [{ id: "1", date: "2026-12-14T10:00:00Z", tour: "ATP", status: "scheduled", p1: "Muhammad Rifqi Fitriadi", p2: "Daniil Sarksian", p1Prob: 0.6, lowData: false }];
    const g = { slug: "x", tour: "ATP", start: "2026-12-14T05:30:00Z", players: ["M Rifqi Fitriadi", "Daniil Sarksian"] };
    expect(pairTennis([g], d)[0]).toMatchObject({ deuce: { id: "1" }, deuceHome: 0.6 });
    // Only the full surname with the first initial of the same name: no reversed or partial keys.
    expect(pairTennis([{ ...g, players: ["Fitriadi Muhammad", "Daniil Sarksian"] }], d)[0].deuce).toBeNull();
    expect(pairTennis([{ ...g, players: ["M Fitri", "Daniil Sarksian"] }], d)[0].deuce).toBeNull();
    expect(pairTennis([{ ...g, players: ["R Fitriadi", "Daniil Sarksian"] }], d)[0].deuce).toBeNull();
    const twice = [...d, { ...d[0], id: "2", p1: "Mario Fitriadi" }];
    expect(pairTennis([g], twice)[0].deuce).toBeNull();
    // An exact match elsewhere is never taken by a fallback.
    const exact = { slug: "y", tour: "ATP", start: "2026-12-14T05:30:00Z", players: ["Mario Fitriadi", "Daniil Sarksian"] };
    expect(pairTennis([g, exact], twice).map(p => p.deuce?.id ?? null)).toEqual(["1", "2"]);
  });
  it("pairs only with a Deuce match that hasn't started", () => {
    const d = deuceMatches(deuceFile), g = pm.find(x => x.slug === "wta-lene-timofee-2026-12-14");
    const live = d.map(m => (m.id === "187600" ? { ...m, status: "live" } : m)), done = d.map(m => (m.id === "187600" ? { ...m, status: "final" } : m));
    expect(pairTennis([g], d)[0].deuce?.id).toBe("187600");
    expect(pairTennis([g], live)[0].deuce).toBeNull();
    expect(pairTennis([g], done)[0].deuce).toBeNull();
  });
  it("tells a match not started from one under way or over", () => {
    const now = Date.parse("2026-12-13T12:00:00Z"), p = by("wta-lene-timofee-2026-12-14");
    expect(tennisState(p, now)).toBe("pre");
    expect(tennisState(p, Date.parse("2026-12-14T12:01:00Z"))).toBe("in");
    expect(tennisState({ ...p, deuce: { ...p.deuce, status: "final" } }, now)).toBe("post");
    expect(tennisState({ ...p, pm: { ...p.pm, closed: true } }, now)).toBe("post");
  });
});

describe("tennis has no ESPN scoreboard", () => {
  it("has no scoreboard or summary URLs, and reads as Player vs Player", () => {
    expect(SPORTS.tennis).toMatchObject({ label: "Tennis", short: "TEN", espn: null });
    expect(scoreboardUrls("tennis", "2026-12-13")).toEqual([]);
    expect(summaryUrl("tennis", "1")).toBeNull();
    expect(gameName({ sport: "tennis", home: "Emma Lene", away: "Maria Timofeeva" })).toBe("Emma Lene vs Maria Timofeeva");
    expect(gameName({ sport: "cbb", home: "FGCU", away: "Alcorn St" })).toBe("Alcorn St at FGCU");
  });
});

// ---------- the Deuce strategy ----------
const T0 = Date.parse("2026-12-14T12:00:00Z");
const mk = (bid, ask) => ({ bid, ask, bidUsd: 5000, askUsd: 5000, asks: [[ask, 5000], [ask + 0.01, 5000]] });
const books = (bid, ask) => ({ home: mk(bid, ask), away: mk(+(1 - ask).toFixed(4), +(1 - bid).toFixed(4)) });
const match = (s, slug = "wta-a") => { const g = watchGame(s, { slug, sport: "tennis", espnId: null, start: new Date(T0).toISOString(), home: "Emma Lene", away: "Maria Timofeeva", homeIdx: 0, feeRate: 0.05, accepting: true }); g.makerSide = "home"; return g; };
const pre = (mins, b, extra = {}) => ({ now: T0 - mins * 60e3, phase: "pre", books: b, rnd: () => 0.1, ...extra });
const deuceFills = g => g.fills.filter(f => f.strat === "deuce");

describe("the Deuce strategy", () => {
  it("bets $1 once, 60 to 5 minutes out, when Deuce beats the price plus fee by 4 cents, with a random-side comparison", () => {
    const s = newState(0), g = match(s);
    step(s, g, pre(70, books(0.5, 0.51), { deuce: 0.6 })); step(s, g, pre(69, books(0.5, 0.51), { deuce: 0.6 }));
    expect(deuceFills(g)).toEqual([]); // too early
    for (let m = 55; m > 40; m -= 0.5) step(s, g, pre(m, books(0.5, 0.51), { deuce: 0.6 }));
    expect(deuceFills(g)).toHaveLength(1);
    expect(deuceFills(g)[0]).toMatchObject({ side: "home", cost: 1, price: 0.51, fair: 0.6, phase: "pre" });
    expect(deuceFills(g)[0].twin).toBeTruthy();
  });
  it("backs the away player when Deuce rates her above her price", () => {
    const s = newState(0), g = match(s);
    step(s, g, pre(50, books(0.6, 0.61), { deuce: 0.52 })); step(s, g, pre(49.5, books(0.6, 0.61), { deuce: 0.52 }));
    expect(deuceFills(g)[0]).toMatchObject({ side: "away", fair: 0.48 });
  });
  it("stays out when the gap looks like an error: an edge over 20¢, a mid 15¢ from Deuce, or a match in play", () => {
    const run = (b, deuce, extra = {}) => { const s = newState(0), g = match(s); for (let m = 55; m > 40; m -= 0.5) step(s, g, pre(m, b, { deuce, ...extra })); return { n: deuceFills(g).length, why: g.deuceSkip }; };
    expect(run(books(0.5, 0.51), 0.6)).toEqual({ n: 1, why: null });
    expect(run(books(0.4, 0.41), 0.6)).toEqual({ n: 0, why: "Deuce is more than 15¢ from the market" });
    expect(run(books(0.5, 0.51), 0.6, { inPlay: true })).toEqual({ n: 0, why: "match already in play" });
    // A wide market can leave the mid near Deuce while one side's ask is a far bigger gap.
    const wide = { home: mk(0.6, 0.61), away: { ...mk(0.18, 0.19), asks: [[0.19, 5000]] } };
    expect(run(wide, 0.6)).toEqual({ n: 0, why: "edge over 20¢ looks wrong" });
  });
  it("stays out under the minimum edge, on low-data matches, and when turned off; the minimum edge is a rule", () => {
    const run = (deuce, extra = {}) => { const s = newState(0), g = match(s); for (let m = 55; m > 6; m -= 0.5) step(s, g, pre(m, books(0.5, 0.51), { deuce, ...extra })); return deuceFills(g).length; };
    expect(run(0.54)).toBe(0); // 3 cents over 51 + 1.2 fee: short of 4
    expect(run(0.57)).toBe(1);
    expect(run(0.57, { lowData: true })).toBe(0);
    expect(run(0.57, { rules: merge({ strategies: { deuce: { on: false } } }) })).toBe(0);
    expect(run(0.57, { rules: merge({ strategies: { deuce: { minEdge: 0.1 } } }) })).toBe(0);
    expect(run(0.57, { rules: merge({ sports: { tennis: false } }) })).toBe(0);
  });
  it("watches a match with no Deuce forecast but bets nothing on it, and says why", () => {
    const s = newState(0), g = match(s);
    for (let m = 100; m > 4; m -= 0.5) step(s, g, pre(m, books(0.3, 0.31), { noTrade: "no Deuce forecast" }));
    expect(g.fills).toEqual([]); expect(g.resting).toBeNull(); expect(g.pending).toBeNull();
    expect(g.skip).toBe("no Deuce forecast");
    expect(g.look.fair).toBeCloseTo(0.305); expect(g.path.length).toBeGreaterThan(0);
  });
  it("also plays the market favourite in tennis, and keeps the live strategies out", () => {
    const s = newState(0), g = match(s);
    step(s, g, pre(20, books(0.3, 0.31), { deuce: 0.3 })); step(s, g, pre(19.5, books(0.3, 0.31), { deuce: 0.3 }));
    expect(g.fills.find(f => f.strat === "picks")).toMatchObject({ side: "away", cost: 2 });
    g.tipFair = 0.3;
    for (let m = 1; m < 30; m += 0.5) step(s, g, { now: T0 + m * 60e3, phase: "live", period: 1, clock: 600, margin: null, books: books(0.1, 0.11), rnd: () => 0.1 });
    expect(g.fills.filter(f => f.strat === "live_blend" || f.strat === "every_game")).toEqual([]);
  });
  it("grades Deuce against the price on the same matches, teaches the tennis learner, and settles on Polymarket's result", () => {
    const s = newState(0), g = match(s);
    for (let m = 55; m > 4; m -= 0.5) step(s, g, pre(m, books(0.5, 0.51), { deuce: 0.6 }));
    expect(g.forecast).toMatchObject({ deuce: 0.6 });
    expect(g.forecast.pm).toBeCloseTo(0.505);
    expect(settle(s, g, [1, 0], T0 + 3 * 3600e3)).toMatchObject({ type: "settled", result: "home" });
    expect(deuceFills(g)[0].pnl).toBeCloseTo(1 / (0.51 + 0.05 * 0.51 * 0.49) - 1, 3);
    const b = Object.fromEntries(predictorBoard(s).map(r => [r.name, r]));
    expect(Object.keys(b)).toEqual(["tennis Polymarket", "tennis Deuce"]);
    expect(b["tennis Deuce"].gain).toBeCloseTo(-Math.log(0.505) + Math.log(0.6), 3);
    expect(s.models.tennis.rows[0]).toMatchObject({ y: 1, f: { pm: 0.505, deuce: 0.6 } });
    expect(Object.keys(s.models.tennis.rows[0].f)).toEqual(["pm", "deuce"]);
    expect(s.models.tennis.w).toHaveLength(3);
  });
  it("drops the price path of an unbet, unforecast match when it settles, to keep the ledger small", () => {
    const s = newState(0), g = match(s);
    for (let m = 100; m > 4; m -= 1) step(s, g, pre(m, books(0.3, 0.31), { noTrade: "no Deuce forecast" }));
    settle(s, g, [0, 1], T0 + 3 * 3600e3);
    expect(g.path).toBeUndefined(); expect(g.status).toBe("settled");
  });
});

describe("a stale Deuce file", () => {
  it("stops the forecaster and every bet on the match, with the reason", () => {
    // run.mjs passes deuce: null and noTrade "Deuce forecast is stale" when Deuce's generated_at is over 3 hours old.
    const s = newState(0), g = match(s);
    for (let m = 55; m > 4; m -= 0.5) step(s, g, pre(m, books(0.5, 0.51), { deuce: null, noTrade: "Deuce forecast is stale" }));
    expect(g.fills).toEqual([]); expect(g.skip).toBe("Deuce forecast is stale");
    expect(g.forecast.deuce).toBeNull();
  });
});
