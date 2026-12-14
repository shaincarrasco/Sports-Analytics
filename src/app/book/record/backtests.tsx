"use client";
// "Backtests (not wallets)" on the Record page: the two models replayed against bookmakers' prices, in units. Kept apart
// from the wallets above because nobody held this money and the bot doesn't place these bets. Files:
// - D1 Hoops: public/data/paper-bets-summary.json, written by scripts/paper-bets.mjs (rating model vs DraftKings lines).
// - Deuce: Baseline's data/app/paper-bets-summary.json, written by apps/tennis/deuce/engine/paper_bets.py (vs closing
//   odds; empty until historical odds are imported). Baseline sits beside this site on GitHub Pages.
import { useEffect, useState, type ReactNode } from "react";
import LineChart from "./line-chart";
import { dayPoints, rangeWords, signedPct, tennisRoot, unitsText, type HoopsSummary, type TennisSummary } from "./record-data";

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const HOOPS_URL = `${base}/data/paper-bets-summary.json`;
const TENNIS = tennisRoot(base);
const TENNIS_URL = `${TENNIS}/data/app/paper-bets-summary.json`;

const cache = new Map<string, Promise<unknown>>();
function useSummary<T>(url: string) {
  const [s, set] = useState<{ data: T | null; error: boolean }>({ data: null, error: false });
  useEffect(() => {
    let alive = true;
    if (!cache.has(url)) {
      const p = fetch(url, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
      p.catch(() => cache.delete(url));
      cache.set(url, p);
    }
    (cache.get(url) as Promise<T>).then(d => alive && set({ data: d, error: false }), () => alive && set({ data: null, error: true }));
    return () => { alive = false; };
  }, [url]);
  return s;
}

const MARKET: Record<string, string> = { moneyline: "Moneyline", spread: "Spread", total: "Total" };
const shortDay = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const pct0 = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const toneOf = (v: number | null) => (v == null || v === 0 ? "" : v > 0 ? "text-win" : "text-loss");

export default function Backtests() {
  return (
    <section aria-labelledby="bt-h" className="mt-14">
      <h2 id="bt-h" className="h-section">Backtests (not wallets)</h2>
      <p className="mt-2 max-w-3xl text-[13.5px] text-mute">
        These replay the models against bookmakers&apos; prices, counted in units (1 unit is one flat bet). Nobody held this money and the bot doesn&apos;t place these bets: they test whether the models&apos; numbers beat the books.
      </p>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <Hoops />
        <Tennis />
      </div>
    </section>
  );
}

function Card({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  return (
    <article className="deck p-4 sm:p-5" aria-label={title}>
      <h3 className="font-display text-[22px] font-extrabold uppercase leading-tight">{title}</h3>
      <p className="mt-1 text-[13px] leading-snug text-mute">{line}</p>
      <div className="mt-4 space-y-5">{children}</div>
    </article>
  );
}

function Stat({ label, value, note, cls = "" }: { label: string; value: string; note?: string; cls?: string }) {
  return (
    <div>
      <p className="label">{label}</p>
      <p className={`mt-0.5 text-[20px] font-semibold leading-tight tnum ${cls}`}>{value}</p>
      {note && <p className="text-[11.5px] text-mute tnum">{note}</p>}
    </div>
  );
}

function Results({ items }: { items: { key: string; text: string; meta: string; units: number; tag?: string }[] }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 6);
  return (
    <div>
      <h4 className="label mb-1">Last results</h4>
      <ol>
        {shown.map(r => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 border-b border-line py-2 last:border-0">
            <span className="min-w-0">
              <span className="block text-[13.5px] leading-snug">{r.text.replace(/: (won|lost|push).*$/, "")}{r.tag && <span className="ml-1.5 rounded border border-line px-1 text-[10.5px] text-mute">{r.tag}</span>}</span>
              <span className="block truncate text-[11.5px] text-mute tnum">{r.meta}</span>
            </span>
            <span className={`text-right text-[13.5px] font-semibold tnum ${toneOf(r.units)}`}>{r.units === 0 ? "push" : unitsText(r.units)}</span>
          </li>
        ))}
      </ol>
      {items.length > 6 && (
        <button type="button" className="link mt-2 text-[12.5px] font-semibold" aria-expanded={all} onClick={() => setAll(a => !a)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

function Hoops() {
  const { data: s, error } = useSummary<HoopsSummary>(HOOPS_URL);
  const title = "D1 Hoops model vs sportsbook lines";
  const line = "Before tip-off, the rating model's pick on every game's moneyline, spread and total is frozen against DraftKings' line, then graded at 1 unit a bet.";
  if (error) return <Card title={title} line={line}><p className="text-[13.5px] text-mute">The backtest&apos;s summary hasn&apos;t been published yet. It is rebuilt every hour from the model&apos;s frozen picks.</p></Card>;
  if (!s) return <Card title={title} line={line}><p className="text-[13px] text-mute">Loading…</p></Card>;
  const L = s.live;
  if (!L.bets) return <Card title={title} line={line}><p className="text-[13.5px] text-mute">No bets settled yet{L.open ? `; ${L.open} waiting on their games` : ""}.</p></Card>;
  const words = rangeWords(L.roiCI);
  return (
    <Card title={title} line={line}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Stat label="Bets" value={L.bets.toLocaleString("en-US")} note={L.open ? `${L.open} still open` : `since ${shortDay(s.since ?? "")}`} />
        <Stat label="Won–lost" value={`${L.wins.toLocaleString("en-US")}–${L.losses.toLocaleString("en-US")}`} note={L.pushes ? `${L.pushes} pushes` : `${pct0(L.winPct)} won`} />
        <Stat label="Units" value={unitsText(L.units)} cls={toneOf(L.units)} />
        <Stat label="Return a bet" value={signedPct(L.roi)} cls={toneOf(L.roi)} />
      </div>
      <p className="text-[12.5px] leading-snug text-mute">
        {words} It won {pct0(L.winPct)} of its bets; the prices needed {pct0(L.breakEvenPct)} just to break even.
      </p>
      {s.curve.length > 1 && (
        <LineChart label="Units won or lost so far" base={0} baseLabel="0u" fmt={v => unitsText(Math.round(v * 100) / 100)} tick={v => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}u`} height={140} daysOnly
          lines={[{ key: "units", label: "Units", color: "var(--s1)", points: dayPoints(s.curve) }]} />
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[330px] text-[12.5px] tnum">
          <caption className="sr-only">Results by market</caption>
          <thead><tr className="border-b border-line text-[11.5px] text-mute">
            <th scope="col" className="py-1.5 pr-2 text-left font-medium">Market</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Bets</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">Units</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Return</th>
            <th scope="col" className="py-1.5 pl-2 text-right font-medium">Beat the close</th>
          </tr></thead>
          <tbody>
            {(["moneyline", "spread", "total"] as const).map(m => {
              const x = L.markets[m];
              return (
                <tr key={m} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 pr-2 text-left font-normal">{MARKET[m]}</th>
                  <td className="px-2 py-2 text-right">{x.bets.toLocaleString("en-US")}</td>
                  <td className={`px-2 py-2 text-right font-semibold ${toneOf(x.units)}`}>{unitsText(x.units)}</td>
                  <td className="px-2 py-2 text-right">{signedPct(x.roi)}</td>
                  <td className="py-2 pl-2 text-right">{x.clv.bets ? `${pct0(x.clv.beatPct)}` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1.5 text-[11.5px] leading-snug text-mute">
          Beat the close: how often the line moved toward the pick after it was frozen (the rest held still or moved away), the earliest honest sign of an edge.
          {L.markets.spread.clv.avg != null ? ` On spreads the pick was ${Math.abs(L.markets.spread.clv.avg).toFixed(2)} points ${L.markets.spread.clv.avg >= 0 ? "better" : "worse"} than the close on average.` : ""}
        </p>
      </div>
      <Results items={s.last.map((r, i) => ({ key: `${r.day}-${i}`, text: r.text, units: r.units, meta: `${r.game}${r.score ? ` (${r.score})` : ""} · ${shortDay(r.day)}`, tag: r.backfilled ? "late" : undefined }))} />
      <p className="text-[11.5px] leading-snug text-mute">
        {s.backfilled.bets ? `Not counted above: ${s.backfilled.bets} bets on games first seen after they ended (${unitsText(s.backfilled.units)}), graded at the closing line and marked "late". ` : ""}
        {s.coverage.noLine ? `${s.coverage.noLine} finished games had no line posted and are left out, never estimated. ` : ""}
        {s.updatedAt ? `Updated ${new Date(s.updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : ""}
      </p>
    </Card>
  );
}

function Tennis() {
  const { data: s, error } = useSummary<TennisSummary>(TENNIS_URL);
  const title = "Deuce tennis vs closing odds";
  const line = "Deuce's chances replayed on matches it never trained on: 1 unit on the side it likes when its chance beats the closing price by the pre-set margin.";
  const model = s?.model ? <p className="text-[12.5px] leading-snug text-mute">The chances themselves are still tested without odds: Deuce picked the winner of <b className="text-ink tnum">{pct0(s.model.accuracy)}</b> of {s.model.n.toLocaleString("en-US")} matches it never trained on. <a className="link font-semibold" href={`${TENNIS}/model/`}>How Deuce is tested</a></p> : null;
  if (error) return <Card title={title} line={line}><p className="text-[13.5px] text-mute">Baseline hasn&apos;t published this backtest&apos;s summary yet. It is written with the weekly full run of the tennis model.</p></Card>;
  if (!s) return <Card title={title} line={line}><p className="text-[13px] text-mute">Loading…</p></Card>;
  if (s.empty) {
    return (
      <Card title={title} line={line}>
        <div className="rounded-lg border border-dashed border-line2 px-4 py-4">
          <p className="text-[15px] font-semibold">Nothing to show yet</p>
          <p className="mt-1 text-[13px] leading-snug text-mute">{s.reason} The first numbers appear here once past odds are imported and the backtest runs on them.</p>
        </div>
        {model}
      </Card>
    );
  }
  const words = rangeWords(s.return_range);
  return (
    <Card title={title} line={line}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Stat label="Bets" value={s.traded.toLocaleString("en-US")} note={s.matches_with_odds ? `of ${s.matches_with_odds.toLocaleString("en-US")} with odds` : undefined} />
        <Stat label="Won–lost" value={`${s.won.toLocaleString("en-US")}–${s.lost.toLocaleString("en-US")}`} note={s.traded ? `${pct0(s.won / s.traded)} won` : undefined} />
        <Stat label="Units" value={unitsText(s.profit)} cls={toneOf(s.profit)} />
        <Stat label="Return a bet" value={signedPct(s.return)} cls={toneOf(s.return)} />
      </div>
      <p className="text-[12.5px] leading-snug text-mute">
        {s.sample === "too few to read" ? "Under 100 bets: too few to read anything into. " : ""}{words}
        {s.market_favourite ? ` Backing the bookmakers' favourite in every match returned ${signedPct(s.market_favourite.return)} a bet over the same odds.` : ""}
      </p>
      {s.curve.length > 1 && (
        <LineChart label="Units won or lost so far" base={0} baseLabel="0u" fmt={v => unitsText(Math.round(v * 100) / 100)} tick={v => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}u`} height={140} daysOnly
          lines={[{ key: "units", label: "Units", color: "var(--s6)", points: dayPoints(s.curve) }]} />
      )}
      {s.by_level.length > 0 && (
        <table className="w-full text-[12.5px] tnum">
          <caption className="sr-only">Results by tournament level</caption>
          <thead><tr className="border-b border-line text-[11.5px] text-mute">
            <th scope="col" className="py-1.5 pr-2 text-left font-medium">Level</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Bets</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">Won</th><th scope="col" className="py-1.5 pl-2 text-right font-medium">Units</th>
          </tr></thead>
          <tbody>
            {s.by_level.map(r => (
              <tr key={r.level} className="border-b border-line last:border-0">
                <th scope="row" className="py-2 pr-2 text-left font-normal">{r.level}</th>
                <td className="px-2 py-2 text-right">{r.traded}</td><td className="px-2 py-2 text-right">{r.won}</td>
                <td className={`py-2 pl-2 text-right font-semibold ${toneOf(r.profit)}`}>{unitsText(r.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Results items={s.last.map((r, i) => ({ key: `${r.date}-${i}`, text: r.text, units: r.units, meta: `${r.tournament ?? r.match} · ${shortDay(r.date)}` }))} />
      {model}
      <p className="text-[11.5px] leading-snug text-mute">Odds: {s.odds_source ?? "—"}. Matches that ended in a retirement are voided{s.voided ? ` (${s.voided})` : ""}.</p>
    </Card>
  );
}
