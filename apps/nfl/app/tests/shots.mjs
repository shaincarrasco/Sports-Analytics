import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const url = process.env.URL ?? 'http://localhost:5190', out = new URL('./out/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const list = (process.argv[2] ?? 'today=#/,playbook=#/playbook,smash=#/pass/smash,c3=#/coverage/c3,calls=#/team/CHI/calls/3s,numbers=#/team/CHI/numbers/34,drills=#/drills').split(',').map((x) => x.split('='));
const [w, h] = (process.argv[3] ?? '1440x900').split('x').map(Number); const theme = process.argv[4] ?? 'day'; const full = process.argv[5] === 'full';
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
await p.addInitScript((n) => { try { const s = JSON.parse(localStorage.getItem('install.v1') ?? '{}'); localStorage.setItem('install.v1', JSON.stringify({ ...s, night: n })); } catch {} }, theme === 'night');
await p.goto(url); await p.waitForSelector('.hero');
for (const [n, r] of list) { await p.evaluate((x) => { location.hash = x; }, r); await p.waitForTimeout(700); await p.screenshot({ path: `${out}${n}-${w}-${theme}.png`, fullPage: full }); }
await b.close();
