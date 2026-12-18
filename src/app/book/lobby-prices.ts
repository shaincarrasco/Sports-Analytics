"use client";
// Live Polymarket prices for the lobby's cards, politely: the games on screen that are under way every 20 seconds, every
// other game on the board every 60 seconds, all of them in one batched request per 100 order books, and nothing while
// the tab is hidden. Token ids come from the bot's snapshot when it has them (v2) and from Gamma by slug otherwise (v1,
// 20 games a request). Every request goes through book-data's pacer (about one a second for the whole page).
import { useCallback, useEffect, useRef, useState } from "react";
import { isUnderWay, livePricesMany, orderTokens, pricesFrom, resolveMany, type BookGame, type Prices } from "@/lib/book-data";

export const LIVE_MS = 20e3, IDLE_MS = 60e3;
const TICK_MS = 2e3;

/** A game's [home, away] token ids and which of Polymarket's outcomes is home (null if only the bot knows), or null when Polymarket doesn't list it. */
export type Market = { tokens: [string, string]; homeIdx: number | null; draw: string | null } | null;
export type PriceState = { prices: Map<string, Prices>; prev: Map<string, Prices>; markets: Map<string, Market>; at: number | null; error: boolean };

/** Watches which cards are on screen (data-slug on each card). */
export function useOnScreen() {
  const seen = useRef(new Set<string>());
  const io = useRef<IntersectionObserver | null>(null);
  useEffect(() => () => io.current?.disconnect(), []);
  const observe = useCallback((el: HTMLElement | null) => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    io.current ??= new IntersectionObserver(entries => {
      for (const e of entries) { const s = (e.target as HTMLElement).dataset.slug; if (s) { if (e.isIntersecting) seen.current.add(s); else seen.current.delete(s); } }
    }, { rootMargin: "120px 0px" });
    io.current.observe(el);
  }, []);
  return { seen, observe };
}

export function useLivePrices(games: BookGame[], seen: React.RefObject<Set<string>>): PriceState {
  const [state, setState] = useState<PriceState>({ prices: new Map(), prev: new Map(), markets: new Map(), at: null, error: false });
  const gamesRef = useRef(games);
  gamesRef.current = games;
  const markets = useRef(new Map<string, Market>());
  const fetchedAt = useRef(new Map<string, number>());

  useEffect(() => {
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout>, busy = false;
    const tick = async () => {
      clearTimeout(timer);
      if (busy || document.hidden) { if (!ctl.signal.aborted) timer = setTimeout(tick, TICK_MS); return; }
      busy = true;
      try {
        const now = Date.now(), list = gamesRef.current, on = seen.current ?? new Set<string>();
        // 1. Tokens for games that have none yet: the ones on screen first.
        // A game's own tokens win, and replace what was cached when they change: a league's Polymarket list may arrive
        // before bot.json, whose homeIdx can flip the order (mergeGames). A stale order would show one side's price on
        // the other side's button.
        const own = list.filter(g => { if (!g.tokens) return false; const m = markets.current.get(g.slug); return !m || m.tokens[0] !== g.tokens[0] || m.tokens[1] !== g.tokens[1] || (m.draw ?? null) !== g.drawToken && g.drawToken != null; });
        for (const g of own) { markets.current.set(g.slug, { tokens: g.tokens!, homeIdx: g.homeIdx, draw: g.drawToken }); fetchedAt.current.delete(g.slug); }
        if (own.length) setState(s => { const prices = new Map(s.prices); for (const g of own) prices.delete(g.slug); return { ...s, prices, markets: new Map(markets.current) }; });
        const need = list.filter(g => !markets.current.has(g.slug)).sort((a, b) => Number(on.has(b.slug)) - Number(on.has(a.slug))).slice(0, 40);
        if (need.length) {
          const found = await resolveMany(need.map(g => g.slug), ctl.signal);
          for (const g of need) { const r = found.get(g.slug), o = r ? orderTokens(g, r) : null; markets.current.set(g.slug, o ? { ...o, draw: r?.draw ?? null } : null); }
          setState(s => ({ ...s, markets: new Map(markets.current) }));
        }
        // 2. Prices that are due.
        const due = list.filter(g => {
          const m = markets.current.get(g.slug);
          if (!m) return false;
          const age = now - (fetchedAt.current.get(g.slug) ?? 0);
          return age >= (isUnderWay(g, now) && on.has(g.slug) ? LIVE_MS : IDLE_MS);
        });
        if (due.length) {
          const books = await livePricesMany(due.flatMap(g => { const m = markets.current.get(g.slug)!; return m.draw ? [...m.tokens, m.draw] : m.tokens; }), ctl.signal);
          const at = Date.now();
          setState(s => {
            const prices = new Map(s.prices), prev = new Map(s.prev);
            for (const g of due) {
              fetchedAt.current.set(g.slug, at);
              const m = markets.current.get(g.slug)!, p = pricesFrom(books, m.tokens, at, m.draw);
              if (!p) continue;
              const old = prices.get(g.slug);
              if (old && (old.home.ask !== p.home.ask || old.away.ask !== p.away.ask || old.draw?.ask !== p.draw?.ask)) prev.set(g.slug, old);
              prices.set(g.slug, p);
            }
            return { ...s, prices, prev, at, error: false };
          });
        }
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") setState(s => ({ ...s, error: true }));
      } finally {
        busy = false;
        if (!ctl.signal.aborted) timer = setTimeout(tick, TICK_MS);
      }
    };
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    tick();
    return () => { ctl.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [seen]);

  return state;
}
