// Every team must show sourced notes, reported roles, roles and team-specific calls in the running app.
import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const bad = []; let claims = 0, roles = 0, sigs = 0;
p.on('pageerror', (e) => bad.push(e.message)); await p.goto(process.env.URL ?? 'http://localhost:5190'); await p.waitForSelector('.hero');
const teams = (await (await p.request.get((process.env.URL ?? 'http://localhost:5190') + '/data/teams.json')).json()).map((t) => t.t);
for (const t of teams) {
  await p.evaluate((x) => { location.hash = `#/team/${x}/plays`; }, t); await p.waitForSelector('.sigs, .claims.wide'); await p.waitForTimeout(120);
  for (const side of ['Offense', 'Defense']) { await p.getByRole('group', { name: 'Side' }).getByRole('button', { name: side }).click(); const n = await p.locator('.claims.wide .claim').count(), s = await p.locator('.sig').count(); claims += n; sigs += s; if (!n) bad.push(`${t} ${side} no notes`); if (!s) bad.push(`${t} ${side} no calls`); }
  await p.evaluate((x) => { location.hash = `#/team/${x}/roles`; }, t); await p.waitForSelector('.rolegrid'); const r = await p.locator('.claims.wide .claim').count(); roles += r; if (!r) bad.push(`${t} no reported roles`);
  const names = await p.locator('.dots.roles b').allInnerTexts(); if (names.length !== 11) bad.push(`${t} shows ${names.length} on offense`); if (new Set(names).size !== names.length) bad.push(`${t} repeats a number on the field: ${names}`);
}
await b.close(); console.log({ teams: teams.length, claims, reportedRoles: roles, calls: sigs }); console.log(bad.length ? bad.join('\n') : 'no problems');
