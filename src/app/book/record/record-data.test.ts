import { describe, expect, it } from "vitest";
import { freshWallet, type MyBet, type Wallet } from "@/lib/paper-wallet";
import type { BetRow } from "@/lib/bot-bets";
import { botRecord, botWins, clipCurve, dayPoints, myRecord, myWins, perDollarText, rangeWords, tennisRoot, valueAt, walletCurve } from "./record-data";

const bet = (id: string, status: MyBet["status"], cost: number, payout: number | null, settledAt: number | null): MyBet => ({
  id, slug: `s-${id}`, sport: "cbb", espnId: null, home: "FGCU", away: "Alcorn St", start: "2026-12-13T17:00Z", homeIdx: 1, side: "home", team: "FGCU",
  price: 0.5, fee: 0, shares: cost * 2, cost, at: 1000, live: false, chance: null, status, payout, settledAt,
});
const wallet = (bets: MyBet[]): Wallet => ({ ...freshWallet(1000), bets });

describe("walletCurve", () => {
  it("steps from the starting balance at each settled bet, open bets counted at cost", () => {
    const w = wallet([bet("a", "won", 10, 20, 3000), bet("b", "lost", 5, 0, 2000), bet("c", "open", 7, null, null), bet("d", "sold", 4, 6, 4000)]);
    expect(walletCurve(w, 9000)).toEqual([[1000, 1000], [2000, 995], [3000, 1005], [4000, 1007], [9000, 1007]]);
  });
  it("is empty with no bets, so an empty wallet draws no line", () => {
    expect(walletCurve(wallet([]), 5)).toEqual([]);
    expect(walletCurve(null, 5)).toEqual([]);
  });
});

describe("clipCurve and valueAt", () => {
  const pts: [number, number][] = [[1, 10], [5, 12], [9, 8]];
  it("reads the last value at or before a time", () => {
    expect(valueAt(pts, 0)).toBeNull();
    expect(valueAt(pts, 6)).toBe(12);
  });
  it("starts a clipped curve with its value at the cut", () => {
    expect(clipCurve(pts, 6)).toEqual([[6, 12], [9, 8]]);
    expect(clipCurve(pts, 0)).toEqual(pts);
  });
});

describe("records and wins", () => {
  const w = wallet([bet("a", "won", 10, 20, 3000), bet("b", "lost", 5, 0, 2000), bet("c", "open", 7, null, null), bet("d", "sold", 4, 6, 4000), bet("e", "void", 2, 1, 5000)]);
  it("counts your settled bets, with cash-outs and refunds apart", () => {
    expect(myRecord(w)).toEqual({ bets: 4, won: 1, lost: 1, other: 2, staked: 21, profit: 6, perDollar: 0.2857, open: 1, riding: 7 });
    expect(myRecord(null).bets).toBe(0);
  });
  it("lists only bets that made money, biggest first", () => {
    expect(myWins(w).map(b => b.id)).toEqual(["a", "d"]);
  });
  const row = (id: string, pnl: number, won: boolean | null): BetRow => ({ id, t: Number(id.length), day: "2026-12-13", strat: "picks", sport: "cbb", price: 0.5, cost: 1, pnl, payout: 1 + pnl, won, edge: null, fee: null, phase: "pre", game: null, team: null, opp: null, slug: null, start: null, why: null, rules: null, placed: null, detailed: false });
  it("totals the bot's bets and picks its winners", () => {
    const rows = [row("x", 1.5, true), row("yy", -1, false), row("zzz", 0.2, true), row("q", 0, null)];
    expect(botRecord(rows, { games: 3, spent: 12.5 })).toMatchObject({ bets: 4, won: 2, lost: 1, other: 1, staked: 4, profit: 0.7, open: 3, riding: 12.5 });
    expect(botWins(rows).map(r => r.id)).toEqual(["x", "zzz"]);
  });
  it("words profit per dollar and a 95% range", () => {
    expect(perDollarText(0.0312)).toBe("+3.1¢");
    expect(perDollarText(null)).toBe("—");
    expect(rangeWords([-0.0359, 0.0278])).toMatch(/can't tell an edge from chance/);
    expect(rangeWords([0.01, 0.05])).toMatch(/above zero/);
    expect(rangeWords(null)).toBeNull();
  });
});

describe("paths and day points", () => {
  it("finds Baseline beside this site, or the public site locally", () => {
    expect(tennisRoot("/Sports-Analytics/d1-hoops")).toBe("/Sports-Analytics/tennis");
    expect(tennisRoot("")).toBe("https://shaincarrasco.github.io/Sports-Analytics/tennis");
  });
  it("starts a units curve at zero the day before", () => {
    const p = dayPoints([["2026-11-20", 1], ["2026-11-21", -2]]);
    expect(p).toHaveLength(3);
    expect(p[0][1]).toBe(0);
    expect(p[1][0] - p[0][0]).toBe(864e5);
  });
});
