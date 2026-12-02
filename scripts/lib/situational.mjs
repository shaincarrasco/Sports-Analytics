// Schedule and situation factors for a game (docs/parlay-advisor.md, round 3): tired legs, last-game hangovers, form, altitude.
// Pure and shared: the research scripts and the site's picks build call the same code, so the page shows what was tested.
// A team's past games are { day: "YYYY-MM-DD" (Eastern), site: "home" | "away" | "neutral", margin (own points minus the
// opponent's), expMargin and expWp (the walk-forward DHR expectation for that game, or null) }, oldest first.

const DAY = 864e5;
const cap = (v, c) => Math.max(-c, Math.min(c, v));
const gap = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);
export const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

// Home floors at about 4,000 ft or higher (school names, normalized).
export const ALTITUDE = new Set(["airforce", "colorado", "coloradostate", "denver", "northerncolorado", "utah", "utahstate", "weberstate", "byu", "utahvalley", "wyoming", "newmexico", "newmexicostate", "montanastate", "idahostate", "nevada", "southernutah", "northernarizona"]);

/** One team's situation before `day`, when it plays at `site`. Only games before that day count. */
export function teamFactors(past, day, site) {
  const prior = past.filter(g => g.day < day);
  const last = prior.at(-1) ?? null;
  const rest = last ? Math.min(7, gap(last.day, day)) : 7;
  const within = n => prior.filter(g => gap(g.day, day) <= n).length;
  let road = 0;
  if (site !== "home") for (let i = prior.length - 1; i >= 0 && prior[i].site !== "home"; i--) road++;
  const miss = g => (g.expMargin == null ? null : cap(g.margin - g.expMargin, 25));
  const recent = prior.slice(-3).map(miss).filter(v => v != null);
  let streak = 0;
  for (let i = prior.length - 1; i >= 0; i--) { const w = prior[i].margin > 0 ? 1 : -1; if (streak && Math.sign(streak) !== w) break; streak += w; }
  return {
    games: prior.length, rest, b2b: rest === 1 ? 1 : 0, g4: within(4), g7: within(7), road: Math.min(4, road),
    lastLoss: last && last.margin < 0 ? 1 : 0, lastMargin: last ? cap(last.margin, 25) : 0, lastMiss: last ? miss(last) ?? 0 : 0,
    upsetLoss: last && last.margin < 0 && last.expWp != null && last.expWp >= 0.65 ? 1 : 0,
    upsetWin: last && last.margin > 0 && last.expWp != null && last.expWp <= 0.35 ? 1 : 0,
    form3: recent.length ? recent.reduce((s, v) => s + v, 0) / recent.length : 0, streak: cap(streak, 5),
    last: last ? { day: last.day, margin: last.margin, site: last.site, expWp: last.expWp ?? null } : null,
  };
}

// The tested factors, home minus away (altitude is home-only). Order is the model's column order.
export const FACTORS = ["rest", "b2b", "g4", "g7", "road", "lastLoss", "lastMargin", "lastMiss", "upsetLoss", "upsetWin", "form3", "streak", "altitude"];

/** Both teams' situations and the home-minus-away vector, for a game on `day`. */
export function gameFactors({ homePast, awayPast, day, neutral, homeName }) {
  const home = teamFactors(homePast, day, neutral ? "neutral" : "home"), away = teamFactors(awayPast, day, neutral ? "neutral" : "away");
  const x = FACTORS.map(k => (k === "altitude" ? (!neutral && ALTITUDE.has(norm(homeName)) ? 1 : 0) : home[k] - away[k]));
  return { home, away, x };
}

/** Points the factors add to the home margin, given per-factor coefficients (points per unit) keyed by name. */
export function situationPoints(x, coef) {
  return FACTORS.reduce((s, k, i) => s + (coef[k] ?? 0) * x[i], 0);
}
