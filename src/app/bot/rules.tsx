"use client";
// The Rules tab (since 2026-12-13, docs/bot-v2.md): the rules the bot is betting under right now, read-only, and a
// "Try your own rules" replay of its settled bets. The public site never changes the bot: the replay can build the
// matching settings for Shain to paste into the bot's own dashboard on the machine running it.
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import {
  DEFAULT_RULES, EDGE_STRATS, STRAT_ORDER, defaultWhatIf, replay, rulesFromWhatIf,
  type BetRow, type Rules, type RulesLogEntry, type Stake, type StratRule, type WhatIf,
} from "@/lib/bot-bets";
import { ProfitLines } from "./charts";
import { money, signedMoney, sportShort, stratColor, stratName, tone, when } from "./shared";

const DASHBOARD = "http://127.0.0.1:4790";
const c = (p: number | null | undefined) => (p == null ? null : `${Math.round(p * 100)}¢`);
const usd = (v: number | null | undefined) => (v == null ? null : Number.isInteger(v) ? `$${v}` : money(v));

/** One strategy's rule in plain words: "$2 a bet · prices 30¢ to 90¢". */
function ruleWords(key: string, r: StratRule) {
  const out: (string | null)[] = [];
  if (key === "learner") out.push(`${usd(r.usdUnproven ?? 1)} a bet until proven, then up to ${usd(r.maxUsd ?? 5)}`);
  else if (key === "maker_join") out.push(r.usd != null ? `${usd(r.usd)} a bid` : "5 shares a bid");
  else if (r.usd != null) out.push(`${usd(r.usd)} a bet`);
  if (r.minEdge != null) out.push(`needs a ${c(r.minEdge)} edge`);
  if (r.minPrice != null || r.maxPrice != null) out.push(`prices ${c(r.minPrice) ?? "1¢"} to ${c(r.maxPrice) ?? "99¢"}`);
  if (r.maxTimes != null) out.push(`${r.maxTimes} times a game at most`);
  if (r.maxPerGame != null) out.push(`${usd(r.maxPerGame)} a game at most`);
  return out.filter(Boolean).join(" · ");
}

export function RulesInForce({ rules, log }: { rules: Rules | null | undefined; log: RulesLogEntry[] | null | undefined }) {
  const [all, setAll] = useState(false);
  if (!rules) {
    return (
      <p className="deck p-4 text-[13px] text-mute">
        <b className="text-ink">Rules in force:</b> the bot is on its older version, which has no settings. Controls arrive when it&apos;s updated.
      </p>
    );
  }
  const strats = { ...DEFAULT_RULES.strategies, ...(rules.strategies ?? {}) };
  const sports = Object.entries({ ...DEFAULT_RULES.sports, ...(rules.sports ?? {}) });
  const entries = log ?? [];
  return (
    <section aria-labelledby="rif-h" className="deck p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id="rif-h" className="text-[16px] font-semibold">Rules in force</h3>
        <span className="text-[12px] text-mute tnum">{rules.version ? `version ${rules.version}` : ""}{rules.updatedAt ? ` · changed ${when(rules.updatedAt)}` : ""}</span>
      </div>
      {rules.paused && <p className="mt-2 text-[13.5px] font-semibold text-loss">Paused: no new bets. Open bets still settle.</p>}
      <ul className="mt-3 space-y-1.5 text-[13.5px]">
        {Object.entries(strats).map(([k, r]) => (
          <li key={k} className="flex gap-2.5">
            <span className="mt-[6px] inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={r.on === false ? { boxShadow: `inset 0 0 0 2px ${stratColor(k)}` } : { background: stratColor(k) }} aria-hidden />
            <span className={r.on === false ? "text-mute" : ""}><b className={r.on === false ? "font-semibold" : ""}>{stratName(k)}</b>{r.on === false ? ": off" : `: ${ruleWords(k, r)}`}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] tnum">
        Betting on {sports.filter(([, on]) => on).map(([k]) => sportShort(k)).join(", ") || "nothing"}
        {sports.some(([, on]) => !on) ? <span className="text-mute"> · off: {sports.filter(([, on]) => !on).map(([k]) => sportShort(k)).join(", ")}</span> : null}
        {" · "}{rules.dailyLossLimit != null ? `stops for the day after ${usd(rules.dailyLossLimit)} of losses` : "no daily loss limit"}
        {" · "}{rules.maxOpenUsd != null ? `${usd(rules.maxOpenUsd)} riding at most` : "no cap on money riding"}
      </p>
      {entries.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <h4 className="label mb-1.5">Changes</h4>
          <ul className="space-y-1 text-[12.5px]">
            {(all ? entries : entries.slice(0, 4)).map(e => (
              <li key={`${e.at}-${e.version}`} className="tnum"><span className="text-mute">{when(e.at)}:</span> {(Array.isArray(e.diff) ? e.diff : [e.diff]).join("; ")}</li>
            ))}
          </ul>
          {entries.length > 4 && <button type="button" className="link mt-1.5 text-[12.5px] font-semibold" onClick={() => setAll(a => !a)}>{all ? "Show fewer" : `Show all ${entries.length}`}</button>}
        </div>
      )}
      <p className="mt-4 text-[12.5px] text-mute">Change these on the Mac or Pi running the bot: open <code className="text-ink">{DASHBOARD}</code> there, then Settings. This site only shows them.</p>
    </section>
  );
}

function Toggles({ label, items, value, onChange, name }: { label: string; items: string[]; value: Record<string, boolean>; onChange: (v: Record<string, boolean>) => void; name: (k: string) => string }) {
  return (
    <fieldset>
      <legend className="label mb-1.5">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map(k => (
          <button key={k} type="button" className={`chip ${value[k] === false ? "text-mute line-through decoration-1" : ""}`} aria-pressed={value[k] !== false} onClick={() => onChange({ ...value, [k]: value[k] === false })}>
            {value[k] !== false && <Check size={14} strokeWidth={2.5} aria-hidden />}{name(k)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** A number box that reads blank as "no limit". */
function NumberBox({ label, value, onChange, unit, min, max, step = 1, disabled, placeholder = "Any" }: { label: string; value: number | null; onChange: (v: number | null) => void; unit: string; min: number; max: number; step?: number; disabled?: boolean; placeholder?: string }) {
  return (
    <label className="block">
      <span className="label mb-1 block">{label}</span>
      <span className="relative block">
        {unit === "$" && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" aria-hidden>$</span>}
        <input type="number" inputMode="decimal" className={`field w-full !bg-night tnum disabled:opacity-50 ${unit === "$" ? "pl-7" : ""} ${unit === "¢" || unit === "×" ? "pr-8" : ""}`} min={min} max={max} step={step} disabled={disabled} placeholder={placeholder}
          value={value ?? ""} onChange={e => { const v = e.target.value === "" ? null : Number(e.target.value); onChange(v == null || !Number.isFinite(v) ? null : Math.min(max, Math.max(min, v))); }} />
        {(unit === "¢" || unit === "×") && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mute" aria-hidden>{unit}</span>}
      </span>
    </label>
  );
}

export function TryRules({ rows, current, v2 }: { rows: BetRow[]; current: Rules | null | undefined; v2: boolean }) {
  const start = useMemo(() => defaultWhatIf(rows), [rows]);
  const [w, setW] = useState<WhatIf>(start);
  const [copied, setCopied] = useState(false);
  const [show, setShow] = useState(false);
  const set = (p: Partial<WhatIf>) => { setW(x => ({ ...x, ...p })); setCopied(false); };
  const r = useMemo(() => replay(rows, w), [rows, w]);
  const out = useMemo(() => rulesFromWhatIf(w, current), [w, current]);
  const hasEdge = useMemo(() => rows.some(x => x.edge != null), [rows]);
  const order = (k: string) => { const i = STRAT_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const strats = Object.keys(start.strats).sort((a, b) => order(a) - order(b));
  const SPORT_ORDER = Object.keys(DEFAULT_RULES.sports), sorder = (k: string) => { const i = SPORT_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const sports = Object.keys(start.sports).sort((a, b) => sorder(a) - sorder(b));
  const json = JSON.stringify({ rules: out.rules }, null, 2);
  const changed = JSON.stringify(w) !== JSON.stringify(start);
  const copy = async () => {
    setShow(true);
    try { await navigator.clipboard.writeText(json); setCopied(true); } catch { setCopied(false); }
  };
  if (!rows.length) return null;
  const stakeMode = w.stake.mode;
  const setStake = (s: Stake) => set({ stake: s });
  const d = r.dropped, skipped = [d.strategy && `${d.strategy} by strategy`, d.sport && `${d.sport} by sport`, d.price && `${d.price} by price`, d.edge && `${d.edge} by edge`, d.limit && `${d.limit} by the daily loss limit (on ${r.limitDays} day${r.limitDays === 1 ? "" : "s"})`].filter(Boolean);
  const diff = r.mine.profit - r.actual.profit;

  return (
    <section aria-labelledby="try-h" className="space-y-5">
      <div>
        <h3 id="try-h" className="h-section">Try your own rules</h3>
        <p className="note mt-2 max-w-3xl text-[13px] text-mute"><span><b className="text-ink">Hindsight, not a forecast.</b> This replays the {rows.length} bets the bot has already settled under your choices. It can skip or resize bets the bot made, never add ones it didn&apos;t, and assumes a different stake would have filled at the same price.</span></p>
      </div>

      <div className="deck space-y-5 p-4 sm:p-5">
        <Toggles label="Strategies" items={strats} value={w.strats} onChange={v => set({ strats: v })} name={stratName} />
        <Toggles label="Sports" items={sports} value={w.sports} onChange={v => set({ sports: v })} name={sportShort} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberBox label="Lowest price" unit="¢" min={1} max={99} value={w.minPrice == null ? null : Math.round(w.minPrice * 100)} onChange={v => set({ minPrice: v == null ? null : v / 100 })} />
          <NumberBox label="Highest price" unit="¢" min={1} max={99} value={w.maxPrice == null ? null : Math.round(w.maxPrice * 100)} onChange={v => set({ maxPrice: v == null ? null : v / 100 })} />
          <NumberBox label="Minimum edge" unit="¢" min={0} max={50} disabled={!hasEdge} placeholder={hasEdge ? "Off" : "—"} value={w.minEdge == null ? null : Math.round(w.minEdge * 100)} onChange={v => set({ minEdge: v == null ? null : v / 100 })} />
          <NumberBox label="Daily loss limit" unit="$" min={1} max={500} placeholder="None" value={w.dailyLossLimit} onChange={v => set({ dailyLossLimit: v })} />
        </div>
        <p className="-mt-2 text-[12px] text-mute">Skip longshots with a lowest price (20¢ skips anything paying more than 5 to 1); skip heavy favourites with a highest price. {hasEdge ? `Minimum edge applies to ${EDGE_STRATS.map(stratName).join(", ")}, the strategies that bet on an edge.` : "Minimum edge needs bets that recorded their edge; the bot starts recording it when it's updated."}</p>
        <fieldset>
          <legend className="label mb-1.5">Stake per bet</legend>
          <div className="flex flex-wrap items-end gap-3">
            <div className="seg w-full max-w-sm" role="group" aria-label="Stake per bet">
              <button type="button" aria-pressed={stakeMode === "same"} onClick={() => setStake({ mode: "same" })}>As placed</button>
              <button type="button" aria-pressed={stakeMode === "flat"} onClick={() => setStake({ mode: "flat", usd: w.stake.mode === "flat" ? w.stake.usd : 1 })}>Flat $</button>
              <button type="button" aria-pressed={stakeMode === "times"} onClick={() => setStake({ mode: "times", x: w.stake.mode === "times" ? w.stake.x : 2 })}>× original</button>
            </div>
            {w.stake.mode === "flat" && <div className="w-32"><NumberBox label="Dollars a bet" unit="$" min={0.5} max={25} step={0.5} placeholder="1" value={w.stake.usd} onChange={v => setStake({ mode: "flat", usd: v ?? 1 })} /></div>}
            {w.stake.mode === "times" && <div className="w-32"><NumberBox label="Times the stake" unit="×" min={0.1} max={10} step={0.5} placeholder="2" value={w.stake.x} onChange={v => setStake({ mode: "times", x: v ?? 1 })} /></div>}
          </div>
        </fieldset>
        {changed && <button type="button" className="link text-[12.5px] font-semibold" onClick={() => { setW(start); setCopied(false); }}>Back to what the bot did</button>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Result label="Your rules" side={r.mine} strong />
        <Result label="What happened" side={r.actual} />
      </div>
      <p className="text-[13px] tnum" aria-live="polite">
        {changed ? <>Your rules would have made <b className={tone(diff)}>{money(Math.abs(Math.round(diff * 100) / 100))}</b> {diff >= 0 ? "more" : "less"} than the bot did{skipped.length ? `, skipping ${skipped.join(", ")}` : ""}.</> : <span className="text-mute">Change a rule above to see how the same bets would have gone.</span>}
      </p>
      <div className="deck p-4 sm:p-5">
        <ProfitLines series={[
          { key: "mine", label: "Your rules", color: "rgb(var(--bulb-rgb))", points: r.mine.curve },
          { key: "actual", label: "What happened", color: "rgb(var(--mute-rgb))", points: r.actual.curve },
        ]} />
      </div>

      <div className="space-y-2">
        <button type="button" className="btn btn-primary min-h-[40px] px-4 text-[13.5px]" onClick={copy} aria-describedby="copy-how">{copied ? "Copied" : "Copy as bot settings"}</button>
        <p id="copy-how" className="text-[12.5px] text-mute">On the Mac or Pi running the bot, set these in the dashboard&apos;s Settings (<code className="text-ink">{DASHBOARD}</code>), or paste them as the <code className="text-ink">rules</code> entry of <code className="text-ink">~/.hoops-bot/config.json</code>, which the bot reloads on save.{v2 ? "" : " Both come with the bot update."} This site can&apos;t change the bot.</p>
        {show && (
          <div className="space-y-2">
            {out.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-[12.5px] text-mute">{out.notes.map(n => <li key={n}>{n}</li>)}</ul>}
            <pre className="deck max-h-72 overflow-auto p-3 text-[12px] leading-snug"><code>{json}</code></pre>
          </div>
        )}
      </div>
    </section>
  );
}

function Result({ label, side, strong = false }: { label: string; side: ReturnType<typeof replay>["mine"]; strong?: boolean }) {
  return (
    <div className={`deck p-4 ${strong ? "ring-1 ring-line2" : ""}`}>
      <p className="label">{label}</p>
      <p className={`mt-1 font-display text-4xl font-bold leading-none tnum ${tone(side.profit)}`}>{signedMoney(side.profit)}</p>
      <p className="mt-2 text-[12.5px] text-mute tnum">{side.bets} bets, {side.won}–{side.lost} · {money(side.staked)} staked · {side.roi == null ? "—" : `${side.roi >= 0 ? "+" : "−"}${Math.abs(side.roi * 100).toFixed(1)}¢`} per $1</p>
    </div>
  );
}
