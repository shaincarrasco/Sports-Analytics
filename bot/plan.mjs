// What the bot plans to do in every game it is watching that hasn't started yet, for the site's Up next tab.
// Since 2026-12-07: Shain couldn't see the bets planned for later games, because the bot only decides 2 hours to 3 minutes
// before each start. This mirrors engine.mjs's pregame rules on each game's latest look (g.look), so it says what would
// happen at those numbers. Prices move, so the bet itself is still decided at the time shown, by engine.mjs.
// Pure: no clock, no network.
import { allIn } from "../scripts/lib/edge.mjs";
import { LIMITS } from "./engine.mjs";
import { learnerBet, predict } from "./learner.mjs";
import { sportOf } from "./sports.mjs";

const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const r4 = v => (v == null ? null : Math.round(v * 1e4) / 1e4);
const cents = p => `${Math.round(p * 100)}¢`;
const pct = p => `${Math.round(p * 100)}%`;
const MIN = 60e3;
/** Minutes before the start when each pregame strategy acts: [opens, closes]. */
export const WINDOWS = { maker_join: [120, 5], picks: [30, 10], learner: [12, 3] };

/** Thin a path to at most `max` points, keeping the first and last. */
export function thinPath(path, max = 48) {
  if (!path?.length) return [];
  if (path.length <= max) return path.map(p => [p[0], r4(p[1]), p[2] ?? null]);
  const step = (path.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => path[Math.round(i * step)]).map(p => [p[0], r4(p[1]), p[2] ?? null]);
}

/** One game's plan: every strategy's bet, placed, waiting, planned at today's numbers, or not happening and why. */
export function plan(state, g, now) {
  const sport = sportOf(g), start = Date.parse(g.start), L = g.look ?? null, fair = L?.fair ?? null;
  const ask = { home: L?.ask?.home ?? null, away: L?.ask?.away ?? null };
  const window = k => [start - WINDOWS[k][0] * MIN, start - WINDOWS[k][1] * MIN];
  const cost = a => allIn(a, g.feeRate);
  const filled = k => g.fills.find(f => f.strat === k);
  const placed = (k, f) => ({ strat: k, status: "placed", side: f.side, team: g[f.side], price: f.price, usd: r2(f.cost), pays: r2(f.shares), at: f.t, why: `Bought ${g[f.side]} at ${cents(f.price)} for $${f.cost.toFixed(2)}.` });
  const f = { pm: fair, espn: L?.espn ?? null, dhr: L?.dhr ?? null, book: L?.book ?? null };
  const m = state.models?.[sport];
  const model = fair != null && m ? r4(predict(m.w, f)) : null;
  const noMarket = g.skip ?? "no two-sided market yet";
  const bets = [];

  // Resting bid: a coin-flip side, 5 shares at the best bid, from 2 hours out until 5 minutes before the start.
  {
    const k = "maker_join", [open, close] = window(k), x = filled(k);
    if (x) bets.push(placed(k, x));
    else if (g.resting) bets.push({ strat: k, status: "waiting", side: g.resting.side, team: g[g.resting.side], price: g.resting.price, usd: r2(g.resting.price * g.resting.shares), pays: g.resting.shares, at: g.resting.t, why: `Bidding ${cents(g.resting.price)} for ${g.resting.shares} shares of ${g[g.resting.side]}; fills only if the market trades down to it.` });
    else if (now > close) bets.push({ strat: k, status: "missed", at: open, until: close, why: "The bid never filled before it was pulled." });
    else bets.push({ strat: k, status: "planned", side: g.makerSide ?? null, team: g.makerSide ? g[g.makerSide] : null, usd: null, at: open, until: close, why: `${g.makerSide ? `${g[g.makerSide]} (picked by coin flip)` : "A coin flip picks the side"}: ${LIMITS.makerShares} shares at the best bid, no fee. Fills only if the market trades down to it.` });
  }

  // Your picks: $2 on the market favourite, 30 to 10 minutes out.
  {
    const k = "picks", [open, close] = window(k), x = filled(k), usd = LIMITS.taker[k];
    if (x) bets.push(placed(k, x));
    else if (g.pending?.strat === k) bets.push({ strat: k, status: "waiting", side: g.pending.side, team: g[g.pending.side], price: g.pending.limit, usd, at: g.pending.t, why: `Order in: fills at the next look if ${g[g.pending.side]} is still ${cents(g.pending.limit)} or better.` });
    else if (now > close) bets.push({ strat: k, status: "missed", at: open, until: close, why: "The price moved away before the order filled." });
    else if (fair == null) bets.push({ strat: k, status: "none", at: open, until: close, why: `Not at these numbers: ${noMarket}.` });
    else {
      const side = fair >= 0.5 ? "home" : "away", a = ask[side], chance = side === "home" ? fair : 1 - fair;
      if (a == null || a < LIMITS.minPrice || a > LIMITS.maxPrice) bets.push({ strat: k, status: "none", side, team: g[side], at: open, until: close, why: `${g[side]} is the favourite (${pct(chance)}), but ${a == null ? "nobody is selling" : `the price, ${cents(a)}, is outside the ${cents(LIMITS.minPrice)} to ${cents(LIMITS.maxPrice)} range the bot trades`}.` });
      else bets.push({ strat: k, status: "planned", side, team: g[side], price: a, usd, pays: r2(usd / cost(a)), chance: r4(chance), at: open, until: close, why: `${g[side]} is the favourite, ${pct(chance)} by Polymarket. $${usd} at about ${cents(a)} pays $${(usd / cost(a)).toFixed(2)} if ${g[side]} wins.` });
    }
  }

  // Learning model: bets its own chance when it beats the all-in price by 3 cents, 12 to 3 minutes out.
  {
    const k = "learner", [open, close] = window(k), x = filled(k);
    if (x) bets.push(placed(k, x));
    else if (g.pending?.strat === k) bets.push({ strat: k, status: "waiting", side: g.pending.side, team: g[g.pending.side], price: g.pending.limit, usd: g.pending.usd, at: g.pending.t, why: `Order in: the model has ${g[g.pending.side]} at ${pct(g.pending.fair)}.` });
    else if (now > close) bets.push({ strat: k, status: "missed", at: open, until: close, why: "No bet: the model didn't beat the price by 3¢ at the time." });
    else if (fair == null) bets.push({ strat: k, status: "none", at: open, until: close, why: `Not at these numbers: ${noMarket}.` });
    else {
      const b = ask.home != null && ask.away != null ? learnerBet(state, sport, f, ask, cost) : null;
      const p = model ?? fair, fav = p >= 0.5 ? "home" : "away", pf = fav === "home" ? p : 1 - p;
      if (b) bets.push({ strat: k, status: "planned", side: b.side, team: g[b.side], price: b.ask, usd: b.usd, pays: r2(b.usd / cost(b.ask)), chance: r4(b.p), edge: r4(b.edge), at: open, until: close, why: `The model has ${g[b.side]} at ${pct(b.p)}, ${Math.round(b.edge * 100)}¢ above the ${cents(b.ask)} price plus fee. $${b.usd} would pay $${(b.usd / cost(b.ask)).toFixed(2)}.` });
      else bets.push({ strat: k, status: "none", side: fav, team: g[fav], chance: r4(pf), at: open, until: close, why: `No bet at these numbers: the model has ${g[fav]} at ${pct(pf)}, too close to the price (${pct(fav === "home" ? fair : 1 - fair)}). It needs a 3¢ edge after the fee.` });
    }
  }

  // The live model trades men's college basketball only, during the game.
  if (sport === "cbb") bets.push({ strat: "live_blend", status: "maybe", at: start, why: `During the game: $${LIMITS.taker.live_blend} when the live model beats the asking price by 5¢ on two looks in a row, up to ${LIMITS.maxFills.live_blend} times.` });

  const committed = bets.filter(b => b.status !== "none" && b.status !== "missed" && b.status !== "maybe").reduce((s, b) => s + (b.usd ?? 0), 0);
  return {
    slug: g.slug, sport, espnId: g.espnId ?? null, home: g.home, away: g.away, start: g.start, homeIdx: g.homeIdx ?? null, lookAt: L?.t ?? null,
    fair: r4(fair), ask, skip: g.skip ?? null,
    sources: { pm: r4(fair), espn: f.espn, dhr: f.dhr, book: f.book, model },
    bets, committed: r2(committed), path: thinPath((g.path ?? []).filter(p => p[2] == null)),
  };
}

/** Every watched game that hasn't started, within the next `hours`, soonest first. */
export function plans(state, now, hours = 24) {
  return Object.values(state.games)
    .filter(g => g.status === "watch" && Date.parse(g.start) > now && Date.parse(g.start) - now < hours * 3600e3)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.slug.localeCompare(b.slug))
    .map(g => plan(state, g, now));
}

/**
 * Watched games that have started but not settled, within `hours` of the start: the site's "On now" list, where a visitor
 * can place paper bets of their own during the game. homeIdx says which of Polymarket's two outcomes is the home side.
 */
export function inPlay(state, now, hours = 5) {
  return Object.values(state.games)
    .filter(g => g.status === "watch" && Date.parse(g.start) <= now && now - Date.parse(g.start) < hours * 3600e3)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.slug.localeCompare(b.slug))
    .map(g => ({ slug: g.slug, sport: sportOf(g), espnId: g.espnId ?? null, home: g.home, away: g.away, start: g.start, homeIdx: g.homeIdx ?? null, fair: r4(g.path?.at(-1)?.[1] ?? null) }));
}
