"use client";
// The game page's live feeds, all straight from public endpoints in the browser (docs/sportsbook.md "Data"):
// - Polymarket: the game's market from Gamma (tokens, closed/ended, fee) and both order books from the CLOB, every 20 s
//   while the game is under way and every 60 s otherwise; and its price history from data-api's prices-history (the
//   CLOB's own /prices-history answers 410 Gone since late 2026: "CLOB price history has been retired").
// - ESPN: the game's score from the day's scoreboard, every 30 s while it is on.
// - Deuce (Baseline): predictions.json for the match's tournament and level, and its Match Brief.
// Every Polymarket request goes through one pacer (one start a second at most, a doubling pause after errors), and every
// poll pauses while the tab is hidden.
import { useEffect, useRef, useState } from "react";
import { compactScoreboard, type PmBook, type PmEvent } from "../../../scripts/lib/polymarket.mjs";
import { scoreboardUrls, type SportKey } from "../../../bot/sports.mjs";
import { fetchBook, fetchMarket } from "@/app/bot/wallet";
import { etDay, historyPoints, historyWindow, type DeuceMatch, type Point } from "./game-data";
import type { Brief } from "./deuce-brief";

export const PRICE_HISTORY = "https://data-api.polymarket.com/v2/prices-history";
/** Baseline's published files; NEXT_PUBLIC_DEUCE_URL lets a local build point elsewhere. */
export const DEUCE_ROOT = process.env.NEXT_PUBLIC_DEUCE_URL || "https://shaincarrasco.github.io/Sports-Analytics/tennis";

// ---------- one pacer for this page's Polymarket requests ----------
let nextAt = 0, backoff = 0;
async function paced<T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
  const now = Date.now(), at = Math.max(now, nextAt);
  nextAt = at + 1000;
  if (at > now) await new Promise<void>((res, rej) => { const id = setTimeout(res, at - now); signal.addEventListener("abort", () => { clearTimeout(id); rej(new DOMException("Aborted", "AbortError")); }, { once: true }); });
  try { const out = await fn(); backoff = 0; return out; }
  catch (e) {
    if ((e as Error)?.name !== "AbortError") { backoff = Math.min(60e3, backoff ? backoff * 2 : 2000); nextAt = Math.max(nextAt, Date.now() + backoff); }
    throw e;
  }
}

/** Runs `tick` now and then every `ms` while the tab shows, and again when it comes back. Returns nothing; stops on unmount. */
export function usePoll(key: string | null, ms: number | null, tick: (signal: AbortSignal) => Promise<void>) {
  const ref = useRef(tick);
  ref.current = tick;
  useEffect(() => {
    if (!key) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      if (!document.hidden) { try { await ref.current(ctl.signal); } catch { /* the hook keeps its last good value */ } }
      if (!ctl.signal.aborted && ms) timer = setTimeout(run, ms);
    };
    const onVis = () => { if (!document.hidden && ms) run(); };
    run();
    document.addEventListener("visibilitychange", onVis);
    return () => { ctl.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [key, ms]);
}

export type Market = { state: "loading" } | { state: "none" } | { state: "error" } | { state: "ready"; event: PmEvent; books: [PmBook, PmBook] | null; at: number };
/**
 * The game's Polymarket market: the event (re-read every 5 minutes, for closed/ended and the fee) and both books in
 * Polymarket's outcome order. Books stop once the market closes.
 */
export function useMarket(slug: string | null, live: boolean): Market & { refresh: () => void } {
  const [m, setM] = useState<Market>({ state: "loading" });
  const [nonce, setNonce] = useState(0);
  const eventAt = useRef(0), ev = useRef<PmEvent | null>(null);
  const closed = m.state === "ready" && (m.event.closed || m.event.ended);
  usePoll(slug ? `${slug}|${nonce}|${closed}` : null, closed ? null : live ? 20e3 : 60e3, async signal => {
    if (!slug) return;
    try {
      if (!ev.current || ev.current.slug !== slug || Date.now() - eventAt.current > 5 * 60e3) {
        const e = await paced(() => fetchMarket(slug, signal), signal);
        if (!e) { setM({ state: "none" }); return; }
        ev.current = e; eventAt.current = Date.now();
      }
      const e = ev.current;
      if (e.closed || e.ended) { setM({ state: "ready", event: e, books: null, at: Date.now() }); return; }
      const a = await paced(() => fetchBook(e.tokens[0], signal), signal);
      const b = await paced(() => fetchBook(e.tokens[1], signal), signal);
      if (!signal.aborted) setM({ state: "ready", event: e, books: [a, b], at: Date.now() });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") setM(s => (s.state === "ready" ? s : { state: "error" }));
    }
  });
  return { ...m, refresh: () => { eventAt.current = 0; setNonce(n => n + 1); } };
}

/** Polymarket's price history for one token over the game's window, refreshed every 5 minutes while it is under way. */
export function usePriceHistory(token: string | null, start: string, endMs: number | null, live: boolean): { points: Point[] | null; failed: boolean } {
  const [st, setSt] = useState<{ points: Point[] | null; failed: boolean }>({ points: null, failed: false });
  usePoll(token ? `${token}|${start}|${endMs}` : null, live ? 5 * 60e3 : null, async signal => {
    if (!token) return;
    const w = historyWindow(start, Date.now(), endMs);
    try {
      const r = await paced(() => fetch(`${PRICE_HISTORY}?token_id=${encodeURIComponent(token)}&start=${w.start}&end=${w.end}&bucket_seconds=${w.bucket}`, { signal, cache: "no-store" }), signal);
      if (!r.ok) throw new Error(String(r.status));
      const pts = historyPoints(await r.json());
      if (!signal.aborted) setSt({ points: pts, failed: false });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setSt(s => ({ points: s.points, failed: true }));
    }
  });
  return st;
}

export type Score = { state: "pre" | "in" | "post"; period: number; clock: number; home: number; away: number; detail: string };
/** The game's score from ESPN's scoreboard for its day: every 30 s while on, every 2 minutes within an hour of the start. */
export function useEspnScore(sport: string, espnId: string | null, start: string, enabled: boolean): Score | null {
  const [s, setS] = useState<Score | null>(null);
  const soon = Date.parse(start) - Date.now() < 3600e3;
  const ms = !enabled || !espnId || s?.state === "post" ? null : s?.state === "in" ? 30e3 : soon ? 120e3 : null;
  const urls = espnId ? scoreboardUrls(sport as SportKey, etDay(start)) : [];
  usePoll(enabled && espnId && urls.length ? `${espnId}|${ms}` : null, ms, async signal => {
    for (const url of urls) {
      const r = await fetch(url, { signal, cache: "no-store" });
      if (!r.ok) continue;
      const data = await r.json();
      const ev = compactScoreboard(data).find((e: { id: string }) => e.id === espnId);
      if (ev) {
        const raw = (data.events ?? []).find((e: { id: string }) => String(e.id) === espnId);
        setS({ state: ev.state, period: ev.period, clock: ev.clock, home: ev.home.score, away: ev.away.score, detail: raw?.status?.type?.shortDetail ?? "" });
        return;
      }
    }
  });
  return s;
}

/** Deuce's predictions (once) and the Match Brief for one match id. */
export function useDeuce(enabled: boolean, briefId: string | null): { matches: DeuceMatch[] | null; brief: Brief | null; briefState: "idle" | "loading" | "ready" | "none" } {
  const [matches, setMatches] = useState<DeuceMatch[] | null>(null);
  const [brief, setBrief] = useState<{ id: string; b: Brief | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const ctl = new AbortController();
    fetch(`${DEUCE_ROOT}/data/app/predictions.json`, { signal: ctl.signal }).then(r => (r.ok ? r.json() : null)).then(d => setMatches(Array.isArray(d?.matches) ? d.matches : [])).catch(() => { if (!ctl.signal.aborted) setMatches([]); });
    return () => ctl.abort();
  }, [enabled]);
  useEffect(() => {
    if (!enabled || !briefId) return;
    const ctl = new AbortController();
    fetch(`${DEUCE_ROOT}/data/app/briefs/${encodeURIComponent(briefId)}.json`, { signal: ctl.signal }).then(r => (r.ok ? r.json() : null)).then(b => setBrief({ id: briefId, b: b && typeof b === "object" ? b : null })).catch(() => { if (!ctl.signal.aborted) setBrief({ id: briefId, b: null }); });
    return () => ctl.abort();
  }, [enabled, briefId]);
  const mine = brief && brief.id === briefId ? brief : null;
  return { matches, brief: mine?.b ?? null, briefState: !briefId ? "idle" : !mine ? "loading" : mine.b ? "ready" : "none" };
}
