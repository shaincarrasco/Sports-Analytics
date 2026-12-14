import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findDeuce, gameDetail, historyPoints, historyWindow, homeIdxByName, nameKey, phaseOf, sourceRows, strategyRows, type DeuceMatch } from "./game-data";

const v1 = JSON.parse(readFileSync(new URL("../../app/bot/__fixtures__/bot-v1.json", import.meta.url), "utf8"));
const v2 = JSON.parse(readFileSync(new URL("../../app/bot/__fixtures__/bot-v2.json", import.meta.url), "utf8"));

describe("gameDetail", () => {
  it("reads an upcoming v1 game with its plan and forecasters", () => {
    const p = v1.upcoming[0];
    const d = gameDetail(v1, p.slug)!;
    expect(d.home).toBe(p.home);
    expect(d.plan.length).toBe(p.bets.length);
    expect(d.sources.pm).toBe(p.sources.pm);
    expect(d.homeIdx).toBe(p.homeIdx);
    expect(d.where).toContain("upcoming");
    expect(d.tokens).toBeNull();
  });
  it("reads a settled game's fills, result and final", () => {
    const g = v1.games.find((x: { fills: unknown[] }) => x.fills.length)!;
    const d = gameDetail(v1, g.slug)!;
    expect(d.result).toBe(g.result);
    expect(d.fills).toHaveLength(g.fills.length);
    for (const f of d.fills) expect(["won", "lost", "void"]).toContain(f.status);
    expect(d.settledAt).toBe(g.settledAt);
  });
  it("reads an open v2 tennis position", () => {
    const pos = v2.live.positions.find((x: { sport: string }) => x.sport === "tennis");
    const d = gameDetail(v2, pos.slug)!;
    expect(d.sport).toBe("tennis");
    expect(d.fills[0].status).toBe("open");
    expect(d.fills[0].side).toBe("away");
  });
  it("lists a waiting bid as a waiting fill", () => {
    const w = v1.live.waiting[0];
    const d = gameDetail(v1, w.slug)!;
    expect(d.fills.some(f => f.status === "waiting" && f.strat === w.strat)).toBe(true);
  });
  it("is null for a game the bot never saw", () => {
    expect(gameDetail(v1, "nope")).toBeNull();
    expect(gameDetail(null, "nope")).toBeNull();
  });
  it("reads v2 pm tokens", () => {
    const snap = { upcoming: [{ slug: "x", home: "A", away: "B", start: "2026-12-14T00:00Z", pm: { slug: "x", tokens: ["1", "2"], outcomes: ["A", "B"] }, deuceId: 187603, bets: [] }] };
    const d = gameDetail(snap, "x")!;
    expect(d.tokens).toEqual(["1", "2"]);
    expect(d.deuceId).toBe("187603");
  });
});

describe("strategyRows", () => {
  it("lists every strategy that plays the sport, plus any that touched the game", () => {
    const rows = strategyRows({ sport: "tennis", plan: [], fills: [] }, null);
    expect(rows.map(r => r.key)).toEqual(["picks", "deuce"]);
    const cbb = strategyRows({ sport: "cbb", plan: [], fills: [{ strat: "every_game" } as never] }, null);
    expect(cbb.map(r => r.key)).toEqual(["picks", "learner", "live_blend", "maker_join", "every_game"]);
  });
  it("uses the bot's own list when v2 has one", () => {
    const rows = strategyRows({ sport: "cwbb", plan: [], fills: [] }, v2.strategies);
    expect(rows.map(r => r.key)).toEqual(["picks", "learner", "maker_join"]);
    expect(rows.find(r => r.key === "maker_join")!.on).toBe(false);
  });
});

describe("sourceRows", () => {
  it("orders forecasters, skips missing ones and measures each against the market", () => {
    const r = sourceRows({ deuce: 0.6, pm: 0.5, espn: null });
    expect(r.map(x => x.key)).toEqual(["pm", "deuce"]);
    expect(r[0].diff).toBeNull();
    expect(r[1].diff).toBeCloseTo(0.1);
  });
});

describe("price history", () => {
  it("reads data-api rows in seconds and sorts them", () => {
    expect(historyPoints({ data: [{ timestamp: 20, price: 0.6 }, { timestamp: 10, price: 1.2 }, { timestamp: 20, price: 0.61 }] })).toEqual([[10000, 1], [20000, 0.61]]);
    expect(historyPoints({ error: "gone" })).toEqual([]);
    expect(historyPoints({ history: [{ t: 5, p: 0.4 }] })).toEqual([[5000, 0.4]]);
  });
  it("asks for at most 15 days, ending now or at the settle", () => {
    const now = Date.parse("2026-12-14T02:00:00Z");
    const w = historyWindow("2026-12-14T20:00:00Z", now, null);
    expect(w.end).toBe(now / 1000);
    expect(w.end - w.start).toBeLessThanOrEqual(15 * 86400);
    expect(w.bucket).toBe(600);
    const settled = historyWindow("2026-12-10T20:00:00Z", now, Date.parse("2026-12-11T00:00:00Z"));
    expect(settled.end).toBe(Date.parse("2026-12-11T00:00:00Z") / 1000);
    expect(settled.start).toBe(Date.parse("2026-12-09T08:00:00Z") / 1000);
    const old = historyWindow("2026-09-01T20:00:00Z", now, Date.parse("2026-09-02T00:00:00Z"));
    expect(old.bucket).toBe(10800);
  });
});

describe("names", () => {
  it("finds the home outcome by name", () => {
    expect(homeIdxByName(["LSU Tigers", "Houston Cougars"], "Houston", "LSU")).toBe(1);
    expect(homeIdxByName(["Joanna Garland", "Lucie Nguyen Tan"], "Joanna Garland", "Lucie Nguyen Tan")).toBe(0);
    expect(homeIdxByName(["A", "B"], "C", "D")).toBeNull();
  });
  it("pairs a Deuce match by id, or by both names near the start", () => {
    const m: DeuceMatch[] = [{ id: "187603", date: "2026-12-14T13:30:00Z", status: "scheduled", tour: "WTA", level: "125", tournament: "Limoges", surface: "Indoor Hard", round: null, score: null, winner: null, p1: { name: "Joanna Garland" }, p2: { name: "Lucie Nguyen Tan" }, p1_prob: 0.68, p2_prob: 0.32, low_data: false }];
    expect(findDeuce(m, { deuceId: "187603", home: "Lucie Nguyen Tan", away: "Joanna Garland", start: "2026-12-14T13:30:00Z" })).toEqual({ m: m[0], homeIs: "p2" });
    expect(findDeuce(m, { deuceId: null, home: "Joanna Garland", away: "Lucie Nguyén Tan", start: "2026-12-14T15:00:00Z" })?.homeIs).toBe("p1");
    expect(findDeuce(m, { deuceId: null, home: "Joanna Garland", away: "Lucie Nguyen Tan", start: "2026-12-17T15:00:00Z" })).toBeNull();
    expect(nameKey("Nguyen Tan, Lucie")).toBe(nameKey("Lucie Nguyen-Tan"));
  });
});

describe("phaseOf", () => {
  const now = Date.parse("2026-12-14T02:00:00Z");
  it("moves from upcoming to live to over to final", () => {
    const g = { start: "2026-12-14T03:00:00Z", settledAt: null, result: null };
    expect(phaseOf(g, now, null)).toBe("upcoming");
    expect(phaseOf({ ...g, start: "2026-12-14T01:00:00Z" }, now, null)).toBe("live");
    expect(phaseOf(g, now, "in")).toBe("live");
    expect(phaseOf(g, now, "post")).toBe("over");
    expect(phaseOf(g, now, null, true)).toBe("over");
    expect(phaseOf({ ...g, settledAt: now, result: "home" }, now, "post")).toBe("final");
  });
});
