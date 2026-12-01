import { chromium } from 'playwright';
const b = await chromium.launch(); const c = await b.newContext(); const p = await c.newPage(); const url = 'http://localhost:5191';
await p.goto(url); await p.waitForSelector('.hero'); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(800); await p.reload(); await p.waitForSelector('.hero');
for (const h of ['#/team/CHI/plays', '#/team/CHI/roles', '#/drill/daily']) { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(1500); }
await c.setOffline(true); await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.hero', { timeout: 8000 });
console.log('offline today ok', (await p.locator('.hero h1').innerText()).replace(/\n/g, ' '));
await p.evaluate(() => { location.hash = '#/team/CHI/roles'; }); await p.waitForSelector('.rolegrid', { timeout: 5000 }); console.log('offline roles ok');
await p.evaluate(() => { location.hash = '#/drill/daily'; }); await p.waitForSelector('.run', { timeout: 8000 }); console.log('offline drill ok');
const m = await (await c.request.get(url + '/manifest.webmanifest').catch(() => ({ json: async () => ({}) }))).json().catch(() => ({})); console.log('manifest', m.name ?? '(offline)');
await b.close();
