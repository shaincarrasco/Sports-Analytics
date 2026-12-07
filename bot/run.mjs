#!/usr/bin/env node
// Paper bot loop. Reads Polymarket books and ESPN scores, feeds bot/engine.mjs, keeps state in ~/.hoops-bot, sends alerts,
// serves a read-only dashboard on http://127.0.0.1:4790. Paper only: it holds no keys and has no order code.
// node bot/run.mjs            run forever          node bot/run.mjs --once     one pass, then exit
// HOOPS_BOT_DIR / HOOPS_BOT_PORT override the data folder and port.
import { execFile, spawn } from "node:child_process";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { books as fetchBooks, compactScoreboard, getJson, openGames, pairGames, settlement } from "../scripts/lib/polymarket.mjs";
import { gameMarkets, legText, legsFor, liveAlerts, parseEspnLine, priceText, tokensFor } from "../scripts/lib/legs.mjs";
import { pmFair } from "../scripts/lib/edge.mjs";
import { equity, newState, predictorBoard, scoreboard, settle, step, watchGame } from "./engine.mjs";
import { grade, shout, voidGame } from "./picks.mjs";
import { makeNotifier } from "./notify.mjs";
import { publish, snapshot } from "./publish.mjs";
import { betText, whyShort } from "./why.mjs";
import { SPORTS, bookHome, espnPredictor, scoreboardUrls, sportOf, summaryUrl } from "./sports.mjs";
import { backfill } from "./learner.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.HOOPS_BOT_DIR ?? join(homedir(), ".hoops-bot"), PORT = Number(process.env.HOOPS_BOT_PORT ?? 4790);
const ONCE = process.argv.includes("--once");
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard";
const PUBLISH_MS = 30 * 60e3, PUBLISH_LIVE_MS = 5 * 60e3, OFFLINE_MS = 45 * 60e3, REFRESH_PM_MS = 20 * 60e3, LIVE_MS = 20e3, PRE_MS = 60e3, IDLE_MS = 5 * 60e3, WINDOW_MS = 20 * 3600e3;
const etDay = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
const readJson = async (p, f) => { try { return JSON.parse(await readFile(p, "utf8")); } catch (e) { if (e.code === "ENOENT") return f; throw e; } };
const log = m => console.log(`${new Date().toISOString()} ${m}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

await mkdir(DIR, { recursive: true });
const STATE = join(DIR, "state.json");
// A damaged ledger is never replaced by a fresh $1,000: stop and say so.
const state = (await readJson(STATE, null)) ?? newState(Date.now());
const config = await readJson(join(DIR, "config.json"), {});
// Ledgers from before outages were recorded: find them once in the balance samples, while those are still 10 minutes apart.
if (!state.offline) { state.offline = []; for (let i = 1; i < state.equity.length; i++) if (state.equity[i][0] - state.equity[i - 1][0] > OFFLINE_MS) state.offline.push([state.equity[i - 1][0], state.equity[i][0]]); }
// Tapping a phone push opens the site's bot page, whose first tab lists every open bet with its payout and reason.
const notify = makeNotifier({ state, config, log, click: `${config.site ?? "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops"}/bot/` });
const save = async () => { const tmp = `${STATE}.tmp`; await writeFile(tmp, JSON.stringify(state)); await rename(tmp, STATE); };
let dirty = true, savedAt = 0;
const saveIfNeeded = async () => { if (!dirty && Date.now() - savedAt < 2 * 60e3) return; dirty = false; savedAt = Date.now(); await save(); };
const ledger = row => { dirty = true; return appendFile(join(DIR, "ledger.jsonl"), JSON.stringify({ t: new Date().toISOString(), ...row }) + "\n"); };

// DHR's pregame number comes from the published site (two games files a day); a missing file just leaves DHR out.
const SITE = config.site ?? "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops";
let dhr = new Map(), dhrAt = 0;
async function loadDhr(days) {
  const next = new Map();
  for (const d of days) try { for (const g of (await getJson(`${SITE}/data/app/games/${d}.json`, { tries: 1 })).games ?? []) if (g.espnId && g.pred?.wp != null) next.set(String(g.espnId), g.pred.wp); } catch { /* no games file that day, or the site is down */ }
  if (next.size) dhr = next;
}
// ESPN's own model (BPI, FPI) for games starting within 3 hours, from each game's summary, refreshed every 30 minutes.
const espnModel = new Map();
async function loadEspnModel(pairs, now) {
  for (const p of pairs) {
    const k = `${p.sport}:${p.espn.id}`, c = espnModel.get(k), toStart = Date.parse(p.espn.date) - now;
    // Since 2026-12-07 the site's Up next tab shows ESPN's number for tonight's later games too: games up to 12 hours out,
    // refreshed hourly until the last 3 hours, then every 30 minutes as before.
    if (p.espn.state !== "pre" || toStart > 12 * 3600e3 || (c && now - c.at < (toStart > 3 * 3600e3 ? 60 : 30) * 60e3)) continue;
    try { espnModel.set(k, { p: espnPredictor(await getJson(summaryUrl(p.sport, p.espn.id), { tries: 1 })), at: now }); } catch { espnModel.set(k, { p: c?.p ?? null, at: now }); }
  }
  for (const [k, c] of [...espnModel]) if (now - c.at > 12 * 3600e3) espnModel.delete(k);
}
// The learner starts from the men's college basketball games the bot already watched, so it doesn't begin from nothing.
if (!state.models?.cbb) {
  const seen = Object.values(state.games).filter(g => g.status === "settled" && g.result !== "void" && g.forecast?.pm != null && sportOf(g) === "cbb");
  backfill(state, "cbb", seen.map(g => ({ f: { pm: g.forecast.pm, espn: g.forecast.espn ?? null, dhr: g.forecast.dhr ?? null, book: g.forecast.book ?? null }, y: g.result === "home" ? 1 : 0, t: g.settledAt })));
  log(`learner: men's college basketball model built from ${state.models.cbb.rows.length} past games`);
}
let pm = [], pmAt = 0, last = { pairs: [], books: new Map(), legs: [], at: 0, error: null };
const bookFor = (pair, side) => last.books.get(pair.pm.tokens[side === "home" ? pair.homeIdx : 1 - pair.homeIdx]);

async function pass() {
  const now = Date.now();
  if (now - pmAt > REFRESH_PM_MS) {
    // Every sport's open games. Men's college basketball must load; another sport failing just sits this round out.
    const next = [];
    for (const [sport, sp] of Object.entries(SPORTS)) {
      try { for (const g of await openGames(now + WINDOW_MS, sp.series)) next.push({ ...g, sport }); }
      catch (e) { if (sport === "cbb") throw e; log(`${sport}: Polymarket list failed (${e.message})`); }
    }
    pm = next; pmAt = now;
  }
  const days = [...new Set([etDay(now - 6 * 3600e3), etDay(now), etDay(now + 12 * 3600e3)])];
  if (now - dhrAt > 60 * 60e3) { dhrAt = now; await loadDhr(days); }
  // Scores for each sport with something to watch (open Polymarket games or bot money still out).
  const eventsBy = new Map(), held = new Set(Object.values(state.games).filter(g => g.status === "watch").map(sportOf));
  for (const sport of Object.keys(SPORTS)) {
    if (!held.has(sport) && !pm.some(g => g.sport === sport)) continue;
    const m = new Map();
    for (const d of days) for (const url of scoreboardUrls(sport, d)) {
      try { for (const ev of compactScoreboard(await getJson(url))) m.set(ev.id, ev); }
      catch (e) { if (sport === "cbb") throw e; }
    }
    eventsBy.set(sport, m);
  }
  const events = eventsBy.get("cbb") ?? new Map();
  // Games the bot already holds stay paired even after Polymarket drops them from the open list.
  const pairs = [...eventsBy].flatMap(([sport, m]) => pairGames(pm.filter(g => g.sport === sport && !g.closed), [...m.values()]).map(p => ({ ...p, sport }))).filter(p => p.espn.state !== "post" || state.games[p.pm.slug]);
  await loadEspnModel(pairs, now);
  const lines = new Map(pairs.map(p => [p.pm.slug, p.espn.state === "pre" && p.sport === "cbb" ? parseEspnLine(p.espn.odds) : null]));
  const tokens = [...new Set(pairs.filter(p => p.espn.state !== "post").flatMap(p => [...p.pm.tokens, ...tokensFor(gameMarkets(p), lines.get(p.pm.slug))]))];
  const books = tokens.length ? await fetchBooks(tokens) : new Map();
  last = { ...last, pairs, books, at: Date.now(), error: null };

  for (const p of pairs) {
    const { espn } = p, g = watchGame(state, { slug: p.pm.slug, sport: p.sport, espnId: espn.id, start: espn.date, home: espn.home.short, away: espn.away.short, homeIdx: p.homeIdx, feeRate: p.pm.feeRate, accepting: p.pm.accepting });
    if (g.status !== "watch" || espn.state === "post") continue;
    if (/POSTPONED|CANCELED/.test(espn.name)) continue;
    const phase = espn.state === "in" ? "live" : Date.parse(espn.date) > Date.now() ? "pre" : "wait"; // past the listed tip but not live yet: no trades
    if (phase === "wait" || espn.name === "STATUS_DELAYED") { if (g.resting) g.resting = null; continue; }
    const ctx = { now: Date.now(), phase, period: espn.period, clock: espn.clock, margin: espn.home.score - espn.away.score, line: lines.get(p.pm.slug), dhr: p.sport === "cbb" ? dhr.get(espn.id) ?? null : null, espn: espnModel.get(`${p.sport}:${espn.id}`)?.p ?? null, book: bookHome(espn.odds), books: { home: bookFor(p, "home"), away: bookFor(p, "away") } };
    for (const e of step(state, g, ctx)) {
      await ledger(e);
      if (e.type === "fill") log(`fill ${g.away} at ${g.home}: ${e.fill.strat} ${g[e.fill.side]} $${e.fill.cost} @ ${e.fill.price}`);
      // Bets made during a game get their own alert; pregame fills are named in the "Game on" alert at the tip.
      if (e.type === "fill" && phase === "live") notify(`bet:${g.slug}:${g.fills.length}`, `Bot bet $${e.fill.cost.toFixed(2)} on ${g[e.fill.side]}`, `${g.away} ${espn.away.score}, ${g.home} ${espn.home.score}. ${betText(g)}. ${whyShort(g, e.fill)}`);
    }
    if (phase === "live" && p.sport === "cbb") for (const a of liveAlerts(espn, g.tipFair, g.spent, betText(g))) notify(a.key, a.title, a.body);
    // Other sports get only the "Game on" alert: the close-game and upset alerts are tuned to 40-minute basketball.
    else if (phase === "live" && g.spent > 0) notify(`tip:${p.sport}:${espn.id}`, "Game on", `${g.away} at ${g.home} (${SPORTS[p.sport].short}). Bot has $${g.spent.toFixed(2)} in: ${betText(g)}.`);
  }

  // Shouts and the parlay of the day.
  const legs = pairs.filter(p => p.espn.state === "pre" && p.sport === "cbb").flatMap(p => legsFor(gameMarkets(p), lines.get(p.pm.slug), t => books.get(t)));
  last.legs = legs;
  const soon = legs.filter(l => Date.parse(l.start) - now < 12 * 3600e3);
  const { fresh, parlay } = shout(state, soon, Date.now(), etDay(now));
  for (const s of fresh) { await ledger({ type: "shout", shout: s }); notify(`shout:${s.id}`, "Shout (unproven edge)", `${legText(s)} ${priceText(s.american)} at DraftKings. Polymarket fair ${Math.round(s.fair * 100)}%, claimed edge ${(s.ev * 100).toFixed(1)}%, expect about ${(s.keep * 100).toFixed(1)}%.`); }
  if (parlay) { await ledger({ type: "parlay", parlay }); notify(`parlay:${parlay.day}`, "Parlay of the day (unproven edge)", `${parlay.legs.map(l => `${legText(l)} ${priceText(l.american)}`).join(" + ")}. Pays ${parlay.dec.toFixed(2)}x, ${(parlay.prob * 100).toFixed(0)}% by Polymarket.`); }
  for (const s of state.shouts) if (s.closeFair == null && s.result == null && Date.parse(s.start) - now < 5 * 60e3) { const l = legs.find(x => x.id === s.id); if (l?.fair != null) s.closeFair = l.fair; }

  // Finals: grade shouts from the score, pay the bot out only on Polymarket's own settlement.
  for (const ev of events.values()) if (ev.state === "post") {
    if (ev.done && ev.home.score !== ev.away.score) grade(state, ev.id, ev.home.score, ev.away.score);
    else if (/POSTPONED|CANCELED/.test(ev.name)) voidGame(state, ev.id);
  }
  for (const g of Object.values(state.games)) {
    if (g.status !== "watch") continue;
    const ev = eventsBy.get(sportOf(g))?.get(g.espnId), over = ev?.state === "post" || Date.now() - Date.parse(g.start) > 4 * 3600e3;
    if (ev?.state === "post" && ev.done) g.final ??= [ev.home.score, ev.away.score]; // home, away: for the site's game breakdowns
    if (!over || Date.now() - (g.askedAt ?? 0) < 2 * 60e3) continue;
    g.askedAt = Date.now();
    // An untouched game Polymarket never settles (postponed, delisted) is dropped after three days; one with money in it is kept until it pays.
    if (!g.fills.length && Date.now() - Date.parse(g.start) > 3 * 864e5) { delete state.games[g.slug]; continue; }
    const s = await settlement(g.slug);
    if (s) {
      const e = settle(state, g, [s[g.homeIdx], s[1 - g.homeIdx]], Date.now());
      if (e) { await ledger(e); log(`settled ${g.away} at ${g.home}: ${e.pnl >= 0 ? "+" : ""}$${e.pnl.toFixed(2)} on $${e.spent.toFixed(2)}`); if (Math.abs(e.pnl) >= 3) notify(`paid:${g.slug}`, e.pnl > 0 ? "Bot won" : "Bot lost", `${g.away} at ${g.home}: ${e.pnl > 0 ? "+" : "-"}$${Math.abs(e.pnl).toFixed(2)} on $${e.spent.toFixed(2)}.`); }
    }
  }

  // Equity curve (every 10 minutes) and a 4 a.m. Eastern summary.
  const byslug = new Map(pairs.map(p => [p.pm.slug, p])), eq = equity(state, (g, side) => (byslug.has(g.slug) ? bookFor(byslug.get(g.slug), side) : null));
  last.equity = eq;
  if (!state.equity.length || now - state.equity.at(-1)[0] > 10 * 60e3) {
    // A silence much longer than the 10-minute sample is time the bot wasn't running (the Mac was off or asleep).
    if (state.equity.length && now - state.equity.at(-1)[0] > OFFLINE_MS) state.offline.push([state.equity.at(-1)[0], now]);
    state.equity.push([now, eq]);
  }
  if (state.equity.length > 6000) state.equity = state.equity.filter((_, i) => i % 2 === 0);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false }).format(new Date(now)));
  const played = Object.values(state.games).filter(g => g.status === "settled" && now - g.settledAt < 24 * 3600e3);
  if (hour >= 4 && hour < 12 && played.length) {
    const t = played.filter(g => g.fills.length), pnl = t.reduce((s, g) => s + g.pnl, 0);
    notify(`day:${etDay(now)}`, `Bot: $${eq.toFixed(2)} (${pnl >= 0 ? "+" : "-"}$${Math.abs(pnl).toFixed(2)} last night)`, `${t.length} of ${played.length} games traded. ${scoreboard(state).slice(1).map(r => `${r.name} ${r.pnl >= 0 ? "+" : ""}${r.pnl.toFixed(2)}`).join(", ")}.`, { priority: true });
  }
  await saveIfNeeded();
  maybePublish();
  const live = pairs.some(p => p.espn.state === "in"), next = Math.min(...pairs.filter(p => p.espn.state === "pre").map(p => Date.parse(p.espn.date)));
  return live ? LIVE_MS : next - Date.now() < 2.2 * 3600e3 ? PRE_MS : IDLE_MS;
}

// The public record for the site's /bot/ page (bot/publish.mjs), every half hour. {"publish": false} in config.json turns it off.
let publishedAt = 0, publishing = false, publishError = null;
// While anything is open (a position, a bid, an order, a shout or a parlay), every 5 minutes, so the Live bets tab keeps up.
const busy = () => Object.values(state.games).some(g => g.status === "watch" && (g.fills.length || g.resting || g.pending)) || state.shouts.some(s => s.result == null) || state.parlays.some(p => p.result == null);
function maybePublish() {
  if (ONCE || config.publish === false || publishing || Date.now() - publishedAt < (busy() ? PUBLISH_LIVE_MS : PUBLISH_MS)) return;
  publishing = true; publishedAt = Date.now();
  const by = new Map(last.pairs.map(p => [p.pm.slug, p]));
  const markOf = (g, side) => { const p = by.get(g.slug); return p ? bookFor(p, side)?.bid ?? null : null; };
  const liveOf = g => { const ev = by.get(g.slug)?.espn; return ev ? { state: ev.state, period: ev.period, clock: ev.clock, hs: ev.home.score, as: ev.away.score } : null; };
  const snap = snapshot(state, { now: Date.now(), lastPass: last.at, equity: last.equity ?? state.cash, markOf, liveOf });
  publish(DIR, snap, config.publishRemote)
    .then(() => { if (publishError) log("publish recovered"); publishError = null; })
    .catch(e => { const m = String(e.stderr || e.message).trim().split("\n")[0]; if (m !== publishError) log(`publish failed: ${m}`); publishError = m; })
    .finally(() => { publishing = false; });
}

function view() {
  const by = new Map(last.pairs.map(p => [p.pm.slug, p]));
  const games = Object.values(state.games).filter(g => g.status === "watch" || Date.now() - g.settledAt < 36 * 3600e3).map(g => {
    const p = by.get(g.slug), ev = p?.espn, fair = p ? pmFair(bookFor(p, "home"), { maxSpread: 0.06, minDepth: 25 }).fair : null;
    return { slug: g.slug, home: g.home, away: g.away, start: g.start, status: g.status, spent: g.spent, pnl: g.pnl, skip: g.skip, result: g.result, resting: g.resting, pending: g.pending?.strat ?? null, fair, liveFair: g.liveFair ?? null, state: ev?.state ?? null, period: ev?.period ?? null, clock: ev?.clock ?? null, hs: ev?.home.score ?? null, as: ev?.away.score ?? null,
      fills: g.fills.map(f => ({ t: f.t, strat: f.strat, side: f.side, price: f.price, shares: f.shares, cost: f.cost, pnl: f.pnl ?? null, left: f.left ?? null })) };
  });
  const sh = state.shouts, gr = sh.filter(s => s.result === "win" || s.result === "loss");
  return { at: last.at, error: last.error, startedAt: state.startedAt, start: state.start, cash: state.cash, equity: last.equity ?? state.cash, twin: state.twinCash, curve: state.equity.slice(-600), board: scoreboard(state), predictors: predictorBoard(state), dhrGames: dhr.size, games,
    shouts: sh.slice(-60).reverse().map(s => ({ ...s, text: legText(s) })), shoutRecord: { graded: gr.length, units: gr.reduce((a, s) => a + s.profit, 0), closed: sh.filter(s => s.closeFair != null).length, clv: (() => { const c = sh.filter(s => s.closeFair != null); return c.length ? c.reduce((a, s) => a + s.closeFair * s.dec - 1, 0) / c.length : null; })() },
    parlays: state.parlays.slice(-20).reverse().map(p => ({ ...p, legs: p.legs.map(l => ({ text: legText(l), american: l.american, result: l.result ?? null })) })) };
}

const server = createServer(async (req, res) => {
  // Loopback only, GET only, and only our own host name (a web page must not read this through DNS tricks).
  if (req.method !== "GET" || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "")) { res.writeHead(403).end(); return; }
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/api") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(view())); return; }
  if (path === "/" ) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:" }).end(await readFile(join(HERE, "dashboard.html"))); return; }
  res.writeHead(404).end();
});
if (!ONCE) server.on("error", e => { log(`dashboard: ${e.message}`); if (e.code === "EADDRINUSE") process.exit(1); }).listen(PORT, "127.0.0.1", () => log(`dashboard http://127.0.0.1:${PORT}`));

// Staying up on a Mac: hold a no-sleep assertion while on the charger (caffeinate -s, released when this process exits; no
// sudo, and on battery the Mac sleeps as usual), and warn when the battery is low, since a dead battery stops the bot.
// {"caffeinate": false} in config.json turns the assertion off. On Linux (the Pi) neither applies.
if (process.platform === "darwin" && !ONCE && config.caffeinate !== false) spawn("/usr/bin/caffeinate", ["-s", "-w", String(process.pid)], { stdio: "ignore" }).on("error", e => log(`caffeinate: ${e.message}`));
let batteryAt = 0;
function checkBattery() {
  if (process.platform !== "darwin" || Date.now() - batteryAt < 10 * 60e3) return;
  batteryAt = Date.now();
  execFile("/usr/bin/pmset", ["-g", "batt"], (err, out) => {
    if (err || !/Battery Power/.test(out)) return;
    const pct = Number(/(\d+)%/.exec(out)?.[1]);
    if (pct <= 25) notify(`battery:${etDay(Date.now())}:${pct <= 10 ? "low" : "warn"}`, `Bot: Mac battery at ${pct}%`, "Plug the Mac in. The paper bot stops when the battery runs out.", { priority: true });
  });
}

let fails = 0, stop = false;
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, async () => { stop = true; await save().catch(() => {}); process.exit(0); });
log(`start: cash $${state.cash.toFixed(2)}, ${Object.keys(state.games).length} games on file`);
while (!stop) {
  let wait = PRE_MS;
  checkBattery();
  try { wait = await pass(); if (fails) log("recovered"); fails = 0; }
  catch (e) { fails++; last.error = e.message; log(`pass failed (${fails}): ${e.stack ?? e.message}`); if (fails === 10) notify(`down:${etDay(Date.now())}`, "Bot can't reach its feeds", e.message, { priority: true }); wait = Math.min(5 * 60e3, 15e3 * fails); }
  if (ONCE) { log(`equity $${(last.equity ?? state.cash).toFixed(2)}, pairs ${last.pairs.length}, legs ${last.legs.length}`); process.exit(0); }
  await sleep(wait);
}
