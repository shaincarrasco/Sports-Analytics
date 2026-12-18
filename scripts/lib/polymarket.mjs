// Read-only Polymarket access for D1 Hoops: open college basketball games and their order books. Public endpoints, no key,
// and no order placement anywhere in this repo.
export const GAMMA = "https://gamma-api.polymarket.com";
export const CLOB = "https://clob.polymarket.com";
export const CBB_SERIES = 10470;

export const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const parse = (s, f) => { try { return JSON.parse(s); } catch { return f; } };

/**
 * A soccer-style game's three "moneyline" markets (Polymarket lists "Will A win?", "Will it end in a draw?" and "Will B
 * win?" as three Yes/No markets) → the two team markets in Polymarket's order and the draw. Null unless exactly that shape.
 * Since 2026-12-18 (docs/BLOCKS.md, "Any-sport betting"). Each side's price and token are its market's "Yes".
 */
export function threeWay(e) {
  const mls = (e.markets ?? []).filter(m => m.sportsMarketType === "moneyline");
  if (mls.length !== 3) return null;
  const legs = mls.map(m => {
    const outs = parse(m.outcomes, []), toks = parse(m.clobTokenIds, []), px = parse(m.outcomePrices, []).map(Number);
    if (outs.length !== 2 || toks.length !== 2 || !/^yes$/i.test(outs[0])) return null;
    const title = String(m.groupItemTitle ?? "").trim();
    const draw = /^draw\b/i.test(title) || /end in a draw/i.test(m.question ?? "");
    return { name: draw ? "Draw" : title || String(m.question ?? "").replace(/^Will\s+|\s+win.*$/gi, ""), token: String(toks[0]), price: Number.isFinite(px[0]) ? px[0] : NaN, closed: !!m.closed, draw, m };
  });
  if (legs.some(l => !l || !l.name)) return null;
  const draws = legs.filter(l => l.draw), teams = legs.filter(l => !l.draw);
  return draws.length === 1 && teams.length === 2 ? { teams, draw: draws[0] } : null;
}

/** One Gamma event → the parts we use, or null when it is not a single game with a moneyline. */
export function compactEvent(e) {
  if (!e?.startTime) return null;
  const ml = (e.markets ?? []).find(m => m.sportsMarketType === "moneyline" && parse(m.outcomes, []).length === 2 && !/^yes$/i.test(parse(m.outcomes, [])[0] ?? ""));
  if (!ml) {
    // A 3-way game (soccer and other sports with a draw): the two team "Yes" tokens stand in teams/tokens/prices, and the
    // draw rides alongside. A team's Yes does not pay on a draw, so the two prices do NOT add up to 1: anything that
    // treats the sides as complements (the paper bot's engine) must skip events with a draw (openGames does by default).
    const t = threeWay(e);
    if (!t) return null;
    const m0 = t.teams[0].m;
    return { slug: e.slug, start: e.startTime, live: e.live === true, ended: e.ended === true || !!e.finishedTimestamp, closed: t.teams.every(x => x.closed) && t.draw.closed,
      teams: t.teams.map(x => x.name), tokens: t.teams.map(x => x.token), prices: t.teams.map(x => x.price),
      draw: { token: t.draw.token, price: t.draw.price },
      minShares: Number(m0.orderMinSize ?? 5), feeRate: m0.feesEnabled ? Number(m0.feeSchedule?.rate ?? 0.05) : 0, accepting: t.teams.every(x => x.m.acceptingOrders !== false), spreads: [], totals: [] };
  }
  const teams = parse(ml.outcomes, []), tokens = parse(ml.clobTokenIds, []);
  if (teams.length !== 2 || tokens.length !== 2) return null;
  const spreads = [], totals = [];
  for (const m of e.markets) {
    const outs = parse(m.outcomes, []), toks = parse(m.clobTokenIds, []);
    if (outs.length !== 2 || toks.length !== 2 || m.closed) continue;
    if (m.sportsMarketType === "spreads") {
      // "Spread: Georgia Bulldogs (-10.5)": outcome 0 is the team laying the points.
      const q = /\(([+-]?\d+(?:\.\d+)?)\)\s*$/.exec(m.question ?? ""), line = m.line ?? (q ? Number(q[1]) : null);
      const i = teams.indexOf(outs[0]);
      if (line != null && i >= 0 && outs[1] === teams[1 - i]) spreads.push({ team: i, line: Number(line), tokens: toks });
    } else if (m.sportsMarketType === "totals") {
      const q = /O\/U\s+(\d+(?:\.\d+)?)/.exec(m.question ?? ""), line = m.line ?? (q ? Number(q[1]) : null);
      if (line != null && /^over$/i.test(outs[0])) totals.push({ line: Number(line), tokens: toks });
    }
  }
  return { slug: e.slug, start: e.startTime, live: e.live === true, ended: e.ended === true || !!e.finishedTimestamp, closed: !!ml.closed, teams, tokens, prices: parse(ml.outcomePrices, []).map(Number), minShares: Number(ml.orderMinSize ?? 5), feeRate: ml.feesEnabled ? Number(ml.feeSchedule?.rate ?? 0.05) : 0, accepting: ml.acceptingOrders !== false, draw: null, spreads, totals };
}

/** Best bid/ask and dollars resting within 3 cents of each touch, from a CLOB book (levels arrive in any order). */
export function compactBook(b) {
  const lv = x => (x ?? []).map(l => [Number(l.price), Number(l.size)]).filter(l => l[1] > 0);
  const bids = lv(b.bids).sort((x, y) => y[0] - x[0]), asks = lv(b.asks).sort((x, y) => x[0] - y[0]);
  const usd = (levels, touch) => levels.filter(l => Math.abs(l[0] - touch) <= 0.03 + 1e-9).reduce((s, l) => s + l[0] * l[1], 0);
  return { bid: bids[0]?.[0] ?? null, ask: asks[0]?.[0] ?? null, bidUsd: bids.length ? usd(bids, bids[0][0]) : 0, askUsd: asks.length ? usd(asks, asks[0][0]) : 0, asks: asks.slice(0, 12), bids: bids.slice(0, 12), t: Number(b.timestamp) || null };
}

/** Walk the asks: average price and shares for spending up to `usd` (price only, fee added by the caller); null if too thin. */
export function walkAsks(asks, usd) {
  let left = usd, shares = 0;
  for (const [p, s] of asks ?? []) { const take = Math.min(left, p * s); shares += take / p; left -= take; if (left < 1e-9) break; }
  return left > 1e-9 || !shares ? null : { shares, price: usd / shares };
}

/** Walk the bids: dollars and average price for selling `shares` (price only, fee taken by the caller); null if too thin. */
export function walkBids(bids, shares) {
  let left = shares, usd = 0;
  for (const [p, s] of bids ?? []) { const take = Math.min(left, s); usd += take * p; left -= take; if (left < 1e-9) break; }
  return left > 1e-9 || !usd ? null : { usd, price: usd / shares };
}

export async function getJson(url, { body = null, timeout = 20000, tries = 3 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout), headers: { Accept: "application/json", "User-Agent": "d1-hoops-analytics", ...(body ? { "Content-Type": "application/json" } : {}) } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 600 * i)); }
  }
}

/**
 * Open games that start before `until` (ms), soonest first. `series` picks the sport (men's college basketball by default).
 * Games with a draw (3-way) are left out unless `draws` is set: the paper bot's engine prices two complementary sides.
 */
export async function openGames(until, series = CBB_SERIES, { draws = false } = {}) {
  const out = [];
  for (let offset = 0; offset < 600; offset += 50) {
    const page = await getJson(`${GAMMA}/events?series_id=${series}&closed=false&limit=50&offset=${offset}&order=startTime&ascending=true`);
    for (const e of page) { const g = compactEvent(e); if (g && (draws || !g.draw) && Date.parse(g.start) <= until) out.push(g); }
    if (page.length < 50 || Date.parse(page.at(-1).startTime) > until) break;
  }
  return out;
}

/** Books for many tokens, keyed by token id. Batches of 100. */
export async function books(tokens) {
  const out = new Map();
  for (let i = 0; i < tokens.length; i += 100) {
    const page = await getJson(`${CLOB}/books`, { body: tokens.slice(i, i + 100).map(token_id => ({ token_id })) });
    for (const b of page) out.set(b.asset_id, compactBook(b));
  }
  return out;
}

/** Final settlement of a closed event: 1/0 per moneyline outcome, 0.5 each for a cancelled game, null while open. */
export async function settlement(slug) {
  const e = (await getJson(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`))[0];
  return payoutOf(e && compactEvent(e));
}

/**
 * The same from an event already in hand (compactEvent's result), so the site can settle a visitor's bets in the browser.
 * Two-way: [outcome 0, outcome 1]. Three-way: [team 0, team 1, draw], each its own Yes market paying 1, 0, or 0.5 when
 * Polymarket voids it; null until all three are settled and exactly one side has won (or all are void).
 */
export function payoutOf(g) {
  if (!g?.closed || g.prices.length !== 2) return null;
  const settled = p => (p > 0.99 || p < 0.01 || Math.abs(p - 0.5) < 0.005 ? Math.round(p * 2) / 2 : null);
  if (g.draw) {
    const pays = [...g.prices, g.draw.price].map(settled);
    if (pays.some(p => p == null)) return null;
    const wins = pays.filter(p => p === 1).length, voids = pays.filter(p => p === 0.5).length;
    return (wins === 1 && voids === 0) || voids === 3 ? pays : null;
  }
  const [a, b] = g.prices;
  if (Math.abs(a + b - 1) > 0.01) return null;
  return a > 0.99 || a < 0.01 || Math.abs(a - 0.5) < 0.005 ? [Math.round(a * 2) / 2, Math.round(b * 2) / 2] : null;
}

/** ESPN scoreboard events → what we use, keyed by "espnHomeId:espnAwayId". */
export function compactScoreboard(data) {
  return (data?.events ?? []).map(ev => {
    const c = ev.competitions?.[0], home = c?.competitors?.find(x => x.homeAway === "home"), away = c?.competitors?.find(x => x.homeAway === "away");
    if (!home || !away) return null;
    const st = ev.status ?? c.status;
    return { id: String(ev.id), date: ev.date, neutral: !!c.neutralSite, state: st?.type?.state ?? "pre", done: !!st?.type?.completed, name: st?.type?.name ?? "", period: st?.period ?? 0, clock: st?.clock ?? 0, odds: c.odds?.[0] ?? null,
      home: { id: String(home.team?.id), name: home.team?.displayName, short: home.team?.shortDisplayName ?? home.team?.location, score: Number(home.score ?? 0), alt: [home.team?.name, home.team?.location, home.team?.shortDisplayName].filter(Boolean) },
      away: { id: String(away.team?.id), name: away.team?.displayName, short: away.team?.shortDisplayName ?? away.team?.location, score: Number(away.score ?? 0), alt: [away.team?.name, away.team?.location, away.team?.shortDisplayName].filter(Boolean) } };
  }).filter(Boolean);
}

/**
 * Pair Polymarket games with ESPN events: both display names match, or one matches and the start times are within
 * 3 hours with a single candidate. Returns { pm, espn, homeIdx } (homeIdx = which Polymarket outcome is ESPN's home team).
 */
export function pairGames(pmGames, espnEvents) {
  // Other sports name teams differently on Polymarket ("Eagles" in the NFL, "Montana State" in college football), so each
  // side also answers to ESPN's nickname, location and short name. A pair still needs both names to land on opposite sides.
  const keys = s => [...new Set([s.name, ...(s.alt ?? [])].map(norm).filter(Boolean))];
  const sideOf = (ev, k) => (keys(ev.home).includes(k) ? "home" : keys(ev.away).includes(k) ? "away" : null);
  const byName = new Map();
  for (const ev of espnEvents) for (const s of [ev.home, ev.away]) for (const k of keys(s)) byName.set(k, [...(byName.get(k) ?? []), ev]);
  const near = (ev, g) => Math.abs(Date.parse(ev.date) - Date.parse(g.start)) < 3 * 3600e3;
  const out = [], used = new Set();
  for (const g of pmGames) {
    const n = g.teams.map(norm);
    const cands = [...new Set([...(byName.get(n[0]) ?? []), ...(byName.get(n[1]) ?? [])])].filter(ev => near(ev, g) && !used.has(ev.id));
    const both = cands.filter(ev => { const a = sideOf(ev, n[0]), b = sideOf(ev, n[1]); return a && b && a !== b; });
    const ev = both.length === 1 ? both[0] : both.length === 0 && cands.length === 1 ? cands[0] : null;
    if (!ev) continue;
    const s0 = sideOf(ev, n[0]), s1 = sideOf(ev, n[1]);
    const homeIdx = s0 === "home" ? 0 : s1 === "home" ? 1 : s0 === "away" ? 1 : 0;
    used.add(ev.id);
    out.push({ pm: g, espn: ev, homeIdx });
  }
  return out;
}
