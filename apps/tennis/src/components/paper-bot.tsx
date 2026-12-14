"use client";
// The D1 Hoops paper bot's bets on one match (src/lib/paper-bot.ts), as one quiet line on a Predictions row and as a
// short list in the Match Brief sheet, each with a link to the match in the Sportsbook. Shows nothing until bot.json has
// loaded, when the bot never touched the match, or when the file can't be read.
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { betResult, betWhat, botActivity, loadBot, sportsbookHref, type BotActivity, type BotBet, type BotSnap } from "@/lib/paper-bot";

/** bot.json, loaded once for the whole page; null until it arrives or if it never does. */
export function usePaperBot(): BotSnap | null {
  const [snap, setSnap] = useState<BotSnap | null>(null);
  useEffect(() => {
    let alive = true;
    loadBot().then(s => alive && setSnap(s));
    return () => { alive = false; };
  }, []);
  return snap;
}

const tone = (b: BotBet) => (b.state === "won" ? "text-win" : b.state === "lost" ? "text-loss" : "text-mute");
const link = (a: BotActivity, cls: string) => (
  <a href={sportsbookHref(a.slug)} className={`inline-flex items-center gap-0.5 font-semibold underline-offset-2 hover:underline ${cls}`}>
    Open in the Sportsbook<ArrowUpRight size={13} aria-hidden />
  </a>
);

/** One line under a Predictions row: the first bet, how many more, and the link. */
export function PaperBotLine({ snap, id, className = "" }: { snap: BotSnap | null; id: string; className?: string }) {
  const a = botActivity(snap, id);
  if (!a) return null;
  const [b, ...rest] = a.bets;
  return (
    <p className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12.5px] text-mute tnum ${className}`}>
      <span><span className="text-dim">Paper bot:</span> <span className="text-ink">{betWhat(b)}</span> · <span className={tone(b)}>{betResult(b)}</span>{rest.length ? ` · +${rest.length} more` : ""}</span>
      {link(a, "text-mute hover:text-ink")}
    </p>
  );
}

/** The sheet's section: every bet the bot made on this match, by strategy, and the link. */
export function PaperBotPanel({ snap, id }: { snap: BotSnap | null; id: string }) {
  const a = botActivity(snap, id);
  if (!a) return null;
  return (
    <section aria-labelledby={`bot-${id}`} className="deck-flat px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={`bot-${id}`} className="text-[13px] font-semibold">The paper bot on this match</h3>
        {link(a, "text-[13px] text-ink")}
      </div>
      <ul className="mt-1.5">
        {a.bets.map((b, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line py-1.5 text-[13.5px] tnum first:border-0">
            <span>{betWhat(b)} <span className="text-[12px] text-dim">{b.label}</span></span>
            <span className={`font-semibold ${tone(b)}`}>{betResult(b)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11.5px] leading-snug text-dim">Pretend money from D1 Hoops&apos; paper bot, at Polymarket&apos;s prices. Not advice, and not part of Deuce&apos;s prediction.</p>
    </section>
  );
}
