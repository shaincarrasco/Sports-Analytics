import { describe, expect, it } from "vitest";
import { SETTLE, settleAction, settleQueue } from "./settling.mjs";
import { deuceGeneratedAt, deuceStale } from "./tennis.mjs";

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
  it("is stale after 3 hours, or when it doesn't say when it was made", () => {
    const made = deuceGeneratedAt({ generated_at: "2026-12-13T13:27:33Z" });
    expect(made).toBe(Date.parse("2026-12-13T13:27:33Z"));
    expect(deuceStale(made, made + 2.9 * H)).toBe(false);
    expect(deuceStale(made, made + 3.1 * H)).toBe(true);
    expect(deuceStale(deuceGeneratedAt({}), made)).toBe(true);
  });
});
