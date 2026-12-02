// Turns one game from picks.json (scripts/build-picks.mjs) and the live Polymarket price into a pick and its reasons.
// Pure, so it can be tested. The rule (docs/parlay-advisor.md): the market price sets the pick when there is one, because no
// model we tested beat it before tip-off; otherwise DHR. Schedule and situation factors are reasons with their measured
// size; in testing they did not improve on either (T12, T13), so they never move the pick.

export type Factors = {
  games: number; rest: number; b2b: number; g4: number; g7: number; road: number; lastLoss: number; lastMargin: number; lastMiss: number;
  upsetLoss: number; upsetWin: number; form3: number; streak: number; lastOpp: string | null;
  last: { day: string; margin: number; site: string; expWp: number | null } | null;
};
type Stats = Record<"efg" | "tov" | "orb" | "ftr" | "threeRate" | "threePct" | "paintShare" | "fastBreakShare", number | null>;
export type Style = { tempo: number | null; tRank: number | null; off: Stats | null; offRanks: Stats | null; def: Stats | null; defRanks: Stats | null };
export type Coach = { name: string | null; start: number; capped: boolean; own: number; avgRank: number | null; ncaa: number; best: string | null; before: { season: number; rank: number } | null; nowVsLast: number | null };
export type Side = { id: string | null; slug: string | null; name: string; short: string | null; logo: string | null; rank: number | null; adjEM: number | null; record: string | null; conf: string | null; oRank: number | null; dRank: number | null; streak: string | null; mid: boolean | null; style: Style | null; coach: Coach | null };
export type Out = { name: string; pos: string | null; status: string; sure: boolean; mpg: number | null; missed: number | null; points: number | null };
export type PickGame = {
  id: string; espnId: string | null; start: string; neutral: boolean; venue: string | null; city: string | null; state: string | null; confGame: boolean;
  home: Side; away: Side; dhr: { wp: number; margin: number }; situation: { home: Factors; away: Factors }; x: number[]; sitPoints: number | null;
  out: { home: Out[]; away: Out[] }; outPoints: number | null;
};
export type Measured = { points: number; se: number; t: number; test: number; testSe: number; sameSign: boolean };
export type PicksModel = { homeEdge: number | null; carry?: number; T15?: Record<string, { gain: number; range: [number, number]; pass: boolean; llPmTest: number; llDhrTest: number; test: number }> | null; factors: string[]; points: Record<string, Measured>; T12: { gain: number; range: [number, number]; pass: boolean }; T13: { gain: number; range: [number, number]; pass: boolean }; trainGames: number; testGames: number };
export type Reason = { kind: "price" | "teams" | "play" | "coach" | "floor" | "legs" | "last" | "form" | "out" | "total"; text: string; note?: string; leans?: "home" | "away" | null };
export type Pick = { side: "home" | "away"; prob: number; source: "market" | "ratings"; tossUp: boolean; agree: boolean | null; reasons: Reason[]; tags: string[] };

const pct = (p: number) => `${Math.round(p * 100)}%`;
const pts = (v: number) => `${Math.abs(v).toFixed(1)}`;
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const signedPts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
/** "worth +0.4 pts last season, −0.2 this season" from the round 3 fit; per unit of the factor. */
export function measured(m: Measured | undefined, unit = "") {
  if (!m) return "";
  const real = Math.abs(m.t) >= 2 && m.sameSign;
  return `measured ${signedPts(m.points)}${unit} last season, ${signedPts(m.test)} this season${real ? "" : m.sameSign ? ", too small to trust" : ", flips sign: noise"}`;
}

export function pickFor(g: PickGame, fairHome: number | null, model: PicksModel): Pick {
  const source = fairHome != null ? "market" : "ratings";
  const pHome = fairHome ?? g.dhr.wp, side = pHome >= 0.5 ? "home" : "away", other = side === "home" ? "away" : "home";
  const prob = side === "home" ? pHome : 1 - pHome;
  const P = g[side], O = g[other], name = (s: "home" | "away") => g[s].name;
  const dhrSide = g.dhr.wp >= 0.5 ? "home" : "away", dhrMargin = Math.abs(g.dhr.margin), dhrProb = dhrSide === "home" ? g.dhr.wp : 1 - g.dhr.wp;
  const agree = fairHome == null ? null : dhrSide === side;
  const M = model.points, reasons: Reason[] = [];

  // 1. Price.
  if (source === "market") {
    const r = agree ? `Our ratings agree: ${name(dhrSide)} by ${pts(dhrMargin)} (${pct(dhrProb)}).` : `Our ratings lean ${name(dhrSide)} by ${pts(dhrMargin)} (${pct(dhrProb)}); the market sets the pick, since nothing we tested beat its price before tip-off.`;
    reasons.push({ kind: "price", text: `Polymarket has ${P.name} at ${pct(prob)}. ${r}`, leans: side });
  } else reasons.push({ kind: "price", text: `No tradeable Polymarket price, so this is our ratings' pick: ${P.name} by ${pts(dhrMargin)} (${pct(prob)}).`, leans: side });

  // 2. Teams.
  if (P.rank != null && O.rank != null) {
    const mu = (a: Side, b: Side) => (a.oRank != null && b.dRank != null ? `${a.name}'s offense (No. ${a.oRank}) vs ${b.name}'s defense (No. ${b.dRank})` : null);
    const m = [mu(P, O), mu(O, P)].filter(Boolean).join("; ");
    reasons.push({ kind: "teams", text: `DHR ranks ${P.name} No. ${P.rank} and ${O.name} No. ${O.rank}.${m ? ` ${m}.` : ""}`, leans: P.rank < O.rank ? side : other });
  } else if (O.rank == null || P.rank == null) reasons.push({ kind: "teams", text: `${(P.rank == null ? P : O).name} isn't a Division I team, so its strength is a rough estimate.`, leans: null });

  // 2b. How they play: pace, identity, and where one side's strength meets the other's weakness. Descriptive.
  const play = playLine(g);
  if (play) reasons.push({ kind: "play", text: play, note: "How they play describes the matchup; style clashes beyond the ratings haven't been tested.", leans: null });

  // 2c. Coaches.
  for (const s of [side, other] as const) { const c = coachLine(g[s]); if (c) reasons.push({ kind: "coach", text: c, note: s === other ? "A coach's work already shows in the team's rating, so this is context, not a separate edge. Coaches from ESPN, which can date a hire a season early, so averages skip each coach's first listed season. Ranks from season ratings back to 2016-17." : undefined, leans: null }); }

  // 3. Floor.
  const where = [g.venue, g.city].filter(Boolean).join(", ");
  if (g.neutral) reasons.push({ kind: "floor", text: `Neutral floor${where ? ` (${where})` : ""}: no home edge.`, leans: null });
  else {
    const alt = g.x[model.factors.indexOf("altitude")] === 1;
    reasons.push({ kind: "floor", text: `${g.home.name} at home${where ? ` (${where})` : ""}${model.homeEdge ? `, worth about ${model.homeEdge.toFixed(1)} points in the ratings` : ""}.${alt ? ` It also plays at altitude (${measured(M.altitude)}).` : ""}`, leans: "home" });
  }

  // 4. Legs: rest, packed schedule, long road trips.
  const legs = (s: "home" | "away") => {
    const f = g.situation[s], bits: string[] = [];
    if (f.games === 0) return null;
    if (f.b2b) bits.push("second game on back-to-back days");
    else if (f.g4 >= 2) bits.push(`${ord(f.g4 + 1)} game in 5 days`);
    else if (f.g7 >= 3) bits.push(`${ord(f.g7 + 1)} game in 8 days`);
    if (f.road >= 2) bits.push(`${ord(f.road + 1)} straight game away from home`);
    if (!bits.length && f.rest >= 6) bits.push(`${f.rest >= 7 ? "a week or more" : `${f.rest} days`} since its last game`);
    return bits.length ? `${g[s].name}: ${bits.join(", ")}` : null;
  };
  const restLine = (s: "home" | "away") => { const f = g.situation[s]; return f.games ? `${g[s].name} ${f.rest === 1 ? "played yesterday" : `${f.rest >= 7 ? "7+" : f.rest} days rest`}` : null; };
  const tired = [legs("away"), legs("home")].filter(Boolean);
  const roadGap = g.situation.home.road - g.situation.away.road;
  reasons.push({ kind: "legs", text: tired.length ? `${tired.join(". ")}.` : `Nothing unusual in the schedule: ${[restLine("away"), restLine("home")].filter(Boolean).join(", ")}.`,
    note: `Tired legs: games packed into a few days ${measured(M.g4, " pts a game")}; back-to-backs ${measured(M.b2b)}; each straight road game ${measured(M.road)}.`, leans: roadGap === 0 ? null : roadGap > 0 ? "away" : "home" });

  // 5. Last game: bounce-backs and letdowns.
  const lastLine = (s: "home" | "away") => {
    const f = g.situation[s]; if (!f.last) return null;
    const m = f.last.margin, vs = f.lastOpp ? `${f.last.site === "home" ? "vs" : f.last.site === "away" ? "at" : "vs"} ${f.lastOpp}` : "";
    const tag = f.upsetLoss ? `, an upset (DHR had them at ${pct(f.last.expWp ?? 0)})` : f.upsetWin ? `, an upset win (DHR gave them ${pct(f.last.expWp ?? 0)})` : "";
    return `${g[s].name} ${m > 0 ? "won" : "lost"} by ${Math.abs(m)} ${vs}${tag}`.trim();
  };
  const lasts = [lastLine("away"), lastLine("home")].filter(Boolean);
  if (lasts.length) reasons.push({ kind: "last", text: `Last time out: ${lasts.join("; ")}.`, note: `Bounce-back after a loss ${measured(M.lastLoss)}; after an upset loss ${measured(M.upsetLoss)}; letdown after an upset win ${measured(M.upsetWin)}.`, leans: null });

  // 6. Form and streaks.
  const formLine = (s: "home" | "away") => {
    const f = g.situation[s], bits: string[] = [];
    if (Math.abs(f.streak) >= 3) bits.push(`${f.streak > 0 ? "won" : "lost"} ${Math.abs(f.streak)} straight`);
    if (f.games >= 3 && Math.abs(f.form3) >= 6) bits.push(`${f.form3 > 0 ? "beat" : "fell short of"} the ratings by ${pts(f.form3)} a game over its last 3`);
    return bits.length ? `${g[s].name} has ${bits.join(" and ")}` : null;
  };
  const forms = [formLine("away"), formLine("home")].filter(Boolean);
  if (forms.length) reasons.push({ kind: "form", text: `${forms.join(". ")}.`, note: `Hot and cold form beyond the ratings ${measured(M.form3, " per point")}; streaks ${measured(M.streak, " per game")}.`, leans: null });

  // 7. Who is out (untested estimate).
  const outLine = (s: "home" | "away") => g.out[s].filter(o => (o.points ?? 0) >= 0.3).slice(0, 2).map(o => `${o.name}${o.mpg ? ` (${o.mpg} min a game)` : ""}, ${o.sure ? o.status.toLowerCase() : `probably out: ${o.status.toLowerCase()}`}, about ${pts(o.points ?? 0)} pts`);
  const outs = (["away", "home"] as const).flatMap(s => { const l = outLine(s); return l.length ? [`${g[s].name} without ${l.join("; ")}`] : []; });
  if (outs.length) reasons.push({ kind: "out", text: `${outs.join(". ")}.`, note: "Injury costs are an estimate from each player's rating and minutes, counting only the share of rated games each player was there for; not yet tested against results.", leans: g.outPoints == null || Math.abs(g.outPoints) < 0.3 ? null : g.outPoints > 0 ? "home" : "away" });

  // 8. Everything situational, added up.
  if (g.sitPoints != null && Math.abs(g.sitPoints) >= 0.1) {
    const toward = g.sitPoints > 0 ? "home" : "away";
    reasons.push({ kind: "total", text: `All schedule and situation factors together: ${pts(g.sitPoints)} pts toward ${name(toward)}.`, note: `Shown, not used: across ${model.trainGames.toLocaleString("en-US")} games last season and ${model.testGames.toLocaleString("en-US")} this season they didn't improve on the ratings or the market.`, leans: toward });
  }
  return { side, prob, source, tossUp: prob < 0.53, agree, reasons, tags: midTags(g, pHome) };
}

const season = (y: number) => `${y - 1}-${String(y).slice(2)}`;
const SUFFIX = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv"]);
const surname = (name: string) => name.split(" ").filter(w => !SUFFIX.has(w.toLowerCase())).at(-1) ?? name;
/** One line on a team's coach: time here, how the team has ranked with that coach, and where it stands this season. */
export function coachLine(t: Side, now = 2027): string | null {
  const c = t.coach; if (!c?.name) return null;
  const sur = surname(c.name), years = now - c.start + 1;
  // ESPN can list a coach one season early, so the time here is given as a range.
  const tenure = c.capped ? `here at least ${now - c.start} seasons` : c.start >= now ? "in year 1 here" : `in year ${years - 1} or ${years} here`;
  const bits: string[] = [];
  if (c.avgRank != null && c.own > 0) bits.push(`Under ${sur}, ${t.name} has ranked No. ${c.avgRank} nationally on average over ${c.own} full season${c.own === 1 ? "" : "s"}, with ${c.ncaa ? `${c.ncaa} NCAA trip${c.ncaa === 1 ? "" : "s"}${c.best ? ` (best: ${c.best})` : ""}` : "no NCAA trips"}${c.before ? `; it was No. ${c.before.rank} in ${season(c.before.season)}, before ${sur}` : ""}.`);
  else if (c.before) bits.push(`${t.name} was No. ${c.before.rank} in ${season(c.before.season)}, before ${sur}.`);
  if (c.nowVsLast != null && Math.abs(c.nowVsLast) >= 25) bits.push(`This season it is ${Math.abs(c.nowVsLast)} spots ${c.nowVsLast > 0 ? "ahead of" : "behind"} where last season's finish pointed.`);
  return `${t.name}: ${c.name}, ${tenure}.${bits.length ? ` ${bits.join(" ")}` : ""}`;
}

const MATCH: Record<"efg" | "tov" | "orb" | "ftr", [string, string]> = {
  efg: ["shoots it well", "gives up good looks"], tov: ["takes care of the ball", "rarely forces turnovers"],
  orb: ["crashes the offensive glass", "gives up offensive rebounds"], ftr: ["gets to the free-throw line", "fouls a lot"],
};
/** Pace, each side's identity, and up to two places where one offense's strength meets the other defense's weakness. */
export function playLine(g: PickGame): string | null {
  const H = g.home, A = g.away, out: string[] = [];
  const pace = (t: Side) => t.style?.tRank ?? null;
  const ph = pace(H), pa = pace(A);
  if (ph != null && pa != null) {
    const fast = (r: number) => r <= 60, slow = (r: number) => r >= 305;
    const [f, sl] = fast(ph) && slow(pa) ? [H, A] : fast(pa) && slow(ph) ? [A, H] : [null, null];
    if (f && sl) out.push(`Pace clash: ${f.name} plays fast (No. ${pace(f)} in tempo), ${sl.name} slow (No. ${pace(sl)})`);
    else if (fast(ph) && fast(pa)) out.push(`Both teams play fast (No. ${ph} and No. ${pa} in tempo)`);
    else if (slow(ph) && slow(pa)) out.push(`Both teams grind it out (No. ${ph} and No. ${pa} in tempo)`);
  }
  for (const t of [A, H]) {
    const r = t.style?.offRanks, o = t.style?.off; if (!r || !o) continue;
    if (r.threeRate != null && r.threeRate <= 40 && o.threeRate != null) out.push(`${t.name} lives on threes (${Math.round(o.threeRate)}% of its shots${o.threePct != null ? `, making ${Math.round(o.threePct)}%` : ""})`);
    else if (r.paintShare != null && r.paintShare <= 40) out.push(`${t.name} scores inside (No. ${r.paintShare} in share of points in the paint)`);
    if (r.fastBreakShare != null && r.fastBreakShare <= 30) out.push(`${t.name} runs in transition (No. ${r.fastBreakShare} in fast-break share)`);
  }
  const clashes: { gap: number; text: string }[] = [];
  for (const [x, y] of [[A, H], [H, A]] as const) {
    const o = x.style?.offRanks, d = y.style?.defRanks; if (!o || !d) continue;
    for (const k of Object.keys(MATCH) as (keyof typeof MATCH)[]) {
      const ro = o[k], rd = d[k];
      if (ro != null && rd != null && ro <= 75 && rd >= 250) clashes.push({ gap: rd - ro, text: `${x.name} ${MATCH[k][0]} (No. ${ro}) and ${y.name} ${MATCH[k][1]} (No. ${rd})` });
    }
  }
  out.push(...clashes.sort((a, b) => b.gap - a.gap).slice(0, 2).map(c => c.text));
  return out.length ? `${out.join(". ")}.` : null;
}

/** Highlights for mid-major games (outside the ACC, Big Ten, Big 12, Big East and SEC). Not edges: see T15. */
export function midTags(g: PickGame, pHome: number): string[] {
  const tags: string[] = [], H = g.home, A = g.away;
  if (H.mid == null || A.mid == null || H.rank == null || A.rank == null) return tags;
  const worst = Math.max(H.rank, A.rank);
  if (H.mid && A.mid && worst <= 100) tags.push("Mid-major showdown");
  else if (H.mid && A.mid && worst <= 150) tags.push("Solid mid-major matchup");
  if (H.mid !== A.mid) {
    const [m, p] = H.mid ? [H, pHome] : [A, 1 - pHome];
    if (p >= 0.5) tags.push(`${m.name} favoured over a power team`);
    else if (p >= 0.2) tags.push(`Upset watch: ${m.name} ${Math.round(p * 100)}%`);
  }
  // A top-50 mid-major is worth a look only against a real opponent, not in a guarantee game.
  for (const [t, o] of [[H, A], [A, H]] as const) if (t.mid && t.rank! <= 50 && o.rank! <= 200) tags.push(`Top-50 mid-major: ${t.name}`);
  return tags;
}
