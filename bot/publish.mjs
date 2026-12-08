// The bot's public record for the D1 Hoops /bot/ page. snapshot() is pure: it keeps only finished business (settled games,
// graded shouts and parlays) plus totals, so the site never shows which side the bot holds in a game still to be played.
// publish() writes it as bot.json on the repo's `bot-data` branch, a data-only branch the site reads at runtime. The branch is
// one commit, amended and force-pushed each time, so a season of half-hourly updates doesn't pile up thousands of commits.
import { execFile } from "node:child_process";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { predictorBoard, scoreboard } from "./engine.mjs";
import { legText } from "../scripts/lib/legs.mjs";
import { liveBets, whyFill } from "./why.mjs";
import { inPlay, plans, thinPath } from "./plan.mjs";
import { SPORTS, sportOf } from "./sports.mjs";
import { describe } from "./learner.mjs";

const run = promisify(execFile);
const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const r4 = v => (v == null ? null : Math.round(v * 1e4) / 1e4);
export const BRANCH = "bot-data", FILE = "bot.json", REMOTE = "https://github.com/shaincarrasco/Sports-Analytics.git";

/** Thin a [t, value] curve to at most `max` points, always keeping the first and last. */
export function thin(curve, max = 400) {
  if (curve.length <= max) return curve.map(([t, v]) => [t, r2(v)]);
  const step = (curve.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => curve[Math.round(i * step)]).map(([t, v]) => [t, r2(v)]);
}

// Since 2026-12-02 (Shain asked to see every live bet, its payout and why it was placed) the snapshot also carries `live`:
// the open positions, waiting bids, open shouts and the open parlay, built by bot/why.mjs. markOf and liveOf come from run.mjs.
const boardRow = r => ({ name: r.name, games: r.games, wins: r.wins, cost: r2(r.cost), pnl: r4(r.pnl), roi: r4(r.roi), range: r.range, fees: r4(r.fees), twinPnl: r4(r.twinPnl), verdict: r.verdict });
export function snapshot(state, { now, lastPass, equity, markOf, liveOf }) {
  const games = Object.values(state.games);
  const open = games.filter(g => g.status === "watch" && g.fills.length);
  const settled = games.filter(g => g.status === "settled").sort((a, b) => b.settledAt - a.settledAt);
  const traded = settled.filter(g => g.fills.length);
  const skips = {};
  for (const g of settled) if (!g.fills.length) { const why = g.skip ?? "nothing met its rules"; skips[why] = (skips[why] ?? 0) + 1; }
  const graded = state.shouts.filter(s => s.result === "win" || s.result === "loss");
  const closed = state.shouts.filter(s => s.closeFair != null && s.result != null);
  return {
    v: 1, at: now, lastPass, startedAt: state.startedAt, start: state.start,
    cash: r2(state.cash), equity: r2(equity),
    open: { games: open.length, spent: r2(open.reduce((s, g) => s + g.spent, 0)) },
    watched: settled.length, skips,
    board: scoreboard(state).map(boardRow),
    // Since 2026-12-07 the bot trades every sport in bot/sports.mjs: the same record per sport, and what each sport's
    // learning model has learned and how it has done against the price on games it had not seen.
    sports: Object.entries(SPORTS).filter(([k]) => games.some(g => sportOf(g) === k)).map(([key, s]) => ({ key, label: s.label, short: s.short, watched: settled.filter(g => sportOf(g) === key).length, board: scoreboard(state, key).map(boardRow) })),
    models: Object.keys(state.models ?? {}).map(k => describe(k, state.models[k])).filter(Boolean),
    predictors: predictorBoard(state),
    curve: thin(state.equity), offline: (state.offline ?? []).slice(-60),
    live: liveBets(state, { markOf, liveOf }),
    // Since 2026-12-07 (Shain wanted charts of who's going to win, past games and why bets lost): the plan for every game
    // not started yet (bot/plan.mjs), a breakdown of recent finished games (forecasts, bets with reasons, the price path and
    // the final score), and two compact tables the page charts from: every settled bet and every graded forecast.
    upcoming: plans(state, now),
    // Since 2026-12-07: games under way, so a visitor can bet their own paper money during them (src/app/bot/my-bets.tsx).
    onNow: inPlay(state, now),
    games: [...traded.slice(0, 120), ...settled.filter(g => !g.fills.length && g.forecast?.pm != null).slice(0, 60)].sort((a, b) => b.settledAt - a.settledAt).map(g => ({
      slug: g.slug, sport: sportOf(g), espnId: g.espnId ?? null, away: g.away, home: g.home, start: g.start, settledAt: g.settledAt, result: g.result, final: g.final ?? null,
      spent: r2(g.spent), pnl: r4(g.pnl), skip: g.fills.length ? null : g.skip ?? null, tip: r4(g.tipFair ?? null), lp: r4(g.learnerP ?? null),
      f: g.forecast ? { pm: r4(g.forecast.pm), espn: r4(g.forecast.espn ?? null), dhr: r4(g.forecast.dhr ?? null), book: r4(g.forecast.book ?? null) } : null,
      fills: g.fills.map(f => ({ strat: f.strat, side: f.side, team: g[f.side], price: f.price, cost: r2(f.cost), pnl: r4(f.pnl), t: f.t, phase: f.phase ?? null, left: f.left ?? null, score: f.score ?? null, why: whyFill(g, f) })),
      path: thinPath(g.path, 60),
    })),
    history: settled.filter(g => g.fills.length).flatMap(g => g.fills.map(f => [g.settledAt, f.strat, sportOf(g), f.price, r2(f.cost), r4(f.pnl)])).slice(0, 4000),
    calib: settled.filter(g => g.result !== "void" && g.forecast?.pm != null).slice(0, 4000).map(g => [g.settledAt, sportOf(g), r4(g.forecast.pm), r4(g.forecast.espn ?? null), r4(g.forecast.dhr ?? null), r4(g.forecast.book ?? null), r4(g.learnerP ?? null), g.result === "home" ? 1 : 0]),
    trades: traded.slice(0, 100).map(g => ({
      sport: sportOf(g), away: g.away, home: g.home, start: g.start, settledAt: g.settledAt, result: g.result, spent: r2(g.spent), pnl: r4(g.pnl),
      fills: g.fills.map(f => ({ strat: f.strat, team: g[f.side], price: f.price, cost: r2(f.cost), pnl: r4(f.pnl) })),
    })),
    shouts: {
      graded: graded.length, wins: graded.filter(s => s.result === "win").length, units: r2(graded.reduce((a, s) => a + s.profit, 0)),
      clv: closed.length ? r4(closed.reduce((a, s) => a + s.closeFair * s.dec - 1, 0) / closed.length) : null, closed: closed.length,
      recent: state.shouts.filter(s => s.result != null).slice(-20).reverse().map(s => ({ text: legText(s), american: s.american, start: s.start, result: s.result, profit: r2(s.profit) })),
    },
    parlays: state.parlays.filter(p => p.result != null).slice(-10).reverse().map(p => ({ day: p.day, dec: r2(p.dec), prob: r4(p.prob), result: p.result, profit: r2(p.profit), legs: p.legs.map(l => ({ text: legText(l), american: l.american, result: l.result ?? null })) })),
  };
}

const git = (cwd, ...args) => run("git", args, { cwd, timeout: 60e3 });
const exists = p => access(p).then(() => true, () => false);

/** Write the snapshot to the bot-data branch. Throws on failure; the caller logs and tries again later. */
export async function publish(dir, snap, remote = REMOTE) {
  remote ??= REMOTE;
  const repo = join(dir, "publish");
  if (!(await exists(join(repo, ".git")))) await run("git", ["clone", "-q", "--depth", "1", "--branch", BRANCH, "--single-branch", remote, repo], { timeout: 120e3 });
  await writeFile(join(repo, FILE), JSON.stringify(snap));
  await git(repo, "add", FILE);
  const changed = await git(repo, "diff", "--cached", "--quiet").then(() => false, () => true);
  if (!changed) return false;
  await git(repo, "commit", "-q", "--amend", "-m", "Paper bot snapshot");
  // A push cut off by a restart can land without moving origin/bot-data here, and then every later lease check fails
  // ("stale info"). The bot is the branch's only writer, so on a rejection refresh the lease from the remote and push once more.
  await git(repo, "push", "-q", "--force-with-lease", "origin", BRANCH).catch(async () => {
    await git(repo, "fetch", "-q", "origin", BRANCH);
    await git(repo, "push", "-q", "--force-with-lease", "origin", BRANCH);
  });
  return true;
}
