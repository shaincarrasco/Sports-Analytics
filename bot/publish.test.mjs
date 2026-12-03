import { describe, expect, it } from "vitest";
import { newState, settle, watchGame } from "./engine.mjs";
import { snapshot, thin } from "./publish.mjs";

const game = (s, slug, home, away) => watchGame(s, { slug, espnId: slug, start: "2026-12-01T23:00Z", home, away, homeIdx: 0, feeRate: 0.05, accepting: true });
const leg = (gameId, result) => ({ gameId, market: "moneyline", side: "home", home: "Duke", away: "Florida", start: "2026-12-01T23:00Z", american: 120, dec: 2.2, fair: 0.5, ev: 0.1, result, profit: result === "win" ? 1.2 : result === "loss" ? -1 : null, closeFair: null });

describe("public snapshot", () => {
  it("keeps settled trades in the record and open bets only in the live section", () => {
    const s = newState(0);
    const done = game(s, "done", "Duke", "Florida");
    done.fills = [{ t: 1, strat: "every_game", side: "home", price: 0.6, shares: 1 / 0.6, cost: 1, fee: 0.01 }];
    done.spent = 1; s.cash = 999;
    settle(s, done, [1, 0], 5);
    const open = game(s, "open", "Kansas", "Gonzaga");
    open.fills = [{ t: 2, strat: "maker_join", side: "away", price: 0.4, shares: 5, cost: 2, fee: 0 }];
    open.spent = 2; s.cash -= 2;
    s.shouts = [leg("done", "win"), leg("open", null)];
    s.parlays = [{ day: "2026-12-01", dec: 3, prob: 0.3, result: null, profit: null, legs: [leg("open", null)] }];

    const snap = snapshot(s, { now: 10, lastPass: 9, equity: 1000.67 });
    const { live, ...record } = snap;
    const text = JSON.stringify(record);
    expect(text).not.toContain("Kansas");
    expect(text).not.toContain("Gonzaga");
    expect(live.positions).toHaveLength(1);
    expect(live.positions[0]).toMatchObject({ home: "Kansas", away: "Gonzaga", spent: 2, ifAway: { team: "Gonzaga", pays: 5, profit: 3 }, ifHome: { team: "Kansas", pays: 0, profit: -2 } });
    expect(live.shouts).toHaveLength(1);
    expect(live.parlay).toMatchObject({ dec: 3, payout: 3, profit: 2 });
    expect(snap.open).toEqual({ games: 1, spent: 2 });
    expect(snap.trades).toHaveLength(1);
    expect(snap.trades[0]).toMatchObject({ home: "Duke", result: "home", fills: [{ strat: "every_game", team: "Duke", cost: 1 }] });
    expect(snap.shouts).toMatchObject({ graded: 1, wins: 1, units: 1.2 });
    expect(snap.shouts.recent).toHaveLength(1);
    expect(snap.parlays).toEqual([]);
  });

  it("thins a long equity curve but keeps both ends", () => {
    const curve = Array.from({ length: 1000 }, (_, i) => [i, 1000 + i / 3]);
    const t = thin(curve, 50);
    expect(t).toHaveLength(50);
    expect(t[0]).toEqual([0, 1000]);
    expect(t.at(-1)).toEqual([999, 1333]);
  });
});
