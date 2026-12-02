// public/data/app/edges.json: which Polymarket market belongs to which game (next 36 hours), for the parlay page.
// Only identities and token ids are baked in. Prices, odds and scores are read live in the browser, so an hourly build is fresh enough.
// Never fails the build: without Polymarket the file says so and the page explains.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { books, compactScoreboard, getJson, openGames, pairGames } from "./lib/polymarket.mjs";
import { gameMarkets, parseEspnLine } from "./lib/legs.mjs";

const OUT = "public/data/app/edges.json", HOURS = 36, NEAR = 3; // ladder rungs kept: within 3 points of the posted number
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard";
const etDay = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
let out = { updated: new Date().toISOString(), error: null, games: [] };
try {
  const now = Date.now(), pm = await openGames(now + HOURS * 3600e3), events = new Map();
  for (const d of new Set([0, 24, 36].map(h => etDay(now + h * 3600e3)))) for (const ev of compactScoreboard(await getJson(`${ESPN}?dates=${d.replaceAll("-", "")}&groups=50&limit=400`))) events.set(ev.id, ev);
  const teams = JSON.parse(await readFile("public/data/app/teams.json", "utf8").catch(() => "[]")), slug = new Map(teams.filter(t => t.espnId).map(t => [String(t.espnId), t.slug]));
  const side = s => ({ id: s.id, name: s.short, slug: slug.get(s.id) ?? null });
  for (const { pm: g, espn, homeIdx } of pairGames(pm.filter(g => !g.closed), [...events.values()])) {
    if (espn.state === "post") continue;
    const line = parseEspnLine(espn.odds), m = gameMarkets({ pm: g, espn, homeIdx });
    const near = (l, at) => at != null && Math.abs(l - at) <= NEAR;
    out.games.push({ ...m, day: etDay(espn.date), home: side(espn.home), away: side(espn.away), spreads: m.spreads.filter(s => near(s.line, line?.spread)), totals: m.totals.filter(t => near(t.line, line?.total)) });
  }
  // Depth at build time: the browser reads light best-price quotes, which don't show how little may be behind them.
  const all = await books(out.games.flatMap(g => [g.ml, ...g.spreads.map(s => s.token), ...g.totals.map(t => t.token)]));
  for (const g of out.games) g.usd = Object.fromEntries([g.ml, ...g.spreads.map(s => s.token), ...g.totals.map(t => t.token)].map(t => { const b = all.get(t); return [t, b ? Math.round(Math.min(b.bidUsd, b.askUsd)) : 0]; }));
  console.log(`[edges] ${out.games.length} of ${pm.length} Polymarket games paired`);
} catch (e) { out.error = e.message; console.warn(`[edges] skipped: ${e.message}`); }
await mkdir("public/data/app", { recursive: true });
await writeFile(OUT, JSON.stringify(out));
