// Head coach of every D-I team for each season from 2017 on, from ESPN's public core API → public/data/coaches.json
// ({ seasons: { "2027": { "<ESPN team id>": "<ESPN coach id>" } }, coaches: { "<coach id>": "First Last" } }).
// Past seasons never change, so only seasons missing from the file are fetched; the current one is refreshed each run.
// node scripts/fetch-coaches.mjs
import { readFile, writeFile } from "node:fs/promises";

const BASE = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball";
const FILE = "public/data/coaches.json", FIRST = 2017, CURRENT = 2027, POOL = 8;
const file = await readFile(FILE, "utf8").then(JSON.parse).catch(() => ({ seasons: {}, coaches: {} }));
const teams = JSON.parse(await readFile("public/data/app/teams.json", "utf8")).filter(t => t.espnId).map(t => String(t.espnId));

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url.replace(/^http:/, "https:"), { signal: AbortSignal.timeout(15000) });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
    } catch { /* retry */ }
    await new Promise(res => setTimeout(res, 500 * (i + 1)));
  }
  return null;
}
async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: POOL }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

const todo = [];
for (let s = FIRST; s <= CURRENT; s++) if (s === CURRENT || !file.seasons[s]) { file.seasons[s] = {}; todo.push(...teams.map(t => [s, t])); }
let done = 0;
await pool(todo, async ([s, t]) => {
  const list = await get(`${BASE}/seasons/${s}/teams/${t}/coaches`);
  const ref = list?.items?.[0]?.$ref, id = ref?.match(/coaches\/(\d+)/)?.[1];
  if (id) file.seasons[s][t] = id;
  if (++done % 500 === 0) console.log(`[coaches] ${done} of ${todo.length}`);
});
const need = [...new Set(Object.values(file.seasons).flatMap(m => Object.values(m)))].filter(id => !file.coaches[id]);
await pool(need, async id => {
  const c = await get(`${BASE}/seasons/${CURRENT}/coaches/${id}`) ?? await get(`${BASE}/coaches/${id}`);
  if (c?.firstName || c?.lastName) file.coaches[id] = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim();
});
await writeFile(FILE, JSON.stringify(file));
console.log(`[coaches] ${Object.keys(file.seasons).length} seasons, ${Object.keys(file.coaches).length} coaches, ${need.length} names fetched`);
