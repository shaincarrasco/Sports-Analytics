import { describe, expect, it } from "vitest";
import { compactEvents, decodeParlay, encodeParlay, legStatus, legText, parlayStatus, parseAmerican, parseLine, scoreboardUrl, type Event, type Leg, type MyParlay } from "./my-parlays";

const ev = (state: Event["state"], hs: number, as: number, extra: Partial<Event> = {}): Event => ({
  id: "401", start: "2026-12-02T23:00Z", state, done: state === "post", void: false, detail: "", home: { id: "1", name: "Duke Blue Devils", short: "Duke", score: hs }, away: { id: "2", name: "Florida Gators", short: "Florida", score: as }, ...extra,
});
const leg = (market: Leg["market"], pick: Leg["pick"], line: number | null = null, american: number | null = null): Leg => ({ league: "cbb", day: "2026-12-02", event: "401", start: "2026-12-02T23:00Z", home: "Duke", away: "Florida", market, pick, line, american });

describe("reading ESPN", () => {
  it("builds the scoreboard URL for a league and an Eastern day", () => {
    expect(scoreboardUrl("cbb", "2026-12-02")).toBe("https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=20261202&groups=50&limit=400");
    expect(scoreboardUrl("nfl", "2026-12-06")).toBe("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=20261206");
  });
  it("builds the scoreboard URL for the added leagues", () => {
    expect(scoreboardUrl("nhl", "2026-12-18")).toBe("https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=20261218");
    expect(scoreboardUrl("epl", "2026-12-18")).toBe("https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20261218");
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
  it("loses a soccer moneyline on a draw, and keeps a 2-way draw a push", () => {
    const soccer = (l: Leg): Leg => ({ ...l, league: "epl" });
    expect(legStatus(soccer(leg("ml", "away")), ev("post", 1, 1))).toMatchObject({ state: "lost", note: "Tied: a draw loses a win-only pick" });
    expect(legStatus(soccer(leg("ml", "home")), ev("post", 1, 1)).state).toBe("lost");
    expect(legStatus(soccer(leg("ml", "home")), ev("in", 1, 1)).state).toBe("live");
    expect(legStatus(leg("ml", "home"), ev("post", 70, 70)).state).toBe("push");
  });
  it("names a soccer or hockey total in goals and a baseball total in runs", () => {
    expect(legStatus({ ...leg("total", "over", 2.5), league: "epl" }, ev("in", 1, 1)).note).toBe("2 goals so far: needs 1 more");
    expect(legStatus({ ...leg("total", "under", 5.5), league: "mlb" }, ev("post", 3, 2)).note).toBe("5 runs, under 5.5");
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
  it("still opens links saved with the five original league keys", () => {
    for (const league of ["cbb", "wcbb", "nba", "nfl", "cfb"]) {
      const link = btoa(JSON.stringify({ n: "old", l: [[league, "2026-12-02", "401", "2026-12-02T23:00Z", "Duke", "Florida", "ml", "home", null, -110]] }));
      expect(decodeParlay(link)?.legs[0].league).toBe(league);
    }
  });
  it("opens a link with an added league, like epl", () => {
    const link = btoa(JSON.stringify({ l: [["epl", "2026-12-18", "7", "2026-12-18T15:00Z", "Arsenal", "Chelsea", "ml", "away", null, 150]] }));
    expect(decodeParlay(link)?.legs[0]).toMatchObject({ league: "epl", event: "7", pick: "away" });
  });
  it("rejects an unknown league key, including inherited names", () => {
    for (const league of ["xyz", "constructor", "toString"]) {
      expect(decodeParlay(btoa(JSON.stringify({ l: [[league, "2026-12-02", "1", "x", "a", "b", "ml", "home", null, null]] })))).toBeNull();
    }
  });
  it("refuses anything malformed", () => {
    expect(decodeParlay("not-base64!")).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [["nope", "2026-12-02", "1", "x", "a", "b", "ml", "home", null, null]] })))).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [["cbb", "2026-12-02", "1", "x", "a", "b", "total", "home", 140, null]] })))).toBeNull();
    expect(decodeParlay(btoa(JSON.stringify({ l: [] })))).toBeNull();
  });
});
