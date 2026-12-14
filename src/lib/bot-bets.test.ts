import { describe, expect, it } from "vitest";
import v1 from "../app/bot/__fixtures__/bot-v1.json";
import v2 from "../app/bot/__fixtures__/bot-v2.json";
import { FIELDS, validate } from "../../bot/rules.mjs";
import {
  BOUNDS, DEFAULT_RULES, NO_FILTERS, americanOf, americanText, betSentence, cleanWhy, csvCell, defaultWhatIf, filterBets, gainWords, groupForecasts, normalizeBets,
  oddsText, replay, roundAmerican, ruleWords, rulesFromWhatIf, sortBets, toCsv, totals, type BetRow, type GameLike, type HistoryEntry, type Rules,
} from "./bot-bets";

const rows1 = normalizeBets(v1.history as HistoryEntry[], v1.games as GameLike[]);
const rows2 = normalizeBets(v2.history as HistoryEntry[], v2.games as GameLike[]);
const row = (o: Partial<BetRow>): BetRow => ({
  id: "x", t: 0, day: "2026-12-01", strat: "picks", sport: "cbb", price: 0.5, cost: 1, pnl: 0, payout: 1, won: true, edge: null, fee: null, phase: "pre",
  game: null, team: null, opp: null, slug: null, start: null, why: null, rules: null, placed: null, detailed: false, ...o,
});

describe("odds", () => {
  it("reads prices as cents and American odds from the whole-cent price", () => {
    expect(americanOf(0.959)).toBe(-2400);
    expect(americanOf(0.5)).toBe(100);
    expect(americanOf(0.16)).toBe(525);
    expect(americanOf(0.84)).toBe(-525);
    expect(oddsText(0.959)).toBe("96¢ (about −2400)");
    expect(americanText(0.2)).toBe("+400");
  });
  it("rounds odds the way a book quotes them", () => {
    expect(roundAmerican(-2341)).toBe(-2300);
    expect(roundAmerican(-104)).toBe(-105);
    expect(roundAmerican(233)).toBe(235);
  });
});

describe("normalizeBets", () => {
  it("reads v1 tuples, newest first, and recovers teams from the games list where they overlap", () => {
    expect(rows1).toHaveLength(240);
    expect(rows1[0].t).toBeGreaterThanOrEqual(rows1[1].t);
    const joined = rows1.filter(r => r.detailed);
    expect(joined.length).toBeGreaterThan(50);
    expect(joined.length).toBeLessThan(rows1.length);
    for (const r of joined) { expect(r.team).toBeTruthy(); expect(r.game).toMatch(/ at /); expect(r.why).toBeTruthy(); }
    expect(rows1.filter(r => !r.detailed).every(r => r.team == null && r.edge == null)).toBe(true);
  });
  it("matches each fill once, even when two bets share a settle time and strategy", () => {
    const g: GameLike = { slug: "s", away: "A", home: "B", start: "2026-12-01T00:00Z", settledAt: 5, result: "away", fills: [
      { strat: "live_blend", side: "away", team: "A", price: 0.3, cost: 1, pnl: 2.3, phase: "live", why: "one" },
      { strat: "live_blend", side: "home", team: "B", price: 0.3, cost: 1, pnl: -1, phase: "live", why: "two" },
    ] };
    const r = normalizeBets([[5, "live_blend", "cbb", 0.3, 1, 2.3], [5, "live_blend", "cbb", 0.3, 1, -1]], [g]);
    expect(r.map(x => x.why).sort()).toEqual(["one", "two"]);
    expect(r.find(x => x.why === "one")!.won).toBe(true);
    expect(r.find(x => x.why === "two")!.won).toBe(false);
  });
  it("infers wins, losses and refunds from v1 numbers alone", () => {
    const [win, loss, refund] = normalizeBets([[3, "picks", "cbb", 0.8, 2, 0.5], [2, "picks", "cbb", 0.8, 2, -2], [1, "picks", "cbb", 0.8, 2, -0.75]]);
    expect([win.won, loss.won, refund.won]).toEqual([true, false, null]);
    expect(win.payout).toBe(2.5);
    expect(loss.payout).toBe(0);
    expect(win.phase).toBe("pre");
  });
  it("reads v2 objects with their own payout, result, edge and phase", () => {
    expect(rows2.length).toBe(v2.history.length);
    expect(rows2.every(r => r.detailed)).toBe(true);
    const tennis = rows2.filter(r => r.sport === "tennis");
    expect(tennis.length).toBeGreaterThan(0);
    expect(tennis.find(r => r.strat === "deuce")!.edge).toBeGreaterThan(0);
    expect(tennis[0].game).toMatch(/ vs /);
  });
  it("skips rows that don't read", () => {
    expect(normalizeBets([[1, "picks", "cbb", null as unknown as number, 1, 1], { t: 2, strat: "picks", sport: "cbb", price: 0.5, cost: 1, pnl: 1 }])).toHaveLength(1);
    expect(normalizeBets(undefined)).toEqual([]);
  });
});

describe("words", () => {
  it("says the whole bet in one line", () => {
    expect(betSentence(row({ team: "FGCU", opp: "Alcorn St", price: 0.959, cost: 2, payout: 2.08, pnl: 0.08, won: true }))).toBe("Bought FGCU to beat Alcorn St at 96¢ (about −2400), $2.00 → won $2.08, +$0.08");
    expect(betSentence(row({ price: 0.51, cost: 2.55, payout: 0, pnl: -2.55, won: false }))).toBe("Bet at 51¢ (about −105), $2.55 → lost, −$2.55");
  });
  it("drops the comparison-bet sentence from a reason", () => {
    expect(cleanWhy("FGCU is the pick. The bot put $2 on it. For comparison, a coin-flip twin bought FGCU with the same money at 96¢.")).toBe("FGCU is the pick. The bot put $2 on it.");
    expect(cleanWhy(null)).toBeNull();
  });
});

describe("views, filters, sorting, totals", () => {
  const rs = [
    row({ id: "a", t: 1, day: "2026-12-01", price: 0.2, cost: 1, pnl: 4, payout: 5, won: true, team: "Duke", game: "UNC at Duke" }),
    row({ id: "b", t: 2, day: "2026-12-02", price: 0.9, cost: 2, pnl: 0.2, payout: 2.2, won: true, strat: "learner", edge: 0.05 }),
    row({ id: "c", t: 3, day: "2026-12-03", price: 0.6, cost: 3, pnl: -3, payout: 0, won: false, sport: "tennis", phase: "live" }),
    row({ id: "d", t: 4, day: "2026-12-04", price: 0.5, cost: 1, pnl: -0.5, payout: 0.5, won: null }),
  ];
  const ids = (xs: BetRow[]) => xs.map(x => x.id);
  it("quick views", () => {
    expect(ids(filterBets(rs, { view: "wins" }))).toEqual(["a", "b"]);
    expect(ids(filterBets(rs, { view: "losses" }))).toEqual(["c"]);
    expect(ids(filterBets(rs, { view: "longshots" }))).toEqual(["a"]);
    expect(ids(filterBets(rs, NO_FILTERS))).toEqual(["a", "b", "c", "d"]);
  });
  it("filters by sport, strategy, phase, dates and text", () => {
    expect(ids(filterBets(rs, { sport: "tennis" }))).toEqual(["c"]);
    expect(ids(filterBets(rs, { strat: "learner" }))).toEqual(["b"]);
    expect(ids(filterBets(rs, { phase: "live" }))).toEqual(["c"]);
    expect(ids(filterBets(rs, { from: "2026-12-02", to: "2026-12-03" }))).toEqual(["b", "c"]);
    expect(ids(filterBets(rs, { q: "unc" }))).toEqual(["a"]);
  });
  it("sorts every way, missing edges last", () => {
    expect(ids(sortBets(rs, "pnl", "desc"))).toEqual(["a", "b", "d", "c"]);
    expect(ids(sortBets(rs, "price", "asc"))).toEqual(["a", "d", "c", "b"]);
    expect(ids(sortBets(rs, "t", "desc"))).toEqual(["d", "c", "b", "a"]);
    expect(ids(sortBets(rs, "edge", "asc"))[0]).toBe("b");
    expect(ids(sortBets(rs, "edge", "desc"))[0]).toBe("b");
    expect(ids(sortBets(rs, "payout", "desc"))[0]).toBe("a");
  });
  it("totals the filtered set", () => {
    const t = totals(rs);
    expect(t).toMatchObject({ bets: 4, won: 2, lost: 1, refunded: 1, staked: 7, profit: 0.7, roi: 0.1 });
    expect(t.best!.id).toBe("a");
    expect(t.worst!.id).toBe("c");
    expect(totals([]).roi).toBeNull();
  });
  it("writes CSV with escaped cells", () => {
    const csv = toCsv([row({ team: "Texas A&M", opp: "Duke, NC", price: 0.4, cost: 1, payout: 2.5, pnl: 1.5, why: 'He said "go"' })]).split("\n");
    expect(csv[0]).toMatch(/^settled_et,sport,strategy/);
    expect(csv[1]).toContain('"Duke, NC"');
    expect(csv[1]).toContain('"He said ""go"""');
    expect(csv[1]).toContain(",+150,");
  });
  it("neutralises cells a spreadsheet would run as formulas, but not real numbers", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("\tx")).toBe("'\tx");
    expect(csvCell("-2400")).toBe("-2400");
    expect(csvCell("-2.55")).toBe("-2.55");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell("a\rb")).toBe('"a\rb"');
    expect(csvCell("\rx")).toBe(`"'\rx"`);
    expect(csvCell(null)).toBe("");
    expect(toCsv([row({ team: "=cmd()", price: 0.96, cost: 2, payout: 2.08, pnl: 0.08 })]).split("\n")[1]).toMatch(/,'=cmd\(\),/);
  });
});

describe("replay", () => {
  const rs = [
    row({ id: "1", t: 1, day: "d1", strat: "picks", price: 0.8, cost: 2, pnl: -2, payout: 0, won: false }),
    row({ id: "2", t: 2, day: "d1", strat: "picks", price: 0.8, cost: 2, pnl: 0.5, payout: 2.5, won: true }),
    row({ id: "3", t: 3, day: "d2", strat: "learner", price: 0.3, cost: 1, pnl: 2.3, payout: 3.3, won: true, edge: 0.04 }),
    row({ id: "4", t: 4, day: "d2", strat: "maker_join", sport: "cwbb", price: 0.1, cost: 0.5, pnl: -0.5, payout: 0, won: false }),
  ];
  it("matches what happened with the default choices", () => {
    const r = replay(rs, defaultWhatIf(rs));
    expect(r.mine.profit).toBe(r.actual.profit);
    expect(r.mine.bets).toBe(4);
    expect(r.actual.curve.at(-1)![1]).toBe(0.3);
  });
  it("drops by strategy, sport, price and edge", () => {
    const w = defaultWhatIf(rs);
    expect(replay(rs, { ...w, strats: { ...w.strats, maker_join: false } }).mine.profit).toBe(0.8);
    expect(replay(rs, { ...w, sports: { ...w.sports, cwbb: false } }).dropped.sport).toBe(1);
    expect(replay(rs, { ...w, minPrice: 0.2 }).dropped.price).toBe(1);
    expect(replay(rs, { ...w, maxPrice: 0.5 }).mine.bets).toBe(2);
    // Bets without an edge are never dropped by the edge rule.
    const e = replay(rs, { ...w, minEdge: 0.05 });
    expect(e.dropped.edge).toBe(1);
    expect(e.mine.bets).toBe(3);
  });
  it("resizes stakes flat or as a multiple", () => {
    const w = defaultWhatIf(rs);
    const flat = replay(rs, { ...w, stake: { mode: "flat", usd: 1 } });
    expect(flat.mine.staked).toBe(4);
    expect(flat.mine.profit).toBe(0.55);
    expect(replay(rs, { ...w, stake: { mode: "times", x: 2 } }).mine.profit).toBe(0.6);
  });
  it("stops for the day at the loss limit", () => {
    const r = replay(rs, { ...defaultWhatIf(rs), dailyLossLimit: 2 });
    expect(r.dropped.limit).toBe(1);
    expect(r.limitDays).toBe(1);
    expect(r.mine.bets).toBe(3);
  });
  it("gates the loss limit by when each bet was placed against bets settled before it, like the bot", () => {
    const day = "2026-12-01", at = (h: number) => Date.parse("2026-12-01T00:00:00-05:00") + h * 3600e3;
    const rs2 = [
      row({ id: "a", t: at(12), day, placed: at(9), cost: 5, pnl: -5, payout: 0, won: false }),
      // Placed before the loss above settled: it still goes through, even though it settles later.
      row({ id: "b", t: at(14), day, placed: at(11), cost: 2, pnl: 1, payout: 3, won: true }),
      // Placed after a $5 loss had settled (and the +$1 hadn't yet): skipped at a $5 limit.
      row({ id: "c", t: at(15), day, placed: at(13), cost: 2, pnl: 2, payout: 4, won: true }),
      // Placed after +$1 settled too: down $4, under the limit, so it goes through.
      row({ id: "d", t: at(16), day, placed: at(14.5), cost: 1, pnl: -1, payout: 0, won: false }),
    ];
    const r = replay(rs2, { ...defaultWhatIf(rs2), dailyLossLimit: 5 });
    expect(r.approximate).toBe(false);
    expect(r.dropped.limit).toBe(1);
    expect(r.mine.profit).toBe(-5);
    // Without fill times it falls back to settle order and says so.
    const noPlaced = rs2.map(x => ({ ...x, placed: null }));
    expect(replay(noPlaced, { ...defaultWhatIf(rs2), dailyLossLimit: 5 }).approximate).toBe(true);
    expect(replay(noPlaced, defaultWhatIf(rs2)).approximate).toBe(false);
  });
  it("reads fill times from v2 rows and from matched v1 fills", () => {
    expect(rows2.every(r => r.placed != null && r.placed <= r.t)).toBe(true);
    const g: GameLike = { slug: "s", away: "A", home: "B", start: "x", settledAt: 9, result: "away", fills: [{ strat: "picks", side: "away", team: "A", price: 0.6, cost: 2, pnl: 1.3, phase: "pre", why: "w", t: 4 }] };
    expect(normalizeBets([[9, "picks", "cbb", 0.6, 2, 1.3]], [g])[0].placed).toBe(4);
  });
  it("runs fast on 4,000 bets", () => {
    const many = Array.from({ length: 4000 }, (_, i) => rows2[i % rows2.length]);
    const t0 = performance.now();
    replay(many, { ...defaultWhatIf(many), dailyLossLimit: 5, stake: { mode: "flat", usd: 1 } });
    sortBets(filterBets(many, { view: "wins" }), "pnl", "desc");
    expect(performance.now() - t0).toBeLessThan(250);
  });
});

describe("rulesFromWhatIf", () => {
  const start = defaultWhatIf(rows2);
  const published = { ...(v2.rules as unknown as Rules) };
  it("starts from the published rules and carries every untouched knob, pause and limits included", () => {
    const paused = { ...published, paused: true, maxOpenUsd: 80, strategies: { ...published.strategies, live_blend: { ...published.strategies!.live_blend, maxTimes: 2 } } };
    const w = { ...start, strats: { ...start.strats, learner: false } };
    const { rules, changes, fromDefaults } = rulesFromWhatIf(w, paused, start);
    expect(fromDefaults).toBe(false);
    expect(rules).not.toHaveProperty("version");
    expect(rules).not.toHaveProperty("updatedAt");
    expect(rules.paused).toBe(true);
    expect(rules.maxOpenUsd).toBe(80);
    expect(rules.dailyLossLimit).toBe(published.dailyLossLimit);
    expect(rules.strategies!.live_blend.maxTimes).toBe(2);
    expect(rules.strategies!.maker_join.on).toBe(false); // off in the published rules, untouched in the what-if
    expect(rules.strategies!.picks).toMatchObject({ minPrice: 0.3, maxPrice: 0.9 });
    expect(rules.sports).toMatchObject({ cfb: false, nfl: false });
    expect(rules.strategies!.learner.on).toBe(false);
    expect(changes).toEqual(["Learning model: on → off"]);
    expect(validate(rules).ok).toBe(true);
  });
  it("publishes every knob the bot has in the fixture", () => {
    expect(published.strategies!.deuce.maxAgeHours).toBe(DEFAULT_RULES.strategies.deuce.maxAgeHours);
  });
  it("changes nothing when the what-if is where it started", () => {
    const { rules, changes } = rulesFromWhatIf(start, published, start);
    expect(changes).toEqual([]);
    expect(rules.strategies).toEqual(published.strategies);
  });
  it("overlays the what-if choices that map, within the bot's bounds", () => {
    const w = { ...start, minPrice: 0.25, maxPrice: 0.92, minEdge: 0.06, stake: { mode: "flat" as const, usd: 40 }, dailyLossLimit: 20, sports: { ...start.sports, cbb: false } };
    const { rules, notes, changes } = rulesFromWhatIf(w, published, start);
    expect(rules.dailyLossLimit).toBe(20);
    expect(rules.sports!.cbb).toBe(false);
    expect(rules.strategies!.picks).toMatchObject({ usd: BOUNDS.usd, minPrice: 0.25, maxPrice: 0.92 });
    expect(rules.strategies!.learner).toMatchObject({ minEdge: 0.06, usdUnproven: BOUNDS.usd, maxUsd: BOUNDS.usd });
    expect(rules.strategies!.deuce).toMatchObject({ minEdge: 0.06, usd: BOUNDS.usd });
    expect(rules.strategies!.every_game).toBeUndefined();
    expect(notes.join(" ")).toMatch(/within the bot's limits/);
    expect(changes.some(c => /Daily loss limit/.test(c))).toBe(true);
    expect(validate(rules)).toEqual({ ok: true, errors: [] });
  });
  it("starts from the defaults without published rules, and says so", () => {
    const { rules, notes, fromDefaults, changes } = rulesFromWhatIf({ ...start, stake: { mode: "times", x: 2 } }, null, start);
    expect(fromDefaults).toBe(true);
    expect(notes[0]).toMatch(/defaults/);
    expect(rules.paused).toBe(false);
    expect(rules.strategies!.picks.usd).toBe(DEFAULT_RULES.strategies.picks.usd! * 2);
    expect(rules.strategies!.learner).toMatchObject({ usdUnproven: 2, maxUsd: 10 });
    expect(rules.strategies!.maker_join.usd).toBeNull();
    expect(changes.length).toBeGreaterThan(0);
    expect(validate(rules).ok).toBe(true);
  });
  it("keeps tiny stakes inside the bot's floor", () => {
    const { rules, notes } = rulesFromWhatIf({ ...start, stake: { mode: "times", x: 0.1 } }, null, start);
    expect(rules.strategies!.live_blend.usd).toBe(BOUNDS.minUsd);
    expect(notes.join(" ")).toMatch(/limits/);
    expect(validate(rules).ok).toBe(true);
  });
  it("takes its stake bounds from bot/rules.mjs", () => {
    const stakes = FIELDS.filter(f => f.kind === "usd" && f.path[0] === "strategies");
    expect(BOUNDS.usd).toBe(Math.min(...stakes.map(f => f.max!)));
    expect(BOUNDS.minUsd).toBe(Math.max(...stakes.map(f => f.min!)));
  });
});

describe("plain words", () => {
  it("counts waiting-bid fills per game, not dollars", () => {
    expect(ruleWords("maker_join", { usd: null, maxPerGame: 1 })).toBe("5 shares a bid · 1 bid a game at most");
    expect(ruleWords("maker_join", { usd: 2, maxPerGame: 3 })).toBe("$2 a bid · 3 bids a game at most");
    expect(ruleWords("picks", { usd: 2, minPrice: 0.3, maxPrice: 0.9 })).toBe("$2 a bet · prices 30¢ to 90¢");
    expect(ruleWords("deuce", { usd: 1, minEdge: 0.04, maxAgeHours: 18 })).toBe("$1 a bet · needs a 4¢ edge · ignores Deuce forecasts older than 18 hours");
  });
  it("groups forecasters, tennis included, and words their gain", () => {
    const g = groupForecasts([
      { name: "tennis Deuce", games: 61, logLoss: 0.641, gain: 0.0021, range: [-0.004, 0.0082] },
      { name: "tennis Polymarket", games: 61, logLoss: 0.643, gain: null, range: null },
      { name: "pregame Polymarket", games: 9, logLoss: 0.5, gain: null, range: null },
      { name: "fallback Polymarket", games: 9, logLoss: 0.3, gain: null, range: null },
    ]);
    expect(g.map(x => x.title)).toEqual(["Before tip-off", "Tennis"]);
    expect(g[1].rows.map(r => r.name)).toEqual(["tennis Deuce", "tennis Polymarket"]);
    expect(gainWords(g[1].rows[0])).toBe("0.0021 better than the price a game in log loss (plausibly −0.0040 to +0.0082): the range includes zero, so it isn't proven yet");
    expect(gainWords({ gain: -0.01, range: [-0.02, -0.001] })).toMatch(/worse.*below zero/);
    expect(gainWords({ gain: null, range: null })).toBeNull();
  });
});
