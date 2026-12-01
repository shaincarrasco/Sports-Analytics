import { describe, expect, it } from 'vitest';
import { mesh, SOURCES } from '../../../content/nodes/mesh';

const claims = [...mesh.stands, ...mesh.sideline, ...mesh.booth, mesh.bears, ...mesh.jobs.map((j) => ({ ...j, text: j.job }))];

describe('mesh content', () => {
  it.each(claims)('is sourced: $text', (c) => {
    expect(c.sources.length).toBeGreaterThan(0);
    for (const s of c.sources) expect(SOURCES[s], s).toBeDefined();
    if (c.stamp === 'chalk') expect(new Set(c.sources.map((s) => SOURCES[s]!.who)).size).toBeGreaterThanOrEqual(2);
    if (c.stamp === 'stat') expect('asOf' in c && c.asOf).toBeTruthy();
  });
});
