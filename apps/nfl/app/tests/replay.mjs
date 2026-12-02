// Plays a real game: run, step, keys, filters, play them all, win probability, links in from team and player pages.
import { chromium } from 'playwright';
const url = process.env.URL ?? 'http://localhost:5190';
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const bad = []; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) bad.push(m); };
p.on('pageerror', (e) => bad.push(e.message)); p.on('console', (m) => m.type() === 'error' && bad.push(m.text()));
const hash = () => p.evaluate(() => location.hash);
const ball = () => p.locator('.replay [data-id=ball]').getAttribute('transform');
await p.goto(`${url}/#/game/2026_12_CHI_DET`); await p.waitForSelector('.replay');
const b0 = await ball(); await p.getByRole('button', { name: 'Run it' }).click(); await p.waitForTimeout(1500);
ok((await ball()) !== b0, 'Run it moves the ball');
await p.getByRole('button', { name: 'Next', exact: true }).click(); await p.waitForTimeout(300); const h1 = await hash(); ok(/\/\d+$/.test(h1), `Next opens a play ${h1}`);
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); const h2 = await hash(); ok(h2 !== h1, 'right arrow steps on');
await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300); ok((await hash()) === h1, 'left arrow steps back');
await p.getByRole('button', { name: 'Scoring' }).click(); await p.waitForTimeout(200); const n = await p.locator('.pl').count(); ok(n > 5 && n < 40, `scoring filter lists ${n}`);
await p.locator('.pl').first().click(); await p.waitForTimeout(300); ok(/field goal|touchdown|extra point/i.test(await p.locator('.said h2').innerText()), await p.locator('.said h2').innerText());
await p.getByRole('button', { name: 'Next', exact: true }).click(); await p.waitForTimeout(300); ok(/field goal|touchdown|extra point|two|pass|run/i.test(await p.locator('.said h2').innerText()), 'Next stays inside the filter');
await p.getByRole('button', { name: 'Every play' }).click();
const start = await hash(); await p.getByRole('button', { name: 'Play them all' }).click(); await p.waitForTimeout(300); const a1 = await hash(); await p.waitForFunction((h) => location.hash !== h, a1, { timeout: 20000 }).catch(() => undefined); ok((await hash()) !== a1 && a1 !== start, 'Play them all moves on by itself'); await p.getByRole('button', { name: 'Stop' }).click();
await p.locator('.wp svg').scrollIntoViewIfNeeded(); const w = await p.locator('.wp svg').boundingBox(); await p.mouse.click(w.x + w.width * 0.8, w.y + 40); await p.waitForTimeout(400); ok(/Q4|Q3/.test(await p.locator('.sit small').innerText()), `win probability click lands late: ${await p.locator('.sit small').innerText()}`);
const last = p.locator('.pl').last(); await last.scrollIntoViewIfNeeded(); await last.click(); await p.waitForTimeout(300); ok((await p.getByRole('button', { name: 'Next', exact: true }).count()) === 0, 'no Next after the last play');
for (const [from, sel] of [['#/team/CHI/formations', '.formbody .rows a'], ['#/player/00-0039918', 'a[href*="#/game/"]:has-text("Watch")'], ['#/games', '.score']]) { await p.evaluate((x) => { location.hash = x; }, from); await p.waitForSelector(sel); await p.locator(sel).first().click(); await p.waitForSelector('.replay'); ok(/#\/game\//.test(await hash()), `${from} opens ${await hash()}`); }
for (const id of ['2026_02_GB_NYJ', '2026_12_WAS_ARI']) { await p.evaluate((x) => { location.hash = x; }, `#/game/${id}`); await p.waitForTimeout(700); console.log('    ', id, (await p.locator('.gscore').count()) ? (await p.locator('.gscore').innerText()).replace(/\s+/g, ' ') : await p.locator('main').innerText()); }
await b.close(); console.log(bad.length ? bad : 'no problems'); process.exit(bad.length ? 1 : 0);
