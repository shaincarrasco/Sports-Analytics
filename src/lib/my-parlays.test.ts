import { describe, expect, it } from "vitest";
import { comboChance, compactEvents, decodeParlay, encodeParlay, legStatus, legText, parlayStatus, parseAmerican, parseLine, parseOdds, scoreboardUrl, type Event, type Leg, type MyParlay } from "./my-parlays";

const ev = (state: Event["state"], hs: number, as: number, extra: Partial<Event> = {}): Event => ({
  id: "401", start: "2026-12-02T23:00Z", state, done: state === "post", void: false, detail: "", home: { id: "1", name: "Duke Blue Devils", short: "Duke", score: hs }, away: { id: "2", name: "Florida Gators", short: "Florida", score: as }, ...extra,
});
const leg = (market: Leg["market"], pick: Leg["pick"], line: number | null = null, american: number | null = null): Leg => ({ league: "cbb", day: "2026-12-02", event: "401", start: "2026-12-02T23:00Z", home: "Duke", away: "Florida", market, pick, line, american });

describe("reading ESPN", () => {
  it("builds the scoreboard URL for a league and an Eastern day", () => {
    expect(scoreboardUrl("cbb", "2026-12-02")).toBe("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=20261202&groups=50&limit=400");
    expect(scoreboardUrl("nfl", "2026-12-06")).toBe("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=20261206");
  });
  it("keeps ESPN's home and away, the scores, the status line and called-off games", () => {
    const [a, b] = compactEvents({ events: [
      { id: 9, date: "2026-12-02T23:00Z", status: { type: { state: "in", completed: false, name: "STATUS_IN_PROGRESS", shortDetail: "8:41 - 2nd Half" } }, competitions: [{ competitors: [{ homeAway: "away", score: "33", team: { id: 2, displayName: "Florida Gators", shortDisplayName: "Florida" } }, { homeAway: "home", score: "41", team: { id: 1, displayName: "Duke Blue Devils", shortDisplayName: "Duke" } }] }] },
      { id: 10, date: "2026-12-02T23:00Z", status: { type: { state: "post", completed: false, name: "STATUS_POSTPONED", shortDetail: "Postponed" } }, competitions: [{ competitors: [{ homeAway: "away", team: {} }, { homeAway: "home", team: {} }] }] },
      { id: 11, date: "2026-12-02T23:00Z", competitions: [{ competitors: [] }] },
    ] });
    expect(a).toMatchObject({ id: "9", state: "in", done: false, void: false, detail: "8:41 - 2nd Half", home: { short: "Duke", score: 41 }, away: { short: "Florida", score: 33 } });
    expect(b).toMatchObject({ id: "10", void: true, done: false });
  });
});

describe("one leg", () => {
  it("parses odds and lines the way people type them", () => {
    expect([parseAmerican("+264"), parseAmerican("−110"), parseAmerican("-110"), parseAmerican("50"), parseAmerican("x")]).toEqual([264, -110, -110, null, null]);
    expect([parseLine("-4.5"), parseLine("−4.5"), parseLine("+3"), parseLine("145.5"), parseLine("4.3"), parseLine("")]).toEqual([-4.5, -4.5, 3, 145.5, null, null]);
  });
  it("writes legs the way a slip does", () => {
    expect([legText(leg("ml", "away")), legText(leg("spread", "home", -4.5)), legText(leg("total", "under", 145.5))]).toEqual(["Florida to win", "Duke −4.5", "Under 145.5"]);
  });
  it("tracks a spread live and grades it at the end", () => {
    expect(legStatus(leg("spread", "home", -4.5), ev("in", 41, 33))).toEqual({ state: "live", ahead: true, note: "Duke up 8: covering by 3.5" });
    expect(legStatus(leg("spread", "away", 4.5), ev("in", 41, 33))).toEqual({ state: "live", ahead: false, note: "Florida down 8: 3.5 short of covering" });
    expect(legStatus(leg("spread", "home", -4.5), ev("post", 70, 67))).toEqual({ state: "lost", ahead: false, note: "Duke won by 3: missed by 1.5" });
    expect(legStatus(leg("spread", "home", -3), ev("post", 70, 67)).state).toBe("push");
  });
  it("tracks a moneyline", () => {
    expect(legStatus(leg("ml", "away"), ev("in", 30, 30)).note).toBe("Tied");
    expect(legStatus(leg("ml", "away"), ev("post", 60, 64))).toEqual({ state: "won", ahead: true, note: "Florida won by 4" });
  });
  it("counts what a total needs and settles it as soon as the line is passed", () => {
    expect(legStatus(leg("total", "over", 145.5), ev("in", 60, 60)).note).toBe("120 points so far: needs 26 more");
    expect(legStatus(leg("total", "under", 145.5), ev("in", 60, 60)).note).toBe("120 points so far: 25 to spare");
    expect(legStatus(leg("total", "over", 145), ev("in", 60, 60)).note).toBe("120 points so far: needs 26 more");
    expect(legStatus(leg("total", "over", 145.5), ev("in", 80, 70)).state).toBe("won");
    expect(legStatus(leg("total", "under", 145.5), ev("in", 80, 70)).state).toBe("lost");
    expect(legStatus(leg("total", "under", 145), ev("post", 75, 70)).state).toBe("push");
  });
  it("says when a game hasn't started, isn't loaded or was called off", () => {
    expect(legStatus(leg("ml", "home"), ev("pre", 0, 0)).state).toBe("pre");
    expect(legStatus(leg("ml", "home"), undefined).state).toBe("unknown");
    expect(legStatus(leg("ml", "home"), ev("post", 0, 0, { void: true, done: false, detail: "Postponed" }))).toMatchObject({ state: "void", note: "Postponed: books usually void this leg" });
  });
});

describe("the whole slip", () => {
  const slip = (legs: Leg[], extra: Partial<MyParlay> = {}): MyParlay => ({ id: "p1", name: "Wednesday", stake: 10, american: null, legs, at: 0, ...extra });
  it("pays the product of the legs, or the book's own price while every leg stands", () => {
    const legs = [leg("ml", "home", null, -200), leg("spread", "away", 4.5, -110)];
    const st = [legStatus(legs[0], ev("post", 70, 60)), legStatus(legs[1], ev("in", 40, 38))];
    const p = parlayStatus(slip(legs), st);
    expect(p).toMatchObject({ state: "live", won: 1, live: 1, left: 1, onTrack: true, note: "1 of 2 won, 1 live, all ahead" });
    expect(p.payout).toBeCloseTo(10 * 1.5 * (1 + 100 / 110), 2);
    expect(parlayStatus(slip(legs, { american: 200 }), st).payout).toBe(30);
  });
  it("drops a pushed leg and reprices from the legs, ignoring the book's total", () => {
    const legs = [leg("spread", "home", -3, -110), leg("ml", "away", null, 150)];
    const st = [legStatus(legs[0], ev("post", 70, 67)), legStatus(legs[1], ev("post", 60, 64))];
    expect(parlayStatus(slip(legs, { american: 400 }), st)).toMatchObject({ state: "won", decimal: 2.5, payout: 25, note: "Won, with 1 leg dropped out" });
  });
  it("is lost as soon as one leg loses, and has no payout without odds", () => {
    const legs = [leg("ml", "home"), leg("ml", "away")];
    const p = parlayStatus(slip(legs), [legStatus(legs[0], ev("post", 60, 64)), legStatus(legs[1], ev("pre", 0, 0))]);
    expect(p).toMatchObject({ state: "lost", payout: null, note: "Lost: 1 leg missed" });
  });
});

describe("share links", () => {
  it("round-trips a parlay, names with accents included", () => {
    const p: MyParlay = { id: "x", name: "Saint Mary's · Señor", stake: 5, american: 264, legs: [leg("spread", "home", -4.5, -110), leg("total", "over", 145.5)], at: 0 };
    const back = decodeParlay(encodeParlay(p), 99);
    expect(back).toEqual({ ...p, id: "p2r", at: 99 });
  });
  it("refuses anything malformed", () => {
    expect(decodeParlay("not-base64!")).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [["nhl", "2026-12-02", "1", "x", "a", "b", "ml", "home", null, null]] })))).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [["cbb", "2026-12-02", "1", "x", "a", "b", "total", "home", 140, null]] })))).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [] })))).toBeNull();
  });
});

describe("prediction-market odds", () => {
  it("reads prices, multiples and American odds", () => {
    expect([parseOdds("61%"), parseOdds("61¢"), parseOdds("61"), parseOdds("0.61")]).toEqual(Array(4).fill({ american: -156, price: 0.61 }));
    expect(parseOdds("77.22x")).toEqual({ american: 7622 });
    expect(parseOdds("−110")).toEqual({ american: -110 });
    expect(parseOdds("+595")).toEqual({ american: 595 });
    expect([parseOdds(""), parseOdds("0"), parseOdds("100%"), parseOdds("1x"), parseOdds("abc"), parseOdds("-50")]).toEqual(Array(6).fill(null));
  });
  const at = (l: Leg, price: number, event = "401"): Leg => ({ ...l, event, price });
  const pre = { state: "pre", ahead: null, note: "" } as const, won = { ...pre, state: "won" } as const, lost = { ...pre, state: "lost" } as const;
  it("multiplies different games and drops settled legs", () => {
    const legs = [at(leg("ml", "home"), 0.5, "1"), at(leg("ml", "home"), 0.6, "2")];
    expect(comboChance(legs, [pre, pre]).chance).toBeCloseTo(0.3);
    expect(comboChance(legs, [won, pre]).chance).toBeCloseTo(0.6);
    expect(comboChance(legs, [won, won]).chance).toBe(1);
    expect(comboChance(legs, [lost, pre]).chance).toBe(0);
    expect(comboChance([legs[0], leg("ml", "home")], [pre, pre])).toMatchObject({ chance: null, missing: 1 });
  });
  it("prices legs on one game together", () => {
    // Texas (home) to win and Memphis +19.5: Texas by 1 to 19.
    expect(comboChance([at(leg("ml", "home"), 0.92), at(leg("spread", "away", 19.5), 0.66)], [pre, pre])).toMatchObject({ chance: expect.closeTo(0.58), linked: true });
    // Same direction: the harder leg decides.
    expect(comboChance([at(leg("ml", "home"), 0.8), at(leg("spread", "home", -5.5), 0.6)], [pre, pre]).chance).toBeCloseTo(0.6);
    // Both teams to win can't happen, however the line is written.
    expect(comboChance([at(leg("ml", "home"), 0.5), at(leg("ml", "away"), 0.5)], [pre, pre]).chance).toBe(0);
    expect(comboChance([at(leg("spread", "home", -5.5), 0.6), at(leg("spread", "away", 3.5), 0.6)], [pre, pre]).chance).toBe(0);
  });
  it("counts legs that won before the slip was added, and keeps the slip's own payout", () => {
    const p: MyParlay = { id: "x", name: "", stake: 9.8, american: 7622, pays: 756.75, hit: 2, legs: [at(leg("ml", "home"), 0.5)], at: 0 };
    expect(parlayStatus(p, [pre])).toMatchObject({ state: "live", won: 2, payout: 756.75, note: "2 of 3 won, 1 to start" });
    expect(parlayStatus(p, [won])).toMatchObject({ state: "won", payout: 756.75 });
    // A dropped leg means the market reprices, and the two unseen legs' odds aren't known.
    expect(parlayStatus({ ...p, legs: [...p.legs, ...p.legs] }, [won, { ...pre, state: "void" }])).toMatchObject({ state: "won", payout: null });
    expect(decodeParlay(encodeParlay(p), 0)).toEqual({ ...p, id: "p0" });
  });
});

describe("soccer", () => {
  const tie = (pick: Leg["pick"], market: Leg["market"] = "advance"): Leg => ({ ...leg(market, pick), league: "efl" });
  const side = (short: string, score: number, advance?: boolean) => ({ id: short, name: short, short, score, ...(advance == null ? {} : { advance }) });
  it("settles 'to advance' on who went through, penalties included", () => {
    const pens = ev("post", 1, 1, { extra: true, home: side("Palace", 1, true), away: side("Sunderland", 1, false) });
    expect(legText({ ...tie("home"), home: "Palace" })).toBe("Palace to advance");
    expect([legStatus(tie("home"), pens).state, legStatus(tie("away"), pens).state]).toEqual(["won", "lost"]);
    expect(legStatus(tie("home", "ml"), pens)).toMatchObject({ state: "lost", note: "Level after 90 minutes" });
    expect(legStatus(tie("home"), ev("post", 1, 0)).state).toBe("unknown");
    expect(legStatus(tie("home"), ev("in", 0, 0))).toMatchObject({ state: "live", ahead: null });
  });
  it("loses a match bet on a draw", () => expect(legStatus(tie("home", "ml"), ev("post", 1, 1)).state).toBe("lost"));
});
