"use client";
// The Sportsbook lobby (/book/, docs/sportsbook.md): every game the paper bot is watching as a sportsbook board, priced
// live from Polymarket, with your pretend balance and the bot's side by side and the bet slip one tap away. Since
// 2026-12-13, when Shain asked for the paper bots to feel like a sportsbook where the bots have control.
// The games come from the bot's bot.json (v1 or v2, src/lib/book-data.ts); prices straight from Polymarket's public
// endpoints (lobby-prices.ts); your bets go into the same paper wallet as the /bot/ page's (src/app/bot/wallet.ts).
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { usePolledJson } from "@sports/ui/polling";
import { ErrorState, Loading } from "@sports/ui/states";
import type { SportKey } from "../../../bot/sports.mjs";
import { BOT_URL, bookFromSnapshot, type BookGame, type BookSide } from "@/lib/book-data";
import { summarize, type MyBet } from "@/lib/paper-wallet";
import { useSettler, useWallet } from "@/app/bot/wallet";
import { ago, gameLine, money, signedMoney, sportShort, tone, useScores } from "@/app/bot/shared";
import LobbyCard from "./lobby-card";
import { useLivePrices, useOnScreen } from "./lobby-prices";
import { SECTIONS, board, type SectionKey } from "./lobby-sections";
import { SlipDock, type Pick } from "./slip";

type Snap = { v?: number; at?: number; equity?: number; start?: number; live?: { totals?: { games?: number; staked?: number; waiting?: number } } };
const BASE_SPORTS = ["cbb", "cwbb", "cfb", "nfl"];
const STALE_MS = 75 * 60e3;

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

export default function Lobby() {
  const { data, error } = usePolledJson<unknown>(BOT_URL, 5 * 60e3);
  const book = useMemo(() => (data ? bookFromSnapshot(data) : null), [data]);
  const snap = (data ?? {}) as Snap;
  const now = useNow(30e3);
  const [sport, setSport] = useState<string>("all");
  const [pick, setPick] = useState<Pick | null>(null);
  const [drawer, setDrawer] = useState(false);
  const { wallet, update } = useWallet();
  useSettler(wallet, update);

  // Read ?sport= once (static export: no server-side query) and keep it in the URL so a tab can be shared.
  useEffect(() => { const s = new URLSearchParams(window.location.search).get("sport"); if (s) setSport(s); }, []);
  const chooseSport = (s: string) => {
    setSport(s);
    const url = new URL(window.location.href);
    if (s === "all") url.searchParams.delete("sport"); else url.searchParams.set("sport", s);
    window.history.replaceState(window.history.state, "", url);
  };

  const onBoard = useMemo(() => (book ? book.games.filter(g => g.status !== "final") : []), [book]);
  const sports = useMemo(() => {
    const present = new Set(onBoard.map(g => g.sport));
    return [...BASE_SPORTS, ...(present.has("tennis") ? ["tennis"] : []), ...[...present].filter(s => !BASE_SPORTS.includes(s) && s !== "tennis")];
  }, [onBoard]);
  const shown = useMemo(() => onBoard.filter(g => sport === "all" || g.sport === sport), [onBoard, sport]);
  const sections = useMemo(() => board(shown, now), [shown, now]);
  const priced = useMemo(() => SECTIONS.flatMap(s => sections[s.key]), [sections]);
  const counts = useMemo(() => { const b = board(onBoard, now); const c = new Map<string, number>(); for (const s of SECTIONS) for (const g of b[s.key]) c.set(g.sport, (c.get(g.sport) ?? 0) + 1); return c; }, [onBoard, now]);

  const { seen, observe } = useOnScreen();
  const live = useLivePrices(priced, seen);
  const scores = useScores(sections.live.filter(g => g.espnId).map(g => ({ start: g.start, sport: g.sport as SportKey })));

  const mineBySlug = useMemo(() => {
    const m = new Map<string, MyBet[]>();
    for (const b of wallet?.bets ?? []) if (b.status === "open") m.set(b.slug, [...(m.get(b.slug) ?? []), b]);
    return m;
  }, [wallet]);
  const onPick = useCallback((g: BookGame, side: BookSide) => {
    setPick(p => (p && p.game.slug === g.slug && p.side === side ? null : { game: g, side }));
    if (!window.matchMedia("(min-width: 1024px)").matches) setDrawer(true);
  }, []);
  const setSide = useCallback((side: BookSide) => setPick(p => (p ? { ...p, side } : p)), []);
  const clear = useCallback(() => { setPick(null); setDrawer(false); }, []);

  if (!book) return error ? <ErrorState message={`The bot's board could not be loaded (${error}).`} /> : <Loading label="Loading the board" />;
  const stale = now - book.at > STALE_MS;
  const total = SECTIONS.reduce((s, x) => s + sections[x.key].length, 0);
  const scoreFor = (g: BookGame) => {
    const sc = g.espnId ? scores.get(`${g.sport}:${g.espnId}`) : undefined;
    if (sc && sc.state !== "pre") return { home: sc.hs, away: sc.as, text: gameLine(g, sc).replace(/^Live: [^·]*· /, "").replace(/^Final.*/, "Final") };
    return g.score && g.score.state !== "pre" ? { home: g.score.home, away: g.score.away, text: g.score.state === "post" ? "Final" : "" } : null;
  };

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
      <div className="min-w-0">
        <Strip snap={snap} wallet={wallet} />
        {stale && <p className="mb-4 rounded-[10px] border border-line px-3 py-2 text-[12.5px] text-mute">The bot last checked in {ago(book.at)}: its computer may be off, so its plans and badges may be out of date. Prices still come live from Polymarket.</p>}

        <div className="sticky top-14 z-20 -mx-4 mb-4 border-b border-line bg-night/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-b-[12px] lg:px-0">
          <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label="Sport">
            {["all", ...sports].map(s => {
              const n = s === "all" ? [...counts.values()].reduce((a, b) => a + b, 0) : counts.get(s) ?? 0;
              return (
                <button key={s} type="button" className="chip shrink-0" aria-pressed={sport === s} onClick={() => chooseSport(s)}>
                  {s === "all" ? "All" : sportShort(s)}<span className={`tnum text-[12px] ${sport === s ? "opacity-70" : "text-mute"}`}>{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <PriceLine at={live.at} error={live.error} v={book.v} sport={sport} />

        {total === 0 ? <EmptyBoard sport={sport} v={book.v} anyGames={onBoard.length > 0} /> : SECTIONS.filter(s => sections[s.key].length || (s.key !== "later" && s.key !== "live")).map(s => !sections[s.key].length ? (
          <p key={s.key} className="mb-6 text-[13px] text-mute"><b className="font-semibold text-ink">{s.title}</b> · {s.empty}</p>
        ) : (
          <section key={s.key} aria-labelledby={`sec-${s.key}`} className="mb-8">
            <h2 id={`sec-${s.key}`} className="h-section mb-3 flex items-baseline gap-2">
              {s.key === "live" && <span className="live-dot self-center" aria-hidden />}{s.title}<span className="text-[15px] font-semibold text-mute tnum">{sections[s.key].length || ""}</span>
            </h2>
            {(
              <div className="grid gap-3 md:grid-cols-2">
                {sections[s.key].map(g => (
                  <LobbyCard key={g.slug} g={g} live={s.key === "live"} now={now} dated={s.key === "later"} prices={live.prices.get(g.slug)} prev={live.prev.get(g.slug)} market={live.markets.get(g.slug)}
                    score={s.key === "live" ? scoreFor(g) : null} mine={mineBySlug.get(g.slug) ?? []} picked={pick?.game.slug === g.slug ? pick.side : null}
                    onPick={side => onPick(g, side)} observe={observe} />
                ))}
              </div>
            )}
          </section>
        ))}

        <footer className="mt-10 max-w-3xl space-y-3 border-t border-line pt-6 text-[13px] text-mute">
          <p>Prices are Polymarket&apos;s live asking prices: 84¢ means $0.84 buys a share that pays $1 if that side wins, about −525 in American odds. The bot&apos;s chance is its own fair price for the game, blended from the forecasters it trusts. Bets fill at the order book&apos;s prices with Polymarket&apos;s fee, and pay out when Polymarket settles the game.</p>
          <p>Pretend money in this browser only: no account, no wallet, and nothing is ever sent to Polymarket. For information, not advice. Follow the law where you are, 21 and over. If betting stops being fun, call or text 1-800-GAMBLER.</p>
        </footer>
        <div className="h-20 lg:hidden" aria-hidden />
      </div>
      <SlipDock pick={pick} setSide={setSide} onClear={clear} wallet={wallet} update={update} drawer={drawer} setDrawer={setDrawer} />
    </div>
  );
}

/**
 * Your balance and the bot's, counted the way the Record page counts them: cash plus open bets (yours at cost, the
 * bot's at their bid), with what each has riding, and the way to the record and the bot.
 */
function Strip({ snap, wallet }: { snap: Snap; wallet: ReturnType<typeof useWallet>["wallet"] }) {
  const me = wallet ? summarize(wallet) : null;
  const t = snap.live?.totals;
  const botPnl = snap.equity != null && snap.start != null ? snap.equity - snap.start : null;
  const myPnl = me && wallet ? me.cash + me.riding - wallet.start : null;
  return (
    <section aria-label="Balances" className="deck mb-5 grid grid-cols-2 divide-line overflow-hidden p-0 sm:grid-cols-[1fr_1fr_auto] sm:divide-x">
      <div className="border-b border-r border-line p-3.5 sm:border-b-0 sm:border-r-0">
        <p className="label">Your balance</p>
        <p className="mt-0.5 font-display text-[30px] font-bold leading-none tnum">{me ? money(me.cash + me.riding) : "—"}</p>
        <p className="mt-1 text-[12px] text-mute tnum">{me ? <>{money(me.cash)} cash · {money(me.riding)} on {me.open} open{myPnl != null && myPnl !== 0 ? <> · <span className={tone(myPnl)}>{signedMoney(myPnl)}</span></> : null}</> : "Opening your wallet…"}</p>
      </div>
      <div className="border-b border-line p-3.5 sm:border-b-0">
        <p className="label">The bot&apos;s balance</p>
        <p className="mt-0.5 font-display text-[30px] font-bold leading-none tnum">{snap.equity != null ? money(snap.equity) : "—"}</p>
        <p className="mt-1 text-[12px] text-mute tnum">{t ? <>{t.games ?? 0} open · {money(t.staked ?? 0)} riding{t.waiting ? ` · ${money(t.waiting)} in bids` : ""}</> : "—"}{botPnl != null ? <> · <span className={tone(botPnl)}>{signedMoney(botPnl)}</span></> : null}</p>
      </div>
      <nav aria-label="More" className="col-span-2 flex items-center gap-1 px-2 py-2 sm:col-span-1 sm:flex-col sm:items-stretch sm:justify-center sm:px-3">
        <Link href="/book/record/" className="link flex flex-1 items-center justify-between gap-2 rounded-[8px] px-2 py-2 text-[13.5px] font-semibold hover:bg-deck2 sm:flex-none">You vs the bot<ArrowRight size={14} aria-hidden /></Link>
        <Link href="/bot/" className="link flex flex-1 items-center justify-between gap-2 rounded-[8px] px-2 py-2 text-[13.5px] font-semibold hover:bg-deck2 sm:flex-none">The bot<ArrowRight size={14} aria-hidden /></Link>
      </nav>
    </section>
  );
}

function PriceLine({ at, error, v, sport }: { at: number | null; error: boolean; v: 1 | 2; sport: string }) {
  const now = useNow(5e3);
  return (
    <p className="mb-5 flex flex-wrap gap-x-3 text-[12px] text-dim" aria-live="polite">
      <span>{error ? "Polymarket isn't answering: showing the last prices, trying again shortly." : at ? `Live prices from Polymarket, updated ${Math.max(0, Math.round((now - at) / 1000))} s ago.` : "Getting live prices from Polymarket…"} Games under way refresh every 20 s, the rest every minute.</span>
      {v < 2 && (sport === "all" || sport === "tennis") && <span>Tennis joins the board when the bot is updated.</span>}
    </p>
  );
}

function EmptyBoard({ sport, v, anyGames }: { sport: string; v: 1 | 2; anyGames: boolean }) {
  const name = sport === "all" ? null : sportShort(sport);
  return (
    <div className="deck mb-8 p-6 text-[14px]">
      <p className="font-semibold">{name ? `No ${name} games on the board right now.` : "No games on the board right now."}</p>
      <p className="mt-1.5 text-mute">
        {sport === "tennis" && v < 2 ? "Tennis appears here when the bot is updated: the bot running now doesn't trade it yet."
          : anyGames ? "Try another sport, or check back later: Polymarket lists most games the day before."
          : "The bot lists games about a day ahead and checks in every half hour. Check back later today."}
      </p>
    </div>
  );
}
