// Tennis for the paper bot (since 2026-12-13): Polymarket's ATP and WTA match markets, paired with Deuce, the site's tennis
// model, whose published predictions.json is the bot's forecaster and its only tennis "scoreboard". Polymarket's tennis is
// mostly Challenger and ITF; Deuce covers tour events and WTA 125 until the Live Tennis API and Tennis API keys are set,
// so most matches stay unpaired: watched (prices, learning) but not bet, with the reason "no Deuce forecast".
// Sides: Polymarket lists the "home" player first; the bot puts outcome 0 in the home slot (homeIdx 0) and outcome 1 in the
// away slot, so a match reads "home vs away" in Polymarket's own order. Pure apart from openTennis (network).
import { GAMMA, compactEvent, getJson } from "../scripts/lib/polymarket.mjs";

/** Polymarket's tennis series, by Deuce's tour names (verified 2026-12-13 via gamma-api /sports). */
export const TOURS = { ATP: 10365, WTA: 10366 };
export const PAIR_WINDOW_MS = 36 * 3600e3;
/**
 * How old Deuce's numbers are: from the later of the file's generated_at (which only moves when a prediction changes: the
 * export skips rewriting an unchanged file) and the response's Last-Modified (GitHub Pages sets it to the deploy time, and
 * deploys run a few times a day). Older than the rule strategies.deuce.maxAgeHours (default 18), the numbers aren't used:
 * no forecast, no bets, "Deuce forecast is stale".
 */
export const deuceGeneratedAt = file => { const t = Date.parse(file?.generated_at ?? ""); return Number.isFinite(t) ? t : null; };
export function deuceAsOf(generatedAt, lastModified) {
  const lm = Date.parse(lastModified ?? ""), ts = [generatedAt, Number.isFinite(lm) ? lm : null].filter(t => t != null);
  return ts.length ? Math.max(...ts) : null;
}
/** True when Deuce's numbers are older than maxAgeHours, or nothing says when they were made. */
export const deuceStale = (asOf, now, maxAgeHours = 18) => asOf == null || now - asOf > maxAgeHours * 3600e3;
/** Fetch Deuce's predictions.json with its Last-Modified header: { file, lastModified }. */
export async function fetchDeuce(url, { timeout = 20000, fetcher = fetch } = {}) {
  const r = await fetcher(url, { signal: AbortSignal.timeout(timeout), headers: { Accept: "application/json", "User-Agent": "d1-hoops-analytics" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { file: await r.json(), lastModified: r.headers.get("last-modified") };
}
export const COVERAGE_NOTE = "Challenger and ITF matches need the Live Tennis API and Tennis API keys in Deuce";

/** Deuce's player key: lowercase, accents stripped, punctuation and hyphens to spaces, tokens sorted. */
export const tokens = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
export const nameKey = s => tokens(s).sort().join(" ");
/** The fallback key: the full surname (last token) and the first name's initial, from the same name. Name order that differs
 * between sources ("Zhang Shuai" / "Shuai Zhang") is already handled by nameKey's sorted tokens. */
const initials = s => { const t = tokens(s); return t.length < 2 ? [] : [`${t[0][0]} ${t.at(-1)}`]; };

/** One Gamma tennis event → compactEvent's parts plus tour, tournament and the two players, or null. */
export function compactTennis(e, tour) {
  const g = compactEvent(e);
  if (!g) return null;
  const title = String(e.title ?? "");
  return { ...g, tour, tournament: title.includes(":") ? title.slice(0, title.indexOf(":")).trim() : null, players: g.teams };
}

/** Open ATP and WTA matches starting before `until` (ms), soonest first. A tour that fails is left out and named in `errors`. */
export async function openTennis(until, get = getJson) {
  const out = [], errors = [];
  for (const [tour, series] of Object.entries(TOURS)) {
    try {
      for (let offset = 0; offset < 600; offset += 50) {
        const page = await get(`${GAMMA}/events?series_id=${series}&closed=false&limit=50&offset=${offset}&order=startTime&ascending=true`);
        for (const e of page) { const g = compactTennis(e, tour); if (g && Date.parse(g.start) <= until) out.push(g); }
        if (page.length < 50 || Date.parse(page.at(-1).startTime) > until) break;
      }
    } catch (err) { errors.push(`${tour}: ${err.message}`); }
  }
  return { games: out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start)), errors };
}

/** Deuce's predictions.json → the matches the bot can use (both players named, a chance for each). */
export function deuceMatches(file) {
  return (file?.matches ?? []).filter(m => m?.p1?.name && m?.p2?.name && Number.isFinite(Number(m.p1_prob))).map(m => ({
    id: String(m.id), date: m.date, tour: String(m.tour ?? "").toUpperCase(), level: m.level ?? null, tournament: m.tournament ?? null, status: m.status ?? "scheduled",
    p1: m.p1.name, p2: m.p2.name, p1Prob: Number(m.p1_prob), lowData: !!m.low_data, winner: m.winner ?? null, score: m.score ?? null,
  }));
}

/**
 * Pair Polymarket matches with Deuce's: same tour, starts within ±36 hours, and both players' keys equal (tokens sorted, so
 * name order doesn't matter), and the Deuce match not started yet. Failing that, the full surname plus the first initial on both players, only when exactly one Deuce
 * match fits. Each Deuce match pairs once. Returns one row per Polymarket match:
 * { pm, deuce (or null), deuceHome (Deuce's chance for the home slot, outcome 0, or null), homeIdx: 0 }.
 */
export function pairTennis(pmGames, deuce) {
  const used = new Set();
  const near = (m, g) => Math.abs(Date.parse(m.date) - Date.parse(g.start)) <= PAIR_WINDOW_MS;
  // Only a Deuce match that hasn't started pairs: its pre-match number is the forecast (a live or finished one is either
  // the same match under way, already past betting, or a different meeting of the same players).
  const notStarted = m => !m.status || m.status === "scheduled";
  const rows = pmGames.map(g => ({ g, cands: deuce.filter(m => m.tour === g.tour && near(m, g) && notStarted(m)) }));
  const orient = (m, g, same) => ({ pm: g, deuce: m, deuceHome: Math.round((same ? m.p1Prob : 1 - m.p1Prob) * 1e4) / 1e4, homeIdx: 0 });
  const out = new Map();
  // Exact names first, for every match, so a fallback never takes a Deuce match another event names exactly.
  for (const { g, cands } of rows) {
    const [a, b] = g.players.map(nameKey);
    const hit = cands.filter(m => !used.has(m.id) && ((nameKey(m.p1) === a && nameKey(m.p2) === b) || (nameKey(m.p1) === b && nameKey(m.p2) === a)));
    if (hit.length === 1) { used.add(hit[0].id); out.set(g.slug, orient(hit[0], g, nameKey(hit[0].p1) === a)); }
  }
  for (const { g, cands } of rows) {
    if (out.has(g.slug)) continue;
    const [a, b] = g.players.map(initials), meets = (x, y) => x.some(k => y.includes(k));
    const fits = cands.filter(m => !used.has(m.id)).map(m => {
      const [p, q] = [initials(m.p1), initials(m.p2)];
      return meets(a, p) && meets(b, q) ? [m, true] : meets(a, q) && meets(b, p) ? [m, false] : null;
    }).filter(Boolean);
    if (fits.length === 1) { used.add(fits[0][0].id); out.set(g.slug, orient(fits[0][0], g, fits[0][1])); }
  }
  return pmGames.map(g => out.get(g.slug) ?? { pm: g, deuce: null, deuceHome: null, homeIdx: 0 });
}

/** Where a tennis match stands for the bot: pre (not started), in (started or live), post (over by Polymarket or Deuce). */
export function tennisState(p, now) {
  if (p.pm.closed || p.pm.ended || ["final", "retired", "walkover"].includes(p.deuce?.status)) return "post";
  if (p.pm.live || p.deuce?.status === "live" || Date.parse(p.pm.start) <= now) return "in";
  return "pre";
}

/** How many of Polymarket's open tennis matches Deuce has a forecast for: the board's coverage line. */
export function coverage(pairs) {
  const pm = pairs.length, paired = pairs.filter(p => p.deuce).length;
  return { pm, paired, note: `Deuce covers ${paired} of ${pm} Polymarket tennis matches. ${COVERAGE_NOTE}.` };
}
