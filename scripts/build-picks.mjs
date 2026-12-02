// Game picks with reasons (docs/parlay-advisor.md, round 3) → public/data/app/picks.json, for today and tomorrow (Eastern).
// Per game: DHR's number, both teams' schedule and situation (scripts/lib/situational.mjs, the code the tests used), who is
// out and roughly what it costs, and what each factor measured to be worth. The market price is added live on the page.
// Runs after build-app-data.mjs: node scripts/build-picks.mjs
import { readFile, writeFile } from "node:fs/promises";
import { FACTORS, gameFactors, situationPoints } from "./lib/situational.mjs";

const readJson = async (p, f) => { try { return JSON.parse(await readFile(p, "utf8")); } catch (e) { if (f !== undefined && e.code === "ENOENT") return f; throw e; } };
const etDay = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

const season = await readJson("public/data/games-season-2027.json");
const dhrModel = await readJson("public/data/model-2027.json"), preds = dhrModel.predictions ?? {};
const model = await readJson("scripts/lib/situational-model.json");
const injuries = await readJson("public/data/app/injuries.json", { rows: [] });
const teams = new Map((await readJson("public/data/app/teams.json")).map(t => [t.slug, t]));
const coef = Object.fromEntries(Object.entries(model.points).map(([k, v]) => [k, v.points]));

// Every team's finished games, oldest first, with DHR's walk-forward expectation for each.
const past = new Map(), push = (id, g) => (past.get(id) ?? past.set(id, []).get(id)).push(g);
const finals = (season.games ?? []).filter(g => g.status === "final" && Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore)).sort((a, b) => a.date.localeCompare(b.date));
for (const g of finals) {
  const p = preds[g.id], day = etDay(g.date), m = g.homeScore - g.awayScore;
  push(String(g.homeTeamId), { day, site: g.neutralSite ? "neutral" : "home", margin: m, expMargin: p?.margin ?? null, expWp: p?.homeWinProb ?? null, opp: g.awayTeam });
  push(String(g.awayTeamId), { day, site: g.neutralSite ? "neutral" : "away", margin: -m, expMargin: p ? -p.margin : null, expWp: p ? 1 - p.homeWinProb : null, opp: g.homeTeam });
}
const lastOpp = (id, day) => (past.get(id) ?? []).filter(g => g.day < day).at(-1)?.opp ?? null;

// Who is out. A player who has missed most of the team's games is already priced into its rating, so only the share of
// rated games the player was there for counts. Points per 100 possessions → points per game at the game's pace. Untested estimate.
const OUT = new Set(["out", "season", "missed"]);
const outFor = (slug, tempo) => injuries.rows.filter(r => r.slug === slug && OUT.has(r.state)).map(r => {
  const played = r.gp != null && r.missed != null && r.gp + r.missed > 0 ? r.gp / (r.gp + r.missed) : 1;
  const pts = r.impact?.netLoss ? r.impact.netLoss * (tempo / 100) * played : 0;
  return { name: r.name, pos: r.pos ?? null, status: r.status, sure: r.confidence !== "inferred", mpg: r.impact?.mpg ?? null, missed: r.missed ?? null, points: r1(pts) };
}).sort((a, b) => (b.points ?? 0) - (a.points ?? 0)).slice(0, 4);

// Coaches: who runs each program (ESPN) and how the team has ranked with that coach (our season files back to 2016-17).
// ESPN's season-by-season coach lists are rough: a coach hired in the spring is often filed under the season that just
// ended, and its 2023-24 list names long-retired coaches for some teams. So a single odd season between two with the same
// coach is not a break, the first season ESPN lists is left out of the averages (it may be the predecessor's last), and the
// season before it is the "before" mark (certainly before the coach arrived). Descriptive, not tested as a pick signal.
const coachFile = await readJson("public/data/coaches.json", null);
const hist = new Map();
for (let y = 2017; y <= 2026; y++) { const h = await readJson(`public/data/history/${y}.json`, null); if (h) hist.set(y, new Map(h.teams.filter(t => Number.isFinite(t.rk)).map(t => [String(t.id), { ...t, n: h.teams.length }]))); }
// Ratings in the older season files use different scales, so the carry-over from one season to the next is fitted on
// ranks turned into normal scores; it gives where last season's finish points this season.
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const cdf = z => 0.5 * (1 + erf(z / Math.SQRT2));
const quantile = p => { let lo = -8, hi = 8; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (cdf(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
const zOf = (rk, n) => quantile(1 - (rk - 0.5) / n), rankOf = (z, n) => n * (1 - cdf(z)) + 0.5;
const pairs = [];
for (const [y, m] of hist) { const prev = hist.get(y - 1); if (prev) for (const [id, t] of m) { const p = prev.get(id); if (p) pairs.push([zOf(p.rk, p.n), zOf(t.rk, t.n)]); } }
const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length, my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
const carry = pairs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pairs.reduce((s, p) => s + (p[0] - mx) ** 2, 0), base = my - carry * mx;
const DEPTH = ["First Four", "Round of 64", "Round of 32", "Sweet 16", "Elite 8", "Final Four", "Runner-up", "Champion"];
const teamsOf = new Map(Object.entries(coachFile?.seasons ?? {}).map(([y, m]) => { const c = new Map(); for (const id of Object.values(m)) c.set(id, (c.get(id) ?? 0) + 1); return [Number(y), c]; }));
const nTeams = (await readJson("public/data/app/teams.json")).length;
function coachFor(t) {
  if (!coachFile || !t?.espnId) return null;
  const e = String(t.espnId), id = coachFile.seasons[2027]?.[e], at = y => coachFile.seasons[y]?.[e];
  if (!id) return null;
  let start = 2027;
  for (;;) { if (at(start - 1) === id) start--; else if (start - 2 >= 2017 && at(start - 2) === id) start -= 2; else break; }
  // A coach ESPN lists at two teams in one season was still at the other one.
  while (start < 2027 && (teamsOf.get(start)?.get(id) ?? 0) > 1) start++;
  const own = [...hist.keys()].filter(y => y > start).map(y => [y, hist.get(y).get(String(t.id))]).filter(([, r]) => r);
  const ncaa = own.filter(([, r]) => r.post?.ev === "NCAA").map(([, r]) => r.post.res);
  const before = start > 2017 ? hist.get(start - 1)?.get(String(t.id)) : null, last = hist.get(2026)?.get(String(t.id));
  return { name: coachFile.coaches[id] ?? null, start, capped: start <= 2017, own: own.length,
    avgRank: own.length ? Math.round(own.reduce((s, [, r]) => s + r.rk, 0) / own.length) : null,
    ncaa: ncaa.length, best: ncaa.sort((a, b) => DEPTH.indexOf(b) - DEPTH.indexOf(a))[0] ?? null,
    before: before ? { season: start - 1, rank: before.rk } : null,
    nowVsLast: last && t.rank != null ? Math.round(rankOf(base + carry * zOf(last.rk, last.n), nTeams) - t.rank) : null };
}

const POWER = new Set(["ACC", "Big Ten", "Big 12", "Big East", "SEC"]);
const pick = (o, keys) => (o ? Object.fromEntries(keys.map(k => [k, o[k] ?? null])) : null);
const STYLE = ["efg", "tov", "orb", "ftr", "threeRate", "threePct", "paintShare", "fastBreakShare"];
const side = (s, t) => ({ id: s.id, slug: s.slug, name: s.name, short: s.short, logo: s.logo, rank: s.rank, adjEM: s.adjEM, record: s.record, conf: s.conf,
  oRank: t?.adjORank ?? null, dRank: t?.adjDRank ?? null, streak: t?.streak ?? null, mid: s.conf ? !POWER.has(s.conf) : null,
  style: t ? { tempo: t.adjT ?? null, tRank: t.adjTRank ?? null, off: pick(t.off, STYLE), offRanks: pick(t.offRanks, STYLE), def: pick(t.def, STYLE), defRanks: pick(t.defRanks, STYLE) } : null,
  coach: coachFor(t) });

const now = Date.now(), days = [etDay(now), etDay(now + 864e5)], out = {};
for (const day of days) {
  const file = await readJson(`public/data/app/games/${day}.json`, null);
  if (!file) continue;
  out[day] = file.games.filter(g => g.status !== "final" && g.pred).map(g => {
    const f = gameFactors({ homePast: past.get(g.home.id) ?? [], awayPast: past.get(g.away.id) ?? [], day, neutral: g.neutral, homeName: g.home.name });
    const tempo = g.pred.tempo ?? 68, hOut = outFor(g.home.slug, tempo), aOut = outFor(g.away.slug, tempo);
    const lastNames = { home: lastOpp(g.home.id, day), away: lastOpp(g.away.id, day) };
    return {
      id: g.id, espnId: g.espnId, start: g.date, neutral: g.neutral, venue: g.venue, city: g.city, state: g.state, confGame: g.confGame,
      home: side(g.home, teams.get(g.home.slug)), away: side(g.away, teams.get(g.away.slug)),
      dhr: { wp: g.pred.wp, margin: g.pred.margin },
      situation: { home: { ...f.home, lastOpp: lastNames.home }, away: { ...f.away, lastOpp: lastNames.away } },
      x: f.x, sitPoints: r1(situationPoints(f.x, coef)),
      out: { home: hOut, away: aOut }, outPoints: r1(aOut.reduce((s, p) => s + (p.points ?? 0), 0) - hOut.reduce((s, p) => s + (p.points ?? 0), 0)),
    };
  });
}

const summary = { homeEdge: dhrModel.homeEdgePointsPerGame ?? null, carry: Math.round(carry * 100) / 100, T15: model.T15 ?? null, factors: FACTORS, points: model.points, T12: { gain: model.T12.gain, range: model.T12.range, pass: model.T12.pass }, T13: { gain: model.T13.gain, range: model.T13.range, pass: model.T13.pass }, trainedOn: model.trainedOn, testedOn: model.testedOn, trainGames: model.trainGames, testGames: model.testGames };
await writeFile("public/data/app/picks.json", JSON.stringify({ built: new Date().toISOString(), model: summary, days: out }));
console.log(`[picks] ${Object.entries(out).map(([d, l]) => `${d}: ${l.length} games`).join(", ")}`);
