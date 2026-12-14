// When to ask Polymarket whether a watched game has paid out, and when to give up on one (since 2026-12-13). Tennis brings a
// hundred or more matches a day with no scoreboard, so asking about each every 2 minutes would crowd out the live looks at
// basketball games. Rules: a game with money in it is asked every 2 minutes once its feed says it's over, otherwise every
// 15; a game with nothing in it every 15 minutes at most; at most 10 questions a pass, money first, then whoever waited
// longest. A game with no money in it is dropped once it is long past its start: tennis after 6 hours (24 when Deuce had a
// forecast, so Deuce still gets graded), other sports after 3 days. Anything with money in it is kept until it pays. Pure.
import { sportOf } from "./sports.mjs";

export const SETTLE = { perPass: 10, moneyMs: 2 * 60e3, idleMs: 15 * 60e3, tennisDropMs: 6 * 3600e3, tennisForecastDropMs: 24 * 3600e3, dropMs: 3 * 864e5 };

/** "drop", "ask" or null for one watched game. info: { over (worth asking), signal (its feed says it is over) }. */
export function settleAction(g, { over, signal }, now) {
  const age = now - Date.parse(g.start);
  if (!g.fills.length) {
    const limit = sportOf(g) !== "tennis" ? SETTLE.dropMs : g.forecast?.deuce != null || g.deuceId != null ? SETTLE.tennisForecastDropMs : SETTLE.tennisDropMs;
    if (age > limit) return "drop";
  }
  if (!over) return null;
  const every = g.fills.length && signal ? SETTLE.moneyMs : SETTLE.idleMs;
  return now - (g.askedAt ?? 0) >= every ? "ask" : null;
}

/** The games to ask about this pass: money first, then the longest wait, at most SETTLE.perPass. */
export function settleQueue(due, max = SETTLE.perPass) {
  return [...due].sort((a, b) => (b.fills.length > 0) - (a.fills.length > 0) || (a.askedAt ?? 0) - (b.askedAt ?? 0)).slice(0, max);
}
