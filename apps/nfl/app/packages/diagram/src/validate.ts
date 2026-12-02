import { dist } from './path';
import type { Formation, Look } from './types';

const HALF_WIDTH = 26.67;

/** Empty list means the formation is legal and drawable. */
export function validateFormation(f: Formation): string[] {
  const errs: string[] = [];
  const spots = Object.entries(f.align);
  if (spots.length !== 11) errs.push(`${spots.length} players, need 11`);
  const line = spots.filter(([, s]) => s.onLOS).sort((a, b) => a[1].p[0] - b[1].p[0]);
  if (line.length < 7) errs.push(`${line.length} on the line, need at least 7`);
  line.forEach(([id, s], i) => {
    const isEnd = i === 0 || i === line.length - 1;
    if (!isEnd && s.eligible) errs.push(`${id} is eligible but covered up on the line`);
    if (isEnd && !s.eligible) errs.push(`${id} ends the line but is not eligible`);
  });
  for (const [id, s] of spots) {
    if (!s.onLOS && s.p[1] > -1) errs.push(`${id} is off the line but less than a yard back`);
    if (s.onLOS && Math.abs(s.p[1]) > 0.9) errs.push(`${id} is on the line but drawn ${s.p[1]} yards deep`);
    if (Math.abs(s.p[0]) > HALF_WIDTH) errs.push(`${id} is out of bounds`);
  }
  const eligible = spots.filter(([, s]) => s.eligible).length;
  if (eligible !== 6) errs.push(`${eligible} marked eligible, need 5 receivers and the quarterback`);
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j];
      if (a && b && dist(a[1].p, b[1].p) < 1.4) errs.push(`${a[0]} and ${b[0]} overlap`);
    }
  return errs;
}

export function validateLook(f: Formation, look: Look): string[] {
  const errs: string[] = [];
  const defs = Object.entries(look.defenders);
  if (defs.length !== 11) errs.push(`${look.id}: ${defs.length} defenders, need 11`);
  for (const [id, d] of defs) {
    if (d.p[1] < 1) errs.push(`${look.id}: ${id} lines up in or across the neutral zone`);
    if (d.duty.k === 'man' && !f.align[d.duty.target]?.eligible) errs.push(`${look.id}: ${id} covers ineligible ${d.duty.target}`);
  }
  const rush = defs.filter(([, d]) => d.duty.k === 'rush').length;
  if (rush < 3 || rush > 7) errs.push(`${look.id}: ${rush} rushers`);
  const thr = look.ball.find((b) => b.ev === 'throw'), cat = look.ball.find((b) => b.ev === 'catch');
  if (Boolean(thr) !== Boolean(cat)) errs.push(`${look.id}: throw without catch`);
  if (thr && cat && cat.t <= thr.t) errs.push(`${look.id}: catch before throw`);
  for (const m of look.moments) if (m.t < 0 || m.t > look.duration) errs.push(`${look.id}: moment "${m.label}" outside the play`);
  return errs;
}
