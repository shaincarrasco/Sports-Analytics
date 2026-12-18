// Your own paper bets on the bot page: $1,000 of pretend money to bet on the same games the bot trades, at the prices
// Polymarket's order book offers when you bet, paid out when Polymarket settles the game. Since 2026-12-07, when Shain
// asked to bet with imaginary money of his own next to the bot's. Nothing leaves the browser: the wallet lives in
// localStorage, prices come straight from Polymarket's public endpoints, and no order is ever sent anywhere.
// Pure functions only; the page keeps the storage, the prices and the settling (src/app/bot/my-bets.tsx).
import { allIn, takerFee } from "../../scripts/lib/edge.mjs";
import { walkAsks, walkBids, type PmLevel } from "../../scripts/lib/polymarket.mjs";

export const START = 1000;
export const MIN_STAKE = 1;
/** The cheapest and dearest prices you can buy at, the range a real game's market trades in before it is decided. */
export const MIN_PRICE = 0.01, MAX_PRICE = 0.99;

/** "draw" only on a 3-way game (soccer and others with a draw: scripts/lib/polymarket.mjs), since 2026-12-18. */
export type Side = "home" | "away" | "draw";
export type BetStatus = "open" | "won" | "lost" | "void" | "sold";
export type MyBet = {
  id: string; slug: string; sport: string; espnId: string | null; home: string; away: string; start: string;
  /** Which of Polymarket's two team outcomes is the home side (a draw bet keeps the game's, for showing it). */
  homeIdx: number;
  side: Side; team: string;
  /** The CLOB token bought (a 3-way game's team or draw "Yes"), since 2026-12-18: settling and cashing out match it rather than trust the market order. Absent on older bets. */
  token?: string;
  /** Average price per share, the fee paid on top, the shares bought and the whole stake (price plus fee). */
  price: number; fee: number; shares: number; cost: number;
  at: number; live: boolean;
  /** Polymarket's chance for your side when you bet (the middle of its bid and ask). */
  chance: number | null;
  status: BetStatus;
  /** What came back: the payout, or the sale for a bet you cashed out. */
  payout: number | null; settledAt: number | null;
};
export type Wallet = { v: 1; start: number; startedAt: number; bets: MyBet[] };

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const freshWallet = (now: number): Wallet => ({ v: 1, start: START, startedAt: now, bets: [] });
/** Polymarket's outcome index for one side: a team's place in the game's two outcomes, and 2 for a 3-way game's draw (payoutOf's order). */
export const outcomeIdx = (side: Side, homeIdx: number) => (side === "draw" ? 2 : side === "home" ? homeIdx : 1 - homeIdx);
/** What a bet is on, in words: the team, or "Draw". */
export const sideName = (side: Side, g: { home: string; away: string }) => (side === "draw" ? "Draw" : g[side]);

export type Quote = { price: number; shares: number; fee: number; cost: number; pays: number; profit: number };
/**
 * What `usd` buys at these asks, the fee inside the stake: the same sum the bot does, shares bought so that price plus
 * Polymarket's taker fee comes to the stake. Null when the book can't take that much.
 */
export function buyQuote(asks: PmLevel[] | null | undefined, usd: number, feeRate: number): Quote | null {
  if (!(usd > 0)) return null;
  const w = walkAsks(asks, usd);
  if (!w) return null;
  const shares = usd / allIn(w.price, feeRate);
  return { price: r4(w.price), shares: r4(shares), fee: r4(shares * takerFee(w.price, feeRate)), cost: r2(usd), pays: r2(shares), profit: r2(shares - usd) };
}
/** Dollars for sale within the asks we hold (the top 12 price levels): the most one bet can take. */
export const depthUsd = (asks: PmLevel[] | null | undefined) => r2((asks ?? []).reduce((s, [p, n]) => s + p * n, 0));

export type Sale = { price: number; fee: number; net: number };
/** Selling every share of a bet into the bids now: the average price, Polymarket's taker fee, and what you'd get. */
export function sellQuote(bids: PmLevel[] | null | undefined, shares: number, feeRate: number): Sale | null {
  const w = walkBids(bids, shares);
  if (!w) return null;
  const fee = shares * takerFee(w.price, feeRate);
  return { price: r4(w.price), fee: r4(fee), net: r2(Math.max(0, w.usd - fee)) };
}

/** A bet from a quote. */
export function makeBet(game: { slug: string; sport: string; espnId: string | null; home: string; away: string; start: string; homeIdx: number }, side: Side, q: Quote, chance: number | null, now: number, live: boolean, token?: string | null): MyBet {
  return {
    id: `b${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
    slug: game.slug, sport: game.sport, espnId: game.espnId, home: game.home, away: game.away, start: game.start, homeIdx: game.homeIdx,
    side, team: sideName(side, game),
    price: q.price, fee: q.fee, shares: q.shares, cost: q.cost, at: now, live, chance: chance == null ? null : r4(chance),
    status: "open", payout: null, settledAt: null, ...(token ? { token } : {}),
  };
}
/**
 * The token a bet holds on a game as Polymarket lists it now (teams' tokens in its order, then the draw's): the one it
 * bought when stored, else by side. Null when a stored token is no longer in the game: never guess another outcome.
 */
export function betToken(b: Pick<MyBet, "side" | "homeIdx" | "token">, ev: { tokens: string[]; draw?: { token: string } | null }): string | null {
  const all = [...ev.tokens, ...(ev.draw ? [ev.draw.token] : [])];
  if (b.token) return all.includes(b.token) ? b.token : null;
  return all[outcomeIdx(b.side, b.homeIdx)] ?? null;
}

/**
 * Adds a bet only if the wallet's cash, read now, still covers it (another tab may have spent it since the slip was
 * priced) and it isn't already there. Returns the new wallet, or the old one and why the bet wasn't taken.
 */
export function addBet(w: Wallet, bet: MyBet): { wallet: Wallet; error: string | null } {
  if (w.bets.some(b => b.id === bet.id)) return { wallet: w, error: null };
  const cash = summarize(w).cash;
  if (cash < bet.cost - 1e-9) {
    const left = `$${cash.toFixed(2)}`, need = `$${bet.cost.toFixed(2)}`;
    return { wallet: w, error: `Not placed: you have ${left} in cash, less than this bet's ${need}. A bet from another tab may have used it.` };
  }
  return { wallet: { ...w, bets: [...w.bets, bet] }, error: null };
}

/**
 * Settles an open bet from Polymarket's payout per outcome (payoutOf: [team 0, team 1] or, with a draw, [team 0, team 1,
 * draw]): $1 a share if your side won, 50¢ if the game was called off. A team bet on a 3-way game loses on a draw.
 */
export function settleBet(b: MyBet, pay: readonly number[], now: number, tokens?: readonly string[]): MyBet {
  if (b.status !== "open") return b;
  // With the game's tokens (payoutOf's order), a bet that stored its token is paid by that token's place, so a change in
  // the order Polymarket lists a 3-way game's markets can't pay the wrong outcome; a token not found stays open.
  const i = b.token && tokens ? tokens.indexOf(b.token) : outcomeIdx(b.side, b.homeIdx);
  const per = i >= 0 ? pay[i] : undefined;
  if (per == null) return b; // a draw bet and a two-way payout: not this game's shape, leave it open
  return { ...b, status: per === 1 ? "won" : per === 0 ? "lost" : "void", payout: r2(b.shares * per), settledAt: now };
}
export function sellBet(b: MyBet, s: Sale, now: number): MyBet {
  return b.status === "open" ? { ...b, status: "sold", payout: s.net, settledAt: now } : b;
}

export type Summary = { cash: number; riding: number; open: number; settled: number; won: number; lost: number; sold: number; staked: number; pnl: number; roi: number | null };
export function summarize(w: Wallet): Summary {
  let cash = w.start, riding = 0, open = 0, won = 0, lost = 0, sold = 0, staked = 0, pnl = 0;
  for (const b of w.bets) {
    cash -= b.cost;
    if (b.status === "open") { riding += b.cost; open++; continue; }
    const back = b.payout ?? 0;
    cash += back; staked += b.cost; pnl += back - b.cost;
    if (b.status === "won") won++; else if (b.status === "lost") lost++; else if (b.status === "sold") sold++;
  }
  return { cash: r2(cash), riding: r2(riding), open, settled: w.bets.length - open, won, lost, sold, staked: r2(staked), pnl: r2(pnl), roi: staked ? r4(pnl / staked) : null };
}

/** Your profit after each settled bet, oldest first: [settled at, profit so far]. */
export function profitPoints(w: Wallet): [number, number][] {
  let v = 0;
  return w.bets.filter(b => b.status !== "open" && b.settledAt != null).sort((a, b) => a.settledAt! - b.settledAt!).map(b => [b.settledAt!, r2((v += (b.payout ?? 0) - b.cost))]);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown, max = 120): v is string => typeof v === "string" && v.length <= max;
const STATUSES: BetStatus[] = ["open", "won", "lost", "void", "sold"];
function readBet(x: unknown): MyBet | null {
  const b = x as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return null;
  if (!isStr(b.id, 40) || !isStr(b.slug) || !isStr(b.sport, 24) || !isStr(b.home) || !isStr(b.away) || !isStr(b.start, 40) || !isStr(b.team)) return null;
  if (b.side !== "home" && b.side !== "away" && b.side !== "draw") return null;
  if (b.homeIdx !== 0 && b.homeIdx !== 1) return null;
  if (![b.price, b.fee, b.shares, b.cost, b.at].every(isNum) || (b.cost as number) <= 0 || (b.shares as number) <= 0) return null;
  if (!STATUSES.includes(b.status as BetStatus)) return null;
  if (b.status !== "open" && (!isNum(b.payout) || !isNum(b.settledAt))) return null;
  return {
    id: b.id, slug: b.slug, sport: b.sport, espnId: isStr(b.espnId, 20) ? b.espnId : null, home: b.home, away: b.away, start: b.start, homeIdx: b.homeIdx,
    side: b.side, team: b.team, price: b.price as number, fee: b.fee as number, shares: b.shares as number, cost: b.cost as number, at: b.at as number,
    live: b.live === true, chance: isNum(b.chance) ? b.chance : null, status: b.status as BetStatus, ...(isStr(b.token, 100) && /^\d+$/.test(b.token) ? { token: b.token } : {}),
    payout: b.status === "open" ? null : (b.payout as number), settledAt: b.status === "open" ? null : (b.settledAt as number),
  };
}
/** The stored wallet, or a fresh one. Bets that don't read back cleanly are dropped rather than trusted. */
export function readWallet(raw: unknown, now: number): Wallet {
  const w = raw as Record<string, unknown> | null;
  if (!w || typeof w !== "object" || w.v !== 1 || !isNum(w.start) || w.start <= 0 || !isNum(w.startedAt) || !Array.isArray(w.bets)) return freshWallet(now);
  return { v: 1, start: w.start, startedAt: w.startedAt, bets: w.bets.map(readBet).filter((b): b is MyBet => b !== null) };
}
