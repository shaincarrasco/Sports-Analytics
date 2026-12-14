// The learner: one small machine-learning model per sport that keeps learning from every game the bot watches.
//
// What it learns: how far to move away from Polymarket's price when the other forecasters disagree with it. Inputs, all
// as the home side's chance at the last look before the start: Polymarket's price (pm), ESPN's own model (espn: BPI for
// basketball, FPI for football), our DHR ratings (dhr, men's college basketball only) and DraftKings' moneyline with the
// margin taken out (book). It is a logistic regression on the price and on each forecaster's disagreement with the price,
// in log-odds, fitted by Newton's method with a prior centred on "the price is right" (weight 1 on the price, 0 on every
// disagreement). So with little data it simply agrees with the market and never bets; a forecaster earns weight only if
// games keep showing that its disagreements were right.
//
// It learns from every finished game, bet on or not. Each game is first predicted by the model fitted on earlier games
// only, and that prediction is scored against the price's own (prequential testing: no game ever grades a model that saw
// it). The model counts as proven once it has beaten the price on 150 or more such games with the lower end of a 95%
// range above zero. Until then the bot backs its opinions with $1; after that, with a quarter of the Kelly stake, at most
// $5. Pure: no clock, no network.
//
// Since 2026-12-13 tennis has its own inputs: Polymarket's price and Deuce (the site's tennis model, deuce), nothing else.
// The other sports keep exactly the inputs above, so their stored weights and predictions are unchanged.

export const FEATURES = ["pm", "espn", "dhr", "book"];
export const TENNIS_FEATURES = ["pm", "deuce"];
/** A sport's inputs, the price first. */
export const featuresOf = sport => (sport === "tennis" ? TENNIS_FEATURES : FEATURES);
export const NAMES = { pm: "Polymarket", espn: "ESPN's model", dhr: "DHR", book: "DraftKings", deuce: "Deuce" };
const prior = sport => [0, 1, ...featuresOf(sport).slice(1).map(() => 0)];
// Prior strength per weight (bias, price, then each disagreement): a standard deviation of about 0.2 around the prior.
const PRECISION_EACH = 25;
export const PROVE = { games: 150, minEdge: 0.03, unprovenUsd: 1, maxUsd: 5, bankroll: 200, kelly: 0.25 };
const MAX_ROWS = 4000;

const clip = p => Math.min(0.99, Math.max(0.01, p));
const logit = p => Math.log(clip(p) / (1 - clip(p)));
const sig = z => 1 / (1 + Math.exp(-z));
const r4 = v => Math.round(v * 1e4) / 1e4;
const nll = (p, y) => -Math.log(clip(y ? p : 1 - p));

/** The model's inputs for one game: [1, price in log-odds, then each forecaster's gap from the price (0 when missing)]. */
export function featurize(f, sport) {
  const z = logit(f.pm);
  return [1, z, ...featuresOf(sport).slice(1).map(k => (f[k] == null ? 0 : logit(f[k]) - z))];
}
export const predict = (w, f, sport) => sig(featurize(f, sport).reduce((s, x, i) => s + x * w[i], 0));

/** Solve A x = b for a small dense system (Gaussian elimination with partial pivoting). */
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - M[r].slice(r + 1, n).reduce((s, v, j) => s + v * x[r + 1 + j], 0)) / M[r][r];
  return x;
}

/** Most likely weights given the games (rows of { f, y }) and the prior. Newton's method; a few steps are enough. */
export function fit(rows, { iters = 20, sport } = {}) {
  const PRIOR = prior(sport), PRECISION = PRIOR.map(() => PRECISION_EACH);
  let w = [...PRIOR];
  const X = rows.map(r => featurize(r.f, sport)), d = w.length;
  for (let it = 0; it < iters; it++) {
    const g = w.map((v, i) => PRECISION[i] * (v - PRIOR[i]));
    const H = w.map((_, i) => w.map((__, j) => (i === j ? PRECISION[i] : 0)));
    X.forEach((x, n) => {
      const p = sig(x.reduce((s, v, i) => s + v * w[i], 0)), e = p - rows[n].y, q = p * (1 - p);
      for (let i = 0; i < d; i++) { g[i] += e * x[i]; for (let j = 0; j < d; j++) H[i][j] += q * x[i] * x[j]; }
    });
    const step = solve(H, g);
    w = w.map((v, i) => v - step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-6) break;
  }
  return w.map(r4);
}

/** How the model has done against the price on games it had not seen: per-game log-loss gain and a 95% range. */
export function skill(rows) {
  const s = rows.filter(r => r.p != null);
  const gains = s.map(r => nll(r.f.pm, r.y) - nll(r.p, r.y)), n = gains.length;
  if (!n) return { games: 0, model: null, market: null, gain: null, range: null };
  const m = gains.reduce((a, v) => a + v, 0) / n, sd = n > 1 ? Math.sqrt(gains.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1)) : 0, h = (1.96 * sd) / Math.sqrt(n);
  return { games: n, model: r4(s.reduce((a, r) => a + nll(r.p, r.y), 0) / n), market: r4(s.reduce((a, r) => a + nll(r.f.pm, r.y), 0) / n), gain: r4(m), range: n > 1 ? [r4(m - h), r4(m + h)] : null };
}

/** The per-sport models in the bot's state: { rows, w, fitAt, ...skill }. */
const model = (state, sport) => ((state.models ??= {})[sport] ??= { rows: [], w: prior(sport), fitAt: null });
export const proven = m => !!m && m.games >= PROVE.games && m.range != null && m.range[0] > 0;

/**
 * Learn from one finished game: grade the current model's prediction first (it has not seen this game), then refit.
 * f = { pm, espn, dhr, book } home chances at the last look before the start; y = 1 if the home side won.
 */
export function learn(state, sport, f, y, now) {
  if (f?.pm == null || !(f.pm > 0 && f.pm < 1)) return null;
  const m = model(state, sport);
  const keep = Object.fromEntries(featuresOf(sport).map(k => [k, f[k] == null ? null : r4(f[k])]));
  m.rows.push({ f: keep, y, p: r4(predict(m.w, keep, sport)), t: now });
  if (m.rows.length > MAX_ROWS) m.rows.splice(0, m.rows.length - MAX_ROWS);
  m.w = fit(m.rows, { sport }); m.fitAt = now;
  Object.assign(m, skill(m.rows));
  return m;
}

/** Rebuild one sport's model from scratch, in time order, with honest out-of-sample predictions (refit every `every` games). */
export function backfill(state, sport, games, every = 10) {
  const m = model(state, sport);
  m.rows = []; m.w = prior(sport);
  [...games].sort((a, b) => a.t - b.t).forEach((g, i) => {
    if (g.f?.pm == null) return;
    m.rows.push({ f: g.f, y: g.y, p: r4(predict(m.w, g.f, sport)), t: g.t });
    if (i % every === every - 1) m.w = fit(m.rows, { sport });
  });
  m.w = fit(m.rows, { sport }); m.fitAt = games.length ? Math.max(...games.map(g => g.t)) : null;
  Object.assign(m, skill(m.rows));
  return m;
}

/**
 * The learner's bet for one game, or null: the side whose model chance beats its all-in price by 3 cents or more, sized
 * $1 while the model is unproven and by quarter Kelly (at most $5) once it has beaten the price. opts (from the rules,
 * since 2026-12-13): { minEdge, unprovenUsd, kelly, maxUsd }, each defaulting to PROVE.
 */
export function learnerBet(state, sport, f, asks, allIn, opts = {}) {
  const P = { ...PROVE, ...opts };
  const m = state.models?.[sport];
  if (!m || f?.pm == null) return null;
  const pHome = predict(m.w, f, sport);
  const best = ["home", "away"].map(side => {
    const p = side === "home" ? pHome : 1 - pHome, ask = asks[side];
    return ask == null ? null : { side, p, ask, edge: p - allIn(ask) };
  }).filter(Boolean).sort((a, b) => b.edge - a.edge)[0];
  if (!best || best.edge < P.minEdge || best.ask < 0.05 || best.ask > 0.95) return null;
  const cost = allIn(best.ask), kelly = (best.p - cost) / (1 - cost);
  const usd = proven(m) ? Math.min(P.maxUsd, Math.max(1, Math.round(P.kelly * kelly * P.bankroll))) : P.unprovenUsd;
  return { ...best, pHome: r4(pHome), usd };
}

/** What a model has learned, in plain words, for the site. */
export function describe(sport, m) {
  if (!m) return null;
  const [, wPm, ...gaps] = m.w;
  const trust = featuresOf(sport).slice(1).map((k, i) => ({ key: k, name: NAMES[k], weight: gaps[i] })).filter(x => m.rows.some(r => r.f[x.key] != null));
  return { sport, games: m.rows.length, tested: m.games ?? 0, weights: { price: wPm, ...Object.fromEntries(trust.map(x => [x.key, x.weight])) }, model: m.model ?? null, market: m.market ?? null, gain: m.gain ?? null, range: m.range ?? null, proven: proven(m), fitAt: m.fitAt,
    words: trust.length ? trust.map(x => `${x.name} ${x.weight >= 0.05 ? `gets ${Math.round(x.weight * 100)}% of its disagreement with the price` : x.weight <= -0.05 ? `is faded (${Math.round(x.weight * 100)}%)` : "adds nothing yet"}`).join("; ") : "Only the price so far" };
}
