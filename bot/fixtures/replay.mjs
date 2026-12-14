// A fixed, recorded sequence of looks at six games (pregame books every minute, live scores and books for the basketball
// games, then settlement), fed through an engine module. Used by rules.test.mjs to prove that a bot with no `rules` in its
// config makes byte-identical decisions to the engine before rules existed (golden-v1.json was recorded from that engine).
// Pure and seeded: the same output on every run.
const lcg = seed => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const r2 = v => Math.round(v * 100) / 100;

export const T0 = Date.parse("2026-12-10T00:00:00Z");
const GAMES = [
  { slug: "cbb-duke-army", sport: "cbb", home: "Duke", away: "Army", offset: 0, p: 0.82 },
  { slug: "cbb-kan-gonz", home: "Kansas", away: "Gonzaga", offset: 30, p: 0.48 }, // no sport: a ledger from before 2026-12-07
  { slug: "cbb-fgcu-alcorn", sport: "cbb", home: "FGCU", away: "Alcorn St", offset: 60, p: 0.93 },
  { slug: "cwbb-uconn-sc", sport: "cwbb", home: "UConn", away: "South Carolina", offset: 15, p: 0.55 },
  { slug: "nfl-sea-dal", sport: "nfl", home: "SEA", away: "DAL", offset: 45, p: 0.62 },
  { slug: "cfb-osu-mich", sport: "cfb", home: "Ohio St", away: "Michigan", offset: 90, p: 0.35 },
];

function book(fair, r) {
  const half = r() < 0.7 ? 0.005 : 0.01, bid = r2(Math.max(0.01, fair - half)), ask = r2(Math.min(0.99, Math.max(bid + 0.01, fair + half)));
  const depth = () => 50 + Math.round(r() * 3000);
  return { bid, ask, bidUsd: depth(), askUsd: depth(), asks: [[ask, depth()], [r2(ask + 0.01), depth()], [r2(ask + 0.02), depth()]] };
}
const books = (fh, r) => { const h = book(fh, r), a = book(1 - fh, r); return { home: h, away: a }; };

/** Run the sequence through `engine` ({ newState, watchGame, step, settle }); `extra(ctx)` may add to each look's context. */
export function replay(engine, extra = () => ({})) {
  const r = lcg(12345), rnd = lcg(777), out = [];
  const s = engine.newState(T0 - 864e5);
  s.models = {
    cbb: { rows: [], w: [0, 1, 0.5, 0.4, 0.3], fitAt: null, games: 0, range: null },
    nfl: { rows: [], w: [0, 1, 0.6, 0, 0.2], fitAt: null, games: 0, range: null },
    cwbb: { rows: [], w: [0.05, 0.9, 0.5, 0, 0.5], fitAt: null, games: 200, range: [0.001, 0.01] },
  };
  const gs = GAMES.map(x => engine.watchGame(s, { slug: x.slug, ...(x.sport ? { sport: x.sport } : {}), espnId: `e-${x.slug}`, start: new Date(T0 + x.offset * 60e3).toISOString(), home: x.home, away: x.away, homeIdx: 0, feeRate: 0.05, accepting: true }));
  const st = GAMES.map(x => ({ p: x.p, margin: 0, espn: Math.min(0.97, Math.max(0.03, x.p + (r() - 0.5) * 0.3)), dhr: Math.min(0.97, Math.max(0.03, x.p + (r() - 0.5) * 0.3)), book: Math.min(0.97, Math.max(0.03, x.p + (r() - 0.5) * 0.1)) }));
  for (let m = -150; m <= 150; m += 0.5) {
    const now = T0 + m * 60e3;
    gs.forEach((g, i) => {
      const x = GAMES[i], y = st[i], t = m - x.offset;
      if (t > 85) return;
      y.p = Math.min(0.97, Math.max(0.03, y.p + (r() - 0.5) * 0.02));
      const live = t >= 0;
      if (live) { y.margin += Math.round((r() - 0.5 + (y.p - 0.5) * 0.2) * 4); y.p = Math.min(0.98, Math.max(0.02, y.p + y.margin * 0.002)); }
      const period = t < 40 ? 1 : t < 80 ? 2 : 3, clock = Math.max(1, Math.round(1200 - ((t % 40) / 40) * 1200));
      const ctx = { now, phase: live ? "live" : "pre", books: books(y.p, r), rnd, period, clock, margin: y.margin, line: { spread: r2(-(y.p - 0.5) * 20) }, espn: y.espn, dhr: (x.sport ?? "cbb") === "cbb" ? y.dhr : null, book: y.book, ...extra({ g, now }) };
      for (const e of engine.step(s, g, ctx)) out.push([m, e]);
    });
  }
  gs.forEach((g, i) => { const e = engine.settle(s, g, i === 3 ? [0.5, 0.5] : st[i].margin + (st[i].p - 0.5) * 10 >= 0 ? [1, 0] : [0, 1], T0 + 6 * 3600e3 + i); if (e) out.push(["settle", e]); });
  return { events: out, state: s };
}
