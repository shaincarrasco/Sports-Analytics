"use client";
// The Games tab: every finished game in depth. Profit over time by strategy, where the money was made and lost by the
// price paid, how often each forecaster's chances came true, and each game's own chart, forecasts and the reason the
// bot won or lost it (bot/story.mjs). Since 2026-12-07; it replaced the plainer Trades list.
import { useMemo, useState } from "react";
import { type SportKey } from "../../../bot/sports.mjs";
import { sourcesOf, story } from "../../../bot/story.mjs";
import { Calibration, PathChart, ProfitBars, ProfitLines, SourceRows, fillMarker, type Bucket, type CalBin } from "./charts";
import { cleanWhy } from "@/lib/bot-bets";
import { COMPARISON_NOTE, Chips, matchup, STRATS, SportTag, chance, money, odds, signedMoney, stratColor, stratName, tone, when, type CalibRow, type Game, type HistoryRow } from "./shared";

const BUCKETS = [
  { lo: 0, hi: 0.2, label: "Under 20¢" }, { lo: 0.2, hi: 0.4, label: "20–40¢" }, { lo: 0.4, hi: 0.6, label: "40–60¢" },
  { lo: 0.6, hi: 0.8, label: "60–80¢" }, { lo: 0.8, hi: 1.01, label: "80¢ and up" },
];
const CAL_SOURCES: { idx: number; name: string }[] = [{ idx: 2, name: "Polymarket" }, { idx: 3, name: "ESPN's model" }, { idx: 5, name: "DraftKings" }, { idx: 4, name: "DHR" }, { idx: 6, name: "Learning model" }];
const TAG_CLS: Record<string, string> = { win: "text-win", loss: "text-loss", void: "text-mute", none: "text-mute" };

/** How one forecaster did: how often its favourite won, its log loss, and its chances grouped by how sure it was. */
function calibrate(rows: CalibRow[], idx: number) {
  const r = rows.filter(x => x[idx] != null).map(x => { const p = x[idx] as number, favHome = p >= 0.5; return { fav: favHome ? p : 1 - p, won: favHome === (x[7] === 1), ll: -Math.log(Math.min(0.995, Math.max(0.005, x[7] ? p : 1 - p))) }; });
  const bins: CalBin[] = [0.5, 0.6, 0.7, 0.8, 0.9].map(lo => {
    const b = r.filter(x => x.fav >= lo && (lo === 0.9 ? x.fav <= 1 : x.fav < lo + 0.1));
    return { lo, hi: lo + 0.1, n: b.length, said: b.length ? b.reduce((s, x) => s + x.fav, 0) / b.length : lo + 0.05, won: b.length ? b.filter(x => x.won).length / b.length : 0 };
  });
  return { games: r.length, picked: r.length ? r.filter(x => x.won).length / r.length : 0, logLoss: r.length ? r.reduce((s, x) => s + x.ll, 0) / r.length : null, bins };
}

export default function Games({ games, history, calib, sport, watched, skips }: { games: Game[]; history: HistoryRow[]; calib: CalibRow[]; sport: SportKey | null; watched: number; skips: Record<string, number> }) {
  const [result, setResult] = useState<"all" | "won" | "lost" | "none">("all");
  const [strat, setStrat] = useState<string>("all");
  const [bucket, setBucket] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(20);

  const hist = history.filter(h => (!sport || h[2] === sport) && (strat === "all" || h[1] === strat));
  const cal = calib.filter(c => !sport || c[1] === sport);
  const strats = [...new Set(history.map(h => h[1]))].sort((a, b) => Object.keys(STRATS).indexOf(a) - Object.keys(STRATS).indexOf(b));

  // Profit over time: one cumulative line per strategy, oldest bet first.
  const series = useMemo(() => {
    const keys = strat === "all" ? strats : [strat];
    return keys.map(k => {
      let cum = 0;
      const pts = hist.filter(h => h[1] === k).sort((a, b) => a[0] - b[0]).map(h => [h[0], Math.round((cum += h[5]) * 100) / 100] as [number, number]);
      return { key: k, label: stratName(k), color: stratColor(k), points: pts };
    });
  }, [hist, strat, strats]);

  const buckets: Bucket[] = BUCKETS.map(b => {
    const r = hist.filter(h => h[3] >= b.lo && h[3] < b.hi);
    return { ...b, n: r.length, wins: r.filter(h => h[5] > 0).length, cost: r.reduce((s, h) => s + h[4], 0), pnl: r.reduce((s, h) => s + h[5], 0), expect: r.reduce((s, h) => s + h[3], 0) };
  });

  const told = useMemo(() => new Map(games.map(g => [g.slug, story(g)])), [games]);
  const list = games.filter(g => {
    const s = told.get(g.slug)!;
    if (sport && g.sport !== sport) return false;
    if (result === "won" && s.tone !== "win") return false;
    if (result === "lost" && s.tone !== "loss") return false;
    if (result === "none" && g.fills.length) return false;
    if (strat !== "all" && !g.fills.some(f => f.strat === strat)) return false;
    if (bucket != null && (s.price == null || s.price < BUCKETS[bucket].lo || s.price >= BUCKETS[bucket].hi)) return false;
    return true;
  });
  const traded = games.filter(g => g.fills.length && (!sport || g.sport === sport)), wins = traded.filter(g => told.get(g.slug)!.tone === "win").length;
  const skipped = Object.entries(skips).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-10">
      <div className="space-y-3">
        <Chips label="Result" value={result} onChange={v => { setResult(v); setShown(20); }} options={[{ id: "all", label: "All games" }, { id: "won", label: "Won" }, { id: "lost", label: "Lost" }, { id: "none", label: "No bet" }]} />
        <Chips label="Strategy" value={strat} onChange={v => { setStrat(v); setShown(20); }} options={[{ id: "all", label: "Every strategy" }, ...strats.map(k => ({ id: k, label: stratName(k) }))]} />
        <p className="text-[12.5px] text-mute">These filters, and the sport above, apply to every chart and the game list on this tab.</p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="deck p-4"><dt className="label">Record, recent games</dt><dd className="mt-1 font-display text-3xl font-bold">{wins}–{traded.length - wins}</dd><p className="mt-1 text-[12px] text-mute">Of the last {traded.length} games with money in</p></div>
        <div className="deck p-4"><dt className="label">Profit, these filters</dt><dd className={`mt-1 font-display text-3xl font-bold ${tone(buckets.reduce((s, b) => s + b.pnl, 0))}`}>{signedMoney(buckets.reduce((s, b) => s + b.pnl, 0))}</dd><p className="mt-1 text-[12px] text-mute tnum">{hist.length} bets, {money(buckets.reduce((s, b) => s + b.cost, 0))} staked</p></div>
        <div className="deck p-4"><dt className="label">Favourites won</dt><dd className="mt-1 font-display text-3xl font-bold">{cal.length ? chance(calibrate(cal, 2).picked) : "—"}</dd><p className="mt-1 text-[12px] text-mute">By Polymarket&apos;s price, {cal.length} games graded</p></div>
      </dl>

      <section aria-labelledby="g-lines">
        <h3 id="g-lines" className="label mb-1">Profit over time</h3>
        <p className="mb-3 max-w-3xl text-[12.5px] text-mute">Each line adds up one strategy&apos;s settled bets. Move across the chart to read every line on one day.</p>
        <div className="deck p-4 sm:p-5"><ProfitLines series={series} /></div>
      </section>

      <section aria-labelledby="g-bars">
        <h3 id="g-bars" className="label mb-1">Where the money went, by price paid</h3>
        <p className="mb-3 max-w-3xl text-[12.5px] text-mute">A price is the market&apos;s chance: a 20¢ bet should win about 1 time in 5. If a group wins less often than its price says, it loses money even when single bets look smart. Tap a row to see those games below.</p>
        <div className="deck p-2 sm:p-3"><ProfitBars buckets={buckets} picked={bucket} onPick={i => { setBucket(i); setShown(20); }} /></div>
      </section>

      <section aria-labelledby="g-cal">
        <h3 id="g-cal" className="label mb-1">Who calls the winners</h3>
        <p className="mb-3 max-w-3xl text-[12.5px] text-mute">Every finished game the bot watched, bet on or not, grouped by how sure each forecaster was about its favourite. A dot on the line means its chances came true as often as it said; below the line, it was too sure. Bigger dots hold more games.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CAL_SOURCES.map(s => ({ s, c: calibrate(cal, s.idx) })).filter(x => x.c.games >= 10).map(({ s, c }) => <Calibration key={s.name} name={s.name} bins={c.bins} games={c.games} picked={c.picked} logLoss={c.logLoss} />)}
        </div>
      </section>

      <section aria-labelledby="g-list">
        <h3 id="g-list" className="label mb-1">Every game{bucket != null ? `, bets at ${BUCKETS[bucket].label}` : ""}</h3>
        <p className="mb-3 text-[12.5px] text-mute">{watched} games watched. {skipped.length ? `Not traded: ${skipped.map(([why, n]) => `${why} (${n})`).join(", ")}. ` : ""}Open a game for its chart, what each forecaster said, and why it went the way it did.{bucket != null && <> <button type="button" className="link font-semibold" onClick={() => setBucket(null)}>Show every price</button></>}</p>
        {list.length ? (
          <ul className="deck overflow-hidden">
            {list.slice(0, shown).map(g => {
              const s = told.get(g.slug)!, isOpen = open === g.slug, winner = g.result === "void" ? null : g[g.result];
              const side = s.side ?? (g.result === "away" ? "away" : "home");
              return (
                <li key={g.slug} className="border-b border-line last:border-0">
                  <button type="button" className="flex w-full gap-3 px-4 py-3 text-left hover:bg-deck2" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.slug)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold"><SportTag sport={g.sport} />{matchup(g)}</span>
                      <span className="block text-[12.5px] text-mute tnum">{when(g.start, false)} · {g.final ? `${g.away} ${g.final[1]}, ${g.home} ${g.final[0]}` : winner ? `${winner} won` : "Voided"} · <span className={`font-semibold ${TAG_CLS[s.tone]}`}>{s.tag}</span></span>
                    </span>
                    <span className="shrink-0 text-right tnum">
                      {g.fills.length ? <><span className={`block text-[15px] font-semibold ${tone(g.pnl)}`}>{signedMoney(g.pnl)}</span><span className="block text-[12.5px] text-mute">on {money(g.spent)}</span></> : <span className="block text-[12.5px] text-mute">No bet</span>}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="space-y-5 border-t border-line bg-deck2/40 px-4 py-4">
                      <p className="text-[14px] font-semibold">{s.headline}</p>
                      <PathChart path={g.path} side={side} home={g.home} away={g.away} start={g.start} result={g.result} markers={g.fills.map(f => fillMarker(f, side))} />
                      {sourcesOf(g).length > 0 && (
                        <section>
                          <h4 className="label mb-2">What the forecasters said at the start</h4>
                          <SourceRows rows={sourcesOf(g)} away={g.away} home={g.home} winner={g.result === "void" ? null : g.result} />
                        </section>
                      )}
                      <section>
                        <h4 className="label mb-1.5">{s.tone === "loss" ? "Why it lost" : s.tone === "win" ? "Why it won" : "What happened"}</h4>
                        <ul className="list-disc space-y-1 pl-5 text-[13px] leading-snug">{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                      </section>
                      {g.fills.length > 0 && (
                        <section>
                          <h4 className="label mb-1.5">The bets</h4>
                          <ul className="space-y-2.5">
                            {g.fills.map((f, i) => (
                              <li key={i} className="flex gap-2.5 text-[13px]">
                                <span className="mt-[5px] inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: stratColor(f.strat) }} aria-hidden />
                                <span>
                                  <span className="tnum"><b>{money(f.cost)} on {f.team}</b> at {odds(f.price)} → {g.result === "void" ? `refunded ${money(f.cost + (f.pnl ?? 0))}` : g.result === f.side ? `won ${money(f.cost + (f.pnl ?? 0))}` : "lost"}, <b className={tone(f.pnl)}>{signedMoney(f.pnl)}</b></span>
                                  <span className="mt-0.5 block text-[12.5px] leading-snug text-mute"><b className="font-semibold text-ink">{stratName(f.strat)}{f.phase === "live" ? ", during the game" : ""}.</b> {cleanWhy(f.why)}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-mute">No games match these filters.</p>}
        {list.length > shown && <button type="button" className="chip mt-3" onClick={() => setShown(n => n + 30)}>Show more ({list.length - shown} left)</button>}
        <p className="mt-3 max-w-3xl text-[12.5px] text-mute">{COMPARISON_NOTE} Every settled bet, sortable, is in the All bets tab.</p>
      </section>
    </div>
  );
}
