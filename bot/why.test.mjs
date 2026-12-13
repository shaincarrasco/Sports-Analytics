import { describe, expect, it } from "vitest";
import { newState, watchGame } from "./engine.mjs";
import { americanOdds, betText, edgeOf, liveBets, whyFill, whyLine, whyOrder, whyShort } from "./why.mjs";

const game = (s, slug, home, away) => watchGame(s, { slug, espnId: `e-${slug}`, start: "2026-12-02T23:00Z", home, away, homeIdx: 0, feeRate: 0.05, accepting: true });

describe("why each bet was placed", () => {
  it("explains a resting-bid fill as a coin flip filled at the bid", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    const why = whyFill(g, { strat: "maker_join", side: "away", price: 0.41, shares: 5, fee: 0, cost: 2.05, fair: 0.43, phase: "pre" });
    expect(why).toBe("Bought Florida at 41¢ (+144) for $2.05; pays $5.00 if Florida wins. Waited at the best bid instead of paying the asking price, so no fee; a coin flip picked Florida, to test the waiting rather than the pick (Polymarket's fair price was 43¢).");
  });
  it("explains a live-model fill with its edge, the score and the clock", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    const why = whyFill(g, { strat: "live_blend", side: "home", price: 0.6, shares: 1.6, fee: 0.0192, cost: 1, fair: 0.7, phase: "live", score: -3, left: 754, twin: { side: "away", price: 0.4 } });
    expect(why).toMatch(/^Bought Duke at 60¢ \(-150\) for \$1.00; pays \$1.60 if Duke wins\. /);
    expect(why).toMatch(/The live model \(price, score and clock\) had Duke at 70%, 9¢ above the price plus fee, on two looks in a row during the game, Florida up 3, 12:34 left\./);
    expect(why).toMatch(/the same money on a side picked at random bought Florida at 40¢/);
    expect(why).not.toMatch(/maker|taker|twin/i);
  });
  it("says it plainly for every strategy, numbers first, with odds in cents and American style", () => {
    const s = newState(0), g = game(s, "a", "FGCU", "Alcorn St"), t = watchGame(s, { slug: "wta-x", sport: "tennis", start: "2026-12-14T12:00Z", home: "Emma Lene", away: "Maria Timofeeva", homeIdx: 0, feeRate: 0.05 });
    expect(americanOdds(0.96)).toBe("-2400"); expect(americanOdds(0.41)).toBe("+144"); expect(americanOdds(0.5)).toBe("+100"); expect(americanOdds(1)).toBeNull();
    const pick = { strat: "picks", side: "home", price: 0.96, shares: 2.0805, fee: 0.0038, cost: 2, fair: 0.955, phase: "pre" };
    expect(whyFill(g, pick)).toBe("Bought FGCU at 96¢ (-2400) for $2.00; pays $2.08 if FGCU wins. FGCU was the market favourite, 96% by Polymarket's price: the Picks page's pick, played so it gets graded.");
    expect(edgeOf(pick)).toBeNull();
    const d = { strat: "deuce", side: "away", price: 0.41, shares: 2.3, fee: 0.0278, cost: 1, fair: 0.6, phase: "pre" };
    expect(whyLine(t, d)).toBe("Deuce, the site's tennis model, had Maria Timofeeva at 60%, 18¢ above the price plus fee before the match.");
    expect(edgeOf(d)).toBeCloseTo(0.6 - 0.41 - 0.0278 / 2.3, 4);
    expect(whyLine(g, { strat: "learner", side: "away", price: 0.3, shares: 3.2, fee: 0.03, cost: 1, fair: 0.36, phase: "pre" })).toBe("The men's college basketball learning model had Alcorn St at 36%, 5¢ above the price plus fee before the start.");
    for (const strat of ["maker_join", "live_blend", "every_game", "picks", "learner", "deuce"]) expect(whyFill(g, { strat, side: "home", price: 0.5, shares: 2, fee: 0.01, cost: 1, fair: 0.6, phase: "pre", twin: { side: "away", price: 0.5 } })).not.toMatch(/maker|taker|twin/i);
    t.pending = { t: 1, strat: "deuce", side: "home", usd: 1, fair: 0.62, limit: 0.52 };
    expect(whyOrder(t)).toBe("$1.00 on Emma Lene at up to 52¢ (-108), filling at the next look if the price holds. Deuce, the site's tennis model, has Emma Lene at 62%, above the price plus fee.");
  });
});

describe("alert text", () => {
  it("names the side, the price and what it pays, for one side or both", () => {
    const s = newState(0), g = game(s, "a", "Vermont", "Princeton");
    g.fills = [{ t: 1, strat: "maker_join", side: "home", price: 0.42, shares: 5, fee: 0, cost: 2.1, fair: 0.43, phase: "pre" }];
    g.spent = 2.1;
    expect(betText(g)).toBe("Vermont at 42¢, pays $5.00 if Vermont wins (+$2.90)");
    expect(whyShort(g, g.fills[0])).toMatch(/coin flip/);
    g.fills.push({ t: 2, strat: "live_blend", side: "away", price: 0.5, shares: 1.9, fee: 0.05, cost: 1, fair: 0.62, phase: "live" });
    g.spent = 3.1;
    expect(betText(g)).toBe("Vermont at 42¢, pays $5.00 if Vermont wins (+$1.90); Princeton at 53¢, pays $1.90 if Princeton wins (-$1.20)");
    expect(whyShort(g, g.fills[1])).toBe("Live model had Princeton at 62% against a 50¢ price.");
  });
});

describe("live section", () => {
  it("lists positions with payouts by result, the current value, waiting bids, shouts and the parlay", () => {
    const s = newState(0);
    const g = game(s, "a", "Duke", "Florida");
    g.fills = [
      { t: 1, strat: "maker_join", side: "home", price: 0.5, shares: 5, fee: 0, cost: 2.5, fair: 0.5, phase: "pre" },
      { t: 2, strat: "every_game", side: "away", price: 0.4, shares: 2.4, fee: 0.01, cost: 1, fair: 0.42, phase: "live", score: 2, left: 900 },
    ];
    g.spent = 3.5;
    const w = game(s, "b", "Kansas", "Gonzaga");
    w.resting = { side: "away", price: 0.45, shares: 5, t: 3 };
    s.shouts = [{ gameId: "e-b", market: "moneyline", side: "home", home: "Kansas", away: "Gonzaga", start: "2026-12-03T01:00Z", american: 150, dec: 2.5, fair: 0.45, ev: 0.125, keep: 0.03, result: null }];
    const live = liveBets(s, { markOf: (_, side) => (side === "home" ? 0.6 : 0.38), liveOf: x => (x.slug === "a" ? { state: "in", period: 2, clock: 600, hs: 40, as: 38 } : null) });

    const p = live.positions[0];
    expect(p).toMatchObject({ home: "Duke", spent: 3.5, ifHome: { team: "Duke", pays: 5, profit: 1.5 }, ifAway: { team: "Florida", pays: 2.4, profit: -1.1 }, live: { hs: 40 } });
    expect(p.value).toBeCloseTo(5 * 0.6 + 2.4 * 0.38, 2);
    expect(p.fills.map(f => f.why)).toEqual([expect.stringMatching(/coin flip/), expect.stringMatching(/control bet/)]);
    expect(p.game).toBe("Florida at Duke");
    expect(live.waiting).toEqual([expect.objectContaining({ kind: "bid", team: "Gonzaga", cost: 2.25, payout: 5 })]);
    expect(live.shouts[0]).toMatchObject({ text: "Kansas to win", payout: 2.5, profit: 1.5 });
    expect(live.shouts[0].why).toMatch(/breaks even at 40%/);
    expect(live.totals).toMatchObject({ games: 1, staked: 3.5, waiting: 2.25 });
  });
  it("leaves the value out when a book is missing rather than guessing", () => {
    const s = newState(0), g = game(s, "a", "Duke", "Florida");
    g.fills = [{ t: 1, strat: "maker_join", side: "home", price: 0.5, shares: 5, fee: 0, cost: 2.5, phase: "pre" }];
    g.spent = 2.5;
    expect(liveBets(s).positions[0].value).toBeNull();
    expect(liveBets(s).totals.value).toBeNull();
  });
});
