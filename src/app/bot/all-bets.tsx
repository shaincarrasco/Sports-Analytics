"use client";
// The All bets tab: every settled bet the bot made, sortable and filterable, each in one plain line with the reason a tap
// away. Since 2026-12-13, when Shain asked to see every bet clearly, sort them, and find all the wins and the biggest ones
// (docs/bot-v2.md). Rows come from src/lib/bot-bets.ts, which reads both the old (v1) and new (v2) history.
import { useMemo, useState, type ReactNode } from "react";
import { Download, Search, SlidersHorizontal } from "lucide-react";
import {
  VIEWS, americanText, betHead, betSentence, cleanWhy, filterBets, resultWord, sortBets, toCsv, totals,
  type BetRow, type SortDir, type SortKey, type View,
} from "@/lib/bot-bets";
import { COMPARISON_NOTE, SportTag, cents, money, signedMoney, stratColor, stratName, tone, when } from "./shared";

const PAGE = 50;
const SORTS: { id: string; label: string; key: SortKey; dir: SortDir; edge?: boolean }[] = [
  { id: "new", label: "Newest first", key: "t", dir: "desc" },
  { id: "old", label: "Oldest first", key: "t", dir: "asc" },
  { id: "profit", label: "Biggest profit", key: "pnl", dir: "desc" },
  { id: "loss", label: "Biggest loss", key: "pnl", dir: "asc" },
  { id: "long", label: "Longest odds", key: "price", dir: "asc" },
  { id: "short", label: "Shortest odds", key: "price", dir: "desc" },
  { id: "stake", label: "Biggest stake", key: "cost", dir: "desc" },
  { id: "payout", label: "Biggest payout", key: "payout", dir: "desc" },
  { id: "edge", label: "Biggest edge", key: "edge", dir: "desc", edge: true },
];
const phaseWord = (p: BetRow["phase"]) => (p === "live" ? "during the game" : p === "pre" ? "before the start" : null);
const perDollar = (roi: number | null) => (roi == null ? "—" : `${roi > 0 ? "+" : roi < 0 ? "−" : ""}${Math.abs(roi * 100).toFixed(1)}¢`);

export default function AllBets({ rows, sport, total }: { rows: BetRow[]; sport: string | null; total: number }) {
  const [view, setView] = useState<View>("all");
  const [strat, setStrat] = useState("");
  const [phase, setPhase] = useState<"" | "pre" | "live">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<[SortKey, SortDir]>(["t", "desc"]);
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const strats = useMemo(() => [...new Set(rows.map(r => r.strat))], [rows]);
  const hasEdge = useMemo(() => rows.some(r => r.edge != null), [rows]);
  const missing = useMemo(() => rows.filter(r => !r.detailed).length, [rows]);
  const days = useMemo(() => (rows.length ? [rows.at(-1)!.day, rows[0].day] : ["", ""]), [rows]);
  const list = useMemo(() => sortBets(filterBets(rows, { view, sport, strat: strat || null, phase: phase || null, from: from || null, to: to || null, q }), sort[0], sort[1]), [rows, view, sport, strat, phase, from, to, q, sort]);
  const t = useMemo(() => totals(list), [list]);
  const filtered = !!(strat || phase || from || to || q.trim());
  const reset = () => { setStrat(""); setPhase(""); setFrom(""); setTo(""); setQ(""); setShown(PAGE); };

  const pickView = (v: View) => {
    setView(v); setShown(PAGE); setOpen(null);
    setSort(VIEWS.find(x => x.id === v)?.sort ?? ["t", "desc"]);
  };
  const clickSort = (key: SortKey) => {
    setShown(PAGE);
    setSort(([k, d]) => (k === key ? [k, d === "desc" ? "asc" : "desc"] : [key, key === "price" ? "asc" : "desc"]));
  };
  const download = () => {
    const blob = new Blob([toCsv(list, stratName)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `paper-bot-bets-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (!rows.length) return <p className="text-sm text-mute">No settled bets yet. They show here as games finish.</p>;
  const sortId = SORTS.find(s => s.key === sort[0] && s.dir === sort[1])?.id ?? "new";
  const cols = hasEdge ? "lg:grid-cols-[84px_minmax(0,1fr)_84px_72px_92px_84px_56px]" : "lg:grid-cols-[84px_minmax(0,1fr)_84px_72px_92px_84px]";
  const head = (label: string, k?: SortKey, align: "left" | "right" = "right") => {
    if (!k) return <span className={align === "right" ? "text-right" : "text-left"}>{label}</span>;
    const on = sort[0] === k;
    return (
      <button type="button" onClick={() => clickSort(k)} aria-pressed={on} aria-label={`Sort by ${label.toLowerCase()}${on ? `, ${sort[1] === "desc" ? "highest" : "lowest"} first` : ""}`}
        className={`flex items-center gap-1 rounded px-1 py-1 font-semibold outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-bulb ${align === "right" ? "justify-end text-right" : ""} ${on ? "text-ink" : ""}`}>
        {label}<span aria-hidden className={on ? "" : "opacity-0"}>{sort[1] === "desc" ? "↓" : "↑"}</span>
      </button>
    );
  };

  return (
    <div className="max-w-5xl space-y-5">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Quick views">
        {VIEWS.map(v => <button key={v.id} type="button" className="chip" aria-pressed={view === v.id} onClick={() => pickView(v.id)}>{v.label}</button>)}
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Find a team or game</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" aria-hidden />
            <input className="field w-full pl-9" placeholder="Find a team or game" value={q} onChange={e => { setQ(e.target.value); setShown(PAGE); }} />
          </label>
          <button type="button" className="btn shrink-0 px-3 text-[13px] sm:hidden" aria-expanded={more} aria-controls="bet-filters" onClick={() => setMore(m => !m)}>
            <SlidersHorizontal size={15} aria-hidden />Filters{[strat, phase, from || to].filter(Boolean).length ? ` (${[strat, phase, from || to].filter(Boolean).length})` : ""}
          </button>
        </div>
        <div id="bet-filters" className={`${more ? "grid" : "hidden"} grid-cols-2 gap-2 sm:grid sm:grid-cols-4`}>
          <Field label="Strategy">
            <select className="field w-full" value={strat} onChange={e => { setStrat(e.target.value); setShown(PAGE); }}>
              <option value="">Every strategy</option>
              {strats.map(k => <option key={k} value={k}>{stratName(k)}</option>)}
            </select>
          </Field>
          <Field label="Bet made">
            <select className="field w-full" value={phase} onChange={e => { setPhase(e.target.value as "" | "pre" | "live"); setShown(PAGE); }}>
              <option value="">Before or during</option>
              <option value="pre">Before the start</option>
              <option value="live">During the game</option>
            </select>
          </Field>
          <Field label="Settled from">
            <input type="date" className="field w-full" value={from} min={days[0]} max={days[1]} onChange={e => { setFrom(e.target.value); setShown(PAGE); }} />
          </Field>
          <Field label="Settled to">
            <input type="date" className="field w-full" value={to} min={days[0]} max={days[1]} onChange={e => { setTo(e.target.value); setShown(PAGE); }} />
          </Field>
        </div>
      </div>

      <section aria-label="Totals for these bets" className="deck grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-4">
        <Stat label={t.bets === rows.length ? "Bets" : `Bets, of ${rows.length}`} value={String(t.bets)} note={`${t.won} won, ${t.lost} lost${t.refunded ? `, ${t.refunded} refunded` : ""}`} />
        <Stat label="Staked" value={money(t.staked)} note={`${money(t.payout)} came back`} />
        <Stat label="Profit" value={signedMoney(t.profit)} cls={tone(t.profit)} note={sport || view !== "all" || filtered ? "these bets" : `all ${total} bets`} />
        <Stat label="Profit per $1 staked" value={perDollar(t.roi)} cls={tone(t.roi)} note="after fees" />
        {t.best && t.worst && t.bets > 1 && (
          <p className="col-span-2 border-t border-line pt-3 text-[12.5px] text-mute tnum sm:col-span-4">
            Best: <b className={`whitespace-nowrap ${tone(t.best.pnl)}`}>{signedMoney(t.best.pnl)}</b> {t.best.team ? `on ${t.best.team}` : ""} at {cents(t.best.price)} ({when(t.best.t, false)}) · Worst: <b className={`whitespace-nowrap ${tone(t.worst.pnl)}`}>{signedMoney(t.worst.pnl)}</b> {t.worst.team ? `on ${t.worst.team}` : ""} at {cents(t.worst.price)} ({when(t.worst.t, false)})
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[13px] text-mute lg:hidden"><span>Sort</span>
          <select className="field py-1.5 text-[14px]" value={sortId} onChange={e => { const s = SORTS.find(x => x.id === e.target.value)!; setSort([s.key, s.dir]); setShown(PAGE); }}>
            {SORTS.filter(s => hasEdge || !s.edge).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <p className="sr-only" aria-live="polite">{list.length} of {rows.length} bets shown</p>
        {filtered && <button type="button" className="link text-[12.5px] font-semibold" onClick={reset}>Clear filters</button>}
        <button type="button" className="btn ml-auto min-h-[36px] px-3 text-[13px]" onClick={download} disabled={!list.length}><Download size={14} aria-hidden />CSV</button>
      </div>

      {list.length ? (
        <div className="deck overflow-hidden">
          <div role="group" aria-label="Sort by" className={`hidden items-center gap-3 border-b border-line px-4 py-1.5 text-[12px] text-mute lg:grid ${cols}`}>
            {head("Date", "t", "left")}
            {head("Bet", undefined, "left")}
            {head("Odds", "price")}
            {head("Stake", "cost")}
            {head("Payout", "payout")}
            {head("Profit", "pnl")}
            {hasEdge && head("Edge", "edge")}
          </div>
          <ul>
            {list.slice(0, shown).map(r => {
              const isOpen = open === r.id, ph = phaseWord(r.phase);
              const meta = <><span className="mr-1.5 inline-block h-2 w-2 rounded-full align-[1px]" style={{ background: stratColor(r.strat) }} aria-hidden />{stratName(r.strat)}{ph ? ` · ${ph}` : ""}</>;
              return (
                <li key={r.id} className="border-b border-line last:border-0">
                  <button type="button" aria-expanded={isOpen} aria-controls={`bet-${r.id}`} onClick={() => setOpen(isOpen ? null : r.id)}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-left outline-none hover:bg-deck2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bulb ${cols}`}>
                    <span className="sr-only">{betSentence(r)}, {stratName(r.strat)}, {when(r.t)}</span>
                    {/* Phones: the bet, then stake → result and the strategy, profit on the right. */}
                    <span className="min-w-0 lg:hidden" aria-hidden>
                      <span className="block text-[14px] leading-snug"><SportTag sport={r.sport} />{r.team ? <><b>{r.team}</b>{r.opp ? <span className="text-mute"> to beat {r.opp}</span> : null}</> : <b>{stratName(r.strat)} bet</b>} <span className="tnum">at {cents(r.price)} <span className="text-mute">({americanText(r.price)})</span></span></span>
                      <span className="mt-0.5 block text-[12px] text-mute tnum">{money(r.cost)} → {resultWord(r)}{r.won === false ? "" : ` ${money(r.payout)}`} · {r.team ? <>{stratName(r.strat)} · </> : null}{when(r.t, false)}</span>
                    </span>
                    <span className={`text-right text-[15px] font-semibold tnum lg:hidden ${tone(r.pnl)}`} aria-hidden>{signedMoney(r.pnl)}</span>
                    {/* Wide screens: one column per number, so a click on a header sorts what you're reading. */}
                    <span className="hidden text-[12.5px] leading-tight text-mute tnum lg:block" aria-hidden>{when(r.t, false)}<span className="block text-[11.5px] text-dim">{new Date(r.t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span></span>
                    <span className="hidden min-w-0 lg:block" aria-hidden>
                      <span className="block truncate text-[14px]"><SportTag sport={r.sport} />{r.team ? <>Bought <b>{r.team}</b>{r.opp ? ` to beat ${r.opp}` : ""}</> : <span className="text-mute">Details arrive when the bot is updated</span>}</span>
                      <span className="block truncate text-[12px] text-mute">{meta}</span>
                    </span>
                    <span className="hidden text-right text-[13.5px] tnum lg:block" aria-hidden>{cents(r.price)}<span className="block text-[11.5px] text-mute">{americanText(r.price)}</span></span>
                    <span className="hidden text-right text-[13.5px] tnum lg:block" aria-hidden>{money(r.cost)}</span>
                    <span className="hidden text-right text-[13.5px] tnum lg:block" aria-hidden>{money(r.payout)}<span className="block text-[11.5px] text-mute">{resultWord(r)}</span></span>
                    <span className={`hidden text-right text-[14px] font-semibold tnum lg:block ${tone(r.pnl)}`} aria-hidden>{signedMoney(r.pnl)}</span>
                    {hasEdge && <span className="hidden text-right text-[13px] text-mute tnum lg:block" aria-hidden>{r.edge == null ? "—" : `${Math.round(r.edge * 100)}¢`}</span>}
                  </button>
                  {isOpen && (
                    <div id={`bet-${r.id}`} className="space-y-1.5 border-t border-line bg-deck2/40 px-4 py-3 text-[13px]">
                      <p className="font-semibold tnum">{betHead(r)}: {money(r.cost)} → {resultWord(r)}{r.won === false ? "" : ` ${money(r.payout)}`}, <span className={tone(r.pnl)}>{signedMoney(r.pnl)}</span></p>
                      {r.detailed ? (
                        <>
                          {cleanWhy(r.why) && <p className="leading-snug">{cleanWhy(r.why)}</p>}
                          <p className="text-[12px] text-mute tnum">
                            {[r.game, `${stratName(r.strat)}${ph ? `, ${ph}` : ""}`, r.start ? `started ${when(r.start)}` : null, `settled ${when(r.t)}`, r.edge != null ? `edge ${Math.round(r.edge * 100)}¢` : null, r.fee ? `fee ${money(r.fee)}` : null, r.rules ? `rules ${r.rules}` : null].filter(Boolean).join(" · ")}
                          </p>
                        </>
                      ) : (
                        <p className="text-[12.5px] text-mute">{stratName(r.strat)}{ph ? `, ${ph}` : ""}, settled {when(r.t)}. The bot&apos;s current version only keeps teams and reasons for its last 120 games; the full record arrives when the bot is updated.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : <p className="text-sm text-mute">No bets match. <button type="button" className="link font-semibold" onClick={() => { reset(); pickView("all"); }}>Show every bet</button></p>}
      {list.length > shown && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn min-h-[40px] px-4 text-[13px]" onClick={() => setShown(n => n + PAGE * 2)}>Show {Math.min(PAGE * 2, list.length - shown)} more</button>
          <span className="text-[12.5px] text-mute tnum">Showing {shown} of {list.length}</span>
        </div>
      )}

      <div className="max-w-3xl space-y-2 text-[12.5px] text-mute">
        <p>Odds are the price in cents (what $1 pays out of) with the American odds next to it: 96¢ is about −2400, risk $24 to win $1; 20¢ is +400. Profit is after Polymarket&apos;s fee. Tap a bet for the reason the bot placed it.</p>
        <p>{COMPARISON_NOTE}</p>
        {missing > 0 && <p>Teams and reasons cover the newest {rows.length - missing} of these {rows.length} bets. The bot&apos;s current version keeps them only for its last 120 games; the rest show the strategy, price and result until the bot is updated.</p>}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="label mb-1 block">{label}</span>{children}</label>;
}

function Stat({ label, value, note, cls = "" }: { label: string; value: string; note: string; cls?: string }) {
  return (
    <div>
      <p className="label">{label}</p>
      <p className={`mt-0.5 text-[22px] font-semibold leading-tight tnum ${cls}`}>{value}</p>
      <p className="text-[11.5px] text-mute tnum">{note}</p>
    </div>
  );
}
