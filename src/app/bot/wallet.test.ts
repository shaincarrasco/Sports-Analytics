import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buyQuote, makeBet } from "@/lib/paper-wallet";
import { resetPacer } from "@/lib/pm-pace";
import { duePayouts, fetchMarkets } from "./wallet";

const T = Date.parse("2026-12-13T20:00:00Z");
const ev = (slug: string, closed: boolean, prices = ["1", "0"]) => ({
  slug, startTime: "2026-12-13T17:00:00Z",
  markets: [{ sportsMarketType: "moneyline", closed, outcomes: '["A","B"]', clobTokenIds: '["ta","tb"]', outcomePrices: JSON.stringify(prices) }],
});
const bet = (slug: string, start = "2026-12-13T17:00:00Z") =>
  makeBet({ slug, sport: "cbb", espnId: null, home: "A", away: "B", start, homeIdx: 0 }, "home", buyQuote([[0.5, 100]], 10, 0)!, 0.5, T, false);

describe("the settler's Polymarket reads", () => {
  const calls: string[] = [];
  let answer: (url: string) => unknown = () => [];
  beforeEach(() => {
    resetPacer(); calls.length = 0; vi.useFakeTimers({ now: T });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return { ok: true, status: 200, json: async () => answer(url) } as Response; }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("fetchMarkets asks for up to 20 slugs a request, through the pacer (one request a second)", async () => {
    const slugs = Array.from({ length: 25 }, (_, i) => `cbb-g${i}`);
    answer = url => [...url.matchAll(/slug=([^&]+)/g)].filter((_, i) => i % 2 === 0).map(m => ev(decodeURIComponent(m[1]), false));
    const p = fetchMarkets(slugs);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1); // the second batch waits its turn
    await vi.advanceTimersByTimeAsync(1000);
    const m = await p;
    expect(calls).toHaveLength(2);
    expect(calls.map(u => u.split("slug=").length - 1)).toEqual([20, 5]);
    expect(m.size).toBe(25);
    expect(m.get("cbb-g0")?.slug).toBe("cbb-g0");
    expect(m.get("cbb-g1")).toBeNull();
  });

  it("duePayouts pays only games that are due and closed, and leaves the rest for next time", async () => {
    answer = () => [ev("cbb-won", true, ["1", "0"]), ev("cbb-void", true, ["0.5", "0.5"]), ev("cbb-open", false, ["0.6", "0.4"])];
    const bets = [bet("cbb-won"), bet("cbb-void"), bet("cbb-open"), bet("cbb-later", "2026-12-13T19:30:00Z"), { ...bet("cbb-done"), status: "won" as const }];
    const pays = await duePayouts(bets, T);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("slug=cbb-won&slug=cbb-void&slug=cbb-open");
    expect(calls[0]).not.toContain("cbb-later");
    expect(calls[0]).not.toContain("cbb-done");
    expect([...pays].map(([s, v]) => [s, v.pay])).toEqual([["cbb-won", [1, 0]], ["cbb-void", [0.5, 0.5]]]);
    expect(pays.get("cbb-won")?.tokens).toHaveLength(2);
  });

  it("duePayouts looks at 25 games at most, and a failed batch just pays nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return { ok: false, status: 500, json: async () => null } as Response; }));
    const bets = Array.from({ length: 30 }, (_, i) => bet(`cbb-g${i}`));
    const p = duePayouts(bets, T);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await p).size).toBe(0);
    expect(calls.map(u => u.split("slug=").length - 1)).toEqual([20, 5]);
  });
});
