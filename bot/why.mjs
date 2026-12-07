// The bot's open business for the site's "Live bets" tab: every position in a game not yet paid out, every bid or order
// still waiting, every shout and parlay not yet graded, each with what it pays and, in plain words, why it was placed.
// Pure (no clock, no network); run.mjs passes in the best bid and the live score it already has.
import { allIn } from "../scripts/lib/edge.mjs";
import { legText, priceText } from "../scripts/lib/legs.mjs";
import { sportOf } from "./sports.mjs";

const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const r4 = v => (v == null ? null : Math.round(v * 1e4) / 1e4);
const cents = p => `${Math.round(p * 100)}¢`;
const pct = p => `${Math.round(p * 100)}%`;

/** "Duke up 5" / "tied", from a home-minus-away margin. */
function scoreText(g, margin) {
  if (margin == null) return null;
  return margin === 0 ? "the game tied" : `${margin > 0 ? g.home : g.away} up ${Math.abs(margin)}`;
}
const leftText = s => (s == null ? null : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")} left in the game`);
function when(g, f) {
  if (f.phase !== "live") return " before tip-off";
  const sc = scoreText(g, f.score), lt = leftText(f.left);
  return sc || lt ? ` during the game${sc ? `, ${sc}` : ""}${lt ? `, ${lt}` : ""}` : " during the game";
}

/** Why one fill was made, from what the bot recorded at the moment it bought. */
export function whyFill(g, f) {
  const team = g[f.side], fee = f.shares ? f.fee / f.shares : 0;
  let why;
  if (f.strat === "maker_join") {
    why = `A coin flip picked ${team}. The bot waited at the best bid, ${cents(f.price)}, paid no fee, and was filled when the market traded down to it${f.fair != null ? `; Polymarket's fair price for ${team} was ${cents(f.fair)} then` : ""}. This strategy tests whether not paying the spread is an edge on its own.`;
  } else if (f.strat === "live_blend") {
    const edge = f.fair != null ? Math.round((f.fair - f.price - fee) * 100) : null;
    why = `The live model (Polymarket's price, the tip-off price, the score and the clock) had ${team} at ${f.fair != null ? pct(f.fair) : "?"} against an asking price of ${cents(f.price)} plus a ${cents(fee)} fee${edge != null ? `: ${edge}¢ of edge` : ""}, on two looks in a row${when(g, f)}.`;
  } else if (f.strat === "every_game") {
    why = `Nothing else had traded this game, so the bot put $1 on the side priced closest to fair: ${team} at ${cents(f.price)} plus fee, against Polymarket's fair price of ${f.fair != null ? cents(f.fair) : "?"}${when(g, f)}. It's a control: expected to lose about the fees.`;
  } else if (f.strat === "picks") {
    why = `${team} is the Picks page's pick: the market favourite, ${f.fair != null ? pct(f.fair) : "?"} by Polymarket's price. The bot put $2 on it at ${cents(f.price)} plus a ${cents(fee)} fee${when(g, f)}, so the picks you see are played and graded.`;
  } else if (f.strat === "learner") {
    why = `The ${sportOf(g).toUpperCase()} learning model, which combines Polymarket's price with ESPN's model${sportOf(g) === "cbb" ? ", DHR" : ""} and DraftKings by how much each has earned from past games, had ${team} at ${f.fair != null ? pct(f.fair) : "?"}, 3 cents or more above the asking price of ${cents(f.price)} plus fee${when(g, f)}.`;
  } else why = `${f.strat}: ${team} at ${cents(f.price)}.`;
  if (f.twin) why += ` For comparison, a coin-flip twin bought ${g[f.twin.side]} with the same money at ${cents(f.twin.price)}.`;
  return why;
}

export function whyBid(g) {
  const b = g.resting, team = g[b.side];
  return `A coin flip picked ${team}. The bot is bidding ${cents(b.price)} for ${b.shares} shares, the best bid, so it pays no fee and fills only if the market trades down to it. Pulled 5 minutes before tip-off if it hasn't filled.`;
}
export function whyOrder(g) {
  const o = g.pending, team = g[o.side];
  if (o.strat === "picks") return `$2 on the Picks page's pick, ${team} (${pct(o.fair)} by Polymarket). It fills at the next look if the price is still ${cents(o.limit)} or better.`;
  if (o.strat === "learner") return `The learning model has ${team} at ${pct(o.fair)}, 3¢ or more above the price. $${o.usd} fills at the next look if the price is still ${cents(o.limit)} or better.`;
  return o.strat === "live_blend"
    ? `The live model rates ${team} at ${pct(o.fair)}, 5¢ or more above the asking price twice in a row. The order fills at the next look if the price is still ${cents(o.limit)} or better.`
    : `Nothing else has traded this game, so $1 goes on ${team}, the side priced closest to fair (${pct(o.fair)}). It fills at the next look if the price is still ${cents(o.limit)} or better.`;
}
export function whyShout(s) {
  return `Polymarket's prices make this ${pct(s.fair)} likely; DraftKings pays ${priceText(s.american)}, which breaks even at ${pct(1 / s.dec)}. That claims ${pct(s.ev)} of edge; from how such gaps have closed before, expect about ${pct(s.keep ?? s.ev / 4)}. Unproven: shouts haven't shown an edge yet.`;
}
export function whyParlay(p) {
  return `The day's best combination of legs where DraftKings pays more than Polymarket's prices imply. It pays ${p.dec.toFixed(2)}x, and Polymarket's prices give it ${pct(p.prob)} to hit, a claimed ${pct(p.ev)} edge${p.keep != null ? ` (expect about ${pct(p.keep)})` : ""}. Unproven.`;
}

/**
 * The live section of the public snapshot. markOf(g, side) gives the best bid now (or null), liveOf(g) the game's state
 * ({ state, period, clock, hs, as } or null).
 */
export function liveBets(state, { markOf = () => null, liveOf = () => null } = {}) {
  const open = Object.values(state.games).filter(g => g.status === "watch").sort((a, b) => a.start.localeCompare(b.start));
  const game = g => ({ slug: g.slug, sport: sportOf(g), espnId: g.espnId ?? null, home: g.home, away: g.away, start: g.start, live: liveOf(g) });
  const positions = open.filter(g => g.fills.length).map(g => {
    const fills = g.fills.map(f => {
      const mark = markOf(g, f.side);
      return { t: f.t, strat: f.strat, side: f.side, team: g[f.side], price: f.price, shares: r2(f.shares), cost: r2(f.cost), fee: r4(f.fee), payout: r2(f.shares), profit: r2(f.shares - f.cost), value: mark != null ? r2(f.shares * mark) : null, why: whyFill(g, f) };
    });
    const ifWins = side => { const pay = fills.filter(f => f.side === side).reduce((s, f) => s + f.payout, 0); return { team: g[side], pays: r2(pay), profit: r2(pay - g.spent) }; };
    const values = fills.map(f => f.value);
    return { ...game(g), spent: r2(g.spent), value: values.every(v => v != null) ? r2(values.reduce((s, v) => s + v, 0)) : null, ifHome: ifWins("home"), ifAway: ifWins("away"), fills };
  });
  const waiting = open.filter(g => g.resting || g.pending).map(g => g.resting
    ? { ...game(g), kind: "bid", strat: "maker_join", team: g[g.resting.side], price: g.resting.price, shares: g.resting.shares, cost: r2(g.resting.price * g.resting.shares), payout: r2(g.resting.shares), why: whyBid(g) }
    : { ...game(g), kind: "order", strat: g.pending.strat, team: g[g.pending.side], price: g.pending.limit, shares: r2(g.pending.usd / allIn(g.pending.limit, g.feeRate)), cost: r2(g.pending.usd), payout: r2(g.pending.usd / allIn(g.pending.limit, g.feeRate)), why: whyOrder(g) });
  const shouts = state.shouts.filter(s => s.result == null).map(s => ({ text: legText(s), away: s.away, home: s.home, start: s.start, espnId: s.gameId ?? null, american: s.american, dec: r2(s.dec), stake: 1, payout: r2(s.dec), profit: r2(s.dec - 1), why: whyShout(s) }));
  const p = state.parlays.filter(x => x.result == null).at(-1) ?? null;
  const parlay = p ? { day: p.day, dec: r2(p.dec), prob: r4(p.prob), stake: 1, payout: r2(p.dec), profit: r2(p.dec - 1), legs: p.legs.map(l => ({ text: legText(l), american: l.american, start: l.start, result: l.result ?? null })), why: whyParlay(p) } : null;
  const staked = positions.reduce((s, x) => s + x.spent, 0), vals = positions.map(x => x.value);
  return { positions, waiting, shouts, parlay, totals: { games: positions.length, staked: r2(staked), value: vals.every(v => v != null) ? r2(vals.reduce((s, v) => s + v, 0)) : null, waiting: r2(waiting.reduce((s, w) => s + w.cost, 0)) } };
}

const usd = v => `$${v.toFixed(2)}`;
/**
 * What the bot holds in one game, short enough for a phone alert: "Vermont at 42¢, pays $5.00 if Vermont wins (+$2.90)".
 * Fills on both sides are listed side by side; profit is against everything spent on the game.
 */
export function betText(g) {
  return ["home", "away"].filter(side => g.fills.some(f => f.side === side)).map(side => {
    const fs = g.fills.filter(f => f.side === side), shares = fs.reduce((s, f) => s + f.shares, 0), cost = fs.reduce((s, f) => s + f.cost, 0);
    const profit = shares - g.spent;
    return `${g[side]} at ${cents(cost / shares)}, pays ${usd(shares)} if ${g[side]} wins (${profit >= 0 ? "+" : "-"}${usd(Math.abs(profit))})`;
  }).join("; ");
}
/** One line on why a fill was made, for the alert; the site's Live bets tab has the full reason. */
export function whyShort(g, f) {
  const team = g[f.side];
  if (f.strat === "maker_join") return `Coin-flip side, filled at the best bid with no fee.`;
  if (f.strat === "live_blend") return `Live model had ${team} at ${f.fair != null ? pct(f.fair) : "?"} against a ${cents(f.price)} ask.`;
  if (f.strat === "every_game") return `$1 control bet on the side priced closest to fair.`;
  if (f.strat === "picks") return `The Picks page's pick (the market favourite).`;
  if (f.strat === "learner") return `Learning model had ${team} at ${f.fair != null ? pct(f.fair) : "?"}.`;
  return `${f.strat}.`;
}
