// Plays every drill end to end in a real browser, then checks saving, search, settings, team switch, export and import.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const url = process.env.URL ?? 'http://localhost:5190';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, reducedMotion: 'reduce' });
const p = await ctx.newPage(); const bad = []; const ok = (n, v) => { if (!v) bad.push(n); };
p.on('pageerror', (e) => bad.push(`error ${at}: ${e.message.slice(0, 140)}`)); p.on('console', (m) => { if (m.type() === 'error') bad.push(`console ${at}: ${m.text().slice(0, 140)}`); });
let at = ''; await p.goto(url); await p.waitForSelector('.hero');
await p.evaluate(() => { location.hash = '#/drills'; }); await p.waitForSelector('.cell');
const ids = await p.$$eval('.texty .cell', (e) => e.map((x) => x.getAttribute('href').replace('#/drill/', '')));
console.log('drills', ids.length);
for (const id of [...ids, 'daily', 'level-1', 'group-People']) {
  at = id; await p.evaluate((x) => { location.hash = `#/drill/${x}`; }, id); await p.waitForSelector('.run, .done', { timeout: 8000 }).catch(() => bad.push(`no start ${id}`));
  for (let i = 0; i < 12; i++) {
    if (await p.locator('.done').count()) break;
    const opts = p.locator('.answers > button:not(.btn)'); const n = await opts.count();
    if (n && (await p.locator('.answers h2').innerText()).includes('Tap in order')) { for (let k = 0; k < n; k++) await opts.nth(k).click(); }
    else if (n) await opts.nth(i % n).click();
    else if (await p.locator('.guess').count()) { await p.locator('.guess').fill('60'); await p.getByRole('button', { name: 'Lock it in' }).click(); }
    else if (await p.locator('.gapzone').count()) await p.locator('.gapzone').nth(i % 8).click({ force: true });
    else if (await p.locator('.grab').count()) {
      const g = await p.locator('.grab').first().boundingBox(); await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await p.mouse.down(); await p.mouse.move(g.x - 60, g.y - 120, { steps: 6 }); await p.mouse.up();
      const g2 = await p.locator('.grab').first().boundingBox(); ok('drag moves the player', Math.abs(g2.y - g.y) > 20); await p.getByRole('button', { name: 'Check it' }).click();
    } else if (await p.locator('.setter').count()) { const s = await p.locator('.setter').boundingBox(); await p.mouse.move(s.x + s.width * 0.87, s.y + s.height * 0.72); await p.mouse.down(); await p.mouse.move(s.x + s.width * 0.87, s.y + s.height * 0.4, { steps: 8 }); await p.mouse.move(s.x + s.width * 0.6, s.y + s.height * 0.38, { steps: 8 }); await p.mouse.up(); }
    else if (await p.getByRole('button', { name: 'That is all I have' }).count()) { await p.locator('input.find').fill('williams'); await p.waitForTimeout(80); await p.getByRole('button', { name: 'That is all I have' }).click(); }
    else await p.locator('.vis .off, .vis .def').nth(i).click({ force: true });
    await p.waitForSelector('.result', { timeout: 3000 }).catch(() => bad.push(`no result ${id} q${i}`));
    const nx = p.locator('.result .btn'); if (!(await nx.count())) break; await nx.click(); await p.waitForTimeout(40);
  }
  ok(`finishes ${id}`, await p.locator('.done').count());
}
at = 'save'; const st = await p.evaluate(() => JSON.parse(localStorage.getItem('install.v1')));
console.log('cards', Object.keys(st.cards).length, 'answered today', Object.values(st.log)[0]); ok('cards saved', Object.keys(st.cards).length > 100);
await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.hero'); ok('streak shows', (await p.locator('.go').innerText()).includes('1 day streak'));
at = 'search'; await p.keyboard.press('Meta+k'); await p.locator('.finder input').fill('mesh'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); ok('search opens mesh', (await p.evaluate(() => location.hash)) === '#/pass/mesh');
await p.keyboard.press('/'); await p.locator('.finder input').fill('34'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok('search number', (await p.evaluate(() => location.hash)).includes('numbers/34'));
at = 'team'; await p.getByRole('button', { name: 'Team and settings' }).click(); await p.getByRole('button', { name: 'Minnesota Vikings' }).click();
const flood = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--spot')); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(400); ok('team switch rethemes', (await p.locator('.hero h1').innerText()).includes('Vikings') && flood.length > 3);
const dl = p.waitForEvent('download'); await p.getByRole('button', { name: 'Save a copy' }).click(); const file = await (await dl).path(); ok('export has cards', Object.keys(JSON.parse(readFileSync(file, 'utf8')).cards).length > 100);
await p.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') }); await p.waitForTimeout(100); ok('bad import refused', (await p.locator('.drawer').innerText()).includes('not a progress file'));
await p.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...st, team: 'CHI' })) }); await p.waitForTimeout(150); ok('import restores team', (await p.evaluate(() => JSON.parse(localStorage.getItem('install.v1')).team)) === 'CHI');
at = 'field'; await p.keyboard.press('Escape'); await p.evaluate(() => { location.hash = '#/pass/smash'; }); await p.waitForSelector('.field'); await p.locator('.field [data-id=X]').click({ force: true }); ok('tap player explains him', (await p.locator('.field figcaption').innerText()).includes('hitch'));
await p.locator('.field figcaption a').first().click(); await p.waitForTimeout(150); ok('route link works', (await p.evaluate(() => location.hash)) === '#/route/hitch');
writeFileSync(new URL('./out/drills.txt', import.meta.url), bad.join('\n')); await b.close(); console.log(bad.length ? [...new Set(bad)].join('\n') : 'no problems');
