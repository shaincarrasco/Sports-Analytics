// Builds the /bot/ page's test fixtures from a real bot.json (v1, as the bot published it on 2026-12-13):
//   bot-v1.json  the live file trimmed for tests (newest 240 bets, games without price paths)
//   bot-v2.json  the same record transformed to the v2 shape in docs/bot-v2.md: history objects with teams, payout,
//                result, edge, phase and reason; strategies; rules and their change log; and a tennis sport block with a
//                few Deuce bets, a planned match, an open position, a finished match and coverage.
// Bets the v1 games list doesn't cover get stand-in team names (seeded, so the file is the same every run). Tennis names
// follow the bot's gameName: "Home vs Away".
//   node src/app/bot/__fixtures__/make-fixtures.mjs /tmp/bot.json
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { merge } from "../../../../bot/rules.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2] ?? "/tmp/bot.json";
const v1 = JSON.parse(readFileSync(src, "utf8"));
const teams = JSON.parse(readFileSync(join(here, "../../../../public/data/app/teams.json"), "utf8")).map(t => t.name);
const r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = xs => xs[Math.floor(rand() * xs.length)];
const thinPath = (p, n) => (p.length <= n ? p : Array.from({ length: n }, (_, i) => p[Math.round((i * (p.length - 1)) / (n - 1))]));

// ---------- v1, trimmed ----------
const games1 = v1.games.map(g => ({ ...g, path: [] }));
writeFileSync(join(here, "bot-v1.json"), JSON.stringify({ ...v1, history: v1.history.slice(0, 240), games: games1, upcoming: v1.upcoming.slice(0, 6).map(p => ({ ...p, path: [] })), curve: v1.curve.slice(-60), calib: v1.calib.slice(0, 60) }));

// ---------- v2 ----------
const FOOTBALL = { cfb: ["Ohio State", "Michigan", "Georgia", "Alabama", "Texas", "Oregon", "Penn State", "Notre Dame", "LSU", "Miami"], nfl: ["Chiefs", "Bills", "Eagles", "Lions", "Ravens", "49ers", "Packers", "Cowboys", "Bengals", "Rams"] };
const pool = new Map();
for (const g of v1.games) for (const f of g.fills) { const k = `${g.settledAt}|${f.strat}|${f.price}|${f.cost}`; pool.set(k, [...(pool.get(k) ?? []), { g, f }]); }
const V_OLD = "r-3f9a20", V_NEW = "r-8c41d7", CHANGED = Date.parse("2026-12-10T15:00:00Z");
const edgeIn = why => { const m = /(\d+)¢ of edge/.exec(why ?? ""); return m ? Number(m[1]) / 100 : null; };
const whyFor = (strat, team, opp, price, edge) => ({
  picks: `${team} was the market favourite at ${Math.round(price * 100)}¢, so the bot put $2 on it 30 to 10 minutes before the start.`,
  maker_join: `A coin flip picked ${team}. The bot waited at the best bid, ${Math.round(price * 100)}¢, paid no fee, and was filled when the market traded down to it.`,
  learner: `The learning model had ${team} at ${Math.round((price + edge) * 100)}% against an asking price of ${Math.round(price * 100)}¢: ${Math.round(edge * 100)}¢ of edge.`,
  live_blend: `The live model had ${team} at ${Math.round((price + edge) * 100)}% against an asking price of ${Math.round(price * 100)}¢ during the game: ${Math.round(edge * 100)}¢ of edge, on two looks in a row.`,
  every_game: `Nothing else traded ${team} vs ${opp}, so the bot put $1 on ${team}.`,
  deuce: `Deuce gave ${team} ${Math.round((price + edge) * 100)}% against an asking price of ${Math.round(price * 100)}¢: ${Math.round(edge * 100)}¢ of edge, and the match isn't low on data.`,
}[strat] ?? `Bought ${team}.`);

const history = v1.history.map(([t, strat, sport, price, cost, pnl]) => {
  const hit = pool.get(`${t}|${strat}|${price}|${cost}`)?.shift();
  const payout = r2(cost + pnl);
  if (hit) {
    const { g, f } = hit, opp = f.side === "home" ? g.away : g.home;
    return { t, strat, sport, slug: g.slug, game: `${g.away} at ${g.home}`, team: f.team, opp, side: f.side, price, cost, pnl, payout, won: g.result === "void" ? null : g.result === f.side, fee: strat === "maker_join" ? 0 : r4(cost * 0.002), edge: edgeIn(f.why), phase: f.phase ?? "pre", start: g.start, why: f.why, rules: t >= CHANGED ? V_NEW : V_OLD, placed: f.t };
  }
  const names = FOOTBALL[sport] ?? teams;
  const home = pick(names); let away = pick(names); while (away === home) away = pick(names);
  const side = rand() < 0.5 ? "home" : "away", team = side === "home" ? home : away, opp = side === "home" ? away : home;
  const edge = strat === "learner" || strat === "live_blend" ? r4(0.04 + rand() * 0.12) : null;
  const phase = strat === "live_blend" ? "live" : strat === "maker_join" || strat === "every_game" ? (rand() < 0.3 ? "live" : "pre") : "pre";
  const won = payout <= 0.005 ? false : pnl > 0 ? true : null;
  return { t, strat, sport, slug: `${sport}-${away}-${home}`.toLowerCase().replace(/[^a-z0-9-]+/g, ""), game: `${away} at ${home}`, team, opp, side, price, cost, pnl, payout, won, fee: strat === "maker_join" ? 0 : r4(cost * 0.002), edge, phase, start: new Date(t - 2.5 * 3600e3).toISOString(), why: whyFor(strat, team, opp, price, edge ?? 0), rules: t >= CHANGED ? V_NEW : V_OLD, placed: Math.round(t - (phase === "live" ? 1 : 2.6) * 3600e3) };
});

// A few finished tennis bets, the newest days of the record.
const PLAYERS = [["Learner Tien", "Jakub Mensik"], ["Emma Navarro", "Linda Noskova"], ["Joao Fonseca", "Alex Michelsen"], ["Mirra Andreeva", "Diana Shnaider"], ["Arthur Fils", "Flavio Cobolli"], ["Iva Jovic", "Victoria Mboko"], ["Nishesh Basavareddy", "Rinky Hijikata"], ["Maya Joint", "Sonay Kartal"]];
const TOURNEYS = ["Maia Challenger", "WTA 125 Angers", "Montevideo Challenger", "WTA 125 Limoges"];
const now = v1.at;
const tennis = PLAYERS.flatMap(([a, b], i) => {
  const t = now - (i * 9 + 3) * 3600e3, start = new Date(t - 2 * 3600e3).toISOString(), tour = i % 2 ? "WTA" : "ATP";
  const out = [];
  const dPrice = [0.42, 0.31, 0.55, 0.62, 0.28, 0.47, 0.36, 0.58][i], dEdge = [0.07, 0.09, 0.05, 0.04, 0.11, 0.06, 0.08, 0.05][i], dWon = [true, true, false, true, true, false, false, true][i];
  const shares = 1 / (dPrice * 1.002);
  out.push({ t, strat: "deuce", sport: "tennis", slug: `${tour.toLowerCase()}-${i}`, game: `${b} vs ${a}`, team: a, opp: b, side: "away", price: dPrice, cost: 1, pnl: r4(dWon ? shares - 1 : -1), payout: dWon ? r2(shares) : 0, won: dWon, fee: 0.002, edge: dEdge, phase: "pre", start, why: whyFor("deuce", a, b, dPrice, dEdge) + ` ${TOURNEYS[i % 4]}, ${tour}.`, rules: V_NEW, placed: t - 2.2 * 3600e3 });
  const fav = dPrice < 0.5 ? b : a, favP = dPrice < 0.5 ? r2(1 - dPrice + 0.01) : dPrice, favWon = dPrice < 0.5 ? !dWon : dWon;
  out.push({ t: t - 1000, strat: "picks", sport: "tennis", slug: `${tour.toLowerCase()}-${i}`, game: `${b} vs ${a}`, team: fav, opp: fav === a ? b : a, side: fav === a ? "away" : "home", price: favP, cost: 2, pnl: r4(favWon ? 2 / favP - 2 : -2), payout: favWon ? r2(2 / favP) : 0, won: favWon, fee: 0.004, edge: null, phase: "pre", start, why: whyFor("picks", fav, fav === a ? b : a, favP, 0), rules: V_NEW, placed: t - 2.3 * 3600e3 });
  return out;
});
const allHistory = [...history, ...tennis].sort((x, y) => y.t - x.t);

const strategies = [
  { key: "picks", label: "Market favourite", plain: "Before the start it puts $2 on the market favourite in every game, so the picks you see are played and graded.", on: true, sports: ["cbb", "cwbb", "cfb", "nfl", "tennis"] },
  { key: "learner", label: "Learning model", plain: "Each sport's model learns from every finished game how much to trust ESPN, DHR and DraftKings against the price. $1 when it beats the price by 3¢, more once proven.", on: true, sports: ["cbb", "cwbb", "cfb", "nfl"] },
  { key: "deuce", label: "Deuce tennis model", plain: "60 to 5 minutes before a match, $1 when Deuce's chance beats the asking price by 4¢ and the match has enough data.", on: true, sports: ["tennis"] },
  { key: "live_blend", label: "Live model", plain: "During men's college basketball games, $1 when price, tip-off price, score and clock together beat the asking price by 5¢ twice in a row, three times at most.", on: true, sports: ["cbb"] },
  { key: "maker_join", label: "Waiting bids", plain: "Before the start it bids at the best price on a coin-flip side and pays no fee; it only fills if the price comes down to it.", on: false, sports: ["cbb", "cwbb", "cfb", "nfl"] },
  { key: "every_game", label: "Every game (retired)", plain: "$1 on any game nothing else touched. Retired Dec 7 after losing $19.84 on 179 games.", on: false, sports: [] },
];
// Laid over the bot's own defaults (bot/rules.mjs merge), so every knob the bot has is present, as in a real snapshot.
const rules = {
  ...merge({
  paused: false, sports: { cbb: true, cwbb: true, cfb: false, nfl: false, tennis: true }, dailyLossLimit: 15, maxOpenUsd: 150,
  strategies: {
    maker_join: { on: false, usd: null, maxPerGame: null }, picks: { on: true, usd: 2, minPrice: 0.3, maxPrice: 0.9 },
    learner: { on: true, minEdge: 0.03, usdUnproven: 1, kelly: 0.25, maxUsd: 5 }, live_blend: { on: true, minEdge: 0.06, usd: 1, maxTimes: 3 },
    deuce: { on: true, minEdge: 0.04, usd: 1 },
  },
  }),
  version: V_NEW, updatedAt: CHANGED + 3 * 86400e3,
};
const rulesLog = [
  { at: CHANGED + 3 * 86400e3, version: V_NEW, diff: ["College football: on → off", "NFL: on → off"] },
  { at: CHANGED + 86400e3, version: "r-51be02", diff: ["Daily loss limit: none → $15", "Money riding at most: none → $150"] },
  { at: CHANGED, version: "r-77d0c4", diff: ["Waiting bids: on → off", "Market favourite: prices 30¢ to 90¢ (was any)", "Live model: minimum edge 5¢ → 6¢"] },
];
const tennisBoard = [
  { name: "all", games: 8, wins: 5, cost: 24, pnl: r4(tennis.reduce((s, h) => s + h.pnl, 0)), roi: null, range: null, fees: 0.05, twinPnl: -0.42, verdict: "too few games" },
  { name: "deuce", games: 8, wins: 5, cost: 8, pnl: r4(tennis.filter(h => h.strat === "deuce").reduce((s, h) => s + h.pnl, 0)), roi: null, range: null, fees: 0.02, twinPnl: null, verdict: "too few games" },
  { name: "picks", games: 8, wins: 5, cost: 16, pnl: r4(tennis.filter(h => h.strat === "picks").reduce((s, h) => s + h.pnl, 0)), roi: null, range: null, fees: 0.03, twinPnl: null, verdict: "too few games" },
];
const tStart = new Date(now + 3 * 3600e3).toISOString();
const tennisPlan = {
  slug: "atp-maia-fonseca-fils", sport: "tennis", game: "Arthur Fils vs Joao Fonseca", espnId: null, away: "Joao Fonseca", home: "Arthur Fils", start: tStart, homeIdx: 1, lookAt: now,
  fair: 0.46, ask: { home: 0.47, away: 0.55 }, skip: null, sources: { pm: 0.46, espn: null, dhr: null, book: null, model: null, deuce: 0.53 },
  bets: [
    { at: now + 2.5 * 3600e3, until: now + 2.83 * 3600e3, status: "planned", strat: "picks", side: "away", team: "Joao Fonseca", price: 0.55, usd: 2, pays: 3.63, why: "Joao Fonseca is the market favourite at 55¢; $2 on him 30 to 10 minutes before the start." },
    { at: now + 2 * 3600e3, until: now + 2.92 * 3600e3, status: "planned", strat: "deuce", side: "home", team: "Arthur Fils", price: 0.47, usd: 1, pays: 2.12, chance: 0.53, edge: 0.06, why: "Deuce gives Arthur Fils 53% against an asking price of 47¢: 6¢ of edge." },
  ],
  committed: 3, path: [],
};
const tennisPos = {
  slug: "wta-angers-navarro-noskova", sport: "tennis", game: "Linda Noskova vs Emma Navarro", espnId: null, away: "Emma Navarro", home: "Linda Noskova", start: new Date(now - 3600e3).toISOString(), live: null,
  spent: 1, value: 1.34, ifHome: { team: "Linda Noskova", pays: 0, profit: -1 }, ifAway: { team: "Emma Navarro", pays: 2.5, profit: 1.5 },
  fills: [{ t: now - 1.5 * 3600e3, strat: "deuce", side: "away", team: "Emma Navarro", price: 0.4, shares: 2.5, cost: 1, fee: 0.002, payout: 2.5, profit: 1.5, value: 1.34, why: "Deuce gave Emma Navarro 47% against an asking price of 40¢: 7¢ of edge. For comparison, a coin-flip twin bought Linda Noskova with the same money at 61¢." }],
};
const tennisGame = {
  slug: "atp-maia-tien-mensik", sport: "tennis", game: "Jakub Mensik vs Learner Tien", espnId: null, away: "Learner Tien", home: "Jakub Mensik", start: tennis[0].start, settledAt: tennis[0].t, result: "away", final: null,
  spent: 3, pnl: r4(tennis[0].pnl + tennis[1].pnl), skip: null, tip: 0.42, lp: null, f: { pm: 0.58, espn: null, dhr: null, book: null, deuce: 0.51 },
  fills: [tennis[0], tennis[1]].map(h => ({ strat: h.strat, side: h.side, team: h.team, price: h.price, cost: h.cost, pnl: h.pnl, t: h.t - 2.2 * 3600e3, phase: "pre", left: null, score: null, why: h.why })),
  path: [],
};

const v2 = {
  ...v1, v: 2,
  history: allHistory,
  strategies, rules, rulesLog,
  sports: [...v1.sports, { key: "tennis", label: "Tennis", short: "TEN", watched: 46, board: tennisBoard, coverage: { pm: 46, paired: 19 } }],
  board: v1.board.concat(v1.board.some(r => r.name === "deuce") ? [] : [{ ...tennisBoard[1] }]),
  models: [...v1.models, { sport: "tennis", games: 61, tested: 61, weights: { price: 0.91, deuce: 0.12 }, model: 0.611, market: 0.618, gain: 0.0021, range: [-0.004, 0.0082], proven: false, fitAt: now, words: "Deuce adds a little when it disagrees with the price" }],
  predictors: [...v1.predictors, { name: "tennis Polymarket", games: 61, logLoss: 0.643, gain: null, range: null }, { name: "tennis Deuce", games: 61, logLoss: 0.641, gain: 0.0021, range: [-0.004, 0.0082] }],
  upcoming: [tennisPlan, ...v1.upcoming.map(p => ({ ...p, path: thinPath(p.path, 24) }))],
  games: [tennisGame, ...v1.games.map(g => ({ ...g, path: thinPath(g.path, 30) }))],
  live: { ...v1.live, positions: [tennisPos, ...v1.live.positions] },
  calib: [...v1.calib.slice(0, 400), ...tennis.filter(h => h.strat === "deuce").map(h => [h.t, "tennis", r4(1 - h.price), null, null, null, null, h.won ? 0 : 1, r4(1 - h.price - h.edge)])],
  curve: v1.curve,
};
writeFileSync(join(here, "bot-v2.json"), JSON.stringify(v2));
console.log(`bot-v1.json: ${240} bets; bot-v2.json: ${allHistory.length} bets (${tennis.length} tennis), ${allHistory.filter(h => pool.size && h.why).length} with reasons`);
