// Betting-edge maths shared by the parlay page (browser), scripts/build-edges.mjs (CI) and the paper bot (bot/).
// Pure functions only. Simulation and information: nothing here places a bet, and past results guarantee nothing.
//
// Evidence behind the choices (docs/parlay-advisor.md, 1,277 games of 2026-27):
//   - Polymarket's mid is the sharpest single input (holdout log loss 0.5155; DraftKings no-vig 0.5185; DHR 0.5462) and
//     no blend beat it, so the fair price IS the Polymarket mid, when its market is tight enough to mean something.
//   - The edge a sportsbook price shows against that mid mostly vanishes by tip-off (claimed 9.2%, 2.1% left at the close),
//     so every shown edge is cut to EDGE_HAIRCUT of its claimed size.
import { americanToDecimal, decimalToAmerican, devig } from "./paper-bets.mjs";
import { normalCdf } from "./rating-model.mjs";

export { americanToDecimal, decimalToAmerican, devig };

export const PM_TAKER_RATE = 0.05; // Polymarket sports taker fee: rate x p x (1 - p) per share. Makers pay nothing.
export const EDGE_HAIRCUT = 0.23; // share of a claimed edge still there at the close (T4: 2.1% of 9.2%)
export const MAX_SPREAD = 0.04; // a wider Polymarket market is not a price
export const MIN_DEPTH = 100; // dollars resting within 3 cents of the touch on each side
export const WP_SIGMA = 11, WP_EPS = 0.5; // same as src/lib/win-prob.ts (parity-tested)

const finite = v => typeof v === "number" && Number.isFinite(v);

export const takerFee = (p, rate = PM_TAKER_RATE) => rate * p * (1 - p);
/** Cost of one $1-payout share bought at `p`, fee included. */
export const allIn = (p, rate = PM_TAKER_RATE) => p + takerFee(p, rate);

/**
 * Polymarket's fair probability from a two-sided book, or the reason there is none.
 * @param {{bid:number|null, ask:number|null, bidUsd?:number, askUsd?:number}|null|undefined} book
 */
export function pmFair(book, { maxSpread = MAX_SPREAD, minDepth = MIN_DEPTH } = {}) {
  if (!book || !finite(book.bid) || !finite(book.ask)) return { fair: null, why: "no two-sided Polymarket market" };
  const spread = book.ask - book.bid;
  if (spread < 0 || spread > maxSpread + 1e-9) return { fair: null, why: `Polymarket spread is ${Math.round(spread * 100)} cents` };
  if ((book.bidUsd ?? Infinity) < minDepth || (book.askUsd ?? Infinity) < minDepth) return { fair: null, why: "Polymarket market is thin" };
  return { fair: (book.bid + book.ask) / 2, why: null };
}

/** A sportsbook price against a fair probability. `ev` is per $1 staked as claimed; `keep` is after the haircut. */
export function bookEdge(fair, american) {
  const dec = americanToDecimal(american);
  if (!finite(fair) || dec == null) return null;
  const ev = fair * dec - 1;
  return { dec, ev, keep: ev > 0 ? ev * EDGE_HAIRCUT : ev, fairAmerican: decimalToAmerican(1 / fair) };
}

/** Quarter Kelly on the haircut edge, as a share of bankroll (0 when there is no edge). Capped at 1%. */
export function stakeShare(keep, dec) {
  if (!finite(keep) || !finite(dec) || keep <= 0 || dec <= 1) return 0;
  return Math.min(0.01, (0.25 * keep) / (dec - 1));
}

/**
 * Judge a slip. Legs: { id, gameId, fair, american }. Legs from different games are treated as independent;
 * two legs from one game are refused, because their true joint chance is not the product.
 * `payout` is the book's quoted decimal payout; default is the product of the leg prices.
 */
export function judgeSlip(legs, payout = null) {
  if (!legs.length) return { ok: false, reason: "Add a leg." };
  const games = new Set(legs.map(l => l.gameId));
  if (games.size !== legs.length) return { ok: false, reason: "Two legs from the same game move together, so this can't be priced. Keep one." };
  const edges = legs.map(l => ({ leg: l, e: bookEdge(l.fair, l.american) }));
  if (edges.some(x => !x.e)) return { ok: false, reason: "A leg has no fair price yet." };
  const prob = legs.reduce((s, l) => s * l.fair, 1);
  const priced = edges.reduce((s, x) => s * x.e.dec, 1);
  const dec = finite(payout) && payout > 1 ? payout : priced;
  const ev = prob * dec - 1;
  // Legs' edges compound after the haircut, each leg separately; a payout other than the product scales it.
  const keep = edges.reduce((s, x) => s * (1 + x.e.keep), 1) * (dec / priced) - 1;
  const weakest = [...edges].sort((a, b) => a.e.ev - b.e.ev)[0];
  return {
    ok: true, prob, dec, ev, keep, breakEven: 1 / prob, fairAmerican: decimalToAmerican(1 / prob), american: decimalToAmerican(dec),
    stake: stakeShare(keep, dec), weakest: { id: weakest.leg.id, ev: weakest.e.ev },
    without: legs.length > 1 && weakest.e.ev < 0 ? (prob / weakest.leg.fair) * (dec / weakest.e.dec) - 1 : null,
  };
}

/**
 * Parlays worth looking at: every combination of 2 to maxLegs +EV legs, at most one per game, ranked by kept EV.
 * Returns [] when fewer than two legs are +EV: a parlay of losing legs only multiplies the loss.
 */
export function buildParlays(legs, { maxLegs = 4, top = 6, minEv = 0.005, minProb = 0.03, pool = 12 } = {}) {
  const best = new Map();
  for (const l of legs) {
    const e = bookEdge(l.fair, l.american);
    if (!e || e.ev < minEv) continue;
    const cur = best.get(l.gameId);
    if (!cur || e.ev > cur.ev) best.set(l.gameId, { ...l, ev: e.ev });
  }
  const good = [...best.values()].sort((a, b) => b.ev - a.ev).slice(0, pool);
  const out = [];
  const walk = (start, chosen) => {
    if (chosen.length >= 2) {
      const j = judgeSlip(chosen);
      if (j.ok && j.prob >= minProb) out.push({ legs: chosen, ...j });
    }
    if (chosen.length === maxLegs) return;
    for (let i = start; i < good.length; i++) walk(i + 1, [...chosen, good[i]]);
  };
  walk(0, []);
  return out.sort((a, b) => b.keep - a.keep || b.prob - a.prob).slice(0, top);
}

// ---------- live win probability ----------
/** Home win probability with `margin` and `remaining` seconds, pregame edge in points. Mirrors src/lib/win-prob.ts. */
export function liveWinProb(margin, remaining, pregameMargin = 0) {
  const r = Math.max(0, remaining) / 2400;
  return normalCdf((margin + pregameMargin * r) / (WP_SIGMA * Math.sqrt(r) + WP_EPS));
}
/** Pregame margin implied by a pregame win probability (inverse of liveWinProb at the tip). */
export function impliedMargin(p) {
  const q = Math.min(0.995, Math.max(0.005, p));
  let lo = -6, hi = 6;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (normalCdf(m) < q) lo = m; else hi = m; }
  return ((lo + hi) / 2) * (WP_SIGMA + WP_EPS);
}
/** Seconds left from ESPN's period and clock; overtime counts only its own 5 minutes. */
export const secondsLeft = (period, clock) => (period <= 2 ? (2 - Math.max(1, period)) * 1200 + clock : clock);

// ---------- several signals together ----------
const clamp = p => Math.min(0.995, Math.max(0.005, p));
const logit = p => Math.log(clamp(p) / (1 - clamp(p)));
const expit = z => 1 / (1 + Math.exp(-z));
// T8 (docs/parlay-advisor.md): ridge logistic on top of Polymarket's live price, learned on 199,944 moments of 5,538 games
// of 2025-26. On 2026-27 it beat the price alone by 0.0036 log loss (0.0019 to 0.0050). Frozen: a refit is a new trial.
export const LIVE_WEIGHTS = [0.23474, 0.0836, 0.03762, 0.05264, 0.03166, 0.06476, -0.01014];
/**
 * Home win probability from four things at once: Polymarket's live price, its tip-off price, the score and the clock.
 * All probabilities are the home side's. `remaining` is secondsLeft().
 */
export function liveBlend({ price, tipPrice, margin, remaining, period }) {
  const wp = liveWinProb(margin, remaining, period <= 2 ? impliedMargin(tipPrice) : 0);
  const b = logit(price), d = logit(wp) - b, t = logit(tipPrice) - b, late = period >= 2 && remaining < 600 ? 1 : 0;
  const x = [d, d * late, margin / Math.sqrt(remaining + 60), t, t * late, b, b * late];
  return expit(b + x.reduce((s, v, i) => s + v * LIVE_WEIGHTS[i], 0));
}
/**
 * Best pregame number available, in the order the data ranked them (2026-27 log loss: Polymarket 0.4344, DraftKings spread
 * 0.4374, DHR 0.4705). Twelve more signals and three ways of mixing them added nothing to Polymarket (T5), so this is a
 * fallback chain and not an average.
 */
export function bestPregame({ pm = null, spread = null, dhr = null }) {
  if (finite(pm)) return { p: pm, from: "Polymarket" };
  if (finite(spread)) return { p: clamp(normalCdf(-spread / WP_SIGMA)), from: "DraftKings spread" };
  return finite(dhr) ? { p: clamp(dhr), from: "DHR" } : null;
}
