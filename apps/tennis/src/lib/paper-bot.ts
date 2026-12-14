// What the D1 Hoops paper bot did on a Deuce match, for the Predictions rows and the Match Brief sheet. Since 2026-12-13
// (docs/sportsbook.md): the bot (bot/**, published as bot.json on the repo's bot-data branch) bets pretend money on
// Polymarket tennis matches it pairs to Deuce's forecasts, and from bot.json v2 every tennis game carries `deuceId`, the
// Deuce match id it paired to. v1 snapshots have no tennis, so nothing shows. This is the bot's own activity, shown as a
// paper bet with its price; Baseline's own data still carries no odds and the page adds no value or edge wording.

// Same file and override as the D1 Hoops /bot/ page (src/app/bot/bot-view.tsx, src/lib/book-data.ts).
export const BOT_URL = process.env.NEXT_PUBLIC_BOT_URL || "https://raw.githubusercontent.com/shaincarrasco/Sports-Analytics/bot-data/bot.json";
const FALLBACK_HOOPS = "https://shaincarrasco.github.io/Sports-Analytics/d1-hoops";

/** D1 Hoops' root beside this site (they share one folder on GitHub Pages), from this site's own base path. */
export function hoopsRoot(base: string = process.env.NEXT_PUBLIC_BASE_PATH ?? "") {
  const cut = base.lastIndexOf("/");
  return cut > 0 ? `${base.slice(0, cut)}/d1-hoops` : FALLBACK_HOOPS;
}
/** The Sportsbook's page for one Polymarket game. */
export const sportsbookHref = (slug: string, base?: string) => `${hoopsRoot(base)}/book/game/?slug=${encodeURIComponent(slug)}`;

type Side = "home" | "away";
type Fill = { strat: string; side: Side; team: string; price: number; cost: number; pnl?: number | null; payout?: number | null };
type GameRef = { slug: string; sport?: string; deuceId?: string | null };
type Plan = GameRef & { bets?: { strat: string; status: string; side?: Side | null; team?: string | null; price?: number; usd?: number | null }[] };
type Settled = GameRef & { result: Side | "void"; fills?: Fill[] };
type Position = GameRef & { fills?: Fill[] };
type Waiting = GameRef & { strat: string; team: string; price: number; cost: number };
export type BotSnap = {
  v?: number; upcoming?: Plan[]; onNow?: GameRef[]; games?: Settled[];
  live?: { positions?: Position[]; waiting?: Waiting[] } | null;
  strategies?: { key: string; label: string }[] | null;
};

export type BotBet = { strat: string; label: string; team: string; usd: number; price: number; state: "riding" | "bid" | "won" | "lost" | "refunded"; pnl: number | null };
export type BotActivity = { slug: string; bets: BotBet[] };

const NAMES: Record<string, string> = { deuce: "Deuce tennis model", picks: "Market favourite", learner: "Learning model", maker_join: "Waiting bids", live_blend: "Live model" };
const r2 = (v: number) => Math.round(v * 100) / 100;
const isTennis = (g: GameRef) => !g.sport || g.sport === "tennis";

/** The bot's bets on one Deuce match, or null (v1 snapshot, no paired game, or no bet). */
export function botActivity(snap: BotSnap | null | undefined, deuceId: string): BotActivity | null {
  if (!snap || (snap.v ?? 1) < 2 || !deuceId) return null;
  const label = (k: string) => snap.strategies?.find(s => s.key === k)?.label ?? NAMES[k] ?? k;
  const mine = <T extends GameRef>(list: T[] | null | undefined) => (list ?? []).filter(g => isTennis(g) && g.deuceId != null && String(g.deuceId) === deuceId);
  const settled = mine(snap.games), positions = mine(snap.live?.positions), plans = mine(snap.upcoming), refs = [...settled, ...positions, ...plans, ...mine(snap.onNow)];
  if (!refs.length) return null;
  // Waiting bids may not carry deuceId themselves: match them by the slug of a paired game.
  const slugs = new Set(refs.map(g => g.slug));
  const bid = (w: Waiting): BotBet => ({ strat: w.strat, label: label(w.strat), team: w.team, usd: r2(w.cost), price: w.price, state: "bid", pnl: null });
  let bets: BotBet[] = [];
  if (settled.length) {
    const g = settled[0];
    bets = (g.fills ?? []).map(f => {
      const state = g.result === "void" ? "refunded" : g.result === f.side ? "won" : "lost";
      const pnl = f.pnl ?? (state === "lost" ? -f.cost : null);
      return { strat: f.strat, label: label(f.strat), team: f.team, usd: r2(f.cost), price: f.price, state, pnl: pnl == null ? null : r2(pnl) };
    });
  } else {
    const held = positions.flatMap(p => p.fills ?? []).map((f): BotBet => ({ strat: f.strat, label: label(f.strat), team: f.team, usd: r2(f.cost), price: f.price, state: "riding", pnl: null }));
    const bids = (snap.live?.waiting ?? []).filter(w => slugs.has(w.slug)).map(bid);
    bets = [...held, ...bids];
    // Before the live section lists it (or with a v2 bot that hasn't published it yet), the plan says what was placed.
    if (!bets.length) {
      bets = plans.flatMap(p => (p.bets ?? []).filter(b => (b.status === "placed" || b.status === "waiting") && b.team && b.price != null && b.usd != null)
        .map((b): BotBet => ({ strat: b.strat, label: label(b.strat), team: b.team!, usd: r2(b.usd!), price: b.price!, state: b.status === "placed" ? "riding" : "bid", pnl: null })));
    }
  }
  return bets.length ? { slug: (settled[0] ?? positions[0] ?? plans[0] ?? refs[0]).slug, bets } : null;
}

const money = (v: number) => `$${Math.abs(v).toFixed(2)}`;
export const cents = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}¢`;
/** "$1.00 on Learner Tien at 42¢" */
export const betWhat = (b: BotBet) => `${b.state === "bid" ? "Bid " : ""}${money(b.usd)} on ${b.team} at ${cents(b.price)}`;
/** "waiting", "won +$1.38", "lost −$1.00", "bid not filled yet", "refunded" */
export function betResult(b: BotBet): string {
  if (b.state === "riding") return "waiting";
  if (b.state === "bid") return "not filled yet";
  if (b.state === "refunded") return "match void, refunded";
  if (b.pnl == null) return b.state;
  return `${b.state} ${b.pnl > 0 ? "+" : b.pnl < 0 ? "−" : ""}${money(b.pnl)}`;
}

// One fetch per page view, shared by every row and the sheet; quietly null on any failure.
let pending: Promise<BotSnap | null> | null = null;
let at = 0;
const FRESH_MS = 5 * 60e3;
export function loadBot(): Promise<BotSnap | null> {
  if (!pending || Date.now() - at > FRESH_MS) {
    at = Date.now();
    pending = fetch(BOT_URL, { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).then(j => (j && typeof j === "object" ? (j as BotSnap) : null)).catch(() => null);
  }
  return pending;
}
