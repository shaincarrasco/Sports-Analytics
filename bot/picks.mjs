// Shouts: sportsbook prices (DraftKings, via ESPN) that beat Polymarket's fair price. Moneyline always; spread and total
// only when Polymarket lists the very same number. Also the day's parlay. Both are logged and graded from the final score.
import { buildParlays } from "../scripts/lib/edge.mjs";
import { settleBet } from "../scripts/lib/legs.mjs";

export const SHOUT_EV = 0.02; // claimed; about a quarter of it survives (EDGE_HAIRCUT)
/** New shouts (one per game, market and side, ever) and the day's first parlay. Mutates state; returns what is new. */
export function shout(state, legs, now, day) {
  const fresh = [], seen = new Set(state.shouts.map(s => `${s.gameId}:${s.market}:${s.side}`));
  for (const l of legs) {
    if (l.ev == null || l.ev < SHOUT_EV || Date.parse(l.start) <= now || seen.has(`${l.gameId}:${l.market}:${l.side}`)) continue;
    seen.add(`${l.gameId}:${l.market}:${l.side}`);
    const s = { ...l, t: now, price: l.american, closeFair: null, result: null, profit: null };
    state.shouts.push(s); fresh.push(s);
  }
  let parlay = null;
  if (!state.parlays.some(p => p.day === day)) {
    const [top] = buildParlays(legs.filter(l => l.ev != null && Date.parse(l.start) > now + 10 * 60e3), { minEv: 0.01 });
    if (top) { parlay = { day, t: now, legs: top.legs, prob: top.prob, dec: top.dec, ev: top.ev, keep: top.keep, result: null, profit: null }; state.parlays.push(parlay); }
  }
  return { fresh, parlay };
}

/** Grade shouts and parlays of a finished game from its score. A push drops the leg out of its parlay. */
export function grade(state, gameId, homeScore, awayScore) {
  for (const s of state.shouts) if (s.gameId === gameId && s.result == null) Object.assign(s, settleBet(s, homeScore, awayScore));
  for (const p of state.parlays) {
    if (p.result) continue;
    for (const l of p.legs) if (l.gameId === gameId && l.result == null) l.result = settleBet({ ...l, price: l.american }, homeScore, awayScore).result;
    if (p.legs.some(l => l.result === "loss")) Object.assign(p, { result: "loss", profit: -1 });
    else if (p.legs.every(l => l.result != null)) {
      const won = p.legs.filter(l => l.result === "win").reduce((d, l) => d * l.dec, 1);
      Object.assign(p, won === 1 ? { result: "push", profit: 0 } : { result: "win", profit: won - 1 });
    }
  }
}
export function voidGame(state, gameId) {
  for (const s of state.shouts) if (s.gameId === gameId && s.result == null) Object.assign(s, { result: "void", profit: 0 });
  for (const p of state.parlays) if (!p.result) { for (const l of p.legs) if (l.gameId === gameId && l.result == null) l.result = "push"; }
}
