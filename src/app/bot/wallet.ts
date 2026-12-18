"use client";
// Your paper wallet in this browser, Polymarket's live prices for the bet slip, and the settling of your bets.
// Since 2026-12-07 (src/lib/paper-wallet.ts has the sums). Polymarket's Gamma and order-book endpoints are public and
// answer any site (Access-Control-Allow-Origin: *), so the page reads them directly; nothing is ever sent to them but
// the game's id. The wallet syncs between tabs through the storage event.
import { useCallback, useEffect, useState } from "react";
import { CLOB, GAMMA, compactBook, compactEvent, payoutOf, type PmBook, type PmEvent } from "../../../scripts/lib/polymarket.mjs";
import { addBet, readWallet, settleBet, type MyBet, type Wallet } from "@/lib/paper-wallet";
import { paced } from "@/lib/pm-pace";

const KEY = "d1h-paper-wallet";
const EVENT = "d1h-paper-wallet-change";
const SETTLE_MS = 2 * 60e3;
/** A game is checked for its payout from this long after its start: none of these sports is over sooner. */
const SETTLE_AFTER = 80 * 60e3;

function readStored(): Wallet {
  try { return readWallet(JSON.parse(localStorage.getItem(KEY) ?? "null"), Date.now()); } catch { return readWallet(null, Date.now()); }
}
function writeStored(w: Wallet) {
  try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* storage unavailable: the bet lasts until the page closes */ }
  window.dispatchEvent(new Event(EVENT));
}

/** The wallet, a way to change it (always from the latest stored copy, so two tabs never undo each other), and whether storage has been read yet. */
export function useWallet(): { wallet: Wallet | null; update: (f: (w: Wallet) => Wallet) => void } {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  useEffect(() => {
    const sync = () => setWallet(readStored());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const update = useCallback((f: (w: Wallet) => Wallet) => {
    const next = f(readStored());
    writeStored(next);
    setWallet(next);
  }, []);
  return { wallet, update };
}

/**
 * Places a bet through `update` (which reads the stored wallet afresh, so two tabs can't overdraw it): null when it went
 * in, else the plain reason it didn't. `update` runs its function at once, so the answer is known on return.
 */
export function placeBet(update: (f: (w: Wallet) => Wallet) => void, bet: MyBet): string | null {
  let error: string | null = "Your wallet couldn't be read. Try again.";
  update(w => { const r = addBet(w, bet); error = r.error; return r.wallet; });
  return error;
}

/** One game's moneyline market from Gamma, or null when Polymarket doesn't list it as a single game. */
export async function fetchMarket(slug: string, signal?: AbortSignal): Promise<PmEvent | null> {
  const r = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
  const list = await r.json();
  return Array.isArray(list) && list[0] ? compactEvent(list[0]) : null;
}
/** One outcome's order book. */
export async function fetchBook(token: string, signal?: AbortSignal): Promise<PmBook> {
  const r = await fetch(`${CLOB}/book?token_id=${encodeURIComponent(token)}`, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
  return compactBook(await r.json());
}

/**
 * Many games' markets from Gamma, up to 20 slugs a request (Gamma takes repeated slug parameters), each request through
 * the page's Polymarket pacer (src/lib/pm-pace.ts). Slugs Polymarket doesn't list come back null. Throws on an error.
 */
export async function fetchMarkets(slugs: string[], signal?: AbortSignal): Promise<Map<string, PmEvent | null>> {
  const out = new Map<string, PmEvent | null>(), list = [...new Set(slugs)];
  for (let i = 0; i < list.length; i += 20) {
    const part = list.slice(i, i + 20);
    const found = await paced(async () => {
      const r = await fetch(`${GAMMA}/events?${part.map(s => `slug=${encodeURIComponent(s)}`).join("&")}`, { signal, cache: "no-store" });
      if (!r.ok) throw new Error(`Polymarket answered ${r.status}`);
      return (await r.json()) as unknown;
    }, signal);
    const bySlug = new Map<string, PmEvent>();
    for (const e of Array.isArray(found) ? found : []) { const c = compactEvent(e); if (c) bySlug.set(c.slug, c); }
    for (const s of part) out.set(s, bySlug.get(s) ?? null);
  }
  return out;
}

/**
 * Polymarket's payout for each game among these open bets that is due (started more than SETTLE_AFTER ago) and paid:
 * at most 25 games a look, read in batches of 20 through the pacer. A batch that fails is simply tried next time.
 */
export async function duePayouts(bets: MyBet[], now: number, signal?: AbortSignal): Promise<Map<string, { pay: number[]; tokens: string[] }>> {
  const pays = new Map<string, { pay: number[]; tokens: string[] }>();
  const slugs = [...new Set(bets.filter(b => b.status === "open" && now - Date.parse(b.start) > SETTLE_AFTER).map(b => b.slug))].slice(0, 25);
  for (let i = 0; i < slugs.length; i += 20) {
    try {
      const m = await fetchMarkets(slugs.slice(i, i + 20), signal);
      for (const [slug, ev] of m) { const p = payoutOf(ev); if (p && ev) pays.set(slug, { pay: p, tokens: [...ev.tokens, ...(ev.draw ? [ev.draw.token] : [])] }); }
    } catch (e) { if ((e as Error)?.name === "AbortError") throw e; /* try again next time */ }
  }
  return pays;
}

// One settler per page: several components may mount useSettler; only the first one mounted does the work, and the
// next takes over if it unmounts.
const settlers: symbol[] = [];
let settling = false;

/**
 * Pays out your open bets once Polymarket settles their games, the same source the bot is paid from. Checks every
 * 2 minutes while the page is showing and a game you hold should be over; one paced Gamma request per 20 games.
 */
export function useSettler(wallet: Wallet | null, update: (f: (w: Wallet) => Wallet) => void) {
  const due = (wallet?.bets ?? []).filter(b => b.status === "open" && Date.now() - Date.parse(b.start) > SETTLE_AFTER);
  const slugs = [...new Set(due.map(b => b.slug))].sort().slice(0, 25).join(",");
  const waiting = (wallet?.bets ?? []).some(b => b.status === "open");
  useEffect(() => {
    if (!waiting) return;
    const me = Symbol("settler");
    settlers.push(me);
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      clearTimeout(timer);
      if (settlers[0] === me && !settling && !document.hidden) {
        settling = true;
        try {
          // The open bets due now, read fresh: a game may have come due since the last render.
          const pays = await duePayouts(readStored().bets, Date.now(), ctl.signal);
          if (pays.size && !ctl.signal.aborted) update(w => ({ ...w, bets: w.bets.map(b => (b.status === "open" && pays.has(b.slug) ? settleBet(b, pays.get(b.slug)!.pay, Date.now(), pays.get(b.slug)!.tokens) : b)) }));
        } catch { /* aborted: the page moved on */ } finally { settling = false; }
      }
      if (!ctl.signal.aborted) timer = setTimeout(tick, SETTLE_MS);
    };
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    tick();
    return () => {
      ctl.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVis);
      const i = settlers.indexOf(me);
      if (i >= 0) settlers.splice(i, 1);
    };
  }, [slugs, waiting, update]);
}
