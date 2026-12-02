"use client";
// Every game's pick and the reasons behind it. Build data: picks.json (scripts/build-picks.mjs). Live: Polymarket prices and
// ESPN scores through the parlay page's useEdges hook. The pick rule and the reasons live in ./reasons.ts.
import Link from "next/link";
import { useMemo, useState } from "react";
import FocusTabs, { type FocusTab } from "@/components/focus-tabs";
import ProjectionToggle from "@/components/projection-toggle";
import { useShowProjections } from "@/lib/show-projections";
import { useJson } from "@sports/ui/client-data";
import { dayLabel, timeLabel } from "@sports/ui/format";
import { ErrorState, Loading } from "@sports/ui/states";
import type { BoardEvent } from "../../../scripts/lib/polymarket.mjs";
import { useEdges, type EdgeRow } from "../parlays/use-edges";
import { pickFor, type Pick, type PickGame, type PicksModel, type Reason } from "./reasons";

type PicksFile = { built: string; model: PicksModel; days: Record<string, PickGame[]> };
const KIND: Record<Reason["kind"], string> = { price: "Price", teams: "Teams", play: "How they play", coach: "Coach", floor: "Floor", legs: "Legs", last: "Last game", form: "Form", out: "Out", total: "Adds up to" };

export default function PicksView() {
  const on = useShowProjections();
  if (!on) return (
    <div className="deck max-w-2xl p-5">
      <p className="text-[15px]">Win chances stay hidden until you ask for them. Turn on projections to see every game&apos;s pick and why.</p>
      <ProjectionToggle className="mt-4" />
    </div>
  );
  return <Board />;
}

function Board() {
  const file = useJson<PicksFile>("picks.json");
  const { rows, events, at, error } = useEdges(true);
  const byEspn = useMemo(() => new Map(rows.map(r => [r.game.espnId, r])), [rows]);
  if (file.status === "loading") return <Loading label="Loading picks" />;
  if (file.status === "error") return <ErrorState message={file.error} retry={file.retry} />;
  const { model, days } = file.data;
  const tabs: FocusTab[] = Object.entries(days).filter(([, l]) => l.length).map(([day, list]) => ({
    id: day, label: dayLabel(day, { weekday: "short", month: "short", day: "numeric" }), badge: list.length,
    content: <Day list={list} byEspn={byEspn} events={events} model={model} />,
  }));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ProjectionToggle />
        <span className="text-[13px] text-mute" role="status">{error ? "Live prices paused; picks use our ratings until they're back." : at ? "Market prices are live." : "Checking market prices…"}</span>
      </div>
      <HowItWorks model={model} />
      {tabs.length ? <FocusTabs tabs={tabs} param="day" /> : <p className="text-sm text-mute">No games left today or tomorrow.</p>}
      <footer className="mt-10 max-w-3xl border-t border-line pt-6 text-[13px] text-mute">
        <p>A pick is the side more likely to win, not a bet worth making: at the market&apos;s own price a bet only loses the fees. For information, not advice. Follow the law where you are, 21 and over. If betting stops being fun, call or text 1-800-GAMBLER. See the <Link href="/bot/" className="link underline">paper bot</Link> for how bets on these prices actually do.</p>
      </footer>
    </>
  );
}

function HowItWorks({ model }: { model: PicksModel }) {
  return (
    <details className="deck mb-6 max-w-3xl p-4 text-[14px]">
      <summary className="cursor-pointer font-semibold">How a pick is made, and what was tested</summary>
      <div className="mt-3 space-y-2 text-mute">
        <p>The pick follows Polymarket&apos;s price when the game has one. Across last season and this one, no model we built beat that price before tip-off: not our ratings, not DraftKings, not a stack of 12 signals. Without a price, the pick is our ratings (DHR).</p>
        <p>Schedule and situation were tested on {model.trainGames.toLocaleString("en-US")} games from last season and checked on {model.testGames.toLocaleString("en-US")} from this one: rest days, back-to-backs, games packed into a few days, long road trips, bounce-backs after a loss or an upset, letdowns after an upset win, hot and cold form, streaks and altitude. Added to our ratings they changed the forecast by {model.T12.gain.toFixed(4)} log loss (range {model.T12.range[0].toFixed(4)} to {model.T12.range[1].toFixed(4)}); added to the market, by {model.T13.gain.toFixed(4)}. Both are zero within the noise, and most factors flipped sign from one season to the next.</p>
        <p>So they appear under each game as reasons, each with what it measured, but they don&apos;t move the pick. Long road trips came closest to mattering. Injuries, how teams play and coaching records are shown as context; they haven&apos;t been tested as pick signals, and a coach&apos;s work already shows in the team&apos;s rating.</p>
        {model.T15?.T15a && <p>Mid-major markets aren&apos;t softer either: between two mid-majors our ratings scored {model.T15.T15a.llDhrTest.toFixed(3)} log loss against the market&apos;s {model.T15.T15a.llPmTest.toFixed(3)} (lower is better), and mixing them didn&apos;t help. Mid-major specials are highlights, not edges.</p>}
      </div>
    </details>
  );
}

function Day({ list, byEspn, events, model }: { list: PickGame[]; byEspn: Map<string, EdgeRow>; events: Map<string, BoardEvent>; model: PicksModel }) {
  const [mid, setMid] = useState(false);
  const games = useMemo(() => [...list].sort((a, b) => a.start.localeCompare(b.start)).map(g => {
    const row = g.espnId ? byEspn.get(g.espnId) ?? null : null, ev = row?.ev ?? (g.espnId ? events.get(g.espnId) ?? null : null);
    return { g, ev, pick: pickFor(g, (ev?.state ?? "pre") === "pre" ? row?.liveFair ?? null : null, model) };
  }), [list, byEspn, events, model]);
  const specials = games.filter(x => x.pick.tags.length);
  const shown = mid ? specials : games;
  return (
    <>
      <div className="seg mb-4" role="group" aria-label="Which games">
        <button type="button" aria-pressed={!mid} onClick={() => setMid(false)}>All games ({games.length})</button>
        <button type="button" aria-pressed={mid} onClick={() => setMid(true)}>Mid-major specials ({specials.length})</button>
      </div>
      {mid && <p className="mb-4 max-w-3xl text-[13px] text-mute">Mid-majors worth a look: games between two top-150 mid-majors, mid-majors with at least a 1-in-5 shot at a power-conference team, and top-50 mid-majors against a real opponent. Highlights, not edges: in testing our ratings did worse than the market in these games{model.T15?.T15a ? ` (log loss ${model.T15.T15a.llDhrTest.toFixed(3)} against ${model.T15.T15a.llPmTest.toFixed(3)} between two mid-majors)` : ""}.</p>}
      {shown.length ? <ul className="space-y-4">{shown.map(x => <GameCard key={x.g.id} g={x.g} ev={x.ev} p={x.pick} />)}</ul> : <p className="text-sm text-mute">No mid-major specials on this day.</p>}
    </>
  );
}

// Before the tip the market's mid sets the pick; once the game starts the pick falls back to the pregame ratings (the
// pregame price isn't kept), so a live swing never rewrites it.
function GameCard({ g, ev, p }: { g: PickGame; ev: BoardEvent | null; p: Pick }) {
  const state = ev?.state ?? "pre";
  const P = g[p.side];
  const done = state === "post" && ev?.done, hs = ev?.home.score ?? null, as = ev?.away.score ?? null;
  const right = done && hs != null && as != null ? (hs > as) === (p.side === "home") : null;
  return (
    <li className="deck p-4 sm:p-5" data-testid="pick">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-mute">{timeLabel(g.start)} · {g.away.name} {g.neutral ? "vs" : "at"} {g.home.name}{g.confGame ? " · conference" : ""}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13px] font-semibold uppercase tracking-wide text-mute">Pick</span>
            <span className="font-display text-2xl font-bold">{P.name}</span>
            <span className="font-display text-2xl font-bold tnum">{Math.round(p.prob * 100)}%</span>
            {p.tossUp && <span className="chip text-[12px]">toss-up</span>}
          </p>
          {p.tags.length > 0 && <p className="mt-1.5 flex flex-wrap gap-1.5">{p.tags.map(t => <span key={t} className="chip text-[12px]">{t}</span>)}</p>}
          <p className="mt-0.5 text-[12.5px] text-mute">{p.source === "market" ? `Set by the market price${p.agree === false ? "; our ratings disagree" : ""}` : state === "pre" ? "Set by our ratings (no market price)" : "Pregame pick from our ratings"}</p>
        </div>
        {state !== "pre" && (
          <div className="shrink-0 text-right tnum">
            <p className="text-[13px] text-mute">{state === "in" ? "Live" : "Final"}</p>
            <p className="font-display text-xl font-bold">{as}–{hs}</p>
            {right != null && <p className={`text-[13px] font-semibold ${right ? "text-win" : "text-loss"}`}>{right ? "Pick right" : "Pick wrong"}</p>}
          </div>
        )}
      </div>
      <ul className="mt-3 space-y-2 border-t border-line pt-3">
        {p.reasons.map((r, i) => (
          <li key={i} className="grid grid-cols-[84px_1fr] gap-3 text-[14px] leading-snug sm:grid-cols-[120px_1fr]">
            <span className="pt-0.5 text-[11.5px] font-semibold uppercase tracking-wide text-dim">{KIND[r.kind]}</span>
            <span>
              {r.text}
              {r.note && <span className="mt-0.5 block text-[12.5px] text-mute">{r.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
