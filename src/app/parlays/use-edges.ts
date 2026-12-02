"use client";
// Live data for the parlay page: token ids from the build (edges.json), odds and scores from ESPN, best prices from
// Polymarket. All three allow cross-origin reads. Pauses while the tab is hidden.
import { useEffect, useMemo, useRef, useState } from "react";
import { useJson } from "@sports/ui/client-data";
import type { PmBook } from "../../../scripts/lib/edge.mjs";
import { legsFor, parseEspnLine, tokensFor, type EdgeGame, type Leg } from "../../../scripts/lib/legs.mjs";
import { CLOB, compactScoreboard, type BoardEvent } from "../../../scripts/lib/polymarket.mjs";

const SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard";
const EVERY_MS = 45_000, BATCH = 250, SOON_MS = 30 * 3600e3;

export type EdgesFile = { updated: string; error: string | null; games: EdgeGame[] };
export type EdgeRow = { game: EdgeGame; ev: BoardEvent | null; legs: Leg[]; liveFair: number | null };

/** Best bid and ask per token. Polymarket's /prices names sides from the taker's view of the book: BUY = best bid, SELL = best ask. */
async function fetchPrices(tokens: string[], usd: Map<string, number>, signal: AbortSignal): Promise<Map<string, PmBook>> {
  const out = new Map<string, PmBook>();
  const body = tokens.flatMap(token_id => [{ token_id, side: "BUY" }, { token_id, side: "SELL" }]);
  for (let i = 0; i < body.length; i += BATCH * 2) {
    const r = await fetch(`${CLOB}/prices`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body.slice(i, i + BATCH * 2)) });
    if (!r.ok) throw new Error(`Polymarket prices: HTTP ${r.status}`);
    const num = (v: string | undefined) => { const n = Number(v); return n > 0 && n < 1 ? n : null; };
    for (const [t, p] of Object.entries((await r.json()) as Record<string, { BUY?: string; SELL?: string }>)) out.set(t, { bid: num(p.BUY), ask: num(p.SELL), bidUsd: usd.get(t), askUsd: usd.get(t) });
  }
  return out;
}

export function useEdges(on: boolean) {
  const file = useJson<EdgesFile>(on ? "edges.json" : null);
  const [live, setLive] = useState<{ at: number | null; error: string | null; events: Map<string, BoardEvent>; books: Map<string, PmBook> }>({ at: null, error: null, events: new Map(), books: new Map() });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const data = file.data;
    if (!on || !data) return;
    const ctl = new AbortController();
    const tick = async () => {
      if (timer.current) clearTimeout(timer.current);
      if (document.visibilityState === "visible") {
        try {
          const now = Date.now();
          const games = data.games.filter(g => Date.parse(g.start) - now < SOON_MS);
          const days = [...new Set(games.map(g => g.day).filter((d): d is string => !!d))].slice(0, 3);
          const boards = await Promise.all(days.map(async d => {
            const r = await fetch(`${SCOREBOARD}?dates=${d.replaceAll("-", "")}&groups=50&limit=400`, { signal: ctl.signal, cache: "no-store" });
            if (!r.ok) throw new Error(`ESPN scoreboard: HTTP ${r.status}`);
            return compactScoreboard(await r.json());
          }));
          const events = new Map(boards.flat().map(e => [e.id, e]));
          const usd = new Map(games.flatMap(g => Object.entries(g.usd ?? {})));
          const open = games.filter(g => events.get(g.espnId)?.state !== "post");
          const tokens = [...new Set(open.flatMap(g => { const ev = events.get(g.espnId); return tokensFor(g, ev?.state === "pre" ? parseEspnLine(ev.odds) : null); }))];
          const books = tokens.length ? await fetchPrices(tokens, usd, ctl.signal) : new Map<string, PmBook>();
          setLive({ at: Date.now(), error: null, events, books });
        } catch (e) { if (!ctl.signal.aborted) setLive(s => ({ ...s, error: (e as Error).message })); }
      }
      if (!ctl.signal.aborted) timer.current = setTimeout(tick, EVERY_MS);
    };
    const onVis = () => { if (document.visibilityState === "visible") tick(); };
    tick();
    document.addEventListener("visibilitychange", onVis);
    return () => { ctl.abort(); if (timer.current) clearTimeout(timer.current); document.removeEventListener("visibilitychange", onVis); };
  }, [on, file.data]);

  const rows = useMemo<EdgeRow[]>(() => (file.data?.games ?? []).map(game => {
    const ev = live.events.get(game.espnId) ?? null, b = live.books.get(game.ml);
    const pre = ev?.state === "pre" && Date.parse(game.start) > (live.at ?? 0);
    return { game, ev, legs: pre ? legsFor(game, parseEspnLine(ev.odds), t => live.books.get(t)) : [], liveFair: b?.bid != null && b.ask != null && b.ask - b.bid <= 0.1 ? (b.bid + b.ask) / 2 : null };
  }), [file.data, live]);
  // events: ESPN's live state for every Division I game on those days, priced or not (the picks page grades them all).
  return { file, rows, events: live.events, at: live.at, error: live.error };
}
