// The lobby's sections: Live now, Starting soon (next 3 hours), Later today, Tomorrow, and Later for anything further
// out. Days are the viewer's own (the cards show start times in the viewer's clock, so "Later today" must agree with
// them); tests pin a time zone. Pure, so it is tested (lobby-sections.test.ts).
import { isUnderWay, type BookGame } from "@/lib/book-data";

export type SectionKey = "live" | "soon" | "today" | "tomorrow" | "later";
export const SECTIONS: { key: SectionKey; title: string; empty: string }[] = [
  { key: "live", title: "Live now", empty: "Nothing under way right now." },
  { key: "soon", title: "Starting soon", empty: "Nothing starts in the next 3 hours." },
  { key: "today", title: "Later today", empty: "Nothing else today." },
  { key: "tomorrow", title: "Tomorrow", empty: "Polymarket lists most of tomorrow's games during the day before." },
  { key: "later", title: "Later", empty: "" },
];
export const SOON_MS = 3 * 3600e3;
/** A game still "live" this long after its start is left off the board: the snapshot is stale, not the game. */
export const LIVE_CAP_MS = 6 * 3600e3;

const fmts = new Map<string, Intl.DateTimeFormat>();
/** "2026-12-13" in a time zone (the viewer's when none is given). */
export const dayOf = (t: number, timeZone?: string) => {
  const k = timeZone ?? "";
  if (!fmts.has(k)) fmts.set(k, new Intl.DateTimeFormat("en-CA", timeZone ? { timeZone } : {}));
  return fmts.get(k)!.format(new Date(t));
};

export function sectionOf(g: Pick<BookGame, "status" | "start">, now: number, timeZone?: string): SectionKey | null {
  if (g.status === "final") return null;
  const t = Date.parse(g.start);
  if (!Number.isFinite(t)) return null;
  if (isUnderWay(g, now)) return now - t < LIVE_CAP_MS ? "live" : null;
  if (t - now <= SOON_MS) return "soon";
  const day = dayOf(t, timeZone);
  if (day === dayOf(now, timeZone)) return "today";
  if (day === dayOf(now + 24 * 3600e3, timeZone) || day === dayOf(now + 20 * 3600e3, timeZone)) return "tomorrow";
  return "later";
}

/** The board: games by section, soonest first (live: earliest start first). */
export function board<T extends Pick<BookGame, "status" | "start">>(games: T[], now: number, timeZone?: string): Record<SectionKey, T[]> {
  const out: Record<SectionKey, T[]> = { live: [], soon: [], today: [], tomorrow: [], later: [] };
  for (const g of games) { const s = sectionOf(g, now, timeZone); if (s) out[s].push(g); }
  for (const k of Object.keys(out) as SectionKey[]) out[k].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return out;
}
