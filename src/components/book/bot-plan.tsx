// The bot's plan for one game, strategy by strategy: what each one will bet and when, what it has bought or is bidding,
// and, once the game is settled, what each bet returned. Numbers first, then the plain reason. Names, colours and
// one-line descriptions come from the /bot/ page's shared table (the bot's own names when the snapshot is v2).
import { cleanWhy } from "@/lib/bot-bets";
import { COMPARISON_NOTE, clock, money, odds, signedMoney, stratColor, stratDesc, stratName, tone } from "@/app/bot/shared";
import type { BotFill, PlanBet, StrategyRow } from "./game-data";

const PILL: Record<string, { word: string; cls: string }> = {
  placed: { word: "Bought", cls: "bg-ink text-night" },
  open: { word: "Bought", cls: "bg-ink text-night" },
  waiting: { word: "Bid waiting", cls: "border border-ink" },
  planned: { word: "Planned", cls: "border border-line2" },
  maybe: { word: "If it comes up", cls: "border border-line text-mute" },
  none: { word: "No bet", cls: "text-mute" },
  missed: { word: "Missed", cls: "text-mute" },
  won: { word: "Won", cls: "bg-win/15 text-win" },
  lost: { word: "Lost", cls: "bg-loss/15 text-loss" },
  void: { word: "Called off", cls: "border border-line text-mute" },
  idle: { word: "Not in play", cls: "text-mute" },
};
const Pill = ({ k }: { k: string }) => <span className={`shrink-0 rounded-full px-2 py-px text-[11px] font-semibold ${PILL[k]?.cls ?? ""}`}>{PILL[k]?.word ?? k}</span>;
const money0 = (v: number) => (Number.isInteger(v) ? `$${v}` : money(v));
const windowText = (b: PlanBet) => (b.at == null ? null : b.until ? `${clock(b.at)}–${clock(b.until)}` : clock(b.at));

function PlanLine({ b }: { b: PlanBet }) {
  const pays = b.pays ?? (b.usd != null && b.price ? b.usd / b.price : null), w = windowText(b);
  let text;
  if (b.status === "placed" || b.status === "waiting") text = <><b>{money(b.usd ?? 0)} on {b.team}</b>{b.price != null && <> at {odds(b.price)}</>}{pays != null && <> → pays {money(pays)}</>}</>;
  else if (b.status === "planned") text = <><b>{b.usd != null ? `${money0(b.usd)} on ` : "5 shares of "}{b.team ?? "a coin-flip side"}</b>{b.price != null && <> at about {odds(b.price)}</>}{pays != null && b.price != null && <> → pays about {money(pays)}</>}{w && <span className="text-mute"> · {w}</span>}</>;
  else if (b.status === "maybe") text = <span className="text-mute">Maybe, during the game{w ? ` (from ${clock(b.at!)})` : ""}</span>;
  else text = <span className="text-mute">{b.status === "missed" ? "Missed its window" : "No bet at these numbers"}{b.chance != null && b.team && !b.why ? ` · it gives ${b.team} ${Math.round(b.chance * 100)}%` : ""}</span>;
  const why = cleanWhy(b.why);
  return (
    <li className="py-2">
      <p className="flex items-start justify-between gap-3 text-[13.5px] tnum"><span>{text}</span><Pill k={b.status} /></p>
      {why && <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{why}</p>}
    </li>
  );
}

function FillLine({ f }: { f: BotFill }) {
  const back = f.status === "won" ? (f.pnl != null ? f.cost + f.pnl : f.pays) : f.status === "void" && f.pnl != null ? f.cost + f.pnl : null;
  const why = cleanWhy(f.why);
  return (
    <li className="py-2">
      <p className="flex items-start justify-between gap-3 text-[13.5px] tnum">
        <span>
          <b>{money(f.cost)} on {f.team}</b> at {odds(f.price)}
          {f.status === "open" || f.status === "waiting" ? f.pays != null && <> → pays {money(f.pays)} if {f.team} wins</> : null}
          {f.status === "won" && back != null && <> → paid {money(back)}</>}
          {f.status === "void" && back != null && <> → refunded {money(back)}</>}
          {f.pnl != null && <>, <b className={tone(f.pnl)}>{signedMoney(f.pnl)}</b></>}
          <span className="text-mute">{f.t != null ? ` · ${f.status === "waiting" ? "" : "bought "}${clock(f.t)}` : ""}{f.phase === "live" ? ", during the game" : ""}</span>
        </span>
        <Pill k={f.status} />
      </p>
      {why && <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{why}</p>}
    </li>
  );
}

export default function BotPlan({ rows, skip, settled }: { rows: StrategyRow[]; skip: string | null; settled: boolean }) {
  return (
    <div>
      {skip && <p className="note mb-3 text-[13px]">Not trading this game: {skip}.</p>}
      <ul className="divide-y divide-line rounded-[14px] border border-line">
        {rows.map(r => {
          const empty = !r.plan.length && !r.fills.length;
          // A plan entry that describes money already bought is shown once, as the fill.
          const plan = r.fills.length ? r.plan.filter(b => b.status !== "placed" && b.status !== "waiting") : r.plan;
          return (
            <li key={r.key} className="px-3.5 py-3 sm:px-4">
              <div className="flex items-baseline gap-2.5">
                <span className="mt-[3px] inline-block h-2.5 w-2.5 shrink-0 self-start rounded-full" style={{ background: stratColor(r.key) }} aria-hidden />
                <h3 className="text-[14.5px] font-semibold">{stratName(r.key)}</h3>
                {r.on === false && <span className="text-[11.5px] text-mute">switched off</span>}
                {empty && <span className="ml-auto"><Pill k={settled ? "none" : "idle"} /></span>}
              </div>
              <p className="ml-5 mt-0.5 text-[12px] leading-snug text-dim">{stratDesc(r.key)}</p>
              {!empty && (
                <ul className="ml-5 divide-y divide-line/70">
                  {r.fills.map((f, i) => <FillLine key={`f${i}`} f={f} />)}
                  {plan.map((b, i) => <PlanLine key={`p${i}`} b={b} />)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11.5px] text-dim">{COMPARISON_NOTE}</p>
    </div>
  );
}
