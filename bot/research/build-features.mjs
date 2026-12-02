// Round 2 features (docs/parlay-advisor.md): one row per game with everything known 10 minutes before the tip, plus the
// live samples. Ratings are the site's own DHR code, walk-forward, with margins as they were, capped at 30 and capped at 20.
// node bot/research/build-features.mjs 2025-11-03 2025   (season folder, prior-season file)   →  features.json.gz
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { NON_D1, fit, normalCdf, predict, rating } from "../../scripts/lib/rating-model.mjs";
import { devig } from "../../scripts/lib/paper-bets.mjs";

const [FROM, PRIOR] = process.argv.slice(2), DIR = join(homedir(), `.hoops-bot/research/season-${FROM}`);
const games = Object.values(JSON.parse(gunzipSync(await readFile(join(DIR, "games.json.gz"))))).filter(g => g.hs !== g.as && Number.isFinite(g.hs)).sort((a, b) => a.date.localeCompare(b.date));
const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const dir = JSON.parse(await readFile("public/data/team-directory.json", "utf8")).teams, prior = JSON.parse(await readFile(`public/data/history/${PRIOR}.json`, "utf8")).teams;
const ALIAS = { lsuneworleans: "neworleans", stthomas: "stthomasminnesota" };
const byName = new Map(prior.map(t => [norm(t.team), t]));
const info = new Map(); // ESPN id → { conf, O, D }
const ok = prior.filter(t => Number.isFinite(t.o) && Number.isFinite(t.d)), mO = ok.reduce((s, t) => s + t.o, 0) / ok.length, mD = ok.reduce((s, t) => s + t.d, 0) / ok.length;
for (const t of dir) { const r = byName.get(norm(t.location)) ?? byName.get(norm(t.displayName)) ?? byName.get(ALIAS[norm(t.location)] ?? ""); if (r) info.set(String(t.id), { conf: r.conf, O: r.o - mO, D: r.d - mD }); }
const d1 = id => info.has(id), node = id => (d1(id) ? id : NON_D1);
const seasonPrior = new Map([...info].map(([k, v]) => [k, { O: v.O, D: v.D }]));
const poss = b => { const f = x => x && Number.isFinite(x.fga) && Number.isFinite(x.tov) && Number.isFinite(x.fta) ? x.fga - (x.orb ?? 0) + x.tov + 0.475 * x.fta : null; const h = f(b?.home), a = f(b?.away); return h && a ? (h + a) / 2 : null; };
const toFit = (g, cap) => {
  let h = g.hs, a = g.as; const m = h - a;
  if (cap && Math.abs(m) > cap) { const x = ((Math.abs(m) - cap) / 2) * Math.sign(m); h -= x; a += x; }
  const p = poss(g.box); const minutes = g.plays?.length ? Math.max(40, 40 + 5 * Math.max(0, (g.plays.at(-1)[2] ?? 2) - 2)) : 40;
  return { gameId: g.id, day: g.day, homeId: node(g.home), awayId: node(g.away), homeConf: info.get(g.home)?.conf ?? null, awayConf: info.get(g.away)?.conf ?? null, neutral: !!g.neutral, homePts: h, awayPts: a, poss: p ?? 69, minutes, weight: (d1(g.home) && d1(g.away) ? 1 : 0.5) * (p ? 1 : 0.5) };
};
const usable = games.filter(g => d1(g.home) || d1(g.away)), days = [...new Set(usable.map(g => g.day))].sort();
const CAPS = [["dhr", null], ["cap30", 30], ["cap20", 20]], sets = new Map(CAPS.map(([k, c]) => [k, usable.map(g => toFit(g, c))]));
const pred = new Map(), warm = {};
for (const day of days) {
  for (const [k] of CAPS) {
    const past = sets.get(k).filter(g => g.day < day);
    const model = past.length ? fit(past, { warm: warm[k], seasonPrior, tolerance: 1e-6 }) : null; if (model) warm[k] = model;
    const m = model ?? { mu: 104, muT: 69, h: 4.7, O: new Map(), D: new Map(), T: new Map(), games: new Map(), cfg: warm[k]?.cfg ?? { gameSigma: 10.5, netSigmaPer100: 15.7, seasonPriorWeight: 5, teamPrior: 3, seasonRegression: 0.8 }, seasonPrior };
    for (const g of usable) if (g.day === day) { const p = predict(m, rating(m, g.home, d1(g.home)), rating(m, g.away, d1(g.away)), !!g.neutral); (pred.get(g.id) ?? pred.set(g.id, {}).get(g.id))[k] = [p.margin, p.homeWinProb]; }
  }
}
// Season-to-date 3-point luck and rest, from earlier days only.
const st = new Map(), T = id => st.get(id) ?? st.set(id, { tpm: 0, tpa: 0, otpm: 0, otpa: 0, last: null, n: 0 }).get(id);
let lm = 0, la = 0; const extra = new Map();
for (const day of days) {
  const today = usable.filter(g => g.day === day), lg = la ? lm / la : 0.335;
  for (const g of today) { const f = id => { const t = T(id); return { n: t.n, rest: t.last ? Math.min(10, (Date.parse(day) - Date.parse(t.last)) / 864e5) : 10, own: (t.tpm + 150 * lg) / (t.tpa + 150) - lg, opp: (t.otpm + 150 * lg) / (t.otpa + 150) - lg }; }, h = f(g.home), a = f(g.away); extra.set(g.id, { rest: h.rest - a.rest, luckOwn: h.own - a.own, luckOpp: a.opp - h.opp, n: Math.min(h.n, a.n) }); }
  for (const g of today) for (const [me, op, id] of [["home", "away", g.home], ["away", "home", g.away]]) { const t = T(id), b = g.box?.[me], o = g.box?.[op]; t.last = day; t.n++; if (b?.tpa && o?.tpa) { t.tpm += b.tpm; t.tpa += b.tpa; t.otpm += o.tpm; t.otpa += o.tpa; lm += b.tpm; la += b.tpa; } }
}
const rows = []; const drop = { noPrice: 0, conflict: 0, notD1: 0 };
for (const g of usable) {
  if (!d1(g.home) || !d1(g.away)) { drop.notD1++; continue; }
  if (!g.hist?.length) { drop.noPrice++; continue; }
  const y = g.hs > g.as ? 1 : 0; if (Math.round(g.pmHome) !== y || Math.abs(g.pmHome - 0.5) < 0.01) { drop.conflict++; continue; }
  const at = t => { let v = null; for (const [ht, p] of g.hist) { if (ht > t) break; v = [ht, p]; } return v; };
  const a = at(g.sched - 600), b = at(g.sched - 3000); if (!a || g.sched - 600 - a[0] > 1800) { drop.noPrice++; continue; }
  const win = g.hist.filter(([t]) => t >= g.sched - 3600 && t <= g.sched - 600);
  const dk = devig(g.close?.hml, g.close?.aml)?.a ?? null, p = pred.get(g.id);
  const row = { id: g.id, day: g.day, y, margin: g.hs - g.as, pm: a[1], pmEarly: b?.[1] ?? a[1], ticks: win.filter((x, i) => i && x[1] !== win[i - 1][1]).length, dk, spread: g.close?.spread ?? null, openSpread: g.open?.spread ?? null, dhr: p.dhr, cap30: p.cap30, cap20: p.cap20, neutral: g.neutral ? 1 : 0, ...extra.get(g.id) };
  // Live samples every 3 minutes of wall clock: state known 15 s earlier, price now, price a minute later (the fill).
  if (g.plays?.length > 40 && g.tip && g.last) {
    const tip = at(g.tip); row.tipPm = tip && g.tip - tip[0] < 900 ? tip[1] : null; row.live = [];
    let i = 0; const final = g.plays.at(-1);
    if (row.tipPm != null && final[3] === g.hs && final[4] === g.as) for (let t = g.tip + 180; t < g.last - 60; t += 180) {
      while (i + 1 < g.plays.length && g.plays[i + 1][0] <= t - 15) i++;
      const s = g.plays[i], q = at(t); if (s[0] > t - 15 || !q || t - q[0] > 150) continue;
      let f = null; for (const [ht, pr] of g.hist) if (ht >= t + 60) { if (ht <= t + 180) f = pr; break; }
      // Clock between scoring plays is unknown to the second; run it down by wall time, at most 40 s.
      const rem = Math.max(0, s[1] - Math.min(40, t - 15 - s[0])); row.live.push([rem, s[3] - s[4], s[2], q[1], f]);
    }
  }
  rows.push(row);
}
await writeFile(join(DIR, "features.json.gz"), gzipSync(JSON.stringify(rows)));
// Every game's walk-forward DHR [margin, home win chance], priced or not: round 3 needs each team's earlier games.
await writeFile(join(DIR, "dhr-all.json.gz"), gzipSync(JSON.stringify(Object.fromEntries([...pred].map(([id, p]) => [id, p.dhr])))));
const all = usable.filter(g => d1(g.home) && d1(g.away)), ll = k => -all.reduce((s, g) => { const p = Math.min(0.995, Math.max(0.005, pred.get(g.id)[k][1])); return s + Math.log(g.hs > g.as ? p : 1 - p); }, 0) / all.length;
console.log(`games ${games.length}, D-I ${all.length}, rows ${rows.length}, dropped ${JSON.stringify(drop)}, mapped teams ${info.size}`);
for (const [k] of CAPS) console.log(k, "log loss over all D-I games", ll(k).toFixed(4), "margin MAE", (all.reduce((s, g) => s + Math.abs(pred.get(g.id)[k][0] - (g.hs - g.as)), 0) / all.length).toFixed(3));
