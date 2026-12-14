"use client";
// Your paper wallet in this browser, Polymarket's live prices for the bet slip, and the settling of your bets.
// Since 2026-12-07 (src/lib/paper-wallet.ts has the sums). Polymarket's Gamma and order-book endpoints are public and
// answer any site (Access-Control-Allow-Origin: *), so the page reads them directly; nothing is ever sent to them but
// the game's id. The wallet syncs between tabs through the storage event.
import { useCallback, useEffect, useState } from "react";
import { CLOB, GAMMA, compactBook, compactEvent, payoutOf, type PmBook, type PmEvent } from "../../../scripts/lib/polymarket.mjs";
import { addBet, readWallet, settleBet, type MyBet, type Wallet } from "@/lib/paper-wallet";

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
 * Pays out your open bets once Polymarket settles their games, the same source the bot is paid from. Checks every
 * 2 minutes while the page is showing and a game you hold should be over; one request per game.
 */
export function useSettler(wallet: Wallet | null, update: (f: (w: Wallet) => Wallet) => void) {
  const due = (wallet?.bets ?? []).filter(b => b.status === "open" && Date.now() - Date.parse(b.start) > SETTLE_AFTER);
  const slugs = [...new Set(due.map(b => b.slug))].sort().slice(0, 25).join(",");
  const waiting = (wallet?.bets ?? []).some(b => b.status === "open");
  useEffect(() => {
    if (!waiting) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      clearTimeout(timer);
      // The open bets due now, read fresh: a game may have come due since the last render.
      const now = Date.now(), open = readStored().bets.filter(b => b.status === "open" && now - Date.parse(b.start) > SETTLE_AFTER);
      if (!document.hidden && open.length) {
        const pays = new Map<string, [number, number]>();
        await Promise.all([...new Set(open.map(b => b.slug))].slice(0, 25).map(async slug => {
          try { const p = payoutOf(await fetchMarket(slug, ctl.signal)); if (p) pays.set(slug, p); } catch { /* try again next time */ }
        }));
        if (pays.size && !ctl.signal.aborted) update(w => ({ ...w, bets: w.bets.map(b => (b.status === "open" && pays.has(b.slug) ? settleBet(b, pays.get(b.slug)!, Date.now()) : b)) }));
      }
      if (!ctl.signal.aborted) timer = setTimeout(tick, SETTLE_MS);
    };
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    tick();
    return () => { ctl.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [slugs, waiting, update]);
}
