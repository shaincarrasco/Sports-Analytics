// The lobby's sections: Live now, Starting soon (next 3 hours), Later today, Tomorrow, and Later for anything further
// out. Eastern days, as everywhere on the site. Pure, so it is tested (lobby-sections.test.ts).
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

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
export const etDayOf = (t: number) => ET.format(new Date(t));

export function sectionOf(g: Pick<BookGame, "status" | "start">, now: number): SectionKey | null {
  if (g.status === "final") return null;
  const t = Date.parse(g.start);
  if (!Number.isFinite(t)) return null;
  if (isUnderWay(g, now)) return now - t < LIVE_CAP_MS ? "live" : null;
  if (t - now <= SOON_MS) return "soon";
  const day = etDayOf(t);
  if (day === etDayOf(now)) return "today";
  if (day === etDayOf(now + 24 * 3600e3) || day === etDayOf(now + 20 * 3600e3)) return "tomorrow";
  return "later";
}

/** The board: games by section, soonest first (live: earliest start first). */
export function board<T extends Pick<BookGame, "status" | "start">>(games: T[], now: number): Record<SectionKey, T[]> {
  const out: Record<SectionKey, T[]> = { live: [], soon: [], today: [], tomorrow: [], later: [] };
  for (const g of games) { const s = sectionOf(g, now); if (s) out[s].push(g); }
  for (const k of Object.keys(out) as SectionKey[]) out[k].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return out;
}
