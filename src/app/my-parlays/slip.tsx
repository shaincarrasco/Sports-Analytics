"use client";
// One parlay drawn as a bet slip: the payout on the stub, a tear line, then a row per leg with its live score.
// All grading and payout maths is src/lib/my-parlays.ts; this file only decides how each state looks.
import { useEffect, useRef, useState } from "react";
import RollingNumber from "@sports/ui/rolling-number";
import {
  americanText, comboChance, legStatus, legText, parlayStatus,
  type Event as Game, type LeagueKey, type Leg, type LegStatus, type MyParlay, type ParlayStatus,
} from "@/lib/my-parlays";
import css from "./slip.module.css";

export const eventKey = (league: LeagueKey, id: string) => `${league}:${id}`;
export const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "3.3%", "58%", and "under 0.1%" for the very long shots. */
export const chanceText = (p: number) => (p > 0 && p < 0.001 ? "under 0.1%" : p < 0.1 ? `${(p * 100).toFixed(1)}%` : p > 0.99 && p < 1 ? "over 99%" : `${Math.round(p * 100)}%`);
export const priceText = (p: number) => `${Math.round(p * 1000) / 10}%`;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export function when(t: string) {
  const d = new Date(t), now = new Date(), next = new Date(now);
  next.setDate(now.getDate() + 1);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `Today ${time}`;
  if (sameDay(d, next)) return `Tomorrow ${time}`;
  return d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export type Graded = { games: (Game | undefined)[]; st: LegStatus[]; s: ParlayStatus };
export function grade(p: MyParlay, events: Map<string, Game>): Graded {
  const games = p.legs.map(l => events.get(eventKey(l.league, l.event)));
  const st = p.legs.map((l, i) => legStatus(l, games[i]));
  return { games, st, s: parlayStatus(p, st) };
}

export type SlipState = "waiting" | "upcoming" | "alive" | "live" | "cashing" | "busted" | "won" | "push";
/** "Cashing": every leg in play right now is ahead. "Alive": some legs won and the rest haven't started. */
export function slipState(st: LegStatus[], s: ParlayStatus): SlipState {
  if (s.state === "lost") return "busted";
  if (s.state === "won") return "won";
  if (s.state === "push") return "push";
  if (s.state === "pending") return st.every(x => x.state === "unknown") ? "waiting" : "upcoming";
  if (!s.live) return "alive";
  return s.onTrack ? "cashing" : "live";
}

// Solid fills mean settled, tints mean still in play; the meter segments follow the same rule.
const STATE: Record<SlipState, { label: string; cls: string; dot?: "hot" | "own" }> = {
  waiting: { label: "Waiting for scores", cls: "bg-deck2 text-mute" },
  upcoming: { label: "Not started", cls: "bg-deck2 text-mute" },
  alive: { label: "Alive", cls: "bg-deck2 text-ink" },
  live: { label: "Live", cls: "bg-deck2 text-ink", dot: "hot" },
  cashing: { label: "Cashing", cls: "bg-win/15 text-win", dot: "own" },
  busted: { label: "Busted", cls: "bg-loss text-night" },
  won: { label: "Won", cls: "bg-win text-night" },
  push: { label: "Push", cls: "bg-deck2 text-ink" },
};

type Tone = "win" | "winSoft" | "loss" | "lossSoft" | "even" | "idle" | "drop";
const toneOf = (x: LegStatus): Tone =>
  x.state === "won" ? "win" : x.state === "lost" ? "loss" : x.state === "push" || x.state === "void" ? "drop"
    : x.state === "live" ? (x.ahead ? "winSoft" : x.ahead === false ? "lossSoft" : "even") : "idle";

function chipOf(x: LegStatus): { label: string; cls: string } {
  switch (x.state) {
    case "live": return x.ahead ? { label: "Ahead", cls: "bg-win/15 text-win" } : x.ahead === false ? { label: "Behind", cls: "bg-loss/15 text-loss" } : { label: "Even", cls: "bg-deck2 text-ink" };
    case "won": return { label: "Won", cls: "bg-win text-night" };
    case "lost": return { label: "Lost", cls: "bg-loss text-night" };
    case "push": return { label: "Push", cls: "bg-deck2 text-ink" };
    case "void": return { label: "Void", cls: "bg-deck2 text-mute" };
    case "pre": return { label: "Not started", cls: "bg-deck2 text-mute" };
    default: return { label: "Waiting", cls: "bg-deck2 text-mute" };
  }
}

/** Decimal odds back to American for display; the book may round its own price differently. */
const toAmerican = (d: number) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));

export default function Slip({ p, g, children }: { p: MyParlay; g: Graded; children?: React.ReactNode }) {
  const { games, st, s } = g;
  const state = slipState(st, s), look = STATE[state], hit = p.hit ?? 0, n = p.legs.length + hit;
  const dropped = st.some(x => x.state === "push" || x.state === "void");
  const bookOdds = !dropped && p.american != null;
  const odds = bookOdds ? americanText(p.american!) : s.decimal != null && s.decimal > 1 ? americanText(toAmerican(s.decimal)) : null;
  const at = odds ? ` at ${odds}` : "";
  const title = p.name || (n === 1 ? "Single bet" : `${n}-leg parlay`);

  const figure = s.payout != null ? money(s.payout) : s.decimal != null ? `${s.decimal.toFixed(2)}x` : "—";
  const label = state === "won" ? "Paid" : state === "push" ? "Stake back" : state === "busted" ? "Would have paid" : "Pays";
  const line = state === "push" ? null
    : p.stake == null ? (odds ? `${odds}, no stake entered` : "No odds or stake entered")
    : state === "busted" ? `${money(p.stake)}${at}, stake lost`
    : s.payout == null ? (dropped && p.american != null ? `${money(p.stake)} staked. A leg dropped out, so the book reprices the rest.` : `${money(p.stake)} staked, no odds entered`)
    : `${money(p.stake)}${at} ${state === "won" ? "won" : "to win"} ${money(s.payout - p.stake)}`;
  const fromLegs = odds && !bookOdds && n > 1 && state !== "push" ? (dropped ? "Odds multiplied from the legs still counting" : "Odds multiplied from each leg's price") : null;
  const caption = n < 2 ? null : state === "won" && !dropped ? `All ${n} legs won` : s.note;

  const open = state === "upcoming" || state === "waiting" || state === "alive" || state === "live" || state === "cashing";
  const c = open && n > 1 ? comboChance(p.legs, st) : null;
  return (
    <article className={css.slip} data-testid="my-parlay" data-state={state}>
      <div className={`${css.top} px-4 pb-4 pt-4 sm:px-5 sm:pt-5`}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 break-words pt-0.5 text-[15px] font-semibold leading-snug">
            {title}{p.name && <span className="ml-2 font-normal text-mute">{n === 1 ? "single" : `${n} legs`}</span>}
          </h3>
          <span className={`${css.chip} inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold ${look.cls}`}>
            {look.dot && <span className="live-dot" style={look.dot === "own" ? { background: "currentColor" } : undefined} aria-hidden />}
            {look.label}
          </span>
        </div>
        <p className="mt-4 text-[12.5px] text-mute">{label}</p>
        <p className={`${css.figure} mt-1 text-[clamp(2.5rem,12vw,3.25rem)] tnum ${state === "won" ? "text-win" : state === "busted" ? "text-dim" : "text-ink"}`}>
          <span className={state === "busted" ? css.struck : undefined}><RollingNumber value={figure} /></span>
        </p>
        {line && <p className="mt-2 text-[14px] leading-snug text-mute tnum">{line}</p>}
        {fromLegs && <p className="mt-0.5 text-[12px] text-dim">{fromLegs}</p>}
        {n > 1 && (
          <div className={`${css.meter} mt-4`} role="img" aria-label={caption ?? undefined}>
            {Array.from({ length: hit }, (_, i) => <span key={`h${i}`} className={css.win} />)}
            {st.map((x, i) => <span key={i} className={css[toneOf(x)]} />)}
          </div>
        )}
        {caption && <p className="mt-2 text-[12.5px] text-mute tnum" aria-hidden={n > 1}>{caption}</p>}
        {c?.chance != null && (
          <div className="mt-4 border-t border-line pt-3 text-[14px] leading-snug text-mute tnum" data-testid="slip-chance">
            <p><b className="text-[17px] font-semibold text-ink">{chanceText(c.chance)}</b> chance every remaining leg hits{s.payout != null && <>, so it&apos;s worth about <b className="font-semibold text-ink">{money(s.payout * c.chance)}</b> right now</>}</p>
            <p className="mt-1 text-[12.5px]">From the odds entered{s.live ? ", which don't follow the score. Update them for a live number." : c.linked ? ". Legs on the same game are priced together." : "."}</p>
          </div>
        )}
      </div>
      <div className={css.perf} aria-hidden />
      <div className={`${css.body} px-4 sm:px-5 ${children ? "" : "pb-1"}`}>
        <ul className="divide-y divide-line">
          {p.legs.map((l, i) => <LegRow key={i} l={l} e={games[i]} x={st[i]} />)}
        </ul>
        {children && <div className="border-t border-line py-2"><div className="-mx-2 flex flex-wrap items-center gap-1">{children}</div></div>}
      </div>
    </article>
  );
}

function LegRow({ l, e, x }: { l: Leg; e: Game | undefined; x: LegStatus }) {
  const chip = chipOf(x);
  const started = !!e && !e.void && e.state !== "pre";
  return (
    <li className="py-3.5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-0.5 text-[15px] font-semibold leading-snug">
          {legText(l)}
          {(l.price != null || l.american != null) && <span className="ml-2 whitespace-nowrap text-[13px] font-medium text-mute tnum">{l.price != null ? priceText(l.price) : americanText(l.american!)}</span>}
        </p>
        <span className={`${css.chip} inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[12px] font-semibold ${chip.cls}`}>{chip.label}</span>
      </div>
      {started ? <Scoreboard l={l} e={e!} /> : (
        <div className="mt-1 flex items-baseline justify-between gap-3 text-[13px] text-mute tnum">
          <span className="min-w-0">{e ? `${e.away.short} at ${e.home.short}` : `${l.away} at ${l.home}`}</span>
          <span className="shrink-0 text-right text-[12.5px]">{e?.void ? e.detail || "Called off" : when(e?.start ?? l.start)}</span>
        </div>
      )}
      {x.state !== "pre" && x.state !== "unknown" && (
        <p className={`mt-1.5 text-[13.5px] leading-snug tnum ${x.state === "live" ? "text-ink" : "text-mute"}`}>{x.note}</p>
      )}
    </li>
  );
}

function Scoreboard({ l, e }: { l: Leg; e: Game }) {
  const live = e.state === "in";
  const mine = l.market === "total" ? null : l.pick;
  return (
    <div className="mt-2 flex items-center gap-4">
      <div className="min-w-0 max-w-[12.5rem] flex-1">
        <TeamLine name={e.away.short} score={e.away.score} emph={mine == null ? "both" : mine === "away" ? "mine" : "other"} />
        <TeamLine name={e.home.short} score={e.home.score} emph={mine == null ? "both" : mine === "home" ? "mine" : "other"} />
      </div>
      <p className={`ml-auto flex shrink-0 items-center gap-1.5 text-right text-[12.5px] tnum ${live ? "font-semibold text-hot" : "font-medium text-mute"}`}>
        {live && <span className="live-dot" aria-hidden />}{e.detail}
      </p>
    </div>
  );
}

function TeamLine({ name, score, emph }: { name: string; score: number; emph: "mine" | "other" | "both" }) {
  const flash = useFlash(score);
  const tone = emph === "other" ? "text-mute" : "text-ink";
  return (
    <div className={`-mx-1.5 flex items-baseline justify-between gap-3 rounded-md px-1.5 ${flash ? css.flash : ""}`}>
      <span className={`min-w-0 truncate text-[13.5px] ${tone} ${emph === "mine" ? "font-semibold" : ""}`}>{name}</span>
      <span className={`${css.figure} text-[17px] leading-6 tnum ${tone}`}><RollingNumber value={score} /></span>
    </div>
  );
}

/** True for a moment after the value changes (never on the first render), so a new score can light its row. */
function useFlash(v: number, ms = 1600) {
  const prev = useRef(v);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (v === prev.current) return;
    prev.current = v;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return on;
}
