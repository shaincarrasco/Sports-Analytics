// The bot's open business for the site's "Live bets" tab: every position in a game not yet paid out, every bid or order
// still waiting, every shout and parlay not yet graded, each with what it pays and, in plain words, why it was placed.
// Pure (no clock, no network); run.mjs passes in the best bid and the live score it already has.
import { allIn } from "../scripts/lib/edge.mjs";
import { legText, priceText } from "../scripts/lib/legs.mjs";
import { gameName, pmOf, sportOf } from "./sports.mjs";

const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const r4 = v => (v == null ? null : Math.round(v * 1e4) / 1e4);
const cents = p => `${Math.round(p * 100)}¢`;
const pct = p => `${Math.round(p * 100)}%`;
const usd = v => `$${v.toFixed(2)}`;

/** American odds for a price: 0.96 → "-2400", 0.41 → "+144", 0.5 → "+100". */
export function americanOdds(p) {
  if (!(p > 0 && p < 1)) return null;
  return p > 0.5 ? `-${Math.round((100 * p) / (1 - p))}` : `+${Math.round((100 * (1 - p)) / p)}`;
}
/** "96¢ (-2400)": a price in cents and in American odds. */
export const priceOdds = p => `${cents(p)} (${americanOdds(p)})`;

/** "Duke up 5" / "tied", from a home-minus-away margin. */
function scoreText(g, margin) {
  if (margin == null) return null;
  return margin === 0 ? "the game tied" : `${margin > 0 ? g.home : g.away} up ${Math.abs(margin)}`;
}
const leftText = s => (s == null ? null : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")} left`);
function when(g, f) {
  if (f.phase !== "live") return sportOf(g) === "tennis" ? " before the match" : " before the start";
  const sc = scoreText(g, f.score), lt = leftText(f.left);
  return sc || lt ? ` during the game${sc ? `, ${sc}` : ""}${lt ? `, ${lt}` : ""}` : " during the game";
}
const SPORT_WORDS = { cbb: "men's college basketball", cwbb: "women's college basketball", cfb: "college football", nfl: "NFL", tennis: "tennis", nba: "NBA", nhl: "NHL", wnba: "WNBA", mlb: "MLB", ncaahockey: "men's college hockey" };
/** Edge in cents: the chance the bot's model gave minus the price plus the fee per share; null without a model chance. */
export function edgeOf(f) {
  if (f.fair == null || !["live_blend", "learner", "deuce"].includes(f.strat)) return null;
  const fee = f.shares ? f.fee / f.shares : 0;
  return r4(f.fair - f.price - fee);
}

/**
 * The reason for one fill, in one plain sentence (the site's All bets table shows it on expand). Since 2026-12-13 the
 * numbers come first and no betting jargon is used.
 */
export function whyLine(g, f) {
  const team = g[f.side], e = edgeOf(f), ec = e != null ? `${Math.round(e * 100)}¢` : "?", p = f.fair != null ? pct(f.fair) : "?", live = f.phase === "live" ? when(g, f) : "";
  if (f.strat === "maker_join") return `Waited at the best bid (no fee) on a side picked by coin flip${f.fair != null ? `; fair price was ${cents(f.fair)}` : ""}.`;
  if (f.strat === "live_blend") return `Live model (price, score, clock) had ${team} at ${p}, ${ec} above the price plus fee, twice in a row${live}.`;
  if (f.strat === "every_game") return `$1 control bet on the side priced closest to fair, as nothing else traded the game${live}; expected to lose about the fee.`;
  if (f.strat === "picks") return `Market favourite${f.fair != null ? `: ${p} by Polymarket's price` : ""} (the Picks page's pick).`;
  if (f.strat === "learner") return `${(SPORT_WORDS[sportOf(g)] ?? sportOf(g)).replace(/^./, c => c.toUpperCase())} learning model had ${team} at ${p}, ${ec} above the price plus fee${live}.`;
  if (f.strat === "deuce") return `Deuce (the site's tennis model) had ${team} at ${p}, ${ec} above the price plus fee.`;
  return `${f.strat}: ${team}.`;
}

/** Why one fill was made: what was bought, at what price, for how much, what it pays, then the reason. */
export function whyFill(g, f) {
  const team = g[f.side];
  let why = `Bought ${team} at ${priceOdds(f.price)} for ${usd(f.cost)}; pays ${usd(f.shares)} if ${team} wins. ${whyLine(g, f)}`;
  if (f.twin) why += ` Comparison bet (the same money at the same moment on a side picked at random, as a yardstick): ${g[f.twin.side]} at ${cents(f.twin.price)}.`;
  return why;
}

export function whyBid(g) {
  const b = g.resting, team = g[b.side];
  return `Bidding ${cents(b.price)} for ${b.shares} shares of ${team} (${usd(b.price * b.shares)}, pays ${usd(b.shares)} if ${team} wins). It waits at the best bid, so no fee, and fills only if a seller comes down to it; ${team} was picked by coin flip. Pulled 5 minutes before the start if it hasn't filled.`;
}
export function whyOrder(g) {
  const o = g.pending, team = g[o.side], head = `${usd(o.usd)} on ${team} at up to ${priceOdds(o.limit)}, filling at the next look if the price holds. `;
  if (o.strat === "picks") return `${head}${team} is the market favourite (${pct(o.fair)} by Polymarket): the Picks page's pick.`;
  if (o.strat === "learner") return `${head}The learning model has ${team} at ${pct(o.fair)}, above the price plus fee.`;
  if (o.strat === "deuce") return `${head}Deuce, the site's tennis model, has ${team} at ${pct(o.fair)}, above the price plus fee.`;
  if (o.strat === "live_blend") return `${head}The live model has ${team} at ${pct(o.fair)}, above the asking price on two looks in a row.`;
  return `${head}A control bet on the side priced closest to fair (${pct(o.fair)}).`;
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
// Since 2026-12-13 each game also has label, status ("upcoming" or "live" by its start, null without `now`), pm (Polymarket
// slug, tokens and outcomes, home first) and, for tennis, deuceId, for the site's Sportsbook (docs/sportsbook.md).
export function liveBets(state, { markOf = () => null, liveOf = () => null, now = null } = {}) {
  const open = Object.values(state.games).filter(g => g.status === "watch").sort((a, b) => a.start.localeCompare(b.start));
  const game = g => ({ slug: g.slug, sport: sportOf(g), espnId: g.espnId ?? null, game: gameName(g), label: gameName(g), status: now == null ? null : Date.parse(g.start) <= now ? "live" : "upcoming",
    home: g.home, away: g.away, start: g.start, pm: pmOf(g), ...(sportOf(g) === "tennis" ? { deuceId: g.deuceId ?? null } : {}), live: liveOf(g) });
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
  if (f.strat === "maker_join") return `Waited at the best bid (no fee) on a side picked by coin flip.`;
  if (f.strat === "live_blend") return `Live model had ${team} at ${f.fair != null ? pct(f.fair) : "?"} against a ${cents(f.price)} price.`;
  if (f.strat === "every_game") return `$1 control bet on the side priced closest to fair.`;
  if (f.strat === "picks") return `The market favourite (the Picks page's pick).`;
  if (f.strat === "learner") return `Learning model had ${team} at ${f.fair != null ? pct(f.fair) : "?"}.`;
  if (f.strat === "deuce") return `Deuce had ${team} at ${f.fair != null ? pct(f.fair) : "?"}.`;
  return `${f.strat}.`;
}
