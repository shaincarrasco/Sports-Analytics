import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as engine from "./engine.mjs";
import { DEFAULT_RULES, FIELDS, PER_BET_MAX, STRATEGY_INFO, SPORT_KEYS, diff, gate, merge, resolve, riding, settledToday, validate, version } from "./rules.mjs";
import { T0, replay } from "./fixtures/replay.mjs";

const golden = readFileSync(new URL("./fixtures/golden-v1.json", import.meta.url), "utf8");
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k === "rules" ? undefined : v)));

describe("no rules means today's behaviour", () => {
  it("makes byte-identical decisions to the engine before rules existed, on a fixed recorded sequence", () => {
    expect(JSON.stringify(replay(engine))).toBe(golden);
  });
  it("the default rules, passed explicitly with a version, change nothing but the version stamped on each fill", () => {
    const v = version({});
    const run = replay(engine, () => ({ rules: merge({}), rulesVersion: v }));
    expect(strip(run)).toEqual(strip(JSON.parse(golden)));
    const fills = run.events.filter(([, e]) => e.type === "fill").map(([, e]) => e.fill);
    expect(fills.length).toBeGreaterThan(10);
    expect(fills.every(f => f.rules === v)).toBe(true);
    expect(new Set(fills.map(f => f.strat))).toEqual(new Set(["maker_join", "picks", "learner", "live_blend"]));
  });
  it("the defaults are the engine's own constants", () => {
    const R = resolve(DEFAULT_RULES);
    expect(R.picks).toEqual({ usd: engine.LIMITS.taker.picks, minPrice: engine.LIMITS.minPrice, maxPrice: engine.LIMITS.maxPrice });
    expect(R.live_blend).toEqual({ minEdge: 0.05, usd: engine.LIMITS.taker.live_blend, maxTimes: engine.LIMITS.maxFills.live_blend });
    expect(R.maker).toEqual({ usd: null, maxPerGame: engine.LIMITS.maxFills.maker_join });
    expect(R.learner).toEqual({ minEdge: 0.03, unprovenUsd: 1, kelly: 0.25, maxUsd: 5 });
  });
});

describe("new sports default on, and an old rules file still loads", () => {
  // A config.json written before the NBA, NHL, WNBA, MLB and men's college hockey were added (2026-12-18).
  const oldRules = { paused: false, sports: { cbb: true, cwbb: true, cfb: true, nfl: true, tennis: false }, strategies: { picks: { usd: 3 }, learner: { minEdge: 0.05 } } };
  const NEW = ["nba", "nhl", "wnba", "mlb", "ncaahockey"];
  it("loads an old rules object without the new sports, and the new sports default on", () => {
    expect(validate(oldRules)).toEqual({ ok: true, errors: [] });
    const m = merge(oldRules);
    for (const k of NEW) expect(m.sports[k]).toBe(true);
    expect(m.sports).toMatchObject({ cbb: true, tennis: false });
    expect(m.strategies.picks).toEqual({ on: true, usd: 3, minPrice: null, maxPrice: null });
    expect(resolve(oldRules).sports).toMatchObject({ nba: true, mlb: true, tennis: false });
  });
  it("can switch one of the new sports off, and that is checked like the others", () => {
    expect(validate({ sports: { nhl: false } }).ok).toBe(true);
    expect(validate({ sports: { nhl: "no" } }).ok).toBe(false);
    expect(validate({ sports: { golf: true } }).ok).toBe(false);
    expect(diff(oldRules, { ...oldRules, sports: { ...oldRules.sports, nba: false } })).toEqual(["NBA: on → off"]);
  });
  it("trades the new sports in the strategies that run in every sport, but not the basketball-only or tennis-only ones", () => {
    expect(SPORT_KEYS).toEqual(expect.arrayContaining(NEW));
    for (const strat of ["maker_join", "picks", "learner"]) expect(STRATEGY_INFO[strat].sports).toEqual(expect.arrayContaining(NEW));
    expect(STRATEGY_INFO.live_blend.sports).toEqual(["cbb"]);
    expect(STRATEGY_INFO.deuce.sports).toEqual(["tennis"]);
    expect(STRATEGY_INFO.every_game.sports.some(k => NEW.includes(k))).toBe(false);
  });
});

describe("rules: validation, merge, version, diff", () => {
  it("accepts any subset of the rules and refuses unknown keys, wrong types and values past the hard bounds", () => {
    expect(validate(undefined).ok).toBe(true);
    expect(validate({}).ok).toBe(true);
    expect(validate({ paused: true, strategies: { learner: { minEdge: 0.05 } }, sports: { tennis: false } }).ok).toBe(true);
    expect(validate({ dailyLossLimit: 20, maxOpenUsd: null }).ok).toBe(true);
    const bad = [
      { pause: true }, { strategies: { every_game: { on: true } } }, { strategies: { picks: { usd: 26 } } }, { strategies: { picks: { usd: 10.01 } } }, { strategies: { learner: { maxUsd: 11 } } }, { strategies: { maker_join: { usd: 12 } } }, { strategies: { picks: { usd: "2" } } },
      { strategies: { learner: { minEdge: 0.6 } } }, { strategies: { picks: { minPrice: 0 } } }, { strategies: { picks: { maxPrice: 1 } } },
      { strategies: { live_blend: { maxTimes: 2.5 } } }, { paused: "yes" }, { strategies: { picks: { usd: null } } }, { sports: { golf: true } },
      { strategies: { picks: { minPrice: 0.8, maxPrice: 0.2 } } }, { strategies: { deuce: { usd: Infinity } } }, [], "x", { strategies: [] },
    ];
    for (const b of bad) expect(validate(b).ok, JSON.stringify(b)).toBe(false);
    expect(validate({ strategies: { picks: { usd: 26 } } }).errors[0]).toMatch(/Market favourite: stake must be between \$0.50 and \$10\./);
    expect(validate({ strategies: { picks: { usd: 10 }, deuce: { usd: 10 } } }).ok).toBe(true);
    // Every stake the rules allow can be placed: the cap per bet is the engine's cap per game.
    expect(PER_BET_MAX).toBe(engine.LIMITS.perGame);
    expect(FIELDS.filter(f => f.kind === "usd" && f.path[0] === "strategies").every(f => f.max === engine.LIMITS.perGame)).toBe(true);
  });
  it("lays a subset over the defaults and keeps the defaults untouched", () => {
    const m = merge({ strategies: { learner: { minEdge: 0.05 } }, sports: { nfl: false } });
    expect(m.strategies.learner).toEqual({ on: true, minEdge: 0.05, usdUnproven: 1, kelly: 0.25, maxUsd: 5 });
    expect(m.sports).toMatchObject({ nfl: false, cbb: true, tennis: true });
    expect(DEFAULT_RULES.strategies.learner.minEdge).toBe(0.03);
    expect(merge(undefined)).toEqual(merge({}));
  });
  it("gives a stable version: same rules, same id, whatever the key order or how much is spelled out", () => {
    expect(version({})).toBe(version(DEFAULT_RULES));
    expect(version({})).toBe(version(merge({})));
    expect(version({ paused: false, sports: { tennis: true } })).toBe(version({}));
    expect(version({ strategies: { learner: { minEdge: 0.05, kelly: 0.25 } } })).toBe(version({ strategies: { learner: { kelly: 0.25, minEdge: 0.05 } } }));
    expect(version({ strategies: { learner: { minEdge: 0.05 } } })).not.toBe(version({}));
    expect(version({})).toMatch(/^[0-9a-f]{12}$/);
  });
  it("says what changed in plain words", () => {
    expect(diff({}, { strategies: { learner: { minEdge: 0.05 } } })).toEqual(["Learning model: minimum edge 3¢ → 5¢"]);
    expect(diff({}, { paused: true, dailyLossLimit: 20, sports: { tennis: false }, strategies: { picks: { maxPrice: 0.9 }, deuce: { on: false } } })).toEqual([
      "Paused: no → yes", "Daily loss limit: no limit → $20", "Tennis: on → off", "Market favourite: highest price 97¢ → 90¢", "Deuce tennis model: on → off",
    ]);
    expect(diff({ maxOpenUsd: 50 }, {})).toEqual(["Most money riding: $50 → no limit"]);
    expect(diff({}, {})).toEqual([]);
    expect(FIELDS.every(f => f.short && f.label && f.group)).toBe(true);
  });
});

// ---------- the rules at work in the engine ----------
const mk = (bid, ask) => ({ bid, ask, bidUsd: 5000, askUsd: 5000, asks: [[ask, 5000], [ask + 0.01, 5000]] });
const books = (bid, ask) => ({ home: mk(bid, ask), away: mk(+(1 - ask).toFixed(4), +(1 - bid).toFixed(4)) });
const setup = (slug = "g", sport) => { const s = engine.newState(0); const g = engine.watchGame(s, { slug, sport, start: new Date(T0).toISOString(), home: "H", away: "A", feeRate: 0.05, accepting: true }); return { s, g }; };
const pre = (mins, b, extra = {}) => ({ now: T0 - mins * 60e3, phase: "pre", books: b, rnd: () => 0.1, ...extra });

describe("the engine follows the rules", () => {
  it("changes the favourite's stake and price range, and stamps the rules version on the fill", () => {
    const rules = merge({ strategies: { picks: { usd: 3 } } }), v = version(rules);
    const { s, g } = setup(); g.makerSide = "home";
    engine.step(s, g, pre(20, books(0.3, 0.31), { rules, rulesVersion: v })); engine.step(s, g, pre(19.5, books(0.3, 0.31), { rules, rulesVersion: v }));
    expect(g.fills.find(f => f.strat === "picks")).toMatchObject({ cost: 3, rules: v });
    const t = setup("t"); const narrow = merge({ strategies: { picks: { minPrice: 0.75 } } });
    engine.step(t.s, t.g, pre(20, books(0.3, 0.31), { rules: narrow })); engine.step(t.s, t.g, pre(19.5, books(0.3, 0.31), { rules: narrow }));
    expect(t.g.fills).toEqual([]);
  });
  it("turns strategies and sports off", () => {
    const off = merge({ strategies: { picks: { on: false }, maker_join: { on: false } } });
    const { s, g } = setup();
    for (let m = 60; m > 0; m -= 0.5) engine.step(s, g, pre(m, books(0.3, 0.31), { rules: off }));
    expect(g.fills).toEqual([]); expect(g.resting).toBeNull();
    const n = setup("n", "nfl"), nfl = merge({ sports: { nfl: false } });
    for (let m = 60; m > 0; m -= 0.5) engine.step(n.s, n.g, pre(m, books(0.3, 0.31), { rules: nfl }));
    expect(n.g.fills).toEqual([]); expect(n.g.skip).toBe("sport turned off in the rules");
  });
  it("paused stops new bets and pulls waiting ones, but still settles what is open", () => {
    const { s, g } = setup(); g.makerSide = "home";
    engine.step(s, g, pre(60, books(0.48, 0.52)));
    expect(g.resting).not.toBeNull();
    g.fills.push({ t: 1, strat: "picks", side: "home", price: 0.5, shares: 4, fee: 0.05, cost: 2 }); g.spent = 2; s.cash = 998;
    const paused = merge({ paused: true }), block = gate(s, paused, T0).reason;
    expect(block).toBe("paused in the rules");
    for (let m = 59; m > 0; m -= 0.5) engine.step(s, g, pre(m, books(0.48, 0.52), { rules: paused, block }));
    expect(g.resting).toBeNull(); expect(g.fills).toHaveLength(1); expect(g.skip).toBe(block);
    expect(engine.settle(s, g, [1, 0], T0 + 3 * 3600e3)).toMatchObject({ pnl: 2 });
  });
  it("checks the switches before anything fills: a bid the market reaches and an order in both die when the rules say stop", () => {
    const cases = [
      ["paused", { rules: merge({ paused: true }), block: "paused in the rules" }],
      ["waiting bids off", { rules: merge({ strategies: { maker_join: { on: false } } }) }],
      ["sport off", { rules: merge({ sports: { cbb: false } }) }],
      ["loss limit", { block: "daily loss limit reached" }],
      ["over the cap", { rules: merge({ maxOpenUsd: 1 }) }],
    ];
    for (const [name, extra] of cases) {
      const { s, g } = setup(); g.makerSide = "home";
      engine.step(s, g, pre(60, books(0.48, 0.52)));
      expect(g.resting, name).not.toBeNull();
      const b = books(0.48, 0.52); b.home = mk(0.46, 0.48); // the ask comes down to the bid
      engine.step(s, g, pre(59, b, extra));
      expect(g.fills, name).toEqual([]); expect(g.resting, name).toBeNull();
    }
    for (const [name, extra] of [["paused", { rules: merge({ paused: true }), block: "paused" }], ["favourite off", { rules: merge({ strategies: { picks: { on: false } } }) }], ["loss limit", { block: "loss" }], ["over the cap", { rules: merge({ maxOpenUsd: 1 }) }]]) {
      const { s, g } = setup(); g.makerSide = "home";
      const off = merge({ strategies: { maker_join: { on: false } } });
      engine.step(s, g, pre(20, books(0.3, 0.31), { rules: off }));
      expect(g.pending, name).toMatchObject({ strat: "picks" });
      engine.step(s, g, pre(19.5, books(0.3, 0.31), { ...extra, rules: merge({ ...extra.rules, strategies: { ...extra.rules?.strategies, maker_join: { on: false } } }) }));
      expect(g.fills, name).toEqual([]); expect(g.pending, name).toBeNull();
    }
  });
  it("stops for the rest of the Eastern day after the daily loss limit, counting settled losses only", () => {
    const s = engine.newState(0), now = Date.parse("2026-12-13T20:00:00Z");
    const lost = (slug, pnl, at) => Object.assign(engine.watchGame(s, { slug, start: "2026-12-13T00:00Z" }), { status: "settled", fills: [{ cost: 2, pnl }], pnl, settledAt: at });
    lost("a", -6, Date.parse("2026-12-13T04:30:00Z")); // 23:30 Eastern on the 12th: yesterday
    lost("b", -8, Date.parse("2026-12-13T06:00:00Z")); lost("c", 1.5, Date.parse("2026-12-13T15:00:00Z"));
    expect(settledToday(s, now)).toBe(-6.5);
    expect(gate(s, merge({ dailyLossLimit: 10 }), now)).toBeNull();
    expect(gate(s, merge({ dailyLossLimit: 6 }), now)).toMatchObject({ kind: "loss", reason: expect.stringMatching(/lost \$6.50 today/) });
    expect(gate(s, merge({ dailyLossLimit: 6 }), Date.parse("2026-12-14T06:00:00Z"))).toBeNull(); // a new day
  });
  it("keeps the money riding under the cap: an order that would pass it waits, with a reason", () => {
    const { s, g } = setup(); g.makerSide = "home";
    const other = engine.watchGame(s, { slug: "o", start: new Date(T0).toISOString() }); other.spent = 9; other.fills = [{ cost: 9 }];
    expect(riding(s)).toBe(9);
    const cap = merge({ maxOpenUsd: 10, strategies: { maker_join: { on: false } } });
    expect(gate(s, cap, T0)).toBeNull();
    engine.step(s, g, pre(20, books(0.3, 0.31), { rules: cap }));
    expect(g.pending).toBeNull(); expect(g.skip).toMatch(/most money riding/);
    expect(gate(s, merge({ maxOpenUsd: 9 }), T0)).toMatchObject({ kind: "open" });
  });
  it("sizes the learner and the live model from the rules", () => {
    const rules = merge({ strategies: { learner: { minEdge: 0.2 } } });
    const s = engine.newState(0), g = engine.watchGame(s, { slug: "nfl-a", sport: "nfl", start: new Date(T0).toISOString(), home: "SEA", away: "DAL", feeRate: 0.05, accepting: true });
    g.fills.push({ t: T0 - 40 * 60e3, strat: "picks", side: "home", cost: 0, shares: 0, fee: 0 });
    s.models = { nfl: { rows: [], w: [0, 1, 0.6, 0, 0], games: 0, range: null } };
    engine.step(s, g, pre(7, books(0.49, 0.5), { espn: 0.75, rules })); engine.step(s, g, pre(6.5, books(0.49, 0.5), { espn: 0.75, rules }));
    expect(g.fills.filter(x => x.strat === "learner")).toEqual([]);
    engine.step(s, g, pre(6, books(0.49, 0.5), { espn: 0.75, rules: merge({ strategies: { learner: { usdUnproven: 2.5 } } }) })); engine.step(s, g, pre(5.5, books(0.49, 0.5), { espn: 0.75 }));
    expect(g.fills.filter(x => x.strat === "learner").map(x => x.cost)).toEqual([2.5]);
  });
});
