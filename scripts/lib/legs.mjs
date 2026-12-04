// Betting legs for one game, shared by the parlay page (browser), scripts/build-edges.mjs and the paper bot: which Polymarket
// market answers which sportsbook line, what each side is worth, and the live-game alerts. Pure.
import { bookEdge, pmFair } from "./edge.mjs";
import { parseEspnLine, settleBet } from "./paper-bets.mjs";

export { parseEspnLine, settleBet };

/** A pairGames() row → the game's markets in home/away terms. `flip`: the token is the away side's (or under's) mirror. */
export function gameMarkets({ pm, espn, homeIdx }) {
  return {
    espnId: espn.id, slug: pm.slug, start: espn.date,
    home: { id: espn.home.id, name: espn.home.short }, away: { id: espn.away.id, name: espn.away.short },
    ml: pm.tokens[homeIdx],
    spreads: pm.spreads.map(s => ({ line: s.team === homeIdx ? s.line : -s.line, token: s.tokens[0], flip: s.team !== homeIdx })),
    totals: pm.totals.map(t => ({ line: t.line, token: t.tokens[0] })),
  };
}
/** The other side of a binary book. */
export const mirror = b => (b ? { bid: b.ask == null ? null : 1 - b.ask, ask: b.bid == null ? null : 1 - b.bid, bidUsd: b.askUsd, askUsd: b.bidUsd } : null);

const half = v => v != null && v !== 0 && v % 1 !== 0; // whole numbers can push and Polymarket doesn't list them
const spreadRung = (g, line) => (half(line?.spread) ? g.spreads.find(s => s.line === line.spread) ?? null : null);
const totalRung = (g, line) => (half(line?.total) ? g.totals.find(t => t.line === line.total) ?? null : null);

/** Tokens legsFor() will ask for. */
export const tokensFor = (g, line) => [g.ml, spreadRung(g, line)?.token, totalRung(g, line)?.token].filter(Boolean);

/** Every priced leg of one game: the book's line, its price, Polymarket's fair chance for exactly that bet, and the edge. */
export function legsFor(g, line, bookOf) {
  if (!line) return [];
  const legs = [], base = { gameId: g.espnId, slug: g.slug, start: g.start, home: g.home.name, away: g.away.name, book: line.book ?? null };
  const add = (market, side, num, american, book) => {
    if (american == null) return;
    const { fair, why } = pmFair(book), e = bookEdge(fair, american);
    legs.push({ ...base, id: `${g.espnId}:${market}:${side}:${num ?? ""}`, market, side, line: num, american, fair, why, ev: e?.ev ?? null, keep: e?.keep ?? null, dec: e?.dec ?? null });
  };
  const h = bookOf(g.ml);
  add("moneyline", "home", null, line.homeML, h); add("moneyline", "away", null, line.awayML, mirror(h));
  const s = spreadRung(g, line), t = totalRung(g, line);
  if (s) { const b = bookOf(s.token), [hb, ab] = s.flip ? [mirror(b), b] : [b, mirror(b)]; add("spread", "home", line.spread, line.homeSpreadOdds, hb); add("spread", "away", -line.spread, line.awaySpreadOdds, ab); }
  if (t) { const b = bookOf(t.token); add("total", "over", line.total, line.overOdds, b); add("total", "under", line.total, line.underOdds, mirror(b)); }
  return legs;
}

const plus = v => (v > 0 ? `+${v}` : `${v}`);
export const legText = l => (l.market === "moneyline" ? `${l[l.side]} to win` : l.market === "spread" ? `${l[l.side]} ${plus(l.line)}` : `${l.side === "over" ? "Over" : "Under"} ${l.line}, ${l.away} at ${l.home}`);
export const priceText = a => (a == null ? "-" : plus(a));

/** Live-game alerts. `tipFair` = Polymarket's home chance at the tip (or null), `stake` = paper dollars in the game. */
export function liveAlerts(ev, tipFair, stake = 0, bet = "") {
  // `bet` says what the bot holds (bot/why.mjs betText), so "Game on" names the side and the payout, not just the dollars.
  const out = [], score = `${ev.away.short} ${ev.away.score}, ${ev.home.short} ${ev.home.score}`, m = ev.home.score - ev.away.score;
  const late = ev.period >= 2 && ev.clock > 0, ot = ev.period > 2;
  if (stake > 0 && ev.period === 1 && ev.clock > 1080) out.push({ key: `tip:${ev.id}`, title: "Game on", body: `${ev.away.short} at ${ev.home.short}. Bot has $${stake.toFixed(2)} in${bet ? `: ${bet}` : ""}.` });
  if (late && (ot || ev.clock <= 240) && Math.abs(m) <= 4) out.push({ key: `close:${ev.id}:${ev.period}`, title: ot ? "Overtime, close game" : "Close game, under 4 minutes", body: score });
  if (tipFair != null && ev.period === 2 && ev.clock <= 600 && ev.clock > 0) {
    const dogHome = tipFair <= 0.25, dogAway = tipFair >= 0.75;
    if ((dogHome && m >= 4) || (dogAway && m <= -4)) out.push({ key: `upset:${ev.id}`, title: "Upset brewing", body: `${score}. Market gave the leader ${Math.round(100 * (dogHome ? tipFair : 1 - tipFair))}% at the tip.` });
  }
  return out;
}
