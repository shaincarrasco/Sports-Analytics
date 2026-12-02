// Research data for docs/parlay-advisor.md: every closed 2026-27 college moneyline on Polymarket with minute
// prices around the game, joined to the paper-bet ledger (DHR walk-forward prediction, DraftKings line, final
// score) and to ESPN's play-by-play with wall-clock times. Read-only public endpoints. Resumable.
// Output: ~/.hoops-bot/research/{events,joined}.json and plays/<espnId>.json
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const OUT = join(homedir(), ".hoops-bot/research");
const GAMMA = "https://gamma-api.polymarket.com", CLOB = "https://clob.polymarket.com";
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball";
const CBB_SERIES = 10470, FROM = "2026-11-01";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = async (p, f) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return f; } };
const exists = async p => { try { await access(p); return true; } catch { return false; } };
async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { "User-Agent": "d1-hoops-analytics" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await sleep(700 * i); }
  }
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
const norm = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const etDay = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(d));

await mkdir(join(OUT, "plays"), { recursive: true });

// 1. Closed events, newest first, until the season's first day.
let events = await readJson(join(OUT, "events.json"), null);
if (!events) {
  events = [];
  for (let offset = 0; ; offset += 50) {
    const page = await get(`${GAMMA}/events?series_id=${CBB_SERIES}&closed=true&limit=50&offset=${offset}&order=startTime&ascending=false`);
    if (!page.length) break;
    for (const e of page) {
      const m = e.markets.find(x => x.sportsMarketType === "moneyline");
      if (!m || !e.startTime || e.startTime < FROM) continue;
      events.push({ slug: e.slug, start: e.startTime, end: e.finishedTimestamp ?? null, teams: JSON.parse(m.outcomes), tokens: JSON.parse(m.clobTokenIds), result: JSON.parse(m.outcomePrices).map(Number), volume: Number(m.volume ?? 0), score: e.score ?? null });
    }
    console.log("events", offset, events.length, page.at(-1).startTime);
    if (page.at(-1).startTime < FROM) break;
  }
  await writeFile(join(OUT, "events.json"), JSON.stringify(events));
}

// 2. Join to the ledger on Eastern day + both team names.
const dir = JSON.parse(await readFile("public/data/team-directory.json", "utf8")).teams;
const idByDisplay = new Map(dir.map(t => [norm(t.displayName), String(t.id)]));
const idByLoc = new Map(dir.map(t => [norm(t.location || t.displayName), String(t.id)]));
const ledger = { ...JSON.parse(await readFile(".cache/paper-bets-backfill-2027.json", "utf8")).entries, ...JSON.parse(await readFile(".cache/paper-bets-2027.json", "utf8")).entries };
const byTeamDay = new Map();
for (const x of Object.values(ledger)) for (const n of [x.home, x.away]) { const id = idByLoc.get(norm(n)); if (id) byTeamDay.set(`${x.day}:${id}`, x); }
const joined = []; let unmatched = 0;
for (const e of events) {
  const ids = e.teams.map(t => idByDisplay.get(norm(t)) ?? null), day = etDay(e.start);
  const x = ids.map(id => id && byTeamDay.get(`${day}:${id}`)).find(Boolean);
  if (!x || x.status !== "settled" || !x.result) { unmatched++; continue; }
  const homeId = idByLoc.get(norm(x.home)) ?? null, awayId = idByLoc.get(norm(x.away)) ?? null;
  const h = homeId && ids.indexOf(homeId) >= 0 ? ids.indexOf(homeId) : awayId && ids.indexOf(awayId) >= 0 ? 1 - ids.indexOf(awayId) : -1;
  if (h < 0) { unmatched++; continue; }
  // Both sides must agree when both are known; a double-header pairing mismatch would poison the join.
  if (homeId && awayId && ids[0] && ids[1] && !(ids.includes(homeId) && ids.includes(awayId))) { unmatched++; continue; }
  joined.push({ slug: e.slug, day, start: e.start, espnId: x.espnEventId, homeName: x.home, awayName: x.away, neutral: x.neutralSite, homeToken: e.tokens[h], homeWon: e.result[h] > 0.5 ? 1 : 0, settledHalf: e.result[h] === 0.5, volume: e.volume, score: x.result, line: x.line, closing: x.closing ?? null, model: x.model });
}
console.log(`events ${events.length}, joined ${joined.length}, unmatched ${unmatched}`);
const conflicts = joined.filter(j => !j.settledHalf && (j.score.homeScore > j.score.awayScore ? 1 : 0) !== j.homeWon);
console.log("outcome conflicts (dropped):", conflicts.length, conflicts.slice(0, 3).map(c => c.slug));
const good = joined.filter(j => !j.settledHalf && !conflicts.includes(j));

// 3. Minute prices: tip - 60 min to tip + 180 min.
const prior = new Map((await readJson(join(OUT, "joined.json"), [])).map(j => [j.slug, j.hist]));
let n = 0;
await pool(good, 8, async j => {
  j.hist = prior.get(j.slug) ?? null;
  if (!j.hist) {
    const t = Math.floor(Date.parse(j.start) / 1000);
    try { j.hist = (await get(`${CLOB}/prices-history?market=${j.homeToken}&startTs=${t - 3600}&endTs=${t + 10800}&fidelity=1`)).history.map(p => [p.t, p.p]); } catch { j.hist = []; }
  }
  if (++n % 200 === 0) console.log("prices", n);
});
await writeFile(join(OUT, "joined.json"), JSON.stringify(good));

// 4. Play-by-play with wall-clock (score after each scoring play), one small file per game.
n = 0;
await pool(good, 5, async j => {
  const p = join(OUT, "plays", `${j.espnId}.json`);
  if (!j.espnId || await exists(p)) return;
  try {
    const s = await get(`${ESPN}/summary?event=${j.espnId}`);
    const comp = s.header?.competitions?.[0];
    const plays = (s.plays ?? []).filter(x => x.wallclock).map(x => [Math.floor(Date.parse(x.wallclock) / 1000), x.period?.number, x.clock?.displayValue, x.homeScore, x.awayScore]);
    await writeFile(p, JSON.stringify({ homeName: comp?.competitors?.find(c => c.homeAway === "home")?.team?.location ?? null, homeScore: comp?.competitors?.find(c => c.homeAway === "home")?.score ?? null, plays }));
  } catch (e) { console.warn("plays", j.espnId, e.message); }
  if (++n % 100 === 0) console.log("plays", n);
});
console.log("done");
