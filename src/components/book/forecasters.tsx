// Win probability by source: every forecaster the bot reads for this game (Polymarket, ESPN's model, DraftKings, DHR,
// the learning model, Deuce), each on one shared track from one side to the other, with its numbers in the same table
// row and how far it sits from the market. For a finished game, whether each one had the winner.
import type { Side, SourceRow } from "./game-data";

import { pctPair } from "./game-data";

/** "+4 Oregon St": the points of chance a forecaster gives a side beyond the market, or null when it agrees. */
const diffText = (diff: number | null, home: string, away: string) => (diff == null || Math.round(Math.abs(diff) * 100) === 0 ? null : `+${Math.round(Math.abs(diff) * 100)} ${diff > 0 ? home : away}`);

export default function Forecasters({ rows, home, away, fair, winner, sport, when }: {
  rows: SourceRow[]; home: string; away: string; fair: number | null; winner: Side | null; sport: string; when: string;
}) {
  // Columns follow the matchup's own order: "Away at Home" for team sports, "Home vs Away" (Polymarket's order) for tennis.
  const tennis = sport === "tennis";
  const cols: Side[] = tennis ? ["home", "away"] : ["away", "home"];
  const name = (s: Side) => (s === "home" ? home : away);
  if (!rows.length && fair == null) {
    return <p className="text-[13px] text-mute">No forecasts for this game yet. The bot gathers them in the hours before the start{sport === "tennis" ? " (Deuce covers tour events and WTA 125s; Challenger and ITF matches often have none)" : ""}.</p>;
  }
  const all = [...rows.map(r => ({ ...r, blend: false })), ...(fair != null ? [{ key: "fair", name: "The bot's blend", what: "Its fair chance: the forecasters above, weighted the way its learning has found works best.", home: fair, diff: null as number | null, blend: true }] : [])];
  return (
    <div>
      <div className="scroll-x">
        <table className="w-full  border-collapse text-[13px]">
          <caption className="sr-only">Each forecaster&apos;s chance for {home} and {away}, {when}</caption>
          <thead>
            <tr className="text-left text-[11.5px] text-dim">
              <th scope="col" className="pb-2 pr-3 font-semibold">Forecaster</th>
              <th scope="col" className="hidden w-[30%] pb-2 pr-3 font-semibold sm:table-cell"><span className="sr-only">Where it sits between the two</span></th>
              {cols.map((c, i) => <th key={c} scope="col" className={`pb-2 text-right font-semibold ${i ? "sm:pr-3" : "pr-3"}`}><span className="ml-auto block max-w-[7rem] truncate">{name(c)}</span></th>)}
              <th scope="col" className="hidden pb-2 text-right font-semibold sm:table-cell">vs market</th>
            </tr>
          </thead>
          <tbody>
            {all.map(r => {
              const right = winner ? (winner === "home") === r.home >= 0.5 : null;
              return (
                <tr key={r.key} className={`border-t border-line align-top ${r.blend ? "bg-deck2/50" : ""}`}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span className="block font-semibold">{r.name}{right != null && r.home !== 0.5 && <span className={`ml-1.5 inline-block whitespace-nowrap text-[11px] font-semibold ${right ? "text-win" : "text-loss"}`}>{right ? "had the winner" : "missed"}</span>}</span>
                    <span className="mt-0.5 block max-w-[30rem] text-[11.5px] leading-snug text-mute">{r.what}</span>
                    {diffText(r.diff, home, away) && <span className="mt-0.5 block text-[11.5px] font-semibold text-mute tnum sm:hidden">{diffText(r.diff, home, away)} vs the market</span>}
                  </th>
                  <td className="hidden py-2 pr-3 align-middle sm:table-cell" aria-hidden>
                    <span className="relative block h-[3px] rounded-full bg-line2/60">
                      <span className="absolute -top-[4px] left-1/2 h-[11px] border-l border-mute/60" />
                      <span className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-deck ${r.blend ? "bg-bulb" : "bg-ink"}`} style={{ left: `${(cols[1] === "home" ? r.home : 1 - r.home) * 100}%` }} />
                    </span>
                  </td>
                  {cols.map((c, i) => { const p = c === "home" ? r.home : 1 - r.home; return <td key={c} className={`py-2 text-right tnum ${i ? "sm:pr-3" : "pr-3"} ${p >= 0.5 ? "font-semibold" : "text-mute"}`}>{pctPair(r.home)[c === "home" ? 0 : 1]}</td>; })}
                  <td className="hidden py-2 text-right text-[12.5px] tnum text-mute sm:table-cell"><span className="inline-block max-w-[8rem] truncate align-bottom">{diffText(r.diff, home, away) ?? (r.diff == null ? "—" : "same")}</span></td>
                </tr>
              );
            })}
            <tr className="hidden sm:table-row" aria-hidden><td /><td className="pr-3 pt-1 text-[10.5px] text-dim"><span className="flex justify-between gap-2"><span className="truncate">{name(cols[0])}</span><span>even</span><span className="truncate">{name(cols[1])}</span></span></td><td colSpan={3} /></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11.5px] text-dim">“vs market”: how many points of chance more a forecaster gives a side than Polymarket&apos;s price does. A bet needs that gap to beat the price and its fee.</p>
    </div>
  );
}
