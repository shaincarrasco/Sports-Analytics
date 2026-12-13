import { describe, expect, it } from "vitest";
import { SETTLE, settleAction, settleQueue } from "./settling.mjs";
import { deuceAsOf, deuceGeneratedAt, deuceStale, fetchDeuce } from "./tennis.mjs";
import { diff, merge, validate } from "./rules.mjs";

const T0 = Date.parse("2026-12-14T12:00:00Z"), H = 3600e3;
const game = (o = {}) => ({ slug: "atp-a", sport: "tennis", start: new Date(T0).toISOString(), fills: [], status: "watch", ...o });

describe("asking Polymarket for results", () => {
  it("asks about a game with money every 2 minutes once its feed says it's over, otherwise every 15", () => {
    const money = game({ fills: [{ cost: 1 }] });
    expect(settleAction(money, { over: true, signal: true }, T0 + 2 * H)).toBe("ask");
    money.askedAt = T0 + 2 * H;
    expect(settleAction(money, { over: true, signal: true }, T0 + 2 * H + 60e3)).toBeNull();
    expect(settleAction(money, { over: true, signal: true }, T0 + 2 * H + SETTLE.moneyMs)).toBe("ask");
    expect(settleAction(money, { over: true, signal: false }, T0 + 2 * H + 5 * 60e3)).toBeNull();
    expect(settleAction(money, { over: true, signal: false }, T0 + 2 * H + SETTLE.idleMs)).toBe("ask");
    expect(settleAction(money, { over: false, signal: false }, T0 + 99 * H)).toBeNull(); // money is never dropped
  });
  it("asks about a game with nothing in it every 15 minutes at most, even when it dropped off the open list", () => {
    const idle = game({ askedAt: T0 + 3 * H });
    expect(settleAction(idle, { over: true, signal: true }, T0 + 3 * H + 2 * 60e3)).toBeNull();
    expect(settleAction(idle, { over: true, signal: true }, T0 + 3 * H + SETTLE.idleMs)).toBe("ask");
  });
  it("drops untouched tennis 6 hours past the start (24 with a Deuce forecast), other sports after 3 days", () => {
    expect(settleAction(game(), { over: true, signal: true }, T0 + 6.1 * H)).toBe("drop");
    expect(settleAction(game({ deuceId: "1" }), { over: true, signal: true, }, T0 + 6.1 * H)).toBe("ask");
    expect(settleAction(game({ deuceId: "1" }), { over: true, signal: true }, T0 + 24.1 * H)).toBe("drop");
    expect(settleAction(game({ sport: "cbb", slug: "cbb-a" }), { over: true, signal: true }, T0 + 6.1 * H)).toBe("ask");
    expect(settleAction(game({ sport: "cbb", slug: "cbb-a" }), { over: true, signal: true }, T0 + 73 * H)).toBe("drop");
    expect(settleAction(game({ fills: [{ cost: 1 }] }), { over: true, signal: false }, T0 + 30 * H)).toBe("ask");
  });
  it("asks at most 10 a pass, games with money first, then the longest wait", () => {
    const due = Array.from({ length: 30 }, (_, i) => game({ slug: `g${i}`, askedAt: 1000 - i, fills: i % 7 === 0 ? [{ cost: 1 }] : [] }));
    const q = settleQueue(due);
    expect(q).toHaveLength(10);
    expect(q.slice(0, 5).map(g => g.slug)).toEqual(["g28", "g21", "g14", "g7", "g0"]);
    expect(q[5].slug).toBe("g29");
  });
});

describe("Deuce's file gets old", () => {
  it("dates the numbers from the later of generated_at and the deploy's Last-Modified", () => {
    const made = deuceGeneratedAt({ generated_at: "2026-12-13T03:00:00Z" });
    expect(made).toBe(Date.parse("2026-12-13T03:00:00Z"));
    // generated_at only moves when a prediction changes; the 13:30 deploy still vouches for the file.
    expect(deuceAsOf(made, "Sun, 13 Dec 2026 13:30:28 GMT")).toBe(Date.parse("2026-12-13T13:30:28Z"));
    expect(deuceAsOf(Date.parse("2026-12-13T14:00:00Z"), "Sun, 13 Dec 2026 13:30:28 GMT")).toBe(Date.parse("2026-12-13T14:00:00Z"));
    expect(deuceAsOf(made, null)).toBe(made);
    expect(deuceAsOf(null, "garbage")).toBeNull();
  });
  it("is stale past the rule's hours (18 by default), or when nothing says when it was made", () => {
    const asOf = Date.parse("2026-12-13T13:30:28Z");
    expect(deuceStale(asOf, asOf + 17.9 * H)).toBe(false);
    expect(deuceStale(asOf, asOf + 18.1 * H)).toBe(true);
    expect(deuceStale(asOf, asOf + 5 * H, 4)).toBe(true);
    expect(deuceStale(null, asOf)).toBe(true);
  });
  it("reads the Last-Modified header with the file", async () => {
    const r = await fetchDeuce("https://x/predictions.json", { fetcher: async () => ({ ok: true, json: async () => ({ matches: [] }), headers: new Headers({ "last-modified": "Sun, 13 Dec 2026 13:30:28 GMT" }) }) });
    expect(r).toEqual({ file: { matches: [] }, lastModified: "Sun, 13 Dec 2026 13:30:28 GMT" });
    await expect(fetchDeuce("https://x", { fetcher: async () => ({ ok: false, status: 404 }) })).rejects.toThrow("HTTP 404");
  });
  it("makes the age limit a rule with a plain label and bounds 1 to 48 hours", () => {
    expect(merge({}).strategies.deuce.maxAgeHours).toBe(18);
    expect(validate({ strategies: { deuce: { maxAgeHours: 6 } } }).ok).toBe(true);
    for (const v of [0, 49, 2.5]) expect(validate({ strategies: { deuce: { maxAgeHours: v } } }).ok).toBe(false);
    expect(diff({}, { strategies: { deuce: { maxAgeHours: 6 } } })).toEqual(["Deuce tennis model: ignore forecasts older than (hours) 18 → 6"]);
  });
});
