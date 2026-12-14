import { describe, expect, it } from "vitest";
import { newState, settle, watchGame } from "./engine.mjs";
import { snapshot, thin } from "./publish.mjs";

const game = (s, slug, home, away) => watchGame(s, { slug, espnId: slug, start: "2026-12-01T23:00Z", home, away, homeIdx: 0, feeRate: 0.05, accepting: true });
const leg = (gameId, result) => ({ gameId, market: "moneyline", side: "home", home: "Duke", away: "Florida", start: "2026-12-01T23:00Z", american: 120, dec: 2.2, fair: 0.5, ev: 0.1, result, profit: result === "win" ? 1.2 : result === "loss" ? -1 : null, closeFair: null });

describe("public snapshot", () => {
  it("keeps settled trades in the record and open bets only in the live section", () => {
    const s = newState(0);
    const done = game(s, "done", "Duke", "Florida");
    done.fills = [{ t: 1, strat: "every_game", side: "home", price: 0.6, shares: 1 / 0.6, cost: 1, fee: 0.01 }];
    done.spent = 1; s.cash = 999;
    settle(s, done, [1, 0], 5);
    const open = game(s, "open", "Kansas", "Gonzaga");
    open.fills = [{ t: 2, strat: "maker_join", side: "away", price: 0.4, shares: 5, cost: 2, fee: 0 }];
    open.spent = 2; s.cash -= 2;
    s.shouts = [leg("done", "win"), leg("open", null)];
    s.parlays = [{ day: "2026-12-01", dec: 3, prob: 0.3, result: null, profit: null, legs: [leg("open", null)] }];

    const snap = snapshot(s, { now: 10, lastPass: 9, equity: 1000.67 });
    const { live, ...record } = snap;
    const text = JSON.stringify(record);
    expect(text).not.toContain("Kansas");
    expect(text).not.toContain("Gonzaga");
    expect(live.positions).toHaveLength(1);
    expect(live.positions[0]).toMatchObject({ home: "Kansas", away: "Gonzaga", spent: 2, ifAway: { team: "Gonzaga", pays: 5, profit: 3 }, ifHome: { team: "Kansas", pays: 0, profit: -2 } });
    expect(live.shouts).toHaveLength(1);
    expect(live.parlay).toMatchObject({ dec: 3, payout: 3, profit: 2 });
    expect(snap.open).toEqual({ games: 1, spent: 2 });
    expect(snap.trades).toHaveLength(1);
    expect(snap.trades[0]).toMatchObject({ home: "Duke", result: "home", fills: [{ strat: "every_game", team: "Duke", cost: 1 }] });
    expect(snap.shouts).toMatchObject({ graded: 1, wins: 1, units: 1.2 });
    expect(snap.shouts.recent).toHaveLength(1);
    expect(snap.parlays).toEqual([]);
  });

  it("thins a long equity curve but keeps both ends", () => {
    const curve = Array.from({ length: 1000 }, (_, i) => [i, 1000 + i / 3]);
    const t = thin(curve, 50);
    expect(t).toHaveLength(50);
    expect(t[0]).toEqual([0, 1000]);
    expect(t.at(-1)).toEqual([999, 1333]);
  });
});

describe("publishing to the bot-data branch", () => {
  it("still publishes after a push landed without moving the local lease (the bot restarted mid-push)", async () => {
    const { execFile } = await import("node:child_process"), { mkdtemp, readFile, rm, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os"), { join } = await import("node:path"), { promisify } = await import("node:util");
    const { publish } = await import("./publish.mjs");
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    Object.assign(process.env, env);
    const git = (cwd, ...a) => promisify(execFile)("git", a, { cwd, env });
    const root = await mkdtemp(join(tmpdir(), "bot-publish-")), bare = join(root, "remote.git"), seed = join(root, "seed");
    try {
      await git(root, "init", "-q", "--bare", "-b", "bot-data", bare);
      await git(root, "clone", "-q", bare, seed);
      await git(seed, "checkout", "-q", "-b", "bot-data");
      await writeFile(join(seed, "bot.json"), "{}"); await git(seed, "add", "bot.json"); await git(seed, "commit", "-q", "-m", "seed"); await git(seed, "push", "-q", "origin", "bot-data");
      const dir = join(root, "bot");
      expect(await publish(dir, { n: 1 }, bare)).toBe(true);
      // Someone else's amended push: the remote moves while this clone's origin/bot-data stays put.
      await git(seed, "fetch", "-q", "origin"); await git(seed, "reset", "-q", "--hard", "origin/bot-data");
      await writeFile(join(seed, "bot.json"), JSON.stringify({ n: 2 })); await git(seed, "commit", "-q", "-a", "--amend", "-m", "Paper bot snapshot"); await git(seed, "push", "-q", "-f", "origin", "bot-data");
      expect(await publish(dir, { n: 3 }, bare)).toBe(true);
      const { stdout } = await git(seed, "ls-remote", bare, "refs/heads/bot-data"), check = join(root, "check");
      await git(root, "clone", "-q", "--branch", "bot-data", bare, check);
      expect(JSON.parse(await readFile(join(check, "bot.json"), "utf8"))).toEqual({ n: 3 });
      expect(stdout).toMatch(/bot-data/);
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 30000); // real git runs: slow when the machine is busy
});

describe("bot.json v2 (docs/bot-v2.md)", () => {
  // A ledger from before rules and tennis (2026-12-07 era): no sport on one game, no rules version on any fill.
  const v1State = () => {
    const s = newState(0);
    const a = watchGame(s, { slug: "cbb-alcorn-fgcu", espnId: "1", start: "2026-12-10T23:00Z", home: "FGCU", away: "Alcorn St", homeIdx: 0, feeRate: 0.05, accepting: true });
    a.fills = [{ t: 10, strat: "picks", role: "taker", side: "home", price: 0.96, shares: 2.0805, fee: 0.0038, cost: 2, fair: 0.955, phase: "pre" }, { t: 20, strat: "live_blend", role: "taker", side: "away", price: 0.2, shares: 4.8, fee: 0.04, cost: 1, fair: 0.3, phase: "live", left: 600, score: -3 }];
    a.spent = 3; s.cash = 997; a.forecast = { pm: 0.955, spread: -20, dhr: 0.97, espn: 0.96, book: 0.95 };
    settle(s, a, [1, 0], 1000);
    const b = watchGame(s, { slug: "cwbb-x", sport: "cwbb", espnId: "2", start: "2026-12-11T23:00Z", home: "UConn", away: "Duke", homeIdx: 1, feeRate: 0.05 });
    b.fills = [{ t: 30, strat: "maker_join", role: "maker", side: "away", price: 0.4, shares: 5, fee: 0, cost: 2, fair: 0.41, phase: "pre" }]; b.spent = 2; s.cash -= 2;
    settle(s, b, [0.5, 0.5], 2000);
    return s;
  };
  it("lists every settled bet as a plain object, newest first, with what was bought, the payout, the edge and the reason", () => {
    const snap = snapshot(v1State(), { now: 3000, lastPass: 2990, equity: 1000 });
    expect(snap.v).toBe(2);
    expect(snap.history.map(h => [h.t, h.strat])).toEqual([[2000, "maker_join"], [1000, "live_blend"], [1000, "picks"]]);
    const pick = snap.history[2];
    expect(pick).toEqual({ t: 1000, placed: 10, strat: "picks", sport: "cbb", slug: "cbb-alcorn-fgcu", game: "Alcorn St at FGCU", team: "FGCU", opp: "Alcorn St", side: "home", price: 0.96, cost: 2, pnl: 0.0805, payout: 2.08, won: true, fee: 0.0038, edge: null, phase: "pre", start: "2026-12-10T23:00Z", why: expect.stringMatching(/Market favourite/), rules: null });
    expect(snap.history[1]).toMatchObject({ team: "Alcorn St", opp: "FGCU", won: false, payout: 0, pnl: -1, phase: "live", edge: 0.0917 });
    expect(snap.history[0]).toMatchObject({ won: null, payout: 2.5, pnl: 0.5, sport: "cwbb", game: "Duke at UConn" });
    for (const h of snap.history) expect(Object.keys(h)).toEqual(["t", "placed", "strat", "sport", "slug", "game", "team", "opp", "side", "price", "cost", "pnl", "payout", "won", "fee", "edge", "phase", "start", "why", "rules"]);
  });
  it("names the strategies plainly, carries the rules in force and their log, and keeps every v1 key", () => {
    const s = v1State();
    s.rulesActive = { paused: true }; s.rulesVersion = "abc"; s.rulesAt = 5; s.rulesLog = Array.from({ length: 60 }, (_, i) => ({ at: i, version: `v${i}`, diff: [] }));
    const snap = snapshot(s, { now: 3000, lastPass: 2990, equity: 1000 });
    for (const k of ["at", "lastPass", "startedAt", "start", "cash", "equity", "open", "watched", "skips", "board", "sports", "models", "predictors", "curve", "offline", "live", "upcoming", "onNow", "games", "history", "calib", "trades", "shouts", "parlays"]) expect(snap).toHaveProperty(k);
    expect(Object.fromEntries(snap.strategies.map(x => [x.key, x.label]))).toEqual({ maker_join: "Waiting bids", picks: "Market favourite", learner: "Learning model", live_blend: "Live model", deuce: "Deuce tennis model", every_game: "Every game (retired)" });
    expect(snap.strategies.find(x => x.key === "every_game").on).toBe(false);
    expect(snap.strategies.find(x => x.key === "deuce")).toMatchObject({ on: true, sports: ["tennis"], plain: expect.stringMatching(/tennis/) });
    expect(snap.rules).toMatchObject({ paused: true, version: "abc", updatedAt: 5, strategies: { learner: { minEdge: 0.03 } } });
    expect(snap.rulesLog).toHaveLength(50); expect(snap.rulesLog[0].version).toBe("v59");
    expect(snap.board.map(r => r.name)).toContain("deuce");
  });
  it("adds tennis with its Deuce coverage once a match is watched, Deuce in the calibration rows, and leaves unforecast matches out", () => {
    const s = newState(0);
    s.tennisCoverage = { pm: 120, paired: 14, note: "Deuce covers 14 of 120 Polymarket tennis matches. Challenger and ITF matches need the Live Tennis API and Tennis API keys in Deuce.", at: 1 };
    const t = watchGame(s, { slug: "wta-lene-timofee-2026-12-14", sport: "tennis", espnId: null, start: "2026-12-14T12:00Z", home: "Emma Lene", away: "Maria Timofeeva", homeIdx: 0, feeRate: 0.05, tour: "WTA", tournament: "Limoges" });
    t.deuceId = "187600"; t.forecast = { pm: 0.14, spread: null, dhr: null, espn: null, book: null, deuce: 0.1335 };
    t.fills = [{ t: 5, strat: "deuce", role: "taker", side: "away", price: 0.84, shares: 1.18, fee: 0.0079, cost: 1, fair: 0.8665, phase: "pre", rules: "r1" }]; t.spent = 1; s.cash = 999;
    settle(s, t, [0, 1], 100);
    const u = watchGame(s, { slug: "atp-ilkel-perego-2026-12-13", sport: "tennis", espnId: null, start: "2026-12-13T17:25Z", home: "Cem Ilkel", away: "Giulio Perego", homeIdx: 0, feeRate: 0.05 });
    u.forecast = { pm: 0.6, spread: null, dhr: null, espn: null, book: null, deuce: null }; u.skip = "no Deuce forecast";
    settle(s, u, [1, 0], 90);
    const snap = snapshot(s, { now: 200, lastPass: 199, equity: 1000 });
    expect(snap.sports.find(x => x.key === "tennis")).toMatchObject({ label: "Tennis", short: "TEN", watched: 2, coverage: { pm: 120, paired: 14 }, note: expect.stringMatching(/Challenger and ITF/) });
    expect(snap.calib).toEqual([[100, "tennis", 0.14, null, null, null, expect.any(Number), 0, 0.1335]]);
    expect(snap.history[0]).toMatchObject({ game: "Emma Lene vs Maria Timofeeva", team: "Maria Timofeeva", strat: "deuce", won: true, rules: "r1", edge: expect.any(Number), why: expect.stringMatching(/^Deuce \(the site's tennis model\) had Maria Timofeeva at 87%/) });
    expect(snap.games.map(g => g.slug)).toEqual(["wta-lene-timofee-2026-12-14"]);
    expect(snap.games[0].f.deuce).toBe(0.1335);
    expect(snap.skips).toEqual({ "no Deuce forecast": 1 });
    expect(snap.predictors.map(p => p.name)).toEqual(["tennis Polymarket", "tennis Deuce"]);
    expect(snap.models.find(m => m.sport === "tennis").weights).toHaveProperty("deuce");
  });
});

// docs/sportsbook.md "Bot additions": every game the Sportsbook lists carries its Polymarket market home first, a label and a
// status, and tennis the Deuce match id the bot paired it to.
describe("Sportsbook fields", async () => {
  const { pmOf } = await import("./sports.mjs");
  const NOW = Date.parse("2026-12-13T20:00:00Z"), at = min => new Date(NOW + min * 60e3).toISOString();
  // Polymarket lists Army first, ESPN has Duke at home: homeIdx 1.
  const cbb = (s, slug, start, extra = {}) => Object.assign(watchGame(s, { slug, sport: "cbb", espnId: `e-${slug}`, start, home: "Duke", away: "Army", homeIdx: 1, feeRate: 0.05, accepting: true }),
    { pmTokens: [`${slug}-army`, `${slug}-duke`], pmOutcomes: ["Army Black Knights", "Duke Blue Devils"] }, extra);
  const ten = (s, slug, start, extra = {}) => Object.assign(watchGame(s, { slug, sport: "tennis", espnId: null, start, home: "Jannik Sinner", away: "Carlos Alcaraz", homeIdx: 0, feeRate: 0.05, accepting: true, tour: "ATP", tournament: "Finals" }),
    { pmTokens: [`${slug}-sinner`, `${slug}-alcaraz`], pmOutcomes: ["Jannik Sinner", "Carlos Alcaraz"], deuceId: `d-${slug}`, level: "F", lowData: false }, extra);
  const fill = (g, side, t) => { g.fills.push({ t, strat: "picks", side, price: 0.6, shares: 2 / 0.6, cost: 2, fee: 0.02 }); g.spent += 2; };
  const s = newState(0);
  cbb(s, "cbb-up", at(120));
  cbb(s, "cbb-on", at(-30));
  const heldC = cbb(s, "cbb-held", at(-10)); fill(heldC, "home", NOW - 3600e3);
  cbb(s, "cbb-bid", at(60), { resting: { side: "away", price: 0.3, shares: 5, t: NOW } });
  const doneC = cbb(s, "cbb-done", at(-600)); fill(doneC, "home", NOW - 11 * 3600e3); settle(s, doneC, [1, 0], NOW - 3600e3);
  ten(s, "atp-up", at(90));
  ten(s, "atp-on", at(-20));
  const doneT = ten(s, "atp-done", at(-500)); fill(doneT, "away", NOW - 9 * 3600e3); settle(s, doneT, [0, 1], NOW - 2 * 3600e3);
  watchGame(s, { slug: "cbb-old", sport: "cbb", espnId: "e-old", start: at(180), home: "Kansas", away: "Gonzaga", homeIdx: 0, feeRate: 0.05, accepting: true }); // stored before pm existed
  const snap = snapshot(s, { now: NOW, lastPass: NOW, equity: 1000 });
  const all = [...snap.upcoming, ...snap.onNow, ...snap.games, ...snap.live.positions, ...snap.live.waiting];
  const find = (list, slug) => list.find(x => x.slug === slug);

  it("orients pm by homeIdx: tokens and outcomes home first", () => {
    expect(pmOf({ slug: "x", homeIdx: 1, pmTokens: ["a", "h"], pmOutcomes: ["Away", "Home"] })).toEqual({ slug: "x", tokens: ["h", "a"], outcomes: ["Home", "Away"] });
    expect(pmOf({ slug: "x", homeIdx: 0, pmTokens: ["h", "a"], pmOutcomes: ["Home", "Away"] })).toEqual({ slug: "x", tokens: ["h", "a"], outcomes: ["Home", "Away"] });
    expect(pmOf({ slug: "x", homeIdx: null, pmTokens: ["h", "a"], pmOutcomes: ["H", "A"] })).toBeNull();
    expect(pmOf({ slug: "x", homeIdx: 0 })).toBeNull();
    for (const x of all) {
      const g = s.games[x.slug];
      if (!g.pmTokens) { expect(x.pm).toBeNull(); continue; }
      expect(x.pm.slug).toBe(x.slug);
      expect(x.pm.tokens).toEqual([g.pmTokens[g.homeIdx], g.pmTokens[1 - g.homeIdx]]);
      // The home outcome is the bot's home side: Duke's token for basketball, the home-slot player for tennis.
      expect(x.pm.tokens[0]).toMatch(g.sport === "tennis" ? /-sinner$/ : /-duke$/);
      expect(x.pm.outcomes[0]).toMatch(g.sport === "tennis" ? /^Jannik Sinner$/ : /^Duke/);
    }
  });

  it("basketball: every list carries pm, label and status", () => {
    const pm = slug => ({ slug, tokens: [`${slug}-duke`, `${slug}-army`], outcomes: ["Duke Blue Devils", "Army Black Knights"] });
    expect(find(snap.upcoming, "cbb-up")).toMatchObject({ label: "Army at Duke", game: "Army at Duke", status: "upcoming", homeIdx: 1, pm: pm("cbb-up") });
    expect(find(snap.onNow, "cbb-on")).toMatchObject({ label: "Army at Duke", status: "live", homeIdx: 1, pm: pm("cbb-on") });
    expect(find(snap.games, "cbb-done")).toMatchObject({ label: "Army at Duke", status: "final", homeIdx: 1, pm: pm("cbb-done"), result: "home" });
    expect(find(snap.live.positions, "cbb-held")).toMatchObject({ label: "Army at Duke", status: "live", pm: pm("cbb-held") });
    expect(find(snap.live.waiting, "cbb-bid")).toMatchObject({ label: "Army at Duke", status: "upcoming", kind: "bid", pm: pm("cbb-bid") });
    expect(find(snap.upcoming, "cbb-old").pm).toBeNull();
    for (const x of all.filter(x => x.sport === "cbb")) expect(x).not.toHaveProperty("deuceId");
  });

  it("tennis: deuceId, tour, tournament and level beside pm", () => {
    const pm = slug => ({ slug, tokens: [`${slug}-sinner`, `${slug}-alcaraz`], outcomes: ["Jannik Sinner", "Carlos Alcaraz"] });
    const base = { label: "Jannik Sinner vs Carlos Alcaraz", tour: "ATP", tournament: "Finals", level: "F" };
    expect(find(snap.upcoming, "atp-up")).toMatchObject({ ...base, status: "upcoming", deuceId: "d-atp-up", pm: pm("atp-up") });
    expect(find(snap.onNow, "atp-on")).toMatchObject({ ...base, status: "live", deuceId: "d-atp-on", pm: pm("atp-on") });
    expect(find(snap.games, "atp-done")).toMatchObject({ ...base, status: "final", deuceId: "d-atp-done", pm: pm("atp-done"), result: "away" });
  });

  it("live business has no status without a clock", async () => {
    const { liveBets } = await import("./why.mjs");
    expect(liveBets(s).positions[0].status).toBeNull();
    expect(snap.v).toBe(2);
  });
});
