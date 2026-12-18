import { describe, expect, it } from "vitest";
import { allIn } from "../../scripts/lib/edge.mjs";
import { payoutOf } from "../../scripts/lib/polymarket.mjs";
import { placeBet } from "@/app/bot/wallet";
import { addBet, betToken, buyQuote, depthUsd, freshWallet, makeBet, profitPoints, readWallet, sellBet, sellQuote, settleBet, summarize, type Wallet } from "./paper-wallet";

const T = Date.parse("2026-12-07T23:00:00Z");
const game = { slug: "cbb-ind-iowa-2026-12-07", sport: "cbb", espnId: "401", home: "Iowa", away: "Indiana", start: "2026-12-07T23:00:00Z", homeIdx: 1 };

describe("buying", () => {
  it("spends the stake on price plus fee, as the bot does, and walks the book when one level is not enough", () => {
    const q = buyQuote([[0.53, 100]], 10, 0.05)!;
    expect(q.price).toBe(0.53);
    expect(q.shares * allIn(0.53, 0.05)).toBeCloseTo(10, 3);
    expect(q.pays).toBeCloseTo(18.4, 1);
    expect(q.profit).toBeCloseTo(q.pays - 10, 2);
    const deep = buyQuote([[0.5, 10], [0.6, 100]], 20, 0)!;
    expect(deep.price).toBeGreaterThan(0.5);
    expect(deep.price).toBeLessThan(0.6);
  });
  it("refuses what the book can't fill, and says how much it can", () => {
    expect(buyQuote([[0.5, 10]], 10, 0.05)).toBeNull();
    expect(buyQuote([[0.5, 10]], 0, 0.05)).toBeNull();
    expect(depthUsd([[0.5, 10], [0.6, 5]])).toBe(8);
  });
});

describe("settling", () => {
  const bet = (side: "home" | "away") => makeBet(game, side, buyQuote([[0.5, 1000]], 10, 0)!, 0.5, T, false);
  it("pays $1 a share to the winning side, using which outcome is home", () => {
    // homeIdx 1: outcome 1 is Iowa. Polymarket paid outcome 1.
    const pay = payoutOf({ slug: "", start: "", live: false, ended: true, closed: true, teams: ["Indiana", "Iowa"], tokens: ["a", "b"], prices: [0, 1], minShares: 5, feeRate: 0, accepting: false })!;
    expect(pay).toEqual([0, 1]);
    expect(settleBet(bet("home"), pay, T + 1)).toMatchObject({ status: "won", payout: 20 });
    expect(settleBet(bet("away"), pay, T + 1)).toMatchObject({ status: "lost", payout: 0 });
  });
  it("pays 50¢ a share when the game is called off, and never settles a bet twice", () => {
    const b = settleBet(bet("home"), [0.5, 0.5], T + 1);
    expect(b).toMatchObject({ status: "void", payout: 10 });
    expect(settleBet(b, [0, 1], T + 2)).toBe(b);
  });
  it("waits while the market is open", () => {
    expect(payoutOf({ slug: "", start: "", live: true, ended: false, closed: false, teams: [], tokens: [], prices: [0.6, 0.4], minShares: 5, feeRate: 0, accepting: true })).toBeNull();
  });
});

describe("cashing out", () => {
  it("sells every share into the bids, less the fee", () => {
    const s = sellQuote([[0.7, 10], [0.6, 100]], 20, 0.05)!;
    expect(s.price).toBeCloseTo(0.65, 4);
    expect(s.net).toBeCloseTo(13 - 20 * 0.05 * 0.65 * 0.35, 2);
    expect(sellQuote([[0.7, 10]], 20, 0.05)).toBeNull();
  });
});

describe("the wallet", () => {
  it("keeps cash, money riding, record and profit, and a profit line over time", () => {
    const w: Wallet = freshWallet(T);
    const q = buyQuote([[0.5, 1000]], 10, 0)!;
    const a = settleBet(makeBet(game, "home", q, 0.5, T, false), [0, 1], T + 3e6);
    const b = settleBet(makeBet(game, "away", q, 0.5, T, false), [0, 1], T + 2e6);
    const c = makeBet(game, "home", q, 0.5, T, true);
    const d = sellBet(makeBet(game, "away", q, 0.5, T, true), { price: 0.6, fee: 0, net: 12 }, T + 4e6);
    w.bets = [a, b, c, d];
    expect(summarize(w)).toMatchObject({ cash: 1000 - 40 + 20 + 12, riding: 10, open: 1, won: 1, lost: 1, sold: 1, staked: 30, pnl: 2 });
    expect(profitPoints(w)).toEqual([[T + 2e6, -10], [T + 3e6, 0], [T + 4e6, 2]]);
  });
  it("reads back only what it wrote: junk gives a fresh wallet, a bad bet is dropped", () => {
    expect(readWallet(null, T)).toEqual(freshWallet(T));
    expect(readWallet({ v: 2 }, T).bets).toEqual([]);
    const good = makeBet(game, "home", buyQuote([[0.5, 1000]], 10, 0)!, 0.5, T, false);
    const back = readWallet(JSON.parse(JSON.stringify({ v: 1, start: 1000, startedAt: T, bets: [good, { ...good, cost: -5 }, { ...good, side: "middle" }, "x"] })), T + 1);
    expect(back.bets).toEqual([good]);
    expect(back.startedAt).toBe(T);
  });
});

describe("adding a bet", () => {
  const big = buyQuote([[0.5, 10000]], 600, 0)!;
  it("adds it when the cash covers it, once", () => {
    const w = freshWallet(T), b = makeBet(game, "home", big, 0.5, T, false);
    const r = addBet(w, b);
    expect(r.error).toBeNull();
    expect(r.wallet.bets).toEqual([b]);
    expect(addBet(r.wallet, b)).toEqual({ wallet: r.wallet, error: null });
  });
  it("refuses it, with the reason, when another tab spent the cash first", () => {
    // Two tabs each priced $600 against $1,000; the second to commit re-reads the wallet and is refused.
    const first = addBet(freshWallet(T), makeBet(game, "home", big, 0.5, T, false)).wallet;
    const second = makeBet(game, "away", big, 0.5, T + 1, false);
    const r = addBet(first, second);
    expect(r.wallet).toBe(first);
    expect(r.error).toMatch(/^Not placed: you have \$400\.00 in cash, less than this bet's \$600\.00/);
  });
});

describe("placeBet (the slips' commit)", () => {
  it("says whether the bet went in, reading the wallet at commit", () => {
    let stored = addBet(freshWallet(T), makeBet(game, "home", buyQuote([[0.5, 10000]], 900, 0)!, 0.5, T, false)).wallet;
    const update = (f: (w: Wallet) => Wallet) => { stored = f(stored); };
    expect(placeBet(update, makeBet(game, "away", buyQuote([[0.5, 1000]], 50, 0)!, 0.5, T, false))).toBeNull();
    expect(stored.bets).toHaveLength(2);
    expect(placeBet(update, makeBet(game, "away", buyQuote([[0.5, 1000]], 100, 0)!, 0.5, T, false))).toMatch(/^Not placed/);
    expect(stored.bets).toHaveLength(2);
  });
});

describe("draw bets (3-way games, since 2026-12-18)", () => {
  const game = { slug: "epl-ast-lee-2026-12-19", sport: "epl", espnId: null, home: "Aston Villa", away: "Leeds United", start: "2026-12-19T12:30:00Z", homeIdx: 0 };
  const q = { price: 0.27, shares: 37, fee: 0, cost: 10, pays: 37, profit: 27 };
  it("names the pick and settles it on the draw market", () => {
    const b = makeBet(game, "draw", q, 0.27, 1, false);
    expect(b.team).toBe("Draw");
    expect(settleBet(b, [0, 0, 1], 2)).toMatchObject({ status: "won", payout: 37 });
    expect(settleBet(b, [1, 0, 0], 2)).toMatchObject({ status: "lost", payout: 0 });
    expect(settleBet(b, [0.5, 0.5, 0.5], 2)).toMatchObject({ status: "void", payout: 18.5 });
  });
  it("loses a team bet on a draw", () => {
    expect(settleBet(makeBet(game, "home", q, 0.42, 1, false), [0, 0, 1], 2).status).toBe("lost");
    expect(settleBet(makeBet(game, "away", q, 0.31, 1, false), [0, 1, 0], 2).status).toBe("won");
  });
  it("leaves a draw bet open on a two-way payout, and reads it back from storage", () => {
    const b = makeBet(game, "draw", q, 0.27, 1, false);
    expect(settleBet(b, [1, 0], 2).status).toBe("open");
    expect(readWallet({ v: 1, start: 1000, startedAt: 1, bets: [b] }, 5).bets[0].side).toBe("draw");
  });
});

describe("bets that store their token (since 2026-12-18)", () => {
  const game = { slug: "epl-ast-lee-2026-12-19", sport: "epl", espnId: null, home: "Aston Villa", away: "Leeds United", start: "2026-12-19T12:30:00Z", homeIdx: 0 };
  const q = { price: 0.42, shares: 20, fee: 0, cost: 8.4, pays: 20, profit: 11.6 };
  it("settles by the token's place, whatever order the markets come back in", () => {
    const b = makeBet(game, "home", q, 0.42, 1, false, "111");
    expect(settleBet(b, [0, 1, 0], 2, ["222", "111", "333"]).status).toBe("won");
    expect(settleBet(b, [1, 0, 0], 2, ["222", "111", "333"]).status).toBe("lost");
    expect(settleBet(b, [1, 0, 0], 2, ["222", "444", "333"]).status).toBe("open");
  });
  it("finds the token to cash out, and refuses to guess", () => {
    const ev = { tokens: ["111", "222"], draw: { token: "333" } };
    expect(betToken(makeBet(game, "draw", q, 0.3, 1, false, "333"), ev)).toBe("333");
    expect(betToken(makeBet(game, "draw", q, 0.3, 1, false), ev)).toBe("333");
    expect(betToken(makeBet(game, "away", q, 0.3, 1, false), ev)).toBe("222");
    expect(betToken(makeBet(game, "home", q, 0.3, 1, false, "999"), ev)).toBeNull();
    expect(betToken(makeBet(game, "draw", q, 0.3, 1, false), { tokens: ["111", "222"] })).toBeNull();
  });
  it("keeps the token through storage and drops a malformed one", () => {
    const b = makeBet(game, "home", q, 0.42, 1, false, "111");
    expect(readWallet({ v: 1, start: 1000, startedAt: 1, bets: [b] }, 5).bets[0].token).toBe("111");
    expect(readWallet({ v: 1, start: 1000, startedAt: 1, bets: [{ ...b, token: "<x>" }] }, 5).bets[0].token).toBeUndefined();
  });
});
