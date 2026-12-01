// Visits every internal link reachable from Today, at two widths. Fails on console errors, dead links, sideways scroll, unlabelled or tiny controls.
import { chromium } from 'playwright';
const url = process.env.URL ?? 'http://localhost:5190';
const b = await chromium.launch();
const problems = new Map(); const bad = (k, w) => problems.set(k, w);
const seen = new Set(), queue = ['#/'];
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
let at = '#/';
p.on('console', (m) => { if (m.type() === 'error') bad(`console ${m.text().slice(0, 120)}`, at); });
p.on('pageerror', (e) => bad(`error ${e.message.slice(0, 160)}`, at));
await p.goto(url); await p.waitForSelector('.hero');
// Sample families that explode (numbers, players) but take every distinct page type and every playbook page.
const fam = (h) => h.replace(/#\/team\/(?!CHI|JAX|GB)[A-Z]+/, '#/team/OTHER').replace(/numbers\/\d+/, 'numbers/N').replace(/number\/\d+/, 'number/N').replace(/#\/game\/[^/]+/, '#/game/G').replace(/#\/game\/G\/\d+/, '#/game/G/N').replace(/#\/player\/.+/, '#/player/N').replace(/#\/games\/\d+/, '#/games/N').replace(/#\/matchup\/.+/, '#/matchup/N');
const famCount = new Map();
let pages = 0, links = 0, buttons = 0;
while (queue.length) {
  const h = queue.shift(); const f = fam(h);
  if (seen.has(h)) continue; seen.add(h);
  const n = famCount.get(f) ?? 0; if (n >= (/\/N|\/G/.test(f) ? 14 : f.includes('OTHER') ? 1 : 1)) continue; famCount.set(f, n + 1);
  at = h; pages++;
  await p.evaluate((x) => { location.hash = x; }, h);
  await p.waitForTimeout(90);
  await p.waitForFunction(() => !document.querySelector('.wait'), null, { timeout: 6000 }).catch(() => bad('stuck loading', h));
  const r = await p.evaluate(() => {
    const main = document.querySelector('main');
    const vis = (e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; };
    const as = [...document.querySelectorAll('a[href]')].filter(vis), bs = [...main.querySelectorAll('button,[role=button]')].filter(vis);
    return { links: as.map((a) => a.getAttribute('href')), nb: bs.length, text: main.innerText.trim().length, over: document.documentElement.scrollWidth - innerWidth,
      miss: /No page called|No team called|No drill called|Nothing here|undefined|NaN|\[object/.exec(main.innerText)?.[0], disabled: main.querySelectorAll('[aria-disabled=true]').length,
      nolabel: bs.filter((e) => !(e.innerText ?? e.textContent ?? '').trim() && !e.getAttribute('aria-label')).length };
  });
  links += r.links.length; buttons += r.nb;
  if (r.over > 0) bad(`sideways ${r.over}px`, h); if (r.miss) bad(`bad text ${r.miss} ${h}`, h); if (r.text < 40) bad(`empty page ${h}`, h); if (r.disabled) bad(`dead control ${h}`, h); if (r.nolabel) bad(`${r.nolabel} unlabelled ${h}`, h);
  for (const l of r.links) if (l.startsWith('#/') && !seen.has(l)) queue.push(l);
}
console.log({ pages, links, buttons });
// Click every button on one page of each type and require a visible change.
const types = ['#/', '#/pass/smash', '#/run/power', '#/formation/trips', '#/coverage/c3', '#/front/over', '#/route/dig', '#/position/te', '#/personnel/p12', '#/rule/dpi', '#/team/CHI/calls/3s', '#/team/CHI/identity', '#/team/CHI/throws', '#/team/CHI/depth', '#/team/CHI/roster', '#/team/CHI/numbers/34', '#/team/CHI/seasons', '#/team/CHI/draft', '#/team/CHI/plays', '#/team/CHI/roles', '#/almanac/timeline', '#/almanac/players', '#/games/12', '#/injuries', '#/game/2026_12_CHI_DET', '#/game/2026_12_CHI_DET/box', '#/game/2026_12_CHI_DET/team', '#/standings', '#/teamstats', '#/matchup', '#/players', '#/players/defense', '#/player/00-0039918', '#/player/00-0036275', '#/team/CHI/formations', '#/team/CHI/stats', '#/team/CHI/overview'];
let clicked = 0;
for (const h of types) {
  at = h;
  const count = await (async () => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(250); return p.locator('main button, main [role=button]').count(); })();
  for (let i = 0; i < Math.min(count, 60); i++) {
    await p.evaluate((x) => { location.hash = '#/drills'; }, 0); await p.waitForTimeout(25); await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(60);
    const el = p.locator('main button, main [role=button]').nth(i);
    if (!(await el.isVisible().catch(() => false)) || !(await el.isEnabled().catch(() => false))) continue;
    const label = ((await el.getAttribute('aria-label')) ?? (await el.innerText().catch(() => ''))).slice(0, 40);
    const snap = () => p.evaluate(() => document.body.innerHTML.length + '|' + document.body.innerHTML.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) + '|' + scrollY);
    if (/Download CSV/.test(label)) continue; // saves a file, so the page does not change
    const pressed = await el.getAttribute('aria-pressed');
    const before = await snap();
    await el.click({ timeout: 2500, force: true }).catch((e) => bad(`unclickable ${h} "${label}"`, String(e).slice(0, 80)));
    await p.waitForTimeout(110); clicked++;
    if ((await snap()) === before && pressed !== 'true') bad(`no effect ${h} "${label}"`, h);
  }
}
console.log({ clicked });
// Phone
const m = await b.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
m.on('pageerror', (e) => bad(`phone error ${e.message}`, 'phone'));
await m.goto(url); await m.waitForSelector('.hero');
for (const h of ['#/', '#/playbook', '#/teams', '#/almanac', '#/drills', ...types, '#/team/CHI/schedule', '#/almanac/rivals', '#/almanac/coaches', '#/drill/name-coverage']) {
  await m.evaluate((x) => { location.hash = x; }, h); await m.waitForTimeout(260);
  const o = await m.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('main button:not(.stamp):not(.link), nav a, .tools button')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && q.height && q.height < 32; }).map((e) => `${e.textContent?.slice(0, 18)} ${Math.round(e.getBoundingClientRect().height)}`).slice(0, 3) }));
  if (o.over > 0) bad(`phone sideways ${o.over}px ${h}`, h); if (o.small.length) bad(`phone small ${h}`, o.small.join('; '));
}
await b.close();
console.log(problems.size ? [...problems].map(([k, v]) => `${k}  <-  ${v}`).join('\n') : 'no problems');
