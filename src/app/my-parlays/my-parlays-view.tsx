"use client";
// Your own parlays with live scores. Parlays are kept in this browser (localStorage) and nowhere else; "Copy link" puts one
// parlay in the URL fragment so it opens on another device. Scores come straight from ESPN: every 30 seconds while one of
// your games is on or about to start, every 5 minutes otherwise, and not at all while the tab is hidden.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Plus, RefreshCw, X } from "lucide-react";
import { etToday } from "@sports/ui/format";
import {
  LEAGUES, americanText, compactEvents, decimalOf, decodeParlay, encodeParlay, legStatus, legText, parlayStatus, parseAmerican, parseLine, scoreboardUrl,
  type Event as Game, type LeagueKey, type Leg, type LegStatus, type Market, type MyParlay, type Pick,
} from "@/lib/my-parlays";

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
function useStored(): [MyParlay[], (f: (l: MyParlay[]) => MyParlay[]) => void] {
  const [list, setList] = useState<MyParlay[]>([]);
  useEffect(() => {
    const sync = () => setList(readStored());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  return [list, f => writeStored(f(readStored()))];
}

const eventKey = (league: LeagueKey, id: string) => `${league}:${id}`;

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

const when = (t: string) => new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const LEG_LABEL: Record<LegStatus["state"], string> = { pre: "Not started", live: "Live", won: "Won", lost: "Lost", push: "Push", void: "Void", unknown: "…" };
const legTone = (s: LegStatus) => (s.state === "won" ? "text-win" : s.state === "lost" ? "text-loss" : s.state === "live" ? (s.ahead ? "text-win" : s.ahead === false ? "text-loss" : "") : "text-mute");
const liveLabel = (s: LegStatus) => (s.state !== "live" ? LEG_LABEL[s.state] : s.ahead ? "Ahead" : s.ahead === false ? "Behind" : "Even");

function gameLine(l: Leg, e: Game | undefined) {
  if (!e) return `${l.away} at ${l.home} · ${when(l.start)}`;
  if (e.state === "pre" && !e.void) return `${e.away.short} at ${e.home.short} · ${when(e.start)}`;
  return `${e.away.short} ${e.away.score} at ${e.home.short} ${e.home.score} · ${e.detail}`;
}

export default function MyParlaysView() {
  const [list, update] = useStored();
  const [shared, setShared] = useState<MyParlay | null>(null);
  const [building, setBuilding] = useState(false);
  useEffect(() => {
    const m = window.location.hash.match(/^#p=([A-Za-z0-9_-]+)$/);
    if (m) setShared(decodeParlay(m[1]));
  }, []);
  const dropHash = () => { setShared(null); history.replaceState(null, "", window.location.pathname + window.location.search); };
  const legs = useMemo(() => [...list, ...(shared ? [shared] : [])].flatMap(p => p.legs), [list, shared]);
  const { events, at, failed } = useScores(legs);
  const save = (p: MyParlay) => update(l => [p, ...l.filter(x => x.id !== p.id)]);

  return (
    <div className="max-w-3xl space-y-10">
      {shared && (
        <section aria-labelledby="sh-h" className="space-y-3">
          <h2 id="sh-h" className="h-section">From a link</h2>
          <ParlayCard p={shared} events={events}>
            <button type="button" className="btn btn-primary" onClick={() => { save(shared); dropHash(); }}>Save to my parlays</button>
            <button type="button" className="btn" onClick={dropHash}>Dismiss</button>
          </ParlayCard>
        </section>
      )}

      <section aria-labelledby="mine-h" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="mine-h" className="h-section">Your parlays</h2>
          {legs.length > 0 && <p className="text-[12.5px] text-mute" role="status">{failed ? "Scores didn't load; trying again." : at ? `Scores from ESPN, ${new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Loading scores…"}</p>}
        </div>
        {list.length ? (
          <ul className="space-y-4">{list.map(p => <li key={p.id}><SavedCard p={p} events={events} remove={() => update(l => l.filter(x => x.id !== p.id))} /></li>)}</ul>
        ) : <p className="deck p-5 text-sm text-mute">No parlays yet. Add one below: pick each game from ESPN&apos;s schedule, then your side, the line and the odds from your slip.</p>}
      </section>

      <section aria-labelledby="add-h" className="space-y-3">
        <h2 id="add-h" className="h-section">Add a parlay</h2>
        {building || !list.length ? <Builder onSave={p => { save(p); setBuilding(false); }} onCancel={list.length ? () => setBuilding(false) : undefined} />
          : <button type="button" className="btn" onClick={() => setBuilding(true)}><Plus size={16} aria-hidden />Add a parlay</button>}
      </section>

      <footer className="space-y-2 border-t border-line pt-6 text-[13px] text-mute">
        <p>Your parlays are saved in this browser only. &ldquo;Copy link&rdquo; puts a parlay in the link itself so you can open it on your phone; it isn&apos;t stored anywhere else. Clearing your browser data deletes them.</p>
        <p>A pushed or called-off leg drops out and the rest pay at their own odds, the usual sportsbook rule; your book&apos;s rules decide. An over or under shows as won or lost as soon as the total passes the line. Scores update every 30 seconds while one of your games is on.</p>
        <p>For information, not advice. 21 and over. If betting stops being fun, call or text 1-800-GAMBLER.</p>
      </footer>
    </div>
  );
}

function SavedCard({ p, events, remove }: { p: MyParlay; events: Map<string, Game>; remove: () => void }) {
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
  return (
    <ParlayCard p={p} events={events}>
      <button type="button" className="btn" onClick={copy}><Link2 size={15} aria-hidden />Copy link</button>
      <button type="button" className="btn" onClick={del} aria-live="polite">{confirm ? "Tap again to delete" : "Delete"}</button>
      {copied && (copied === "Link copied" ? <span className="self-center text-[13px] text-mute" role="status">Link copied</span>
        : <input className="field w-full text-[12px]" readOnly value={copied} aria-label="Share link" onFocus={e => e.currentTarget.select()} />)}
    </ParlayCard>
  );
}

function ParlayCard({ p, events, children }: { p: MyParlay; events: Map<string, Game>; children?: React.ReactNode }) {
  const st = p.legs.map(l => legStatus(l, events.get(eventKey(l.league, l.event))));
  const s = parlayStatus(p, st);
  const tone = s.state === "won" ? "text-win" : s.state === "lost" ? "text-loss" : s.state === "live" && s.onTrack ? "text-win" : "";
  const title = p.name || (p.legs.length === 1 ? "Single bet" : `${p.legs.length}-leg parlay`);
  return (
    <article className="deck p-4" data-testid="my-parlay">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className={`text-[13px] font-semibold tnum ${tone}`}>{s.note}</p>
      </header>
      <p className="mt-0.5 text-[13px] text-mute tnum">
        {p.stake != null ? `${money(p.stake)} ${s.state === "lost" ? "stake lost" : s.payout != null ? `${s.state === "won" || s.state === "push" ? "paid" : "pays"} ${money(s.payout)}` : "staked"}` : s.decimal != null ? `Pays ${s.decimal.toFixed(2)}x` : "Add odds to see the payout"}
        {p.american != null ? ` · book odds ${americanText(p.american)}` : s.decimal != null && p.legs.length > 1 ? ` · ${s.decimal.toFixed(2)}x from the legs` : ""}
      </p>
      <ul className="mt-3 space-y-3 border-t border-line pt-3">
        {p.legs.map((l, i) => {
          const e = events.get(eventKey(l.league, l.event));
          return (
            <li key={i} className="flex gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold">{legText(l)}{l.american != null && <span className="ml-1.5 font-normal text-mute tnum">{americanText(l.american)}</span>}</p>
                <p className="text-[12.5px] text-mute tnum">{gameLine(l, e)}</p>
                {st[i].state !== "pre" && st[i].state !== "unknown" && <p className="text-[13px] tnum">{st[i].note}</p>}
              </div>
              <p className={`shrink-0 text-[13px] font-semibold ${legTone(st[i])}`}>{liveLabel(st[i])}</p>
            </li>
          );
        })}
      </ul>
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </article>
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
  const totalV = total.trim() ? parseAmerican(total) : null, totalOk = !total.trim() || totalV != null;
  const legDec = draft.length && draft.every(l => l.american != null) ? draft.reduce((d, l) => d * decimalOf(l.american!), 1) : null;
  const dec = totalV != null ? decimalOf(totalV) : legDec;

  const saveIt = () => onSave({ id: `p${Date.now().toString(36)}`, name: name.trim().slice(0, 80), stake: stakeV, american: totalV, legs: draft, at: Date.now() });

  return (
    <div className="deck space-y-5 p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="text-[13px] text-mute">League
          <select className="field mt-1 w-full" value={league} onChange={e => { setLeague(e.target.value as LeagueKey); setGame(null); }}>
            {(Object.keys(LEAGUES) as LeagueKey[]).map(k => <option key={k} value={k}>{LEAGUES[k].label}</option>)}
          </select>
        </label>
        <label className="text-[13px] text-mute">Day
          <input type="date" className="field mt-1 w-full" value={day} onChange={e => { if (e.target.value) { setDay(e.target.value); setGame(null); } }} />
        </label>
      </div>

      {game ? <LegForm game={game} league={league} day={day} onAdd={l => { setDraft(d => [...d, l]); setGame(null); }} onBack={() => setGame(null)} /> : (
        <div>
          <label htmlFor="mp-q" className="text-[13px] text-mute">Find a game</label>
          <div className="mt-1 flex gap-2">
            <input id="mp-q" className="field w-full" value={q} onChange={e => setQ(e.target.value)} placeholder="Team name" autoComplete="off" />
            <button type="button" className="btn !px-3" onClick={() => setReload(n => n + 1)} aria-label="Reload games"><RefreshCw size={15} aria-hidden /></button>
          </div>
          {err ? <p className="mt-2 text-sm text-mute">ESPN&apos;s schedule didn&apos;t load ({err}). Try reload.</p>
            : !games ? <p className="mt-2 text-sm text-mute">Loading games…</p>
            : !shown.length ? <p className="mt-2 text-sm text-mute">{games.length ? "No game matches that name on this day." : "No games on this day."}</p>
            : (
              <ul className="mt-2 max-h-80 overflow-y-auto rounded-[10px] border border-line">
                {shown.slice(0, 60).map(g => (
                  <li key={g.id} className="border-b border-line last:border-0">
                    <button type="button" className="flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left hover:bg-[var(--deck-2)]" onClick={() => setGame(g)}>
                      <span className="text-[14px] font-semibold">{g.away.short} at {g.home.short}</span>
                      <span className="shrink-0 text-[12.5px] text-mute tnum">{g.state === "pre" ? new Date(g.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : `${g.away.score}–${g.home.score} · ${g.detail}`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}

      {draft.length > 0 && (
        <div className="space-y-4 border-t border-line pt-4">
          <ul className="space-y-1.5">
            {draft.map((l, i) => (
              <li key={i} className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-[14px]"><b>{legText(l)}</b>{l.american != null && <span className="ml-1.5 text-mute tnum">{americanText(l.american)}</span>} <span className="text-[12.5px] text-mute">· {l.away} at {l.home}</span></p>
                <button type="button" className="btn !h-9 !w-9 !p-0" aria-label={`Remove ${legText(l)}`} onClick={() => setDraft(d => d.filter((_, j) => j !== i))}><X size={15} aria-hidden /></button>
              </li>
            ))}
          </ul>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-[13px] text-mute">Name (optional)<input className="field mt-1 w-full" value={name} onChange={e => setName(e.target.value)} placeholder="Wednesday 3-leg" maxLength={80} /></label>
            <label className="text-[13px] text-mute">Stake (optional)<input className="field mt-1 w-full" inputMode="decimal" value={stake} onChange={e => setStake(e.target.value)} placeholder="10" aria-invalid={!stakeOk} /></label>
            <label className="text-[13px] text-mute">Book&apos;s total odds (optional)<input className="field mt-1 w-full" value={total} onChange={e => setTotal(e.target.value)} placeholder="+595" aria-invalid={!totalOk} /></label>
          </div>
          <p className="text-[12.5px] text-mute tnum">
            {!stakeOk ? "The stake should be a dollar amount." : !totalOk ? "Odds look like +595 or −120." : dec != null ? `Pays ${dec.toFixed(2)}x${stakeV != null ? `: ${money(stakeV * dec)} on ${money(stakeV)}` : ""}${totalV == null && draft.length > 1 ? ", from the legs' odds" : ""}.` : "Add every leg's odds, or the book's total, to see the payout."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={!stakeOk || !totalOk} onClick={saveIt}>Save {draft.length === 1 ? "bet" : "parlay"}</button>
            {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
          </div>
        </div>
      )}
      {!draft.length && onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
    </div>
  );
}

function LegForm({ game, league, day, onAdd, onBack }: { game: Game; league: LeagueKey; day: string; onAdd: (l: Leg) => void; onBack: () => void }) {
  const [market, setMarket] = useState<Market>("ml");
  const [pick, setPick] = useState<Pick>("home");
  const [line, setLine] = useState("");
  const [odds, setOdds] = useState("");
  const isTotal = market === "total";
  const lineV = parseLine(line), oddsV = odds.trim() ? parseAmerican(odds) : null;
  const lineOk = market === "ml" || lineV != null, oddsOk = !odds.trim() || oddsV != null;
  const pickOk = isTotal ? pick === "over" || pick === "under" : pick === "home" || pick === "away";
  const choose = (m: Market) => { setMarket(m); setPick(m === "total" ? "over" : "home"); };
  const add = () => onAdd({ league, day, event: game.id, start: game.start, home: game.home.short, away: game.away.short, market, pick, line: market === "ml" ? null : lineV, american: oddsV });
  const sides: [Pick, string][] = isTotal ? [["over", "Over"], ["under", "Under"]] : [["away", game.away.short], ["home", game.home.short]];
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-[15px]">{game.away.short} at {game.home.short}</b><button type="button" className="link text-[13px] underline" onClick={onBack}>Pick another game</button></p>
      <div role="group" aria-label="Bet type" className="flex flex-wrap gap-2">
        {([["ml", "Moneyline"], ["spread", "Spread"], ["total", "Total"]] as [Market, string][]).map(([m, label]) => <button key={m} type="button" className="chip" aria-pressed={market === m} onClick={() => choose(m)}>{label}</button>)}
      </div>
      <div role="group" aria-label={isTotal ? "Over or under" : "Team"} className="flex flex-wrap gap-2">
        {sides.map(([s, label]) => <button key={s} type="button" className="chip" aria-pressed={pick === s} onClick={() => setPick(s)}>{label}</button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {market !== "ml" && (
          <label className="text-[13px] text-mute">{isTotal ? "Total points" : `${pick === "home" ? game.home.short : game.away.short}'s spread`}
            <input className="field mt-1 w-full" inputMode="decimal" value={line} onChange={e => setLine(e.target.value)} placeholder={isTotal ? "145.5" : "−4.5"} aria-invalid={!!line.trim() && lineV == null} />
          </label>
        )}
        <label className="text-[13px] text-mute">Odds (optional)
          <input className="field mt-1 w-full" value={odds} onChange={e => setOdds(e.target.value)} placeholder="−110" aria-invalid={!oddsOk} />
        </label>
      </div>
      {!oddsOk && <p className="text-[12.5px] text-mute">Odds look like −110 or +150.</p>}
      {line.trim() && lineV == null && <p className="text-[12.5px] text-mute">A line is a whole or half point, like −4.5 or 145.5.</p>}
      <button type="button" className="btn btn-primary" disabled={!lineOk || !oddsOk || !pickOk} onClick={add}><Plus size={16} aria-hidden />Add leg</button>
    </div>
  );
}
