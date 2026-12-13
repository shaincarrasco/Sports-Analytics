// The paper bot's brain: pure decisions and bookkeeping, no network and no clock of its own (tests drive it directly).
// $1,000 of paper money, $10 per game at most, built up in small pieces at separate moments. It reads real order books
// and simulates fills pessimistically; there is no code path to a real order.
//
// Strategies (why each is the size it is: docs/parlay-advisor.md):
//   maker_join  pregame, rest 5 shares (the exchange minimum) at the best bid of a coin-flip side; no fee. Filled only when
//               the market trades through us. Tests whether not paying the spread is an edge by itself.
//   live_blend  live, buy $1 when the combined live model (price, tip-off price, score, clock) beats the ask by 5+ cents
//               twice in a row. Replaced live_swing (lost money in every backtest) before either had a fill.
//   every_game  $1 on any game nothing else has touched, so every game is traded. Expected to lose the costs.
// book_gap (DraftKings against Polymarket) was dropped before any fill: given 5,584 games, the fit gave DraftKings no weight.
//   picks       pregame, $2 on the Picks page's pick (the market favourite), in every sport. Tests the picks people see.
//   learner     pregame, the sport's learning model (bot/learner.mjs) backs its own chance when it beats the price by 3+ cents.
// every_game was retired on 2026-12-07 after losing $19.84 on 179 games, mostly on longshots; picks now trades every game.
// The live strategies run in men's college basketball only: the live model and its clock are fitted to 40-minute games.
//   deuce       (since 2026-12-13) pregame tennis, 60 to 5 minutes out: $1 when Deuce, the site's tennis model, beats the
//               price plus fee by 4+ cents and has enough matches on both players (not low_data). Once per match.
// Since 2026-12-13 every size, edge, price bound and on/off switch comes from the rules (bot/rules.mjs, ctx.rules). The
// defaults there are the numbers below, so a bot with no rules in its config trades exactly as before (rules.test.mjs).
import { allIn, bestPregame, liveBlend, pmFair, secondsLeft, takerFee } from "../scripts/lib/edge.mjs";
import { walkAsks } from "../scripts/lib/polymarket.mjs";
import { learn, learnerBet } from "./learner.mjs";
import { DEFAULT_RULES, resolve, riding } from "./rules.mjs";

export const LIMITS = {
  start: 1000, perGame: 10, taker: { live_blend: 1, every_game: 1, picks: 2, learner: 1, deuce: 1 }, makerShares: 5,
  gapMs: 6 * 60e3, maxSpread: 0.06, minPrice: 0.03, maxPrice: 0.97, slip: 0.01, pendingMs: 3 * 60e3,
  maxFills: { live_blend: 3, every_game: 1, maker_join: 1, picks: 1, learner: 1, deuce: 1 }, sampleMs: 3 * 60e3, retired: ["every_game"],
  pathMs: { pre: 15 * 60e3, live: 2 * 60e3 }, pathMax: 240,
};
/** The Deuce strategy's sanity limits (since 2026-12-13): beyond these the gap is more likely an error than an edge. */
export const DEUCE_SANITY = { maxEdge: 0.2, maxGap: 0.15 };
export const STRATEGIES = ["maker_join", "live_blend", "picks", "learner", "deuce", "every_game"];
export { riding };
const r4 = v => Math.round(v * 1e4) / 1e4;
const other = s => (s === "home" ? "away" : "home");

export function newState(now) {
  return { version: 1, startedAt: now, start: LIMITS.start, cash: LIMITS.start, twinCash: 0, games: {}, shouts: [], parlays: [], sent: {}, notes: [], equity: [], predictors: {}, offline: [] };
}

export function watchGame(state, p) {
  const g = state.games[p.slug];
  if (g) { if (g.status === "watch") Object.assign(g, { start: p.start, accepting: p.accepting }); return g; }
  return (state.games[p.slug] = { ...p, status: "watch", spent: 0, fills: [], resting: null, pending: null, tipFair: null, seen: {}, skip: null, result: null, pnl: null, settledAt: null });
}

/** Polymarket's mid for the home side, or null when its market is too wide or thin to be a price. */
export const fairHome = books => pmFair(books.home, { maxSpread: LIMITS.maxSpread, minDepth: 25 }).fair;

const committed = g => g.spent + (g.resting ? g.resting.shares * g.resting.price : 0) + (g.pending ? g.pending.usd : 0);
export const reserved = state => Object.values(state.games).reduce((s, g) => s + (g.status === "watch" ? committed(g) - g.spent : 0), 0);
const count = (g, strat) => g.fills.filter(f => f.strat === strat).length;
const lastFill = g => g.fills.reduce((m, f) => Math.max(m, f.t), 0);
const room = (state, g, usd) => committed(g) + usd <= LIMITS.perGame + 1e-9 && state.cash - reserved(state) >= usd;
const sportKey = g => g.sport ?? "cbb";

function recordFill(state, g, f, rnd) {
  g.fills.push(f); g.spent = r4(g.spent + f.cost); state.cash = r4(state.cash - f.cost);
  return { type: "fill", slug: g.slug, fill: f };
}

/**
 * One look at one game. ctx: { now, phase: "pre"|"live"|"post", period, clock, margin (home - away), line, books: { home, away }, rnd }
 * Since 2026-12-13 also: rules (bot/rules.mjs; defaults when absent), rulesVersion (stamped on each new bid and order, and so
 * on its fill), block (a reason no new bets may start: paused, a loss limit), noTrade (a reason this game can't be bet:
 * a tennis match with no Deuce forecast), deuce (Deuce's chance for the home slot) and lowData (Deuce is short of matches).
 * A taker order decided here fills at the NEXT look (at least a poll later) and only if the price has not run away: the
 * bot is always slower than the market, and a fill at the decision price would pretend otherwise.
 */
export function step(state, g, ctx) {
  const ev = [];
  if (g.status !== "watch" || g.accepting === false) return ev;
  const { now, books, rnd = Math.random } = ctx;
  const R = resolve(ctx.rules ?? DEFAULT_RULES), stamp = ctx.rulesVersion != null ? { rules: ctx.rulesVersion } : {};
  const tennis = sportKey(g) === "tennis";
  const toTip = Date.parse(g.start) - now;
  const fair = books.home && books.away ? fairHome(books) : null;
  if (ctx.phase === "pre" && fair != null) g.preFair = fair;
  if (ctx.phase === "live" && g.tipFair == null && g.preFair != null) g.tipFair = g.preFair;
  const left = ctx.phase === "live" ? secondsLeft(ctx.period, ctx.clock) : null;
  if (ctx.phase === "pre" && toTip <= 10 * 60e3) g.forecast = { pm: fair, spread: ctx.line?.spread ?? null, dhr: ctx.dhr ?? null, espn: ctx.espn ?? null, book: ctx.book ?? null, ...(tennis ? { deuce: ctx.deuce ?? null } : {}) }; // last look before the tip stands
  const meta = { phase: ctx.phase, left, score: ctx.phase === "live" ? ctx.margin : null };
  // Since 2026-12-07 (Shain asked to see the bets planned for later games, and charts of why past bets won or lost): the
  // latest pregame numbers stand as g.look, for the site's Up next tab (bot/plan.mjs), and the home side's price is sampled
  // into g.path ([time, price, home-minus-away margin or null]) every 15 minutes before the start and every 2 during it.
  if (ctx.phase === "pre") g.look = { t: now, fair, ask: { home: books.home?.ask ?? null, away: books.away?.ask ?? null }, espn: ctx.espn ?? null, dhr: ctx.dhr ?? null, book: ctx.book ?? null, ...(tennis ? { deuce: ctx.deuce ?? null, lowData: !!ctx.lowData } : {}) };
  if (fair != null && (ctx.phase === "pre" || ctx.phase === "live") && now - (g.pathAt ?? 0) >= LIMITS.pathMs[ctx.phase]) {
    g.pathAt = now;
    const path = (g.path ??= []);
    path.push([now, r4(fair), ctx.phase === "live" ? ctx.margin ?? null : null]);
    // Too long: thin the pregame stretch first (every other point), then drop the oldest.
    if (path.length > LIMITS.pathMax) g.path = path.filter((p, i) => p[2] != null || i % 2 === 0 || i === path.length - 1).slice(-LIMITS.pathMax);
  }

  // 0. The rules first: a switch turned off (paused, a loss limit, the sport, the strategy, no Deuce forecast) or money riding
  // over the cap pulls the waiting bid and cancels the order in before anything can fill. Nothing fills after the switch.
  const stopped = ctx.noTrade ?? ctx.block ?? (R.sports[sportKey(g)] === false ? "sport turned off in the rules" : null);
  const overCap = R.maxOpenUsd != null && riding(state) > R.maxOpenUsd + 1e-9;
  if (g.resting && (stopped || overCap || !R.on.maker_join)) g.resting = null;
  if (g.pending && (stopped || overCap || R.on[g.pending.strat] === false)) g.pending = null;

  // 1. A resting bid fills only when the best ask has come down to it. Pulled 5 minutes before the tip, or if the game is live.
  if (g.resting) {
    const b = books[g.resting.side];
    if (b?.ask != null && b.ask <= g.resting.price + 1e-9 && now > g.resting.t) {
      const { side, price, shares, rules: v } = g.resting; g.resting = null;
      ev.push(recordFill(state, g, { t: now, strat: "maker_join", role: "maker", side, price, shares, fee: 0, cost: r4(price * shares), fair: fair != null ? r4(side === "home" ? fair : 1 - fair) : null, ...meta, ...(v != null ? { rules: v } : {}) }));
    } else if (ctx.phase !== "pre" || toTip < 5 * 60e3) g.resting = null;
    else if (b?.bid != null && b.bid > g.resting.price + 1e-9) g.resting = null; // outbid: rejoin below. A bid that drops under ours leaves us exposed, as it would for real.
  }

  // 2. A taker order decided at an earlier look.
  if (g.pending) {
    const o = g.pending;
    if (now - o.t > LIMITS.pendingMs || ctx.phase === "post") g.pending = null;
    else if (now > o.t) {
      g.pending = null;
      const net = o.usd, b = books[o.side], w = b ? walkAsks(b.asks, net) : null;
      if (w && w.price <= o.limit + 1e-9) {
        // Spend o.usd in total: shares bought so that price plus fee equals the stake.
        const shares = net / allIn(w.price, g.feeRate), fee = shares * takerFee(w.price, g.feeRate);
        const f = { t: now, strat: o.strat, role: "taker", side: o.side, price: r4(w.price), shares: r4(shares), fee: r4(fee), cost: r4(net), fair: r4(o.fair), ...meta, ...(o.rules != null ? { rules: o.rules } : {}) };
        const tb = books[rnd() < 0.5 ? "home" : "away"], ts = tb === books.home ? "home" : "away", tw = tb ? walkAsks(tb.asks, net) : null;
        if (tw) f.twin = { side: ts, price: r4(tw.price), shares: r4(net / allIn(tw.price, g.feeRate)) };
        ev.push(recordFill(state, g, f));
      } else ev.push({ type: "miss", slug: g.slug, strat: o.strat, why: w ? "price moved away" : "book too thin" });
    }
  }

  if (fair == null) { g.skip = "no two-sided market"; return ev; }
  const spread = books.home.ask - books.home.bid;
  if (spread > LIMITS.maxSpread + 1e-9) { g.skip = `spread ${Math.round(spread * 100)}c`; return ev; }
  g.skip = null;
  // The rules can stop new bets everywhere (paused, a loss limit), in one sport, or in this game (no Deuce forecast).
  if (stopped) g.skip = stopped; // still looks (prices, the live model's samples), but starts nothing
  const edgeOf = (side, fh) => { const f = side === "home" ? fh : 1 - fh, ask = books[side].ask; return { side, f, ask, edge: f - allIn(ask, g.feeRate) }; };
  const inRange = (x, lo = LIMITS.minPrice, hi = LIMITS.maxPrice) => x.ask >= lo && x.ask <= hi;
  const maxFills = { ...LIMITS.maxFills, live_blend: R.live_blend.maxTimes, maker_join: R.maker.maxPerGame, deuce: 1 };
  // Most money riding at once: an order that would take the total past the cap waits (and says why).
  const capped = usd => R.maxOpenUsd != null && riding(state) + usd > R.maxOpenUsd + 1e-9;
  const order = (strat, x, usd = LIMITS.taker[strat]) => {
    if (stopped || LIMITS.retired.includes(strat) || R.on[strat] === false) return false;
    if (g.pending || !room(state, g, usd) || count(g, strat) >= maxFills[strat] || now - lastFill(g) < LIMITS.gapMs) return false;
    if (capped(usd)) { g.skip = `most money riding reached (limit $${R.maxOpenUsd})`; return false; }
    g.pending = { t: now, strat, side: x.side, usd, fair: x.f, limit: Math.min(LIMITS.maxPrice, x.ask + LIMITS.slip), ...stamp };
    return true;
  };
  const best = fh => ["home", "away"].map(s => edgeOf(s, fh)).sort((a, b) => b.edge - a.edge)[0];

  if (ctx.phase === "pre") {
    if (!stopped && R.on.maker_join && !g.resting && count(g, "maker_join") < R.maker.maxPerGame && toTip < 2 * 3600e3 && toTip > 5 * 60e3) {
      g.makerSide ??= rnd() < 0.5 ? "home" : "away";
      const bid = books[g.makerSide].bid;
      // 5 shares (the exchange minimum) unless the rules set dollars per bid.
      const shares = R.maker.usd == null || !(bid > 0) ? LIMITS.makerShares : Math.max(LIMITS.makerShares, Math.floor((R.maker.usd / bid) * 100) / 100);
      if (bid >= 0.05 && bid <= 0.95 && room(state, g, bid * shares) && !capped(bid * shares)) g.resting = { side: g.makerSide, price: bid, shares, t: now, ...stamp };
    }
    // Deuce, the site's tennis model, 60 to 5 minutes out: its chance for a player beats the price plus fee by the minimum edge.
    // An edge over 20 cents, a market already in play, or a mid more than 15 cents from Deuce usually means a wrong start
    // time, a mis-pairing or a withdrawal, not a bargain: the bot stays out and says so (g.deuceSkip).
    if (tennis && ctx.deuce != null && !ctx.lowData && toTip < 60 * 60e3 && toTip > 5 * 60e3 && !count(g, "deuce")) {
      const x = ["home", "away"].map(s => edgeOf(s, ctx.deuce)).filter(y => inRange(y)).sort((a, b) => b.edge - a.edge)[0];
      g.deuceSkip = ctx.inPlay ? "match already in play" : Math.abs(fair - ctx.deuce) > DEUCE_SANITY.maxGap + 1e-9 ? `Deuce is more than ${Math.round(DEUCE_SANITY.maxGap * 100)}¢ from the market` : x && x.edge > DEUCE_SANITY.maxEdge + 1e-9 ? `edge over ${Math.round(DEUCE_SANITY.maxEdge * 100)}¢ looks wrong` : null;
      if (x && !g.deuceSkip && x.edge >= R.deuce.minEdge - 1e-9) order("deuce", x, R.deuce.usd);
    }
    // The Picks page's pick is the market favourite: $2 on it, 30 to 10 minutes before the start.
    if (toTip < 30 * 60e3 && toTip > 10 * 60e3 && !count(g, "picks")) { const x = edgeOf(fair >= 0.5 ? "home" : "away", fair); if (inRange(x, R.picks.minPrice, R.picks.maxPrice)) order("picks", x, R.picks.usd); }
    // The learner bets last, 12 to 3 minutes out, on the same numbers it will be graded on.
    if (toTip < 12 * 60e3 && toTip > 3 * 60e3 && !count(g, "learner")) {
      const b = learnerBet(state, g.sport ?? "cbb", { pm: fair, espn: ctx.espn ?? null, dhr: ctx.dhr ?? null, book: ctx.book ?? null, ...(tennis ? { deuce: ctx.deuce ?? null } : {}) }, { home: books.home.ask, away: books.away.ask }, a => allIn(a, g.feeRate), R.learner);
      if (b) order("learner", { ...edgeOf(b.side, fair), f: b.p }, b.usd);
    }
    // A heavy favourite may be decided before the second half, so its one trade goes in before the tip.
    if (!g.spent && toTip < 2 * 60e3 && Math.max(fair, 1 - fair) >= 0.85) { const y = ["home", "away"].map(s => edgeOf(s, fair)).filter(y => inRange(y)).sort((a, b) => b.edge - a.edge)[0]; if (y) order("every_game", y); }
  }

  if (ctx.phase === "live" && (g.sport ?? "cbb") === "cbb") {
    if (g.tipFair != null && ctx.period >= 1) {
      const fh = liveBlend({ price: fair, tipPrice: g.tipFair, margin: ctx.margin, remaining: left, period: ctx.period });
      const x = best(fh);
      const hit = inRange(x) && x.edge >= R.live_blend.minEdge && spread <= 0.04 + 1e-9 && left >= 120;
      const prev = g.seen.blend;
      g.seen.blend = hit ? { side: x.side, t: now } : null;
      if (hit && prev?.side === x.side && now > prev.t) order("live_blend", x, R.live_blend.usd);
      g.liveFair = r4(fh);
      // Every three minutes: what the price said and what the combined model said, graded when the game ends.
      if (now - (g.sampledAt ?? 0) >= LIMITS.sampleMs && fair > 0.01 && fair < 0.99) { g.sampledAt = now; (g.samples ??= []).push([r4(fair), r4(fh)]); }
    }
    // A combined-model signal waiting for its second look goes first.
    if (!g.spent && !g.pending && !g.seen.blend && (ctx.period > 2 || (ctx.period === 2 && left <= 1200)) && left > 30) {
      const y = ["home", "away"].map(s => edgeOf(s, fair)).filter(y => inRange(y)).sort((a, b) => b.edge - a.edge)[0];
      if (y) order("every_game", y);
    }
  }
  return ev;
}

/** Pay out a finished game. payoff = [home, away] dollars per share (1/0, or 0.5 each for a cancelled game). */
export function settle(state, g, payoff, now) {
  if (g.status !== "watch") return null;
  const pay = { home: payoff[0], away: payoff[1] };
  let pnl = 0;
  for (const f of g.fills) {
    f.pnl = r4(f.shares * pay[f.side] - f.cost); pnl += f.pnl;
    if (f.twin) { f.twin.pnl = r4(f.twin.shares * pay[f.twin.side] - f.cost); state.twinCash = r4(state.twinCash + f.twin.pnl); }
    state.cash = r4(state.cash + f.shares * pay[f.side]);
  }
  if (payoff[0] !== 0.5) gradeForecasts(state, g, payoff[0] > 0.5 ? 1 : 0);
  if (payoff[0] !== 0.5 && g.forecast?.pm != null) {
    // The model's chance for this game was made before it learned from it: kept for the site's game breakdowns.
    const m = learn(state, g.sport ?? "cbb", g.forecast, payoff[0] > 0.5 ? 1 : 0, now);
    if (m) g.learnerP = m.rows.at(-1).p;
  }
  Object.assign(g, { status: "settled", resting: null, pending: null, result: payoff[0] === 0.5 ? "void" : payoff[0] ? "home" : "away", pnl: r4(pnl), settledAt: now });
  delete g.look; delete g.pathAt;
  // Tennis brings a hundred or more Challenger and ITF matches a day that nothing can bet: keep the ledger small.
  if (sportKey(g) === "tennis" && !g.fills.length && g.forecast?.deuce == null) delete g.path;
  return g.fills.length ? { type: "settled", slug: g.slug, pnl: g.pnl, spent: g.spent, result: g.result } : null;
}

/** Cash plus open positions at what they could be sold for now (best bid; cost when there is no book). */
export function equity(state, bookOf = () => null) {
  let open = 0;
  for (const g of Object.values(state.games)) if (g.status === "watch") for (const f of g.fills) { const b = bookOf(g, f.side); open += b?.bid != null ? f.shares * b.bid : f.cost; }
  return r4(state.cash + open);
}

// ---------- which predictor is best? ----------
const nll = (p, y) => -Math.log(Math.min(0.995, Math.max(0.005, y ? p : 1 - p)));
/** Log loss per game for every predictor on the same games: pregame numbers as a group, live pair as a group. */
export function gradeForecasts(state, g, homeWon) {
  const P = (state.predictors ??= {}), add = (k, v) => { const r = (P[k] ??= { n: 0, sum: 0, d: 0, d2: 0 }); r.n++; r.sum = r4(r.sum + v); return r; };
  const f = g.forecast;
  // Tennis (since 2026-12-13): Polymarket's price and Deuce on the same matches; Deuce's gain over the price per match.
  if (f && f.pm != null && f.deuce != null) {
    const a = nll(f.pm, homeWon), b = nll(f.deuce, homeWon);
    add("tennis Polymarket", a); const r = add("tennis Deuce", b); r.d = r4(r.d + (a - b)); r.d2 += (a - b) ** 2;
  } else if ((g.sport ?? "cbb") === "tennis") { /* a match Deuce had no number for: nothing to compare */ } else if (f && f.pm != null && f.spread != null && f.dhr != null) {
    const sp = bestPregame({ spread: f.spread }).p;
    add("pregame Polymarket", nll(f.pm, homeWon)); add("pregame DraftKings spread", nll(sp, homeWon)); add("pregame DHR", nll(f.dhr, homeWon));
  } else if (f) { const b = bestPregame(f); if (b) add(`fallback ${b.from}`, nll(b.p, homeWon)); }
  if (g.samples?.length) {
    const mean = i => g.samples.reduce((s, v) => s + nll(v[i], homeWon), 0) / g.samples.length, a = mean(0), b = mean(1);
    add("live Polymarket price", a); const r = add("live combined model", b); r.d = r4(r.d + (a - b)); r.d2 += (a - b) ** 2; // gain over the price, per game
  }
  delete g.samples;
}
const GAINS = ["live combined model", "tennis Deuce"]; // graded against the price on the same games
export function predictorBoard(state) {
  return Object.entries(state.predictors ?? {}).map(([name, r]) => {
    const m = r.d / r.n, sd = r.n > 1 ? Math.sqrt(Math.max(0, r.d2 / r.n - m * m)) : 0, g = GAINS.includes(name);
    return { name, games: r.n, logLoss: r4(r.sum / r.n), gain: g ? r4(m) : null, range: g && r.n > 1 ? [r4(m - (1.96 * sd) / Math.sqrt(r.n)), r4(m + (1.96 * sd) / Math.sqrt(r.n))] : null };
  });
}

// ---------- is any of it working? ----------
/**
 * Anytime-valid betting test (safe to look at after every trade): the wealth of a bettor who backs "this strategy's mean
 * return is above zero". 20 or more is evidence of an edge; `bad` is the same test for "below zero".
 */
export function evalue(returns, cap = 3) {
  const x = returns.map(v => Math.max(-1, Math.min(cap, v)));
  const wealth = (xs, ls) => ls.reduce((s, l) => s + Math.exp(xs.reduce((a, v) => a + Math.log(Math.max(1e-12, 1 + l * v)), 0)), 0) / ls.length;
  return { good: wealth(x, [0.02, 0.05, 0.1, 0.2, 0.4]), bad: wealth(x.map(v => -v), [0.02, 0.05, 0.1, 0.2, 0.3].map(l => Math.min(l, 0.9 / cap))) };
}
export function scoreboard(state, sport = null) {
  const done = Object.values(state.games).filter(g => g.status === "settled" && (sport == null || (g.sport ?? "cbb") === sport)).flatMap(g => g.fills.map(f => ({ ...f, slug: g.slug })));
  const row = (name, fs) => {
    const cost = fs.reduce((s, f) => s + f.cost, 0), pnl = fs.reduce((s, f) => s + f.pnl, 0), n = fs.length;
    // Fills in one game share a result, so the range and the test work on games, not fills.
    const games = [...fs.reduce((m, f) => { const g = m.get(f.slug) ?? { c: 0, p: 0 }; g.c += f.cost; g.p += f.pnl; return m.set(f.slug, g); }, new Map()).values()].map(g => g.p / g.c);
    const mean = games.length ? games.reduce((s, v) => s + v, 0) / games.length : null;
    const sd = games.length > 1 ? Math.sqrt(games.reduce((s, v) => s + (v - mean) ** 2, 0) / (games.length - 1)) : null;
    const h = sd == null ? null : (1.96 * sd) / Math.sqrt(games.length);
    const e = evalue(games), tw = fs.filter(f => f.twin?.pnl != null);
    return { name, fills: n, games: games.length, wins: fs.filter(f => f.pnl > 0).length, cost: r4(cost), pnl: r4(pnl), roi: cost ? r4(pnl / cost) : null, range: h == null ? null : [r4(mean - h), r4(mean + h)], fees: r4(fs.reduce((s, f) => s + f.fee, 0)), twinPnl: tw.length ? r4(tw.reduce((s, f) => s + f.twin.pnl, 0)) : null, good: r4(e.good), bad: r4(e.bad),
      verdict: games.length < 20 ? "too few games" : e.good >= 20 ? "edge shown" : e.bad >= 20 ? "losing" : "not proven" };
  };
  return [row("all", done), ...STRATEGIES.map(s => row(s, done.filter(f => f.strat === s)))];
}
