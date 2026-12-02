// Round 2 data (docs/parlay-advisor.md): every D-I game of one season from ESPN (scores, box, play-by-play with wall clock,
// DraftKings open and close), joined to Polymarket's moneyline and minute prices. Read-only, resumable.
// node bot/research/fetch-season.mjs 2025-11-03 2026-04-07   →  ~/.hoops-bot/research/season-2025-11-03/
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { compactEvent, compactScoreboard, getJson, pairGames } from "../../scripts/lib/polymarket.mjs";

const [FROM, TO] = process.argv.slice(2), OUT = join(homedir(), `.hoops-bot/research/season-${FROM}`);
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball";
await mkdir(OUT, { recursive: true });
const load = async (f, d) => { try { return JSON.parse(gunzipSync(await readFile(join(OUT, f)))); } catch { return d; } };
const save = (f, v) => writeFile(join(OUT, f), gzipSync(JSON.stringify(v)));
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); }
const days = []; for (let t = Date.parse(`${FROM}T12:00:00Z`); t <= Date.parse(`${TO}T12:00:00Z`); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));

// 1. ESPN events, day by day.
let events = await load("events.json.gz", null);
if (!events) {
  events = {};
  await pool(days, 4, async d => { for (const e of compactScoreboard(await getJson(`${ESPN}/scoreboard?dates=${d.replaceAll("-", "")}&groups=50&limit=400`))) if (e.done) events[e.id] = { ...e, day: d, odds: undefined }; });
  await save("events.json.gz", events); console.log("espn events", Object.keys(events).length);
}
// 2. Polymarket events by start-time window (the listing caps its offset).
let pm = await load("pm.json.gz", null);
if (!pm) {
  const bySlug = new Map();
  await pool(days, 4, async d => {
    const a = `${d}T00:00:00Z`, b = new Date(Date.parse(a) + 864e5 + 6 * 3600e3).toISOString();
    for (let off = 0; off < 400; off += 50) {
      const page = await getJson(`https://gamma-api.polymarket.com/events?series_id=10470&closed=true&limit=50&offset=${off}&start_time_min=${a}&start_time_max=${b}&order=startTime&ascending=true`);
      for (const e of page) { const g = compactEvent(e), m = e.markets.find(x => x.sportsMarketType === "moneyline"); if (g) bySlug.set(g.slug, { slug: g.slug, start: g.start, teams: g.teams, tokens: g.tokens, prices: g.prices, volume: Number(m.volume ?? 0) }); }
      if (page.length < 50) break;
    }
  });
  pm = [...bySlug.values()]; await save("pm.json.gz", pm); console.log("polymarket games", pm.length);
}
const pairs = pairGames(pm, Object.values(events)); console.log("paired", pairs.length);
const pairOf = new Map(pairs.map(p => [p.espn.id, p]));

// 3. ESPN summaries: box, odds, scoring plays.
const games = await load("games.json.gz", {});
const todo = Object.values(events).filter(e => !games[e.id]); let n = 0;
const num = v => { const x = Number(v); return Number.isFinite(x) ? x : null; };
const am = v => { const x = v == null ? null : num(String(v).replace(/^EVEN$/i, "100")); return x != null && Math.abs(x) >= 100 ? x : null; };
await pool(todo, 6, async e => {
  try {
    const s = await getJson(`${ESPN}/summary?event=${e.id}`), pc = s.pickcenter?.find(p => /draft/i.test(p.provider?.name ?? "")) ?? s.pickcenter?.[0];
    const box = {};
    for (const t of s.boxscore?.teams ?? []) { const st = Object.fromEntries((t.statistics ?? []).map(x => [x.name, x.displayValue])), two = k => (st[k] ?? "").split("-").map(Number);
      const [fgm, fga] = two("fieldGoalsMade-fieldGoalsAttempted"), [tpm, tpa] = two("threePointFieldGoalsMade-threePointFieldGoalsAttempted"), [ftm, fta] = two("freeThrowsMade-freeThrowsAttempted");
      box[t.homeAway ?? (String(t.team?.id) === e.home.id ? "home" : "away")] = { fgm, fga, tpm, tpa, ftm, fta, orb: num(st.offensiveRebounds), tov: num(st.totalTurnovers ?? st.turnovers) }; }
    const ln = w => ({ spread: num(String(pc?.pointSpread?.home?.[w]?.line ?? "").replace("+", "") || NaN), hml: am(pc?.moneyline?.home?.[w]?.odds), aml: am(pc?.moneyline?.away?.[w]?.odds) });
    const close = ln("close"), open = ln("open");
    if (close.spread == null) close.spread = num(pc?.spread); if (close.hml == null) close.hml = am(pc?.homeTeamOdds?.moneyLine); if (close.aml == null) close.aml = am(pc?.awayTeamOdds?.moneyLine);
    let ph = -1, pa = -1, first = null; const plays = [];
    for (const p of s.plays ?? []) { const w = Math.floor(Date.parse(p.wallclock) / 1000), per = p.period?.number, cd = p.clock?.displayValue ?? ""; if (!w || !per) continue; first = first == null ? w : Math.min(first, w);
      if (p.homeScore === ph && p.awayScore === pa) continue; ph = p.homeScore; pa = p.awayScore;
      const c = cd.includes(":") ? Number(cd.split(":")[0]) * 60 + Number(cd.split(":")[1]) : Number(cd); plays.push([w, per <= 2 ? (2 - per) * 1200 + c : c, per, ph, pa]); }
    games[e.id] = { id: e.id, day: e.day, date: e.date, neutral: e.neutral, home: e.home.id, away: e.away.id, hs: e.home.score, as: e.away.score, period: e.period, box, open, close, book: pc?.provider?.name ?? null, tip: first, last: plays.at(-1)?.[0] ?? null, plays };
  } catch (err) { console.warn(e.id, err.message); }
  if (++n % 500 === 0) { console.log("summaries", n, "of", todo.length); }
});
// 4. Minute prices for the paired games.
const need = Object.values(games).filter(g => pairOf.has(g.id) && !g.hist); n = 0;
await pool(need, 8, async g => {
  const p = pairOf.get(g.id), t = Math.floor(Date.parse(p.pm.start) / 1000);
  try { const h = (await getJson(`https://clob.polymarket.com/prices-history?market=${p.pm.tokens[p.homeIdx]}&startTs=${t - 3600}&endTs=${t + 10800}&fidelity=1`)).history; g.hist = h.map(x => [x.t, x.p]); g.sched = t; g.pmHome = p.pm.prices[p.homeIdx]; g.volume = p.pm.volume; g.slug = p.pm.slug; } catch (err) { console.warn("price", g.id, err.message); }
  if (++n % 500 === 0) console.log("prices", n, "of", need.length);
});
await save("games.json.gz", games);
console.log("done", Object.keys(games).length, "games,", Object.values(games).filter(g => g.hist?.length).length, "with prices");
