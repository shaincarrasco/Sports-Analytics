// Turns the text of a Polymarket slip screenshot into legs, and finds each leg's game on ESPN's schedule.
// The text comes from an on-device reader (src/app/my-parlays/read-shot.ts). It's close but not clean: team badges and
// sport icons turn into stray characters at the start of a line ("S$ Miami (OH) vs. Bowling Green"), so names are only
// trusted once both sides of a matchup are found on the schedule. Pure functions only.
import { LEAGUES, NO_EVENT, type Event, type LeagueKey, type Leg, type Market, type Pick } from "./my-parlays";

export type ShotLeg = { a: string; b: string; time: string | null; dayWord: string | null; text: string; market: Market; line: number | null; over: boolean | null; price: number | null };
export type Shot = { markets: number | null; stake: number | null; pays: number | null; multiple: number | null; legs: ShotLeg[] };

const num = (s: string) => Number(s.replace(/,/g, ""));
const GAME = /^(.*?\S)\s+v[s5]\.?\s+(.+)$/i;
const CLOCK = /(\d{1,2}):(\d{2})\s*([AP])\.?M/i;
// Day words need a time after them, or "Sunderland" and "Sun Devils" would read as Sunday.
const WHEN = /[\s~—-]*\b(today|tomorrow|yesterday|(?:mon|tue|wed|thu|fri|sat|sun)(?:s|rs|day|sday|nesday|rsday|urday)?(?=,?\s+\d)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2})\b.*$/i;

/** A spread whose decimal point the reader dropped: "+205" was "+20.5". Anything else is kept as read. */
const fixLine = (v: number, raw: string) => (!raw.includes(".") && Math.abs(v) >= 55 && Math.abs(v) % 10 === 5 ? v / 10 : v);

export function parseShot(text: string): Shot {
  const out: Shot = { markets: null, stake: null, pays: null, multiple: null, legs: [] };
  let game: { a: string; b: string; time: string | null; dayWord: string | null } | null = null;
  for (const raw of text.split("\n")) {
    const s = raw.replace(/[−–]/g, "-").replace(/\s+/g, " ").trim();
    if (!s) continue;
    const vs = s.match(GAME);
    if (vs) {
      const when = vs[2].match(WHEN), clock = vs[2].match(CLOCK);
      const b = vs[2].replace(WHEN, "").replace(CLOCK, "").replace(/[\s,~]+$/, "").trim();
      game = { a: vs[1].trim(), b, dayWord: when ? when[1].toLowerCase() : null, time: clock ? `${(Number(clock[1]) % 12) + (clock[3].toUpperCase() === "P" ? 12 : 0)}:${clock[2]}` : null };
      continue;
    }
    if (!game) {
      const n = s.match(/(\d+)\s+(?:markets|legs|picks)\b/i), x = s.match(/([\d,]+\.?\d*)\s*x\b/i), usd = [...s.matchAll(/\$\s?([\d,]+\.\d{2}|[\d,]+)/g)].map(m => num(m[1]));
      if (n) out.markets = Number(n[1]);
      if (x) out.multiple = num(x[1]);
      if (usd.length) { if (out.stake == null) out.stake = usd[0]; else if (out.pays == null) out.pays = usd[0]; if (usd.length > 1) out.pays = usd[1]; }
      continue;
    }
    const ou = s.match(/\b(over|under)\s+(\d+(?:\.\d)?)/i), adv = /\bto (advance|qualify)\b/i.test(s), win = /\b(to win|moneyline)\b/i.test(s);
    const sp = s.match(/(?:^|\s)([+-]\s?\d+(?:\.\d)?)(?=\s|$)/);
    if (!ou && !adv && !win && !(sp && /spread|\d\s*[%¢]/i.test(s))) continue;
    const pc = s.match(/(\d{1,2}(?:\.\d)?)\s*[%¢]/), price = pc ? Number(pc[1]) / 100 : null;
    const market: Market = ou ? "total" : adv ? "advance" : win ? "ml" : "spread";
    const line = ou ? Number(ou[2]) : market === "spread" ? fixLine(Number(sp![1].replace(/\s/g, "")), sp![1]) : null;
    const team = s.slice(0, ou ? ou.index : market === "spread" ? sp!.index : s.search(/\b(to (win|advance|qualify)|moneyline)\b/i)).trim();
    out.legs.push({ ...game, text: team, market, line, over: ou ? ou[1].toLowerCase() === "over" : null, price: price && price > 0 ? price : null });
  }
  // The multiple and the two dollar figures say the same thing, so one can fill in for another the reader missed.
  if (out.multiple == null && out.stake && out.pays) out.multiple = Math.round((out.pays / out.stake) * 100) / 100;
  if (out.pays == null && out.stake && out.multiple) out.pays = Math.round(out.stake * out.multiple * 100) / 100;
  return out;
}

/** Several screenshots of one long slip: the header from whichever shot has it, and each leg once. */
export function mergeShots(shots: Shot[]): Shot {
  const out: Shot = { markets: null, stake: null, pays: null, multiple: null, legs: [] }, seen = new Set<string>();
  for (const s of shots) {
    out.markets ??= s.markets; out.stake ??= s.stake; out.pays ??= s.pays; out.multiple ??= s.multiple;
    for (const l of s.legs) {
      const tail = (t: string) => key(t).split(" ").slice(-2).join(" ");
      const k = [tail(l.a), tail(l.b), tail(l.text), l.market, l.line, l.over].join("|");
      if (!seen.has(k)) { seen.add(k); out.legs.push(l); }
    }
  }
  return out;
}

/** Words that carry the name: no accents, punctuation or club suffixes, and "State" as "St". */
const key = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ'’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").filter(w => w && !["fc", "afc", "cf", "the"].includes(w)).map(w => (w === "state" ? "st" : w === "saint" ? "st" : w)).join(" ");
/** The name as read, then with one, two and three stray tokens dropped from the front. */
const variants = (s: string) => { const w = s.split(" "); return [0, 1, 2, 3].filter(i => i < w.length).map(i => key(w.slice(i).join(" "))).filter(Boolean); };

type Named = { name: string; short: string; place?: string };
/** 3: the team's place or full name. 1: the start of its full name. 0: no match. */
function nameScore(read: string, t: Named): number {
  const full = key(t.name), exact = new Set([full, key(t.short), key(t.place ?? "")]);
  let best = 0;
  for (const v of variants(read)) best = Math.max(best, exact.has(v) ? 3 : v.length >= 4 && full.startsWith(`${v} `) ? 1 : 0);
  return best;
}

export type Slate = { league: LeagueKey; day: string; events: Event[] };
export type Matched = { leg: Leg; found: boolean };

/** The instant a slip's "Today, 6:00 PM" means, in the reader's own time zone. `taken` is the day of the screenshot. */
export function startOf(l: Timed, taken: Date): Date | null {
  if (!l.time) return null;
  const d = new Date(taken), [h, m] = l.time.split(":").map(Number), w = l.dayWord ?? "today";
  if (w === "tomorrow") d.setDate(d.getDate() + 1);
  else if (w === "yesterday") d.setDate(d.getDate() - 1);
  else if (/\d/.test(w)) { const t = new Date(`${w.replace(".", "")}, ${d.getFullYear()}`); if (!Number.isNaN(t.getTime())) d.setMonth(t.getMonth(), t.getDate()); }
  else if (w !== "today") { const i = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(w.slice(0, 3)); d.setDate(d.getDate() + ((i - d.getDay() + 7) % 7)); }
  d.setHours(h, m, 0, 0);
  return d;
}
type Timed = { time: string | null; dayWord: string | null };

/** Finds a read leg's game and side. Both teams have to be in the same game; the start time settles any tie. */
export function matchLeg(l: ShotLeg, slates: Slate[], taken: Date): Matched {
  const at = startOf(l, taken)?.getTime() ?? null;
  let best: { e: Event; s: Slate; flip: boolean; score: number } | null = null;
  for (const s of slates) for (const e of s.events) for (const flip of [false, true]) {
    const x = nameScore(l.a, flip ? e.home : e.away), y = nameScore(l.b, flip ? e.away : e.home);
    if (!x || !y) continue;
    const off = at == null ? 0 : Math.abs(Date.parse(e.start) - at) / 3600e3;
    const score = x + y - Math.min(off, 48) / 10;
    if (!best || score > best.score) best = { e, s, flip, score };
  }
  const line = l.market === "spread" || l.market === "total" ? l.line : null, price = l.price != null ? { price: l.price } : {};
  // With the matchup known, the side is whichever of its two names the leg's own text fits better.
  const side = (home: Named, away: Named): Pick | null => {
    if (l.over != null) return l.over ? "over" : "under";
    const h = nameScore(l.text, home), a = nameScore(l.text, away);
    return h === a ? null : h > a ? "home" : "away";
  };
  if (best) {
    const { e, s } = best, pick = side(e.home, e.away);
    if (pick) return { found: true, leg: { league: s.league, day: s.day, event: e.id, start: e.start, home: e.home.short, away: e.away.short, market: l.market, pick, line, american: null, ...price } };
  }
  const clean = (t: string) => { const w = t.split(" "); while (w.length > 1 && !/^[A-Z][A-Za-z]/.test(w[0])) w.shift(); return w.join(" ").slice(0, 80); };
  const a = clean(l.a), b = clean(l.b), day = new Date(at ?? taken.getTime());
  const pick = side({ name: b, short: b }, { name: a, short: a }) ?? "away";
  return { found: false, leg: { league: "cbb", day: day.toLocaleDateString("en-CA", { timeZone: "America/New_York" }), event: NO_EVENT, start: day.toISOString(), home: b, away: a, market: l.market, pick, line, american: null, ...price } };
}

/** The Eastern days ESPN would file these legs under. */
export function daysOf(legs: ShotLeg[], taken: Date): string[] {
  const et = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return [...new Set(legs.map(l => et(startOf(l, taken) ?? taken)))].sort().slice(0, 4);
}
export const ALL_LEAGUES = Object.keys(LEAGUES) as LeagueKey[];
