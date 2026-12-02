import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1180, height: 900 } });
await p.goto('http://localhost:5190'); await p.waitForSelector('.hero');
const runs = ['inside-zone', 'outside-zone', 'split-zone', 'duo', 'power', 'counter', 'trap', 'iso', 'toss-sweep', 'draw'];
for (const r of runs) { await p.evaluate((x) => { location.hash = `#/run/${x}`; }, r); await p.waitForTimeout(250); await p.locator('.field input[type=range]').fill(r === 'toss-sweep' ? '2.4' : r === 'draw' ? '2.2' : '1.9'); await p.waitForTimeout(60); await p.locator('.field svg').screenshot({ path: `tests/out/c-${r}.png` }); }
for (const [r, c] of [['smash', 'c2'], ['flood', 'c3'], ['boot', 'c3'], ['rb-screen', 'c1'], ['dagger', 'c3'], ['four-verts', 'c2']]) { await p.evaluate((x) => { location.hash = `#/pass/${x}`; }, `${r}/${c}`); await p.waitForTimeout(250); await p.locator('.field input[type=range]').fill(r === 'rb-screen' ? '1.7' : '2.6'); await p.waitForTimeout(60); await p.locator('.field svg').screenshot({ path: `tests/out/c-${r}.png` }); }
await b.close();
