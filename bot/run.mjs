#!/usr/bin/env node
// Paper bot loop. Reads Polymarket books and ESPN scores, feeds bot/engine.mjs, keeps state in ~/.hoops-bot, sends alerts,
// serves a dashboard on http://127.0.0.1:4790 (read-only apart from its Settings, bot/server.mjs). Paper only: it holds no
// keys and has no order code. Since 2026-12-13: tennis (Polymarket's ATP and WTA matches, paired with Deuce's published
// forecasts, bot/tennis.mjs) and rules (bot/rules.mjs) re-read from config.json whenever it changes (bot/config.mjs).
// node bot/run.mjs            run forever          node bot/run.mjs --once     one pass, then exit
// HOOPS_BOT_DIR / HOOPS_BOT_PORT override the data folder and port.
import { execFile, spawn } from "node:child_process";
import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { books as fetchBooks, compactScoreboard, getJson, openGames, pairGames, settlement } from "../scripts/lib/polymarket.mjs";
import { gameMarkets, legText, legsFor, liveAlerts, parseEspnLine, priceText, tokensFor } from "../scripts/lib/legs.mjs";
import { pmFair } from "../scripts/lib/edge.mjs";
import { equity, newState, predictorBoard, riding, scoreboard, settle, step, watchGame } from "./engine.mjs";
import { grade, shout, voidGame } from "./picks.mjs";
import { makeNotifier } from "./notify.mjs";
import { publish, snapshot } from "./publish.mjs";
import { betText, whyShort } from "./why.mjs";
import { SPORTS, bookHome, espnPredictor, gameName, scoreboardUrls, sportOf, summaryUrl } from "./sports.mjs";
import { backfill } from "./learner.mjs";
import { coverage, deuceAsOf, deuceGeneratedAt, deuceMatches, deuceStale, fetchDeuce, openTennis, pairTennis, tennisState } from "./tennis.mjs";
import { watchConfig, writeRules } from "./config.mjs";
import { DEFAULT_RULES, FIELDS, STRATEGY_INFO, gate, settledToday } from "./rules.mjs";
import { startServer } from "./server.mjs";
import { settleAction, settleQueue } from "./settling.mjs";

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
// config.json is re-read whenever it changes (no restart): its rules, and every other key in this same object.
const config = {};
const ledger = row => { dirty = true; return appendFile(join(DIR, "ledger.jsonl"), JSON.stringify({ t: new Date().toISOString(), ...row }) + "\n"); };
const settings = watchConfig({ dir: DIR, config, state, ledger, log });
try { await settings.check(); }
catch (e) {
  if (e.code !== "CONFIG") throw e;
  // A broken config.json at startup: refuse to run rather than guess, say so in the log and (on a Mac) once per edit as a banner.
  log(`NOT STARTING: ${e.message}`);
  const mark = join(DIR, ".config-error"), sig = String((await stat(join(DIR, "config.json")).catch(() => ({ mtimeMs: 0 }))).mtimeMs);
  if (process.platform === "darwin" && (await readFile(mark, "utf8").catch(() => "")) !== sig) {
    await writeFile(mark, sig).catch(() => {});
    await new Promise(r => execFile("/usr/bin/osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", "Paper bot not started", e.message.slice(0, 220)], () => r()));
  }
  process.exit(1);
}
// Ledgers from before outages were recorded: find them once in the balance samples, while those are still 10 minutes apart.
if (!state.offline) { state.offline = []; for (let i = 1; i < state.equity.length; i++) if (state.equity[i][0] - state.equity[i - 1][0] > OFFLINE_MS) state.offline.push([state.equity[i - 1][0], state.equity[i][0]]); }
// Tapping a phone push opens the site's bot page, whose first tab lists every open bet with its payout and reason.
// A --once pass (a dry run) only logs what it would have sent.
const notify = ONCE ? (key, title, body) => { log(`notify (not sent, --once): ${title} | ${body}`); return false; } : makeNotifier({ state, config, log, click: `${config.site ?? "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops"}/bot/` });
const save = async () => { const tmp = `${STATE}.tmp`; await writeFile(tmp, JSON.stringify(state)); await rename(tmp, STATE); };
var dirty = true, savedAt = 0; // var: the ledger above marks the state dirty before this line runs
const saveIfNeeded = async () => { if (!dirty && Date.now() - savedAt < 2 * 60e3) return; dirty = false; savedAt = Date.now(); await save(); };

// DHR's pregame number comes from the published site (two games files a day); a missing file just leaves DHR out.
const SITE = config.site ?? "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops";
// Deuce's tennis forecasts come from the same site's tennis app, at most every 20 minutes (CI refreshes it hourly). A failed
// fetch keeps the last good copy; with none, every tennis match is watched but not bet ("no Deuce forecast").
const ROOT = config.siteRoot ?? SITE.replace(/\/d1-hoops\/?$/, "");
let deuce = [], deuceAt = 0, deuceError = null, deuceMade = null;
async function loadDeuce(now) {
  if (now - deuceAt < 20 * 60e3) return;
  deuceAt = now;
  try { const { file, lastModified } = await fetchDeuce(`${ROOT}/tennis/data/app/predictions.json`); deuce = deuceMatches(file); deuceMade = deuceAsOf(deuceGeneratedAt(file), lastModified); if (deuceError) log("Deuce feed back"); deuceError = null; }
  catch (e) { if (e.message !== deuceError) log(`Deuce feed failed (${e.message}); keeping ${deuce.length} matches`); deuceError = e.message; }
}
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
// A pair is a Polymarket game with ESPN's event, or (tennis) with Deuce's match or none: espn is null for tennis.
const stateOf = (p, now = Date.now()) => (p.espn ? p.espn.state : tennisState(p, now));
const startOf = p => (p.espn ? p.espn.date : p.pm.start ?? p.deuce?.date);

async function pass() {
  await settings.check(); // config.json changed? (one stat when it hasn't)
  const now = Date.now();
  if (now - pmAt > REFRESH_PM_MS) {
    // Every sport's open games. Men's college basketball must load; another sport failing just sits this round out.
    const next = [];
    for (const [sport, sp] of Object.entries(SPORTS)) {
      if (sport === "tennis") continue;
      try { for (const g of await openGames(now + WINDOW_MS, sp.series)) next.push({ ...g, sport }); }
      catch (e) { if (sport === "cbb") throw e; log(`${sport}: Polymarket list failed (${e.message})`); }
    }
    const t = await openTennis(now + WINDOW_MS);
    for (const e of t.errors) log(`tennis: Polymarket list failed (${e})`);
    for (const g of t.games) next.push({ ...g, sport: "tennis" });
    pm = next; pmAt = now;
  }
  await loadDeuce(now);
  const days = [...new Set([etDay(now - 6 * 3600e3), etDay(now), etDay(now + 12 * 3600e3)])];
  if (now - dhrAt > 60 * 60e3) { dhrAt = now; await loadDhr(days); }
  // Scores for each sport with something to watch (open Polymarket games or bot money still out).
  const eventsBy = new Map(), held = new Set(Object.values(state.games).filter(g => g.status === "watch").map(sportOf));
  for (const sport of Object.keys(SPORTS)) {
    if (!SPORTS[sport].espn || (!held.has(sport) && !pm.some(g => g.sport === sport))) continue; // tennis has no scoreboard
    const m = new Map();
    for (const d of days) for (const url of scoreboardUrls(sport, d)) {
      try { for (const ev of compactScoreboard(await getJson(url))) m.set(ev.id, ev); }
      catch (e) { if (sport === "cbb") throw e; }
    }
    eventsBy.set(sport, m);
  }
  const events = eventsBy.get("cbb") ?? new Map();
  // Games the bot already holds stay paired even after Polymarket drops them from the open list.
  // Polymarket leaves some finished tennis markets open for days: a match 6 hours past its start that the bot doesn't hold
  // is left out (bot/settling.mjs drops such untouched matches, so this keeps them from coming back).
  const tennis = pairTennis(pm.filter(g => g.sport === "tennis" && !g.closed && !(now - Date.parse(g.start) > 6 * 3600e3 && !state.games[g.slug])), deuce).map(p => ({ ...p, espn: null, sport: "tennis" }));
  if (tennis.length || !state.tennisCoverage) state.tennisCoverage = { ...coverage(tennis.filter(p => tennisState(p, now) !== "post")), at: now };
  const pairs = [...[...eventsBy].flatMap(([sport, m]) => pairGames(pm.filter(g => g.sport === sport && !g.closed), [...m.values()]).map(p => ({ ...p, sport }))), ...tennis].filter(p => stateOf(p, now) !== "post" || state.games[p.pm.slug]);
  await loadEspnModel(pairs.filter(p => p.espn), now);
  const lines = new Map(pairs.map(p => [p.pm.slug, p.espn?.state === "pre" && p.sport === "cbb" ? parseEspnLine(p.espn.odds) : null]));
  const tokens = [...new Set(pairs.filter(p => stateOf(p, now) !== "post").flatMap(p => [...p.pm.tokens, ...(p.espn ? tokensFor(gameMarkets(p), lines.get(p.pm.slug)) : [])]))];
  const books = tokens.length ? await fetchBooks(tokens) : new Map();
  last = { ...last, pairs, books, at: Date.now(), error: null };

  // The rules in force (re-read above if config.json changed) and whether they stop new bets right now.
  const rules = settings.current(), stop = gate(state, rules.rules, now);
  if (stop?.kind === "loss") notify(`limit:loss:${etDay(now)}`, "Bot stopped for the day", `Daily loss limit reached: ${stop.reason}. Open bets still settle; new bets start again after midnight Eastern.`);
  if (stop?.kind === "open") notify(`limit:open:${etDay(now)}`, "Bot at its money-riding cap", `${stop.reason}. New bets wait until some of it pays out.`);
  last.stop = stop;
  const block = stop && stop.kind !== "open" ? stop.reason : null; // the cap is checked per order, so bids aren't pulled and re-placed

  for (const p of pairs) {
    const { espn } = p, ps = stateOf(p, now), start = startOf(p);
    const g = espn
      ? watchGame(state, { slug: p.pm.slug, sport: p.sport, espnId: espn.id, start: espn.date, home: espn.home.short, away: espn.away.short, homeIdx: p.homeIdx, feeRate: p.pm.feeRate, accepting: p.pm.accepting })
      : watchGame(state, { slug: p.pm.slug, sport: "tennis", espnId: null, start, home: p.pm.players[p.homeIdx], away: p.pm.players[1 - p.homeIdx], homeIdx: p.homeIdx, feeRate: p.pm.feeRate, accepting: p.pm.accepting, tour: p.pm.tour, tournament: p.pm.tournament });
    // The Sportsbook (docs/sportsbook.md) prices each game from these, in Polymarket's own order; publish.mjs puts them home first.
    if (g.status === "watch") Object.assign(g, { pmTokens: p.pm.tokens, pmOutcomes: p.pm.teams });
    // deuceId stays once paired: Deuce's match leaves the pairing when it starts, and the site's game page still needs its brief.
    if (!espn) Object.assign(g, { deuceId: p.deuce?.id ?? g.deuceId ?? null, level: p.deuce?.level ?? g.level ?? null, lowData: p.deuce ? p.deuce.lowData : null, deuceStatus: p.deuce?.status ?? null, ...(p.deuce?.score ? { score: p.deuce.score } : {}) });
    if (g.status !== "watch" || ps === "post") continue;
    if (espn && /POSTPONED|CANCELED/.test(espn.name)) continue;
    // Past the listed start but not live yet: no trades. Tennis has no live strategies, so a started match just waits.
    const phase = espn ? (espn.state === "in" ? "live" : Date.parse(espn.date) > Date.now() ? "pre" : "wait") : ps === "pre" && Date.parse(start) > Date.now() ? "pre" : "wait";
    if (phase === "wait" || espn?.name === "STATUS_DELAYED") { if (g.resting) g.resting = null; continue; }
    const books2 = { home: bookFor(p, "home"), away: bookFor(p, "away") };
    const ctx = espn
      ? { now: Date.now(), phase, period: espn.period, clock: espn.clock, margin: espn.home.score - espn.away.score, line: lines.get(p.pm.slug), dhr: p.sport === "cbb" ? dhr.get(espn.id) ?? null : null, espn: espnModel.get(`${p.sport}:${espn.id}`)?.p ?? null, book: bookHome(espn.odds), books: books2 }
      : (() => {
        // Deuce older than 3 hours (its generated_at) is neither a forecast nor a reason to bet. A match Polymarket or Deuce
        // shows in play is not a pregame bet, whatever the listed start says.
        const stale = !!p.deuce && deuceStale(deuceMade, now, rules.rules.strategies.deuce.maxAgeHours);
        return { now: Date.now(), phase, period: null, clock: null, margin: null, line: null, dhr: null, espn: null, book: null, deuce: stale ? null : p.deuceHome, lowData: p.deuce?.lowData ?? false, inPlay: !!p.pm.live || p.deuce?.status === "live", noTrade: !p.deuce ? "no Deuce forecast" : stale ? "Deuce forecast is stale" : null, books: books2 };
      })();
    Object.assign(ctx, { rules: rules.rules, rulesVersion: rules.version, block });
    for (const e of step(state, g, ctx)) {
      await ledger(e);
      if (e.type === "fill") log(`fill ${gameName(g)}: ${e.fill.strat} ${g[e.fill.side]} $${e.fill.cost} @ ${e.fill.price}`);
      // Bets made during a game get their own alert; pregame fills are named in the "Game on" alert at the tip.
      if (e.type === "fill" && phase === "live") notify(`bet:${g.slug}:${g.fills.length}`, `Bot bet $${e.fill.cost.toFixed(2)} on ${g[e.fill.side]}`, `${g.away} ${espn.away.score}, ${g.home} ${espn.home.score}. ${betText(g)}. ${whyShort(g, e.fill)}`);
    }
    if (phase === "live" && p.sport === "cbb") for (const a of liveAlerts(espn, g.tipFair, g.spent, betText(g))) notify(a.key, a.title, a.body);
    // Other sports get only the "Game on" alert: the close-game and upset alerts are tuned to 40-minute basketball. Tennis
    // never gets here (no live phase without a score feed).
    else if (phase === "live" && g.spent > 0 && espn) notify(`tip:${p.sport}:${espn.id}`, "Game on", `${g.away} at ${g.home} (${SPORTS[p.sport].short}). Bot has $${g.spent.toFixed(2)} in: ${betText(g)}.`);
  }

  // Shouts and the parlay of the day.
  const legs = pairs.filter(p => p.sport === "cbb" && p.espn?.state === "pre").flatMap(p => legsFor(gameMarkets(p), lines.get(p.pm.slug), t => books.get(t)));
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
  const tennisBy = new Map(tennis.map(p => [p.pm.slug, p])), due = [];
  for (const g of Object.values(state.games)) {
    if (g.status !== "watch") continue;
    let over, signal;
    if (sportOf(g) === "tennis") {
      // No scoreboard: worth asking once Deuce or Polymarket says the match is over, or it has dropped off the open list,
      // or 3 hours after the listed start (start times are only a guide in tennis).
      const p = tennisBy.get(g.slug);
      signal = p ? tennisState(p, now) === "post" : true;
      over = signal || now - Date.parse(g.start) > 3 * 3600e3;
    } else {
      const ev = eventsBy.get(sportOf(g))?.get(g.espnId);
      signal = ev?.state === "post";
      over = signal || Date.now() - Date.parse(g.start) > 4 * 3600e3;
      if (ev?.state === "post" && ev.done) g.final ??= [ev.home.score, ev.away.score]; // home, away: for the site's game breakdowns
    }
    // bot/settling.mjs: how often to ask, at most 10 a pass, and when an untouched game is dropped.
    const act = settleAction(g, { over, signal }, now);
    if (act === "drop") delete state.games[g.slug];
    else if (act === "ask") due.push(g);
  }
  for (const g of settleQueue(due)) {
    g.askedAt = Date.now();
    const s = await settlement(g.slug);
    if (s) {
      const e = settle(state, g, [s[g.homeIdx], s[1 - g.homeIdx]], Date.now());
      if (e) { await ledger(e); log(`settled ${gameName(g)}: ${e.pnl >= 0 ? "+" : ""}$${e.pnl.toFixed(2)} on $${e.spent.toFixed(2)}`); if (Math.abs(e.pnl) >= 3) notify(`paid:${g.slug}`, e.pnl > 0 ? "Bot won" : "Bot lost", `${gameName(g)}: ${e.pnl > 0 ? "+" : "-"}$${Math.abs(e.pnl).toFixed(2)} on $${e.spent.toFixed(2)}.`); }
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
  // Tennis has nothing to do during a match, so only the other sports' live games speed the loop up.
  const live = pairs.some(p => p.espn?.state === "in"), next = Math.min(...pairs.filter(p => stateOf(p, now) === "pre").map(p => Date.parse(startOf(p))));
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
  const snap = snapshot(state, { now: Date.now(), lastPass: last.at, equity: last.equity ?? state.cash, markOf, liveOf, rules: settings.current() });
  publish(DIR, snap, config.publishRemote)
    .then(() => { if (publishError) log("publish recovered"); publishError = null; })
    .catch(e => { const m = String(e.stderr || e.message).trim().split("\n")[0]; if (m !== publishError) log(`publish failed: ${m}`); publishError = m; })
    .finally(() => { publishing = false; });
}

function view() {
  const by = new Map(last.pairs.map(p => [p.pm.slug, p]));
  const games = Object.values(state.games).filter(g => g.status === "watch" || Date.now() - g.settledAt < 36 * 3600e3).map(g => {
    const p = by.get(g.slug), ev = p?.espn, fair = p ? pmFair(bookFor(p, "home"), { maxSpread: 0.06, minDepth: 25 }).fair : null;
    if (!p && g.status === "watch" && sportOf(g) === "tennis" && !g.fills.length) return null; // an unbet match Polymarket dropped
    return { slug: g.slug, sport: sportOf(g), game: gameName(g), home: g.home, away: g.away, start: g.start, status: g.status, spent: g.spent, pnl: g.pnl, skip: g.skip, result: g.result, resting: g.resting, pending: g.pending?.strat ?? null, fair, liveFair: g.liveFair ?? null, state: ev?.state ?? null, period: ev?.period ?? null, clock: ev?.clock ?? null, hs: ev?.home.score ?? null, as: ev?.away.score ?? null,
      fills: g.fills.map(f => ({ t: f.t, strat: f.strat, side: f.side, price: f.price, shares: f.shares, cost: f.cost, pnl: f.pnl ?? null, left: f.left ?? null })) };
  }).filter(Boolean);
  const sh = state.shouts, gr = sh.filter(s => s.result === "win" || s.result === "loss");
  const r = settings.current();
  return { at: last.at, error: last.error, startedAt: state.startedAt, stop: last.stop ?? null, labels: Object.fromEntries(Object.entries(STRATEGY_INFO).map(([k, v]) => [k, v.label])), rulesError: r.error, rulesVersion: r.version, paused: r.rules.paused, tennis: state.tennisCoverage ?? null, deuceError, deuceMade, deuceStale: deuceStale(deuceMade, Date.now(), r.rules.strategies.deuce.maxAgeHours), start: state.start, cash: state.cash, equity: last.equity ?? state.cash, twin: state.twinCash, curve: state.equity.slice(-600), board: scoreboard(state), predictors: predictorBoard(state), dhrGames: dhr.size, games,
    shouts: sh.slice(-60).reverse().map(s => ({ ...s, text: legText(s) })), shoutRecord: { graded: gr.length, units: gr.reduce((a, s) => a + s.profit, 0), closed: sh.filter(s => s.closeFair != null).length, clv: (() => { const c = sh.filter(s => s.closeFair != null); return c.length ? c.reduce((a, s) => a + s.closeFair * s.dec - 1, 0) / c.length : null; })() },
    parlays: state.parlays.slice(-20).reverse().map(p => ({ ...p, legs: p.legs.map(l => ({ text: legText(l), american: l.american, result: l.result ?? null })) })) };
}

// The dashboard and its Settings door (bot/server.mjs): POST /api/rules writes config.json atomically, then the rules are
// re-read at once, logged and in force from the next look.
const rulesView = () => ({ ...settings.current(), defaults: DEFAULT_RULES, fields: FIELDS, strategies: STRATEGY_INFO, log: (state.rulesLog ?? []).slice(-50).reverse(), stop: gate(state, settings.current().rules, Date.now()), today: settledToday(state, Date.now()), riding: Math.round(riding(state) * 100) / 100 });
async function saveRules(rules) {
  await writeRules(DIR, rules);
  const r = await settings.check(true);
  dirty = true; await saveIfNeeded().catch(() => {});
  return { ...settings.current(), diff: r.diff };
}
if (!ONCE) startServer({ html: () => readFile(join(HERE, "dashboard.html")), rulesJs: () => readFile(join(HERE, "rules.mjs")), view, rulesView, saveRules }, PORT, e => { log(`dashboard: ${e.message}`); if (e.code === "EADDRINUSE") process.exit(1); }, () => log(`dashboard http://127.0.0.1:${PORT}`));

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
  if (ONCE) {
    const tp = last.pairs.filter(p => p.sport === "tennis"), why = {};
    for (const p of tp) { const g = state.games[p.pm.slug], k = g?.skip ?? (g?.fills.length ? "bet" : stateOf(p) === "pre" ? "watching" : "started or over"); why[k] = (why[k] ?? 0) + 1; }
    log(`equity $${(last.equity ?? state.cash).toFixed(2)}, pairs ${last.pairs.length}, legs ${last.legs.length}, rules ${settings.current().version}${last.stop ? ` (${last.stop.reason})` : ""}`);
    log(`tennis: ${tp.length} Polymarket matches watched, ${tp.filter(p => p.deuce).length} paired with Deuce (${deuce.length} Deuce matches loaded, as of ${deuceMade ? new Date(deuceMade).toISOString() : "?"}${deuceStale(deuceMade, Date.now(), settings.current().rules.strategies.deuce.maxAgeHours) ? ", STALE" : ""}${deuceError ? `, feed error: ${deuceError}` : ""}); ${Object.entries(why).map(([k, n]) => `${n} ${k}`).join(", ")}`);
    const eligible = tp.filter(p => p.deuce && !p.deuce.lowData && stateOf(p) === "pre" && !deuceStale(deuceMade, Date.now(), settings.current().rules.strategies.deuce.maxAgeHours));
    log(`tennis: ${eligible.length} paired matches the Deuce strategy may bet (fresh forecast, enough past matches, not started)`);
    for (const p of tp.filter(p => p.deuce)) log(`  ${p.pm.tournament}: ${p.pm.players.join(" vs ")} ${p.pm.start} = Deuce ${p.deuce.id} (${p.deuce.p1} vs ${p.deuce.p2}, home ${Math.round(p.deuceHome * 100)}%${p.deuce.lowData ? ", low data" : ""})`);
    process.exit(0);
  }
  await sleep(wait);
}
