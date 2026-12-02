// T11 (docs/parlay-advisor.md): tune DHR's settings on 2025-26, score the winner once on 2026-27. node bot/research/tune-dhr.mjs
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { NON_D1, fit, predict, rating } from "../../scripts/lib/rating-model.mjs";
const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const dir = JSON.parse(await readFile("public/data/team-directory.json", "utf8")).teams;
async function season(from, priorFile) {
  const games = Object.values(JSON.parse(gunzipSync(await readFile(join(homedir(), `.hoops-bot/research/season-${from}/games.json.gz`))))).filter(g => g.hs !== g.as && Number.isFinite(g.hs)).sort((a, b) => a.date.localeCompare(b.date));
  const prior = JSON.parse(await readFile(`public/data/history/${priorFile}.json`, "utf8")).teams.filter(t => Number.isFinite(t.o)), by = new Map(prior.map(t => [norm(t.team), t]));
  const mO = prior.reduce((s, t) => s + t.o, 0) / prior.length, mD = prior.reduce((s, t) => s + t.d, 0) / prior.length, info = new Map();
  for (const t of dir) { const r = by.get(norm(t.location)) ?? by.get(norm(t.displayName)); if (r) info.set(String(t.id), { conf: r.conf, O: r.o - mO, D: r.d - mD }); }
  const d1 = id => info.has(id), nd = id => (d1(id) ? id : NON_D1), po = b => { const f = x => (x && Number.isFinite(x.fga) && Number.isFinite(x.tov) && Number.isFinite(x.fta) ? x.fga - (x.orb ?? 0) + x.tov + 0.475 * x.fta : null), h = f(b?.home), a = f(b?.away); return h && a ? (h + a) / 2 : null; };
  const rows = games.filter(g => d1(g.home) || d1(g.away)).map(g => { const p = po(g.box); return { gameId: g.id, day: g.day, h: g.home, a: g.away, homeId: nd(g.home), awayId: nd(g.away), homeConf: info.get(g.home)?.conf ?? null, awayConf: info.get(g.away)?.conf ?? null, neutral: !!g.neutral, homePts: g.hs, awayPts: g.as, poss: p ?? 69, minutes: Math.max(40, 40 + 5 * Math.max(0, (g.plays?.at(-1)?.[2] ?? 2) - 2)), weight: (d1(g.home) && d1(g.away) ? 1 : 0.5) * (p ? 1 : 0.5) }; });
  return { rows, d1, seasonPrior: new Map([...info].map(([k, v]) => [k, { O: v.O, D: v.D }])), days: [...new Set(rows.map(r => r.day))].sort() };
}
/** Per-game log loss, walk-forward. The first day has no model yet, so it is skipped for every setting alike. */
function run(S, opt) {
  const out = []; let warm;
  for (const day of S.days) {
    const past = S.rows.filter(g => g.day < day); if (!past.length) continue;
    const m = (warm = fit(past, { warm, seasonPrior: S.seasonPrior, tolerance: 1e-5, ...opt }));
    for (const g of S.rows) if (g.day === day && S.d1(g.h) && S.d1(g.a)) { const p = Math.min(0.995, Math.max(0.005, predict(m, rating(m, g.h, true), rating(m, g.a, true), g.neutral).homeWinProb)); out.push([day, -Math.log(g.homePts > g.awayPts ? p : 1 - p)]); }
  }
  return out;
}
const mean = x => x.reduce((s, v) => s + v[1], 0) / x.length;
const tr = await season("2025-11-03", "2025"), te = await season("2026-11-01", "2026");
const GRID = { seasonPriorWeight: [5, 3, 8, 12], seasonRegression: [0.8, 0.6, 0.7, 0.9, 1], gameSigma: [10.5, 9.5, 10, 11, 11.5], netSigmaPer100: [15.7, 12, 19], homeEdgePrior: [4.7, 4, 5.4] };
let best = {}, score = mean(run(tr, {})); console.log("published settings, 2025-26:", score.toFixed(4));
for (let pass = 0; pass < 2; pass++) for (const [k, vs] of Object.entries(GRID)) for (const v of vs) { const o = { ...best, [k]: v }, s = mean(run(tr, o)); if (s < score - 1e-5) { score = s; best = o; } }
console.log("tuned on 2025-26:", JSON.stringify(best), score.toFixed(4));
const a = run(te, {}), b = run(te, best), days = [...new Set(a.map(x => x[0]))], per = days.map(d => a.map((x, i) => [x[0], x[1] - b[i][1]]).filter(x => x[0] === d).map(x => x[1]));
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), ms = [];
for (let i = 0; i < 4000; i++) { let s = 0, n = 0; for (let k = 0; k < days.length; k++) { const p = per[Math.floor(rnd() * days.length)]; s += p.reduce((x, y) => x + y, 0); n += p.length; } ms.push(s / n); }
ms.sort((x, y) => x - y); console.log(`2026-27: published ${mean(a).toFixed(4)}, tuned ${mean(b).toFixed(4)}, gain ${(mean(a) - mean(b)).toFixed(4)} (${ms[100].toFixed(4)} to ${ms[3900].toFixed(4)}), ${a.length} games`);
