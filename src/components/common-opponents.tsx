"use client";
// Common opponents: the teams both sides of a matchup have already played, each side's showing
// against them, and links to each game's page and film, so the reader can watch both teams
// against the same "control" opponent and judge for themselves. Results only, nothing forecast,
// so it shows whether or not Projections is on.
import Link from "next/link";
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import TeamLogo from "@sports/ui/team-logo";
import { useJson } from "@sports/ui/client-data";
import { dayLabel, signed } from "@sports/ui/format";
import { commonHeadline, commonOpponents, filmSearch, siteLabel, siteWord, type CommonGame, type CommonOpponent, type Side } from "@/lib/common-opponents";
import type { Meta, TeamDetail, TeamSummary } from "@/lib/types";

type Sort = "rank" | "gap" | "recent";
const SHOW = 6;

export default function CommonOpponents({ aSlug, bSlug, aColor, bColor, level = 2 }: { aSlug: string; bSlug: string; aColor: string; bColor: string; level?: 2 | 3 }) {
  const teams = useJson<TeamSummary[]>("teams.json");
  const meta = useJson<Meta>("meta.json");
  const da = useJson<TeamDetail>(`team/${aSlug}.json`);
  const db = useJson<TeamDetail>(`team/${bSlug}.json`);
  const [sort, setSort] = useState<Sort>("rank");
  const [all, setAll] = useState(false);

  const bySlug = useMemo(() => new Map((teams.data ?? []).map(t => [t.slug, t])), [teams.data]);
  const a = bySlug.get(aSlug), b = bySlug.get(bSlug);
  const homeEdge = meta.data?.model.homeEdgePointsPerGame ?? 0;
  const report = useMemo(() => {
    if (!da.data || !db.data || !a || !b) return null;
    return commonOpponents(da.data.games, db.data.games, [a.slug, `id:${a.id}`], [b.slug, `id:${b.id}`], homeEdge);
  }, [da.data, db.data, a, b, homeEdge]);

  const H = level === 2 ? "h2" : "h3";
  const head = <H id={`co-${aSlug}-${bSlug}`} className={`h-section mb-1 ${level === 3 ? "!text-xl" : ""}`}>Common opponents</H>;
  const wrap = (body: React.ReactNode) => (
    <section className={level === 3 ? "mt-7" : undefined} aria-labelledby={`co-${aSlug}-${bSlug}`} data-testid="common-opponents">{head}{body}</section>
  );

  if (da.status === "error" || db.status === "error" || teams.status === "error") return wrap(<p className="text-sm text-mute">Couldn&apos;t load the two schedules right now.</p>);
  if (!report || !a || !b) return wrap(<p className="text-sm text-mute">Lining up the two schedules…</p>);

  const color = (s: Side | null) => (s === "a" ? aColor : s === "b" ? bColor : "var(--mute)");
  const nameOf = (s: Side) => (s === "a" ? a.name : b.name);
  const headline = commonHeadline(report, a.name, b.name);

  if (!report.opponents.length) {
    return wrap(
      <p className="text-sm text-mute">
        {a.name} and {b.name} haven&apos;t played any of the same teams yet. Conference play usually fills this in.
        {report.meetings.length > 0 && <> They have already met each other: <Meetings games={report.meetings} a={a} b={b} /></>}
      </p>,
    );
  }

  const lastDay = (o: CommonOpponent) => [...o.a, ...o.b].map(g => g.day).sort().at(-1) ?? "";
  const sorted = [...report.opponents].sort((x, y) =>
    sort === "gap" ? (y.edge ? 1 : 0) - (x.edge ? 1 : 0) || Math.abs(y.gap) - Math.abs(x.gap)
    : sort === "recent" ? lastDay(y).localeCompare(lastDay(x))
    : 0,
  );
  const list = all ? sorted : sorted.slice(0, SHOW);
  const bothRated = report.a.perf != null && report.b.perf != null;

  return wrap(
    <>
      <p className="mb-3 text-sm text-mute">{headline} Watch both teams against the same opponent and decide which you like.</p>

      <div className="mb-3 grid grid-cols-2 gap-2">
        {(["a", "b"] as const).map(s => {
          const t = report[s];
          return (
            <div key={s} className="deck-flat px-3 py-2.5">
              <p className="flex items-center gap-2 truncate text-[13px] font-semibold"><Dot color={color(s)} />{nameOf(s)}</p>
              <p className="mt-0.5 text-lg font-semibold tnum">{t.w}–{t.l}</p>
              <p className="text-[12px] text-mute tnum">
                {signed(t.margin, 1)} a game{bothRated ? <> · rated {signed(t.perf, 1)}</> : null}
              </p>
            </div>
          );
        })}
      </div>

      {report.meetings.length > 0 && (
        <p className="mb-3 text-[13px] text-mute">Already met: <Meetings games={report.meetings} a={a} b={b} /></p>
      )}

      {report.opponents.length > 2 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Sort common opponents">
          {([["rank", "Best opponents"], ["gap", "Biggest gap"], ["recent", "Latest"]] as const).map(([k, label]) => (
            <button key={k} type="button" className="chip" aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
          ))}
        </div>
      )}

      <ul className="flex flex-col gap-2.5">
        {list.map(o => (
          <OpponentCard key={o.key} o={o} logo={o.slug ? bySlug.get(o.slug)?.logo ?? null : null} first={o.key === report.watchFirst}
            names={{ a: a.name, b: b.name }} color={color} />
        ))}
      </ul>
      {sorted.length > SHOW && (
        <button type="button" className="btn mt-3 w-full" onClick={() => setAll(v => !v)}>{all ? "Show fewer" : `Show all ${sorted.length}`}</button>
      )}

      <p className="mt-3 text-[12px] text-dim">
        &ldquo;Better showing&rdquo; compares each game&apos;s DHR rating (margin per 100 possessions after opponent and site). Where a game has no rating yet,
        it compares the point margin with about {homeEdge.toFixed(1)} points of home edge taken off home games and added to road games. Gaps under 4 count as about even.
      </p>
    </>,
  );
}

function OpponentCard({ o, logo, first, names, color }: { o: CommonOpponent; logo: string | null; first: boolean; names: Record<Side, string>; color: (s: Side | null) => string }) {
  const unit = o.basis === "perf" ? "per 100" : "pts";
  return (
    <li className="deck-flat p-3" data-testid="common-opponent">
      <div className="flex items-center gap-2.5">
        <TeamLogo src={logo} name={o.name} size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {o.slug ? <Link href={`/teams/${o.slug}/`} className="link">{o.name}</Link> : o.name}
          </p>
          <p className="truncate text-[12px] text-mute">{[o.rank ? `DHR No. ${o.rank}` : null, o.conf].filter(Boolean).join(" · ") || "Non-D-I"}</p>
        </div>
        <div className="shrink-0 text-right">
          {first && <p className="mb-0.5 text-[11px] font-semibold text-ink">Watch first</p>}
          <p className="text-[12.5px] font-semibold" style={{ color: color(o.edge) }}>
            {o.edge ? `${names[o.edge]} +${Math.abs(o.gap).toFixed(1)}` : "About even"}
          </p>
          {o.edge && <p className="text-[11px] text-dim">{unit}{o.basis === "margin" ? ", site-adj." : ""}</p>}
        </div>
      </div>
      <div className="mt-2.5 flex flex-col gap-2">
        {(["a", "b"] as const).map(s => o[s].map(g => <GameRow key={g.id} g={g} team={names[s]} opp={o.name} color={color(s)} />))}
      </div>
      {!o.sameSite && <p className="mt-2 text-[11.5px] text-dim">Played at different sites. The comparison adjusts for it; the film won&apos;t.</p>}
    </li>
  );
}

function GameRow({ g, team, opp, color }: { g: CommonGame; team: string; opp: string; color: string }) {
  const href = `/games/?d=${g.day}&g=${g.id}`;
  const date = dayLabel(g.day, { month: "short", day: "numeric" });
  const eff = g.offEff != null && g.defEff != null ? `${Math.round(g.offEff)} off · ${Math.round(g.defEff)} def${g.pace != null ? ` · ${Math.round(g.pace)} pace` : ""}` : null;
  return (
    <div className="rounded-md bg-[var(--deck-2)] px-2.5 py-2">
      <div className="flex items-center gap-2 text-sm">
        <Dot color={color} />
        <span className="min-w-0 flex-1 truncate font-semibold">{team}</span>
        <span className={`font-semibold tnum ${g.result === "W" ? "text-win" : "text-loss"}`}>{g.result} {g.pts}–{g.oppPts}</span>
        <span className="w-12 text-right text-[12.5px] text-mute tnum">{signed(g.margin, 0)}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-4 text-[12px] text-mute">
        <span>{siteWord(g.venue)} {opp} · {siteLabel(g.venue)} · {date}</span>
        {g.perf != null && <span className="tnum">rated {signed(g.perf, 1)}</span>}
        {eff && <span className="tnum text-dim">{eff}</span>}
        <span className="ml-auto flex gap-3">
          <Link href={href} className="font-semibold text-ink underline-offset-2 hover:underline">Game</Link>
          <a href={filmSearch(team, opp, g.day)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline-offset-2 hover:underline" aria-label={`Find film of ${team} vs ${opp} (opens YouTube)`}>
            Film<ExternalLink size={11} aria-hidden />
          </a>
        </span>
      </div>
    </div>
  );
}

function Meetings({ games, a, b }: { games: CommonGame[]; a: TeamSummary; b: TeamSummary }) {
  return (
    <>
      {games.map((g, i) => (
        <span key={g.id}>
          {i > 0 && ", "}
          <Link href={`/games/?d=${g.day}&g=${g.id}`} className="link font-semibold">
            {g.result === "W" ? a.name : b.name} won {Math.max(g.pts, g.oppPts)}–{Math.min(g.pts, g.oppPts)} ({dayLabel(g.day, { month: "short", day: "numeric" })})
          </Link>
        </span>
      ))}
    </>
  );
}

const Dot = ({ color }: { color: string }) => <i className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />;
