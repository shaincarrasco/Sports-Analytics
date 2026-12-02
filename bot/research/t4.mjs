// T4 in docs/parlay-advisor.md: DraftKings moneyline at the moment it was frozen vs Polymarket's mid at that moment.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
const J = JSON.parse(await readFile(join(homedir(), ".hoops-bot/research/joined.json"), "utf8"));
const dec = a => (a > 0 ? 1 + a / 100 : 1 + 100 / -a), imp = a => 1 / dec(a);
const games = J.filter(j => j.line?.source === "pregame-scoreboard" && j.line.homeML != null && j.line.awayML != null);
const rows = []; let i = 0, miss = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (i < games.length) {
    const j = games[i++], t = Math.floor(Date.parse(j.line.capturedAt) / 1000), tip = Math.floor(Date.parse(j.start) / 1000);
    if (t >= tip) { miss++; continue; }
    const at = async x => { try { const h = (await (await fetch(`https://clob.polymarket.com/prices-history?market=${j.homeToken}&startTs=${x - 5400}&endTs=${x}&fidelity=1`, { signal: AbortSignal.timeout(20000) })).json()).history; return h.length ? h.at(-1).p : null; } catch { return null; } };
    const pm = await at(t), close = await at(tip - 60);
    if (pm == null || close == null) { miss++; continue; }
    rows.push({ j, pm, close, lead: (tip - t) / 3600 });
  }
}));
const ci = x => { const n = x.length, m = x.reduce((s, v) => s + v, 0) / n, sd = Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1)); return `${(100 * m).toFixed(1)}% (${(100 * (m - 1.96 * sd / Math.sqrt(n))).toFixed(1)} to ${(100 * (m + 1.96 * sd / Math.sqrt(n))).toFixed(1)})`; };
console.log("games", rows.length, "missing", miss, "median hours before tip", rows.map(r => r.lead).sort((a, b) => a - b)[rows.length >> 1].toFixed(1));
const hold = rows.map(r => imp(r.j.line.homeML) + imp(r.j.line.awayML) - 1); console.log("DK hold avg", (100 * hold.reduce((s, v) => s + v, 0) / hold.length).toFixed(1) + "%");
for (const thr of [0, .02, .04]) {
  const roi = [], clv = [], ev = [];
  for (const r of rows) for (const [p, cl, ml, won] of [[r.pm, r.close, r.j.line.homeML, r.j.homeWon], [1 - r.pm, 1 - r.close, r.j.line.awayML, 1 - r.j.homeWon]]) {
    const e = p * dec(ml) - 1;
    if (e >= thr) { ev.push(e); roi.push(won ? dec(ml) - 1 : -1); clv.push(cl * dec(ml) - 1); break; }
  }
  console.log(`thr ${thr}: n=${roi.length}`, roi.length > 1 ? `claimed EV ${ci(ev)} | EV at Polymarket's close ${ci(clv)} | ROI ${ci(roi)}` : "");
}
