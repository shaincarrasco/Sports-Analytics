"use client";
// Your own parlays with live scores. Parlays are kept in this browser (localStorage) and nowhere else; "Copy link" puts one
// parlay in the URL fragment so it opens on another device. Scores come straight from ESPN: every 30 seconds while one of
// your games is on or about to start, every 5 minutes otherwise, and not at all while the tab is hidden.
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ImageUp, Link2, Percent, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { etToday } from "@sports/ui/format";
import {
  LEAGUES, americanText, compactEvents, decimalOf, decodeParlay, encodeParlay, legText, parseLine, parseOdds, scoreboardUrl,
  type Event as Game, type LeagueKey, type Leg, type Market, type MyParlay, type Pick,
} from "@/lib/my-parlays";
import ShotImport from "./shot-import";
import Slip, { eventKey, grade, money, priceText, type Graded } from "./slip";
import css from "./slip.module.css";

const KEY = "d1h-my-parlays";
const EVENT = "d1h-my-parlays-change";
const HOT_MS = 30e3, COLD_MS = 5 * 60e3, LEAD_MS = 10 * 60e3;

function readStored(): MyParlay[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter(p => p && Array.isArray(p.legs)) : []; } catch { return []; }
}
function writeStored(list: MyParlay[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(EVENT));
}
// The third value is false until storage has been read, so a returning visitor never sees the empty state flash first.
function useStored(): [MyParlay[], (f: (l: MyParlay[]) => MyParlay[]) => void, boolean] {
  const [list, setList] = useState<MyParlay[] | null>(null);
  useEffect(() => {
    const sync = () => setList(readStored());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  return [list ?? [], f => writeStored(f(readStored())), list !== null];
}

/** Live events for the legs' league-days. Polls fast only while a tracked game is on or within 10 minutes of starting. */
function useScores(legs: Leg[]) {
  const days = [...new Set(legs.map(l => `${l.league}|${l.day}`))].sort().join(",");
  const tracked = [...new Set(legs.map(l => eventKey(l.league, l.event)))].sort().join(",");
  const [events, setEvents] = useState<Map<string, Game>>(new Map());
  const [at, setAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!days) return;
    const ctl = new AbortController(), ids = new Set(tracked.split(","));
    let timer: ReturnType<typeof setTimeout> | undefined, hot = true;
    const tick = async () => {
      clearTimeout(timer);
      if (document.hidden) return;
      try {
        const lists = await Promise.all(days.split(",").map(async k => {
          const [league, day] = k.split("|") as [LeagueKey, string];
          const r = await fetch(scoreboardUrl(league, day), { signal: ctl.signal, cache: "no-store" });
          if (!r.ok) throw new Error(String(r.status));
          return compactEvents(await r.json()).map(e => [eventKey(league, e.id), e] as const);
        }));
        const m = new Map(lists.flat());
        setEvents(m); setAt(Date.now()); setFailed(false);
        const now = Date.now();
        hot = [...m].some(([k, e]) => ids.has(k) && (e.state === "in" || (e.state === "pre" && Date.parse(e.start) - now < LEAD_MS && now - Date.parse(e.start) < 4 * 3600e3)));
      } catch { if (ctl.signal.aborted) return; setFailed(true); }
      timer = setTimeout(tick, hot ? HOT_MS : COLD_MS);
    };
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    tick();
    return () => { ctl.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [days, tracked]);
  return { events, at, failed };
}

const LABEL = "block text-[13px] font-medium text-mute";
const GHOST = "inline-flex h-11 items-center gap-2 rounded-full px-3 text-[13.5px] font-semibold transition-colors";
const QUIET = `${GHOST} text-mute hover:bg-deck2 hover:text-ink`;

export default function MyParlaysView() {
  const [list, update, ready] = useStored();
  const [shared, setShared] = useState<MyParlay | null>(null);
  const [adding, setAdding] = useState<"shot" | "hand" | null>(null);
  useEffect(() => {
    const m = window.location.hash.match(/^#p=([A-Za-z0-9_-]+)$/);
    if (m) setShared(decodeParlay(m[1]));
  }, []);
  const dropHash = () => { setShared(null); history.replaceState(null, "", window.location.pathname + window.location.search); };
  const legs = useMemo(() => [...list, ...(shared ? [shared] : [])].flatMap(p => p.legs), [list, shared]);
  const { events, at, failed } = useScores(legs);
  const save = (p: MyParlay) => update(l => [p, ...l.filter(x => x.id !== p.id)]);
  const graded = useMemo(() => list.map(p => ({ p, g: grade(p, events) })), [list, events]);
  const anyLive = graded.some(({ g }) => g.s.live > 0);
  const reduce = useReducedMotion();

  return (
    <div className="max-w-[1120px] space-y-10">
      {shared && (
        <section aria-labelledby="sh-h" className="max-w-[560px] space-y-3">
          <h2 id="sh-h" className="h-section">From a link</h2>
          <Slip p={shared} g={grade(shared, events)}>
            <button type="button" className="btn btn-primary ml-2 h-11" onClick={() => { save(shared); dropHash(); }}>Save to my parlays</button>
            <button type="button" className={QUIET} onClick={dropHash}>Dismiss</button>
          </Slip>
        </section>
      )}

      <section aria-labelledby="mine-h" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="mine-h" className="h-section">Your parlays{list.length > 1 && <span className="ml-2 font-normal text-mute tnum">{list.length}</span>}</h2>
          {legs.length > 0 && (
            <p className="flex items-center gap-2 text-[12.5px] text-mute tnum" role="status">
              {anyLive && !failed && <span className="live-dot" aria-hidden />}
              {failed ? "Scores didn't load; trying again." : at ? `Scores from ESPN, ${new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Loading scores…"}
            </p>
          )}
        </div>
        <Riding graded={graded} />
        {!ready ? null : list.length ? (
          <ul className="relative grid items-start gap-4 lg:grid-cols-2">
            <AnimatePresence initial={false} mode="popLayout">
              {graded.map(({ p, g }) => (
                <motion.li
                  key={p.id}
                  layout={reduce ? false : "position"}
                  initial={reduce ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: reduce ? 1 : 0.97 }}
                  transition={reduce ? { duration: 0 } : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                >
                  <SavedSlip p={p} g={g} change={q => update(l => l.map(x => (x.id === q.id ? q : x)))} remove={() => update(l => l.filter(x => x.id !== p.id))} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <p className="max-w-[560px] rounded-[var(--radius-lg)] border border-dashed border-line2 p-5 text-[14px] leading-relaxed text-mute">
            No parlays yet. Add one below from a Polymarket screenshot, or enter each leg and its odds yourself.
          </p>
        )}
      </section>

      {ready && (
        <section aria-labelledby="add-h" className="max-w-3xl space-y-3">
          <h2 id="add-h" className="h-section">Add a parlay</h2>
          {adding === "shot" ? <ShotImport onSave={p => { save(p); setAdding(null); }} onCancel={() => setAdding(null)} />
            : adding === "hand" ? <Builder onSave={p => { save(p); setAdding(null); }} onCancel={() => setAdding(null)} />
            : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary h-11" onClick={() => setAdding("shot")}><ImageUp size={16} aria-hidden />From a screenshot</button>
                <button type="button" className="btn h-11" onClick={() => setAdding("hand")}><Plus size={16} aria-hidden />Enter it yourself</button>
              </div>
            )}
        </section>
      )}

      <footer className="max-w-3xl space-y-2 border-t border-line pt-6 text-[13px] leading-relaxed text-mute">
        <p>Your parlays are saved in this browser only. &ldquo;Copy link&rdquo; puts a parlay in the link itself so you can open it on your phone; it isn&apos;t stored anywhere else. Screenshots are read on your device and never uploaded. Clearing your browser data deletes them.</p>
        <p>A pushed or called-off leg drops out and the rest pay at their own odds, the usual sportsbook rule; your book&apos;s rules decide. An over or under shows as won or lost as soon as the total passes the line. Scores update every 30 seconds while one of your games is on.</p>
        <p>The chance multiplies each remaining leg&apos;s odds as you entered them, and prices legs on the same game together. &ldquo;Worth&rdquo; is that chance times the payout, before any fee. It doesn&apos;t follow the score: tap &ldquo;Update odds&rdquo; to enter new ones.</p>
        <p>For information, not advice. 21 and over. If betting stops being fun, call or text 1-800-GAMBLER.</p>
      </footer>
    </div>
  );
}

/** What's still riding across every open slip. Only worth a line once there are two or more. */
function Riding({ graded }: { graded: { p: MyParlay; g: Graded }[] }) {
  const open = graded.filter(({ g }) => g.s.state === "live" || g.s.state === "pending");
  if (open.length < 2) return null;
  const staked = open.filter(({ p }) => p.stake != null);
  const riding = staked.reduce((a, { p }) => a + (p.stake ?? 0), 0);
  const pays = staked.every(({ g }) => g.s.payout != null) ? staked.reduce((a, { g }) => a + (g.s.payout ?? 0), 0) : null;
  const live = open.filter(({ g }) => g.s.live > 0).length;
  return (
    <p className="text-[14px] text-mute tnum">
      {open.length} open{live ? `, ${live} with games on` : ""}
      {riding > 0 && <>: <b className="font-semibold text-ink">{money(riding)}</b> riding{pays != null && <> to pay <b className="font-semibold text-ink">{money(pays)}</b></>}</>}
    </p>
  );
}

/** New odds for the legs still open, in any form the slip shows: 61%, 61¢ or −110. */
function OddsForm({ p, g, onSave, onCancel }: { p: MyParlay; g: Graded; onSave: (q: MyParlay) => void; onCancel: () => void }) {
  const [v, setV] = useState(() => p.legs.map(l => (l.price != null ? priceText(l.price) : l.american != null ? americanText(l.american) : "")));
  const open = p.legs.map((_, i) => ["pre", "live", "unknown"].includes(g.st[i].state));
  const read = v.map(x => (x.trim() ? parseOdds(x) : null)), ok = v.every((x, i) => !open[i] || !x.trim() || read[i]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    onSave({ ...p, legs: p.legs.map((l, i) => {
      if (!open[i]) return l;
      const q = { ...l }, o = read[i];
      delete q.price;
      // The American odds the bet was placed at stay for repricing; a newer market price only moves the chance.
      if (o?.price != null) q.price = o.price; else if (!o) q.american = null; else q.american = o.american;
      return q;
    }) });
  };
  return (
    <form className="w-full space-y-2 px-2 py-2" onSubmit={submit}>
      {p.legs.map((l, i) => open[i] && (
        <label key={i} className="flex items-center justify-between gap-3 text-[14px] font-medium">
          <span className="min-w-0">{legText(l)}</span>
          <input className="field min-h-[44px] w-[5.5rem] shrink-0 text-center tnum" value={v[i]} placeholder="61%" aria-invalid={!!v[i].trim() && !read[i]} onChange={e => setV(x => x.map((y, j) => (j === i ? e.target.value : y)))} />
        </label>
      ))}
      {!ok && <p className="text-[12.5px] text-mute">Odds look like 61%, 61¢ or −110.</p>}
      <div className="flex gap-2 pt-1">
        <button type="submit" className="btn btn-primary h-11 px-5" disabled={!ok}>Save odds</button>
        <button type="button" className={QUIET} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function SavedSlip({ p, g, change, remove }: { p: MyParlay; g: Graded; change: (q: MyParlay) => void; remove: () => void }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);
  const copy = async () => {
    const url = `${window.location.origin}${window.location.pathname}#p=${encodeParlay(p)}`;
    try { await navigator.clipboard.writeText(url); setCopied("Link copied"); } catch { setCopied(url); }
    clearTimeout(reset.current); reset.current = setTimeout(() => setCopied(null), 4000);
  };
  const del = () => {
    if (confirm) return remove();
    setConfirm(true); clearTimeout(reset.current); reset.current = setTimeout(() => setConfirm(false), 4000);
  };
  const ok = copied === "Link copied", open = g.s.state === "live" || g.s.state === "pending";
  if (editing && open) return <Slip p={p} g={g}><OddsForm p={p} g={g} onCancel={() => setEditing(false)} onSave={q => { change(q); setEditing(false); }} /></Slip>;
  return (
    <Slip p={p} g={g}>
      {open && <button type="button" className={QUIET} onClick={() => setEditing(true)}><Percent size={16} aria-hidden />Update odds</button>}
      <button type="button" className={ok ? `${GHOST} text-ink` : QUIET} onClick={copy}>
        {ok ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}{ok ? "Link copied" : "Copy link"}
      </button>
      <button type="button" className={confirm ? `${GHOST} bg-loss/15 text-loss` : QUIET} onClick={del} aria-live="polite">
        <Trash2 size={16} aria-hidden />{confirm ? "Tap again to delete" : "Delete"}
      </button>
      <span className="sr-only" role="status">{ok ? "Link copied" : ""}</span>
      {copied && !ok && <input className="field min-h-[44px] mx-2 mb-1 w-[calc(100%-1rem)] text-[12px]" readOnly value={copied} aria-label="Share link" onFocus={e => e.currentTarget.select()} />}
    </Slip>
  );
}

/** Pick games from ESPN's schedule for a league and day, then the market, side, line and odds for each leg. */
function Builder({ onSave, onCancel }: { onSave: (p: MyParlay) => void; onCancel?: () => void }) {
  const [league, setLeague] = useState<LeagueKey>("cbb");
  const [day, setDay] = useState(etToday);
  const [q, setQ] = useState("");
  const [games, setGames] = useState<Game[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [game, setGame] = useState<Game | null>(null);
  const [draft, setDraft] = useState<Leg[]>([]);
  const [name, setName] = useState("");
  const [stake, setStake] = useState("");
  const [total, setTotal] = useState("");

  useEffect(() => {
    const ctl = new AbortController();
    setGames(null); setErr(null);
    fetch(scoreboardUrl(league, day), { signal: ctl.signal, cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => setGames(compactEvents(d).sort((a, b) => Number(a.state === "post") - Number(b.state === "post") || a.start.localeCompare(b.start))))
      .catch(e => { if (!ctl.signal.aborted) setErr(String(e.message ?? e)); });
    return () => ctl.abort();
  }, [league, day, reload]);

  const needle = q.trim().toLowerCase();
  const shown = (games ?? []).filter(g => !needle || `${g.home.name} ${g.away.name} ${g.home.short} ${g.away.short}`.toLowerCase().includes(needle));
  const stakeV = stake.trim() ? Number(stake.replace(/^\$/, "")) : null, stakeOk = stakeV == null || (Number.isFinite(stakeV) && stakeV > 0 && stakeV < 1e6);
  const totalV = total.trim() ? parseOdds(total)?.american ?? null : null, totalOk = !total.trim() || totalV != null;
  const legDec = draft.length && draft.every(l => l.american != null) ? draft.reduce((d, l) => d * decimalOf(l.american!), 1) : null;
  const dec = totalV != null ? decimalOf(totalV) : legDec;

  const saveIt = () => onSave({ id: `p${Date.now().toString(36)}`, name: name.trim().slice(0, 80), stake: stakeV, american: totalV, legs: draft, at: Date.now() });

  return (
    <div className={`deck ${css.builder} space-y-6 p-4 sm:p-6`}>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className={LABEL}>League
          <select className="field min-h-[44px] mt-1.5 w-full" value={league} onChange={e => { setLeague(e.target.value as LeagueKey); setGame(null); }}>
            {(Object.keys(LEAGUES) as LeagueKey[]).map(k => <option key={k} value={k}>{LEAGUES[k].label}</option>)}
          </select>
        </label>
        <label className={LABEL}>Day
          <input type="date" className="field min-h-[44px] mt-1.5 w-full" value={day} onChange={e => { if (e.target.value) { setDay(e.target.value); setGame(null); } }} />
        </label>
      </div>

      {game ? <LegForm game={game} league={league} day={day} onAdd={l => { setDraft(d => [...d, l]); setGame(null); }} onBack={() => setGame(null)} /> : (
        <div>
          <label htmlFor="mp-q" className={LABEL}>Find a game</label>
          <div className="mt-1.5 flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" aria-hidden />
              <input id="mp-q" className="field min-h-[44px] w-full pl-9" value={q} onChange={e => setQ(e.target.value)} placeholder="Team name" autoComplete="off" />
            </div>
            <button type="button" className="btn h-11 w-11 shrink-0 !p-0" onClick={() => setReload(n => n + 1)} aria-label="Reload games"><RefreshCw size={16} aria-hidden /></button>
          </div>
          {err ? <p className="mt-3 text-sm text-mute">ESPN&apos;s schedule didn&apos;t load ({err}). Try reload.</p>
            : !games ? <p className="mt-3 text-sm text-mute">Loading games…</p>
            : !shown.length ? <p className="mt-3 text-sm text-mute">{games.length ? "No game matches that name on this day." : "No games on this day."}</p>
            : (
              <ul className="mt-3 max-h-[22rem] divide-y divide-line overflow-y-auto overscroll-contain rounded-[12px] bg-deck2/50">
                {shown.slice(0, 60).map(g => (
                  <li key={g.id}>
                    <button type="button" className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-deck2" onClick={() => setGame(g)}>
                      <span className="min-w-0 text-[14.5px] font-semibold">{g.away.short} <span className="font-normal text-mute">at</span> {g.home.short}</span>
                      <span className={`shrink-0 text-[12.5px] tnum ${g.state === "in" ? "font-semibold text-hot" : "text-mute"}`}>{g.state === "pre" ? new Date(g.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : `${g.away.score}–${g.home.score} · ${g.detail}`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}

      {draft.length > 0 && (
        <div className="space-y-5 border-t border-line pt-5">
          <div>
            <p className={LABEL}>On this slip</p>
            <ul className="mt-1.5 divide-y divide-line rounded-[12px] bg-deck2/50">
              {draft.map((l, i) => (
                <li key={i} className="flex items-center gap-2 py-1 pl-3.5 pr-1">
                  <div className="min-w-0 flex-1 py-1.5">
                    <p className="text-[14.5px] font-semibold leading-snug">{legText(l)}{l.american != null && <span className="ml-2 text-[13px] font-medium text-mute tnum">{l.price != null ? priceText(l.price) : americanText(l.american)}</span>}</p>
                    <p className="text-[12.5px] text-mute">{l.away} at {l.home}</p>
                  </div>
                  <button type="button" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-mute transition-colors hover:bg-deck2 hover:text-ink" aria-label={`Remove ${legText(l)}`} onClick={() => setDraft(d => d.filter((_, j) => j !== i))}><X size={16} aria-hidden /></button>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={LABEL}>Name (optional)<input className="field min-h-[44px] mt-1.5 w-full" value={name} onChange={e => setName(e.target.value)} placeholder="Wednesday 3-leg" maxLength={80} /></label>
            <label className={LABEL}>Stake (optional)
              <span className="relative mt-1.5 block">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" aria-hidden>$</span>
                <input className="field min-h-[44px] w-full pl-7" inputMode="decimal" value={stake} onChange={e => setStake(e.target.value)} placeholder="10" aria-invalid={!stakeOk} />
              </span>
            </label>
            <label className={LABEL}>Book&apos;s total odds (optional)<input className="field min-h-[44px] mt-1.5 w-full" value={total} onChange={e => setTotal(e.target.value)} placeholder="+595 or 6.95x" aria-invalid={!totalOk} /></label>
          </div>
          <div className="tnum" aria-live="polite">
            {!stakeOk ? <p className="text-[13px] text-mute">The stake should be a dollar amount.</p>
              : !totalOk ? <p className="text-[13px] text-mute">Odds look like 77.22x, +595 or −120.</p>
              : dec != null ? (
                <p className="flex flex-wrap items-baseline gap-x-2.5">
                  <span className="text-[13px] text-mute">Pays</span>
                  <span className="font-display text-[1.75rem] font-bold leading-none">{stakeV != null ? money(stakeV * dec) : `${dec.toFixed(2)}x`}</span>
                  <span className="text-[13px] text-mute">{stakeV != null ? `on ${money(stakeV)}, ${dec.toFixed(2)}x` : "your stake"}{totalV == null && draft.length > 1 ? ", from the legs' odds" : ""}</span>
                </p>
              ) : <p className="text-[13px] text-mute">Add every leg&apos;s odds, or the book&apos;s total, to see the payout.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary h-11 px-5" disabled={!stakeOk || !totalOk} onClick={saveIt}>Save {draft.length === 1 ? "bet" : "parlay"}</button>
            {onCancel && <button type="button" className={QUIET} onClick={onCancel}>Cancel</button>}
          </div>
        </div>
      )}
      {!draft.length && onCancel && <button type="button" className={`${QUIET} -ml-3`} onClick={onCancel}>Cancel</button>}
    </div>
  );
}

function LegForm({ game, league, day, onAdd, onBack }: { game: Game; league: LeagueKey; day: string; onAdd: (l: Leg) => void; onBack: () => void }) {
  const [market, setMarket] = useState<Market>("ml");
  const [pick, setPick] = useState<Pick>("home");
  const [line, setLine] = useState("");
  const [odds, setOdds] = useState("");
  const isTotal = market === "total";
  const lined = market === "spread" || isTotal;
  const lineV = parseLine(line), oddsV = odds.trim() ? parseOdds(odds) : null;
  const lineOk = !lined || lineV != null, oddsOk = !odds.trim() || oddsV != null;
  const pickOk = isTotal ? pick === "over" || pick === "under" : pick === "home" || pick === "away";
  const choose = (m: Market) => { setMarket(m); setPick(m === "total" ? "over" : "home"); };
  const add = () => onAdd({ league, day, event: game.id, start: game.start, home: game.home.short, away: game.away.short, market, pick, line: lined ? lineV : null, american: oddsV?.american ?? null, ...(oddsV?.price != null ? { price: oddsV.price } : {}) });
  const sides: [Pick, string][] = isTotal ? [["over", "Over"], ["under", "Under"]] : [["away", game.away.short], ["home", game.home.short]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="text-[16px] font-semibold">{game.away.short} <span className="font-normal text-mute">at</span> {game.home.short}</p>
        <button type="button" className="link inline-flex h-11 items-center text-[13px] text-mute underline underline-offset-2" onClick={onBack}>Pick another game</button>
      </div>
      <div role="group" aria-label="Bet type" className="seg bg-deck2/60">
        {([["ml", LEAGUES[league].soccer ? "To win" : "Moneyline"], ...(league === "efl" || league === "ucl" ? [["advance", "Advance"]] : []), ["spread", "Spread"], ["total", "Total"]] as [Market, string][]).map(([m, label]) => <button key={m} type="button" className="min-h-[44px]" aria-pressed={market === m} onClick={() => choose(m)}>{label}</button>)}
      </div>
      <div role="group" aria-label={isTotal ? "Over or under" : "Team"} className="seg bg-deck2/60">
        {sides.map(([s, label]) => <button key={s} type="button" className="min-h-[44px] min-w-0 truncate" aria-pressed={pick === s} onClick={() => setPick(s)}>{label}</button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {lined && (
          <label className={LABEL}>{isTotal ? (LEAGUES[league].soccer ? "Total goals" : "Total points") : `${pick === "home" ? game.home.short : game.away.short}'s spread`}
            <input className="field min-h-[44px] mt-1.5 w-full" inputMode="decimal" value={line} onChange={e => setLine(e.target.value)} placeholder={isTotal ? "145.5" : "−4.5"} aria-invalid={!!line.trim() && lineV == null} />
          </label>
        )}
        <label className={LABEL}>Odds (optional)
          <input className="field min-h-[44px] mt-1.5 w-full" value={odds} onChange={e => setOdds(e.target.value)} placeholder="61% or −110" aria-invalid={!oddsOk} />
        </label>
      </div>
      {!oddsOk && <p className="text-[12.5px] text-mute">Odds look like 61%, 61¢, −110 or +150.</p>}
      {line.trim() && lineV == null && <p className="text-[12.5px] text-mute">A line is a whole or half point, like −4.5 or 145.5.</p>}
      <button type="button" className="btn btn-primary h-11 px-5" disabled={!lineOk || !oddsOk || !pickOk} onClick={add}><Plus size={16} aria-hidden />Add leg</button>
    </div>
  );
}
