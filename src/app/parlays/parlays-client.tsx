"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellOff, Plus, X } from "lucide-react";
import FocusTabs, { type FocusTab } from "@/components/focus-tabs";
import ProjectionToggle from "@/components/projection-toggle";
import { useShowProjections } from "@/lib/show-projections";
import { ErrorState, Loading } from "@sports/ui/states";
import { fmt, pctFmt, relativeTime, timeLabel } from "@sports/ui/format";
import { EDGE_HAIRCUT, buildParlays, judgeSlip, liveBlend, secondsLeft, type SlipLeg } from "../../../scripts/lib/edge.mjs";
import { legText, liveAlerts, priceText, type Leg } from "../../../scripts/lib/legs.mjs";
import { useEdges, type EdgeRow } from "./use-edges";

type PricedLeg = Leg & { fair: number; ev: number; keep: number };
const priced = (l: Leg): l is PricedLeg => l.fair != null && l.ev != null && l.keep != null;
// Polymarket ticks are a cent, so half a tick is about 1%: anything smaller is rounding, not a price.
const PICK_EV = 0.01, SHOUT_EV = 0.02, NEAR = 12;
const edgeText = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`;
const oddsText = (dec: number) => priceText(dec >= 2 ? Math.round((dec - 1) * 100) : Math.round(-100 / (dec - 1)));

export default function ParlaysClient() {
  const on = useShowProjections();
  if (!on) return (
    <div className="deck max-w-2xl p-5">
      <p className="text-[15px]">Win chances and prices stay hidden until you ask for them. Turn on projections to see picks and parlays.</p>
      <ProjectionToggle className="mt-4" />
    </div>
  );
  return <Board />;
}

function Board() {
  const { file, rows, at, error } = useEdges(true);
  const [slip, setSlip] = useState<string[]>([]);
  const legs = useMemo(() => rows.flatMap(r => r.legs).filter(priced).sort((a, b) => b.ev - a.ev), [rows]);
  const picks = legs.filter(l => l.ev >= PICK_EV);
  const parlays = useMemo(() => buildParlays(legs, { minEv: PICK_EV }), [legs]);
  const live = rows.filter(r => r.ev?.state === "in");
  const toggle = (id: string) => setSlip(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));
  const alerts = useAlerts(rows, legs);

  if (file.status === "loading") return <Loading label="Loading games" />;
  if (file.status === "error") return <ErrorState message={file.error} retry={file.retry} />;
  if (file.data.error) return <ErrorState message="Polymarket could not be reached when this page was built. It tries again every hour." retry={file.retry} />;
  if (!at) return error ? <ErrorState message={`Live prices are unavailable. ${error}`} retry={file.retry} /> : <Loading label="Checking live prices" />;

  const chosen = slip.map(id => legs.find(l => l.id === id)).filter((l): l is PricedLeg => !!l);
  const tabs: FocusTab[] = [
    { id: "picks", label: "Picks", badge: picks.length || null, content: <Picks picks={picks} rest={legs.filter(l => l.ev < PICK_EV).slice(0, NEAR)} checked={legs.length} slip={slip} toggle={toggle} /> },
    { id: "parlays", label: "Parlays", badge: parlays.length || null, content: <Parlays parlays={parlays} picks={picks.length} use={ids => setSlip(ids)} /> },
    { id: "slip", label: "Check a slip", badge: chosen.length || null, content: <Slip legs={legs} chosen={chosen} toggle={toggle} clear={() => setSlip([])} /> },
    { id: "live", label: "Live", badge: live.length || null, content: <LiveGames rows={live} alerts={alerts} tips={alerts.tips} /> },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ProjectionToggle />
        <button type="button" className="chip" aria-pressed={alerts.on} onClick={alerts.toggle}>{alerts.on ? <Bell size={15} aria-hidden /> : <BellOff size={15} aria-hidden />}{alerts.on ? "Alerts on" : "Alert me"}</button>
        <span className="text-[13px] text-mute" role="status">{error ? "Live prices paused; showing the last check." : `Checked ${relativeTime(new Date(at).toISOString())}`}</span>
      </div>
      {alerts.note && <p className="mb-3 text-[13px] text-mute" role="status">{alerts.note}</p>}
      <p className="note mb-5 max-w-3xl text-[14px] text-mute"><span>No edge is proven here. In this season&apos;s first test, sportsbook prices that beat Polymarket by 9.2% on average were worth about 2.1% by tip-off, with a range from a loss to a gain, so each edge below is also shown cut to {Math.round(EDGE_HAIRCUT * 100)}% of its size.</span></p>
      <FocusTabs tabs={tabs} />
      <footer className="mt-10 max-w-3xl border-t border-line pt-6 text-[13px] text-mute">
        <p>Book prices are the ones ESPN shows and may have moved; check before you act. Fair chances are the middle of Polymarket&apos;s bid and ask, and only count when the market is tight and has money behind it. Legs from different games are treated as independent. For information, not advice. Follow the law where you are, 21 and over. If betting stops being fun, call or text 1-800-GAMBLER. More on <Link href="/methodology/" className="link underline">the model</Link>.</p>
      </footer>
    </>
  );
}

function LegRow({ l, inSlip, toggle }: { l: PricedLeg; inSlip: boolean; toggle: (id: string) => void }) {
  return (
    <li className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0" data-testid="leg">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{legText(l)}</p>
        <p className="truncate text-[13px] text-mute">{l.market === "total" ? "" : `${l.away} at ${l.home}, `}{timeLabel(l.start)}</p>
      </div>
      <div className="shrink-0 text-right tnum">
        <p className="text-[15px] font-semibold">{priceText(l.american)} <span className="text-mute">vs {pctFmt(l.fair, 1)}</span></p>
        <p className={`text-[13px] ${l.ev >= PICK_EV ? "text-win" : "text-mute"}`}>{l.ev >= PICK_EV ? `${edgeText(l.ev)} claimed, ${edgeText(l.keep)} likely` : l.ev > 0 ? "about fair" : `${edgeText(l.ev)} against you`}</p>
      </div>
      <button type="button" className="btn !h-11 !w-11 !p-0" aria-pressed={inSlip} aria-label={`${inSlip ? "Remove" : "Add"} ${legText(l)} ${inSlip ? "from" : "to"} your slip`} onClick={() => toggle(l.id)}>{inSlip ? <X size={17} aria-hidden /> : <Plus size={17} aria-hidden />}</button>
    </li>
  );
}

function Picks({ picks, rest, checked, slip, toggle }: { picks: PricedLeg[]; rest: PricedLeg[]; checked: number; slip: string[]; toggle: (id: string) => void }) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="pk-h">
        <h2 id="pk-h" className="h-section mb-3">Priced above fair</h2>
        {picks.length ? <ul className="deck overflow-hidden">{picks.map(l => <LegRow key={l.id} l={l} inSlip={slip.includes(l.id)} toggle={toggle} />)}</ul>
          : <div className="deck p-5"><p className="font-semibold">No book price beats Polymarket right now.</p><p className="mt-1 text-sm text-mute">{checked ? `${checked} prices checked. That is the usual answer: the book's cut is about 4%.` : "Books haven't posted lines for the games Polymarket lists yet."} This page checks again every 45 seconds.</p></div>}
      </section>
      {rest.length > 0 && (
        <section aria-labelledby="nr-h">
          <h2 id="nr-h" className="h-section mb-1">Closest to fair</h2>
          <p className="mb-3 text-sm text-mute">Within rounding of fair, or worse. They are the cheapest prices on the board, not picks.</p>
          <ul className="deck overflow-hidden">{rest.map(l => <LegRow key={l.id} l={l} inSlip={slip.includes(l.id)} toggle={toggle} />)}</ul>
        </section>
      )}
    </div>
  );
}

function Parlays({ parlays, picks, use }: { parlays: ReturnType<typeof buildParlays<PricedLeg>>; picks: number; use: (ids: string[]) => void }) {
  const [used, setUsed] = useState<string | null>(null);
  if (!parlays.length) return (
    <div className="deck p-5"><p className="font-semibold">No parlay is worth building right now.</p><p className="mt-1 text-sm text-mute">A parlay multiplies what its legs are worth, so it needs at least two games priced above fair. There {picks === 1 ? "is 1 pick" : `are ${picks} picks`} on the board.</p></div>
  );
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {parlays.map(p => {
        const key = p.legs.map(l => l.id).join("|");
        return (
          <li key={key} className="deck flex flex-col p-4" data-testid="parlay">
            <p className="font-display text-[34px] font-bold leading-none tnum">{oddsText(p.dec)}</p>
            <p className="mt-1 text-[13px] text-mute tnum">Hits {pctFmt(p.prob, 1)} by Polymarket, pays {fmt(p.dec, 2)} times your stake</p>
            <ul className="my-3 space-y-1 border-y border-line py-3">
              {p.legs.map(l => <li key={l.id} className="flex justify-between gap-3 text-[14.5px]"><span className="min-w-0">{legText(l)}</span><span className="shrink-0 tnum text-mute">{priceText(l.american)}</span></li>)}
            </ul>
            <p className="text-[14px] tnum"><span className="text-win">{edgeText(p.ev)} claimed</span>, {edgeText(p.keep)} likely</p>
            <p className="mt-1 text-[13px] text-mute tnum">Skip it under {oddsText(p.breakEven)}. Stake at most {fmt(p.stake * 100, 2)}% of your bankroll.</p>
            <button type="button" className="btn mt-4 self-start" onClick={() => { use(p.legs.map(l => l.id)); setUsed(key); }}>{used === key ? "In your slip" : "Check this slip"}</button>
          </li>
        );
      })}
    </ul>
  );
}

function Slip({ legs, chosen, toggle, clear }: { legs: PricedLeg[]; chosen: PricedLeg[]; toggle: (id: string) => void; clear: () => void }) {
  const [q, setQ] = useState(""), [pay, setPay] = useState("");
  const n = Number(pay.replace(/^\+/, "")), american = pay.trim() && Number.isFinite(n) && Math.abs(n) >= 100 ? n : null;
  const payout = american == null ? null : american > 0 ? 1 + american / 100 : 1 + 100 / -american;
  const j = judgeSlip(chosen as SlipLeg[], payout);
  const hits = q.trim().length < 2 ? [] : legs.filter(l => `${legText(l)} ${l.home} ${l.away}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 10);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="sl-h">
        <h2 id="sl-h" className="h-section mb-3">Your legs</h2>
        {chosen.length ? <ul className="deck overflow-hidden">{chosen.map(l => <LegRow key={l.id} l={l} inSlip toggle={toggle} />)}</ul> : <p className="deck p-5 text-sm text-mute">Add legs from Picks, or search for a team below.</p>}
        {chosen.length > 0 && <button type="button" className="btn mt-3" onClick={clear}>Clear slip</button>}
        <label className="label mt-6 block" htmlFor="leg-q">Find a team</label>
        <input id="leg-q" className="field mt-1 w-full max-w-md" value={q} onChange={e => setQ(e.target.value)} placeholder="Wisconsin" autoComplete="off" />
        {hits.length > 0 && <ul className="deck mt-3 overflow-hidden">{hits.map(l => <LegRow key={l.id} l={l} inSlip={chosen.some(c => c.id === l.id)} toggle={toggle} />)}</ul>}
        {q.trim().length >= 2 && !hits.length && <p className="mt-3 text-sm text-mute">No priced line matches. Polymarket may not list that game, or its market is too thin.</p>}
      </section>
      <section aria-labelledby="vd-h">
        <h2 id="vd-h" className="h-section mb-3">Verdict</h2>
        <div className="deck p-5" role="status" data-testid="verdict">
          {!j.ok ? <p className="text-[15px] text-mute">{j.reason}</p> : (
            <>
              <p className={`font-display text-[34px] font-bold leading-none ${j.ev >= PICK_EV ? "text-win" : j.ev > -PICK_EV ? "text-ink" : "text-loss"}`}>{j.ev >= PICK_EV ? "Priced above fair" : j.ev > -PICK_EV ? "About fair" : "Priced below fair"}</p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-[14px] tnum">
                <div><dt className="label">Chance it hits</dt><dd className="font-semibold">{pctFmt(j.prob, 1)}</dd></div>
                <div><dt className="label">Pays</dt><dd className="font-semibold">{oddsText(j.dec)} ({fmt(j.dec, 2)}x)</dd></div>
                <div><dt className="label">Fair price</dt><dd className="font-semibold">{oddsText(j.breakEven)}</dd></div>
                <div><dt className="label">Per $10</dt><dd className="font-semibold">{j.ev >= 0 ? "+" : "−"}${Math.abs(j.ev * 10).toFixed(2)} claimed</dd></div>
              </dl>
              <p className="mt-4 text-[14px]">{j.without != null ? `Weakest leg: ${legText(chosen.find(l => l.id === j.weakest.id)!)} (${edgeText(j.weakest.ev)}). Drop it and the slip goes from ${edgeText(j.ev)} to ${edgeText(j.without)}.` : j.ev >= PICK_EV ? `After the cut for edges that vanish, expect about ${edgeText(j.keep)}. Stake at most ${fmt(j.stake * 100, 2)}% of your bankroll.` : j.ev > -PICK_EV ? "Within rounding of fair. There is no edge to speak of." : "The price is worse than fair. Passing is the better play."}</p>
            </>
          )}
          <label className="label mt-5 block" htmlFor="slip-pay">Your book&apos;s payout for this slip (optional)</label>
          <input id="slip-pay" className="field mt-1 w-32" inputMode="text" value={pay} onChange={e => setPay(e.target.value)} placeholder="+264" />
          {pay.trim() && american == null && <p className="mt-1 text-[13px] text-loss">Use American odds, like +264 or -120.</p>}
        </div>
      </section>
    </div>
  );
}

function LiveGames({ rows, alerts, tips }: { rows: EdgeRow[]; alerts: Alerts; tips: Map<string, number> }) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="lv-h">
        <h2 id="lv-h" className="h-section mb-3">Live games</h2>
        {rows.length ? (
          <ul className="deck overflow-hidden">
            {rows.map(({ game, ev, liveFair }) => {
              if (!ev) return null;
              const tip = tips.get(game.espnId);
              // The combined model needs the tip-off price, which this page only knows if it was open before the tip.
              const both = liveFair != null && tip != null && ev.period >= 1 ? liveBlend({ price: liveFair, tipPrice: tip, margin: ev.home.score - ev.away.score, remaining: secondsLeft(ev.period, ev.clock), period: ev.period }) : null;
              return (
              <li key={game.espnId} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0">
                <Link href={`/games/?d=${game.day}`} className="min-w-0 flex-1 truncate text-[15px] font-semibold">{game.away.name} {ev.away.score}, {game.home.name} {ev.home.score}</Link>
                <span className="shrink-0 text-right text-[13px] text-mute tnum">{liveFair == null ? "no market" : both == null ? `${game.home.name} ${pctFmt(liveFair)}` : `${game.home.name} ${pctFmt(both)}, market ${pctFmt(liveFair)}`}</span>
              </li>
              );
            })}
          </ul>
        ) : <p className="deck p-5 text-sm text-mute">No games with a Polymarket market are live.</p>}
        {rows.length > 0 && <p className="mt-2 text-[13px] text-mute">The first number combines the market price, its tip-off price, the score and the clock. It beat the price alone on this season&apos;s first month; the gap is small and not a bet.</p>}
      </section>
      <section aria-labelledby="sh-h">
        <h2 id="sh-h" className="h-section mb-1">Shouts</h2>
        <p className="mb-3 text-sm text-mute">Picks of {Math.round(SHOUT_EV * 100)}% or more, close finishes, overtime and upsets, as they happen while this page is open.</p>
        {alerts.feed.length ? <ul className="deck overflow-hidden">{alerts.feed.map(a => <li key={a.key} className="border-b border-line px-4 py-3 last:border-0"><p className="text-[15px] font-semibold">{a.title}</p><p className="text-[14px] text-mute">{a.body}</p></li>)}</ul> : <p className="deck p-5 text-sm text-mute">Nothing yet.</p>}
      </section>
    </div>
  );
}

type Alert = { key: string; title: string; body: string };
type Alerts = { on: boolean; toggle: () => void; note: string | null; feed: Alert[]; tips: Map<string, number> };
/** Shouts feed plus browser notifications (opt-in, this tab only). Each is raised once. */
function useAlerts(rows: EdgeRow[], legs: PricedLeg[]): Alerts {
  const [on, setOn] = useState(false), [note, setNote] = useState<string | null>(null), [feed, setFeed] = useState<Alert[]>([]);
  const seen = useRef(new Set<string>()), tip = useRef(new Map<string, number>()), first = useRef(true);
  useEffect(() => {
    if (!rows.some(r => r.ev)) return;
    const fresh: Alert[] = [];
    for (const r of rows) {
      if (!r.ev) continue;
      if (r.ev.state === "pre" && r.liveFair != null) tip.current.set(r.game.espnId, r.liveFair);
      if (r.ev.state === "in") fresh.push(...liveAlerts(r.ev, tip.current.get(r.game.espnId) ?? null));
    }
    for (const l of legs) if (l.ev >= SHOUT_EV) fresh.push({ key: `shout:${l.id}`, title: `${legText(l)} ${priceText(l.american)}`, body: `Polymarket fair ${pctFmt(l.fair, 1)}. ${edgeText(l.ev)} claimed, ${edgeText(l.keep)} likely, unproven.` });
    const add = fresh.filter(a => !seen.current.has(a.key));
    add.forEach(a => seen.current.add(a.key));
    if (add.length) {
      setFeed(f => [...add, ...f].slice(0, 40));
      if (on && !first.current) for (const a of add.slice(0, 5)) try { new Notification(a.title, { body: a.body, tag: a.key }); } catch { /* some phones only allow service-worker notifications; the feed still shows it */ }
    }
    first.current = false;
  }, [rows, legs, on]);
  const toggle = async () => {
    if (on) { setOn(false); setNote(null); return; }
    if (typeof Notification === "undefined") { setNote("This browser can't show notifications from a page. The Live tab still lists every shout."); return; }
    if ((await Notification.requestPermission()) !== "granted") { setNote("Notifications are blocked for this site. Allow them in your browser settings, then try again."); return; }
    setOn(true); setNote("You'll be alerted while this page stays open.");
  };
  return { on, toggle, note, feed, tips: tip.current };
}
