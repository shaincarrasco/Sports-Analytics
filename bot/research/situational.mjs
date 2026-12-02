// Round 3 rows (docs/parlay-advisor.md): every priced game from features.json.gz plus both teams' schedule and situation
// factors, built with scripts/lib/situational.mjs from all of each team's earlier games (priced or not, D-I or not).
// node bot/research/situational.mjs 2025-11-03   →  situational.json.gz in that season folder
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { FACTORS, gameFactors } from "../../scripts/lib/situational.mjs";

const [FROM, PRIOR] = process.argv.slice(2), DIR = join(homedir(), `.hoops-bot/research/season-${FROM}`);
const gz = async f => JSON.parse(gunzipSync(await readFile(join(DIR, f))));
const games = Object.values(await gz("games.json.gz")).filter(g => Number.isFinite(g.hs) && Number.isFinite(g.as) && g.hs !== g.as).sort((a, b) => a.date.localeCompare(b.date));
const dhr = await gz("dhr-all.json.gz"), rows = await gz("features.json.gz");
const conf = new Map(); // ESPN id → conference, via the prior season's ratings file (as build-features.mjs maps teams)
if (PRIOR) { const nrm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, ""), ALIAS = { lsuneworleans: "neworleans", stthomas: "stthomasminnesota" };
  const by = new Map(JSON.parse(await readFile(`public/data/history/${PRIOR}.json`, "utf8")).teams.map(t => [nrm(t.team), t.conf]));
  for (const t of JSON.parse(await readFile("public/data/team-directory.json", "utf8")).teams) { const c = by.get(nrm(t.location)) ?? by.get(nrm(t.displayName)) ?? by.get(ALIAS[nrm(t.location)] ?? ""); if (c) conf.set(String(t.id), c); } }
const names = new Map(JSON.parse(await readFile("public/data/team-directory.json", "utf8")).teams.map(t => [String(t.id), t.location]));

const past = new Map(), push = (id, g) => (past.get(id) ?? past.set(id, []).get(id)).push(g);
for (const g of games) {
  const p = dhr[g.id] ?? null, site = g.neutral ? "neutral" : "home";
  push(g.home, { day: g.day, site, margin: g.hs - g.as, expMargin: p?.[0] ?? null, expWp: p?.[1] ?? null });
  push(g.away, { day: g.day, site: g.neutral ? "neutral" : "away", margin: g.as - g.hs, expMargin: p ? -p[0] : null, expWp: p ? 1 - p[1] : null });
}
const byId = new Map(games.map(g => [g.id, g]));
const out = [];
for (const r of rows) {
  const g = byId.get(r.id); if (!g) continue;
  const f = gameFactors({ homePast: past.get(g.home) ?? [], awayPast: past.get(g.away) ?? [], day: g.day, neutral: !!g.neutral, homeName: names.get(g.home) });
  out.push({ id: r.id, day: r.day, y: r.y, margin: r.margin, pm: r.pm, dhrMargin: r.dhr[0], dhrWp: r.dhr[1], n: Math.min(f.home.games, f.away.games), x: f.x, homeConf: conf.get(g.home) ?? null, awayConf: conf.get(g.away) ?? null });
}
await writeFile(join(DIR, "situational.json.gz"), gzipSync(JSON.stringify({ factors: FACTORS, rows: out })));
const mean = i => out.reduce((s, r) => s + Math.abs(r.x[i]), 0) / out.length, nz = i => out.filter(r => r.x[i] !== 0).length;
console.log(`${FROM}: ${out.length} rows of ${rows.length}`);
for (const [i, k] of FACTORS.entries()) console.log(`  ${k.padEnd(10)} nonzero ${String(nz(i)).padStart(5)}  mean |x| ${mean(i).toFixed(2)}`);
