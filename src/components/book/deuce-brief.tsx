"use client";
// Deuce's Match Brief for a tennis match on the game page, in D1 Hoops' style: the same content as Baseline's Match Brief
// (apps/tennis/src/components/match-brief.tsx): how far the factors back Deuce's pick (agreement), the factors laid across
// a court with the net in the middle, each player's upsides and downsides, the bottom line, and every factor's reasoning
// and numbers underneath. Fetched from Baseline's published files (briefs/<id>.json, CORS open).
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Dots } from "@/components/dots";

export type BSide = "p1" | "p2";
type Fact = { label: string; p1: number | string | boolean | null; p2: number | string | boolean | null };
type Bucket = { key: string; title: string; favours: BSide | "level"; strength: "slight" | "moderate" | "strong" | null; text: string | null; facts: Fact[] };
export type Brief = {
  match_id: string; tournament?: string; surface?: string; model_pick: BSide; model_prob: number | null;
  agreement: { score: number | null; label: string | null } | null;
  buckets: Bucket[];
  players: Record<BSide, { name: string; upsides: string[]; downsides: string[] }>;
  weather: { temp_c: number | null; humidity: number | null; wind_kph: number | null; precip_mm: number | null; summary: string | null } | null;
  bottom_line: string | null; engine: string | null; generated_at: string | null;
};

const LANES = { slight: 1, moderate: 2, strong: 3 } as const;
const LANE_PCT = 7.5;
export const P1 = "var(--s1)", P2 = "var(--s2)";
const colorOf = (s: BSide | "level") => (s === "p1" ? P1 : s === "p2" ? P2 : "rgb(var(--ink-rgb))");

export function lastName(name: string | null | undefined) {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  const particles = new Set(["de", "da", "del", "van", "von", "der", "di", "le", "la", "dos"]);
  let i = parts.length - 1;
  while (i > 1 && particles.has(parts[i - 1].toLowerCase())) i--;
  return parts.slice(i).join(" ");
}
function factValue(v: Fact["p1"]): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "—";
    if (Number.isInteger(v)) return v.toLocaleString("en-US");
    return Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : String(Number(v.toFixed(1)));
  }
  return String(v);
}
const favoured = (b: Bucket): BSide | "level" => (b.favours === "p1" || b.favours === "p2" ? b.favours : "level");

function Agreement({ a, pickName, prob }: { a: Brief["agreement"]; pickName: string; prob: number | null }) {
  const score = a?.score ?? null;
  return (
    <div className="flex items-center gap-4">
      <div className="plate grid h-[84px] w-[84px] shrink-0 place-items-center rounded-[14px] text-center">
        <span className="flex flex-col items-center"><Dots glow className="text-[40px] font-black">{score ?? "—"}</Dots><span className="mt-1 text-[10.5px] font-semibold text-dim">of 100</span></span>
      </div>
      <div className="min-w-0">
        <p className="font-display text-[22px] font-bold leading-tight">{a?.label ?? "Agreement unknown"}</p>
        <p className="text-[13px] text-mute">How far the factors below back Deuce&apos;s pick, {pickName}{prob != null ? ` (${Math.round(prob * 100)}%)` : ""}. 50 means they cancel out.</p>
      </div>
    </div>
  );
}

function Court({ brief, nm, pick }: { brief: Brief; nm: Record<BSide, string>; pick: BSide }) {
  const [out, setOut] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setOut(true))); return () => cancelAnimationFrame(r); }, []);
  const buckets = brief.buckets ?? [];
  const tag = (s: BSide) => (pick === s ? <span className="rounded-full border border-line2 px-1.5 py-px text-[10.5px] font-semibold text-mute">pick</span> : null);
  return (
    <figure className="m-0">
      <div className="mb-1.5 flex items-end justify-between gap-2 sm:pl-[9.5rem]">
        <span className="flex min-w-0 items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: P1 }} /><b className="truncate font-display text-[17px]">{lastName(nm.p1)}</b>{tag("p1")}</span>
        <span className="flex min-w-0 items-center gap-1.5">{tag("p2")}<b className="truncate font-display text-[17px]">{lastName(nm.p2)}</b><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: P2 }} /></span>
      </div>
      <div className="relative sm:grid sm:grid-cols-[9.5rem_1fr]">
        <div className="absolute inset-0 overflow-hidden rounded-md sm:relative sm:inset-auto sm:col-start-2 sm:row-start-1" style={{ gridRow: `1 / span ${buckets.length || 1}`, background: "rgb(var(--bulb-rgb) / 0.07)" }} aria-hidden>
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1000 240" preserveAspectRatio="none">
            <g fill="none" stroke="rgb(var(--ink-rgb) / .2)" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
              <rect x="1" y="1" width="998" height="238" vectorEffect="non-scaling-stroke" />
              <path d="M0 14H1000M0 226H1000M231 14V226M769 14V226M231 120H769M0 120H14M986 120H1000" vectorEffect="non-scaling-stroke" />
            </g>
            <line x1="500" x2="500" y1="0" y2="240" stroke="rgb(var(--ink-rgb))" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        {buckets.map((b, i) => {
          const f = favoured(b), lanes = f === "level" ? 0 : LANES[b.strength ?? "slight"] ?? 1;
          const target = 50 + (f === "p1" ? -1 : 1) * lanes * LANE_PCT, word = f === "level" ? "level" : b.strength ?? "slight";
          return (
            <div key={b.key ?? i} className="contents">
              <span aria-hidden className="hidden text-[13.5px] font-semibold sm:col-start-1 sm:flex sm:items-center sm:pr-3" style={{ gridRow: i + 1 }}>{b.title}</span>
              <div className="relative z-10 h-14 sm:col-start-2 sm:h-12" style={{ gridRow: i + 1 }} role="img" aria-label={`${b.title}: ${f === "level" ? "level" : `favours ${nm[f]}, ${word}`}`}>
                <span aria-hidden className="absolute left-2 top-1.5 rounded bg-deck/90 px-1.5 py-px text-[12px] font-semibold sm:hidden">{b.title}</span>
                <span className="absolute top-[64%] flex -translate-x-1/2 -translate-y-1/2 items-center transition-[left] duration-300 ease-out motion-reduce:transition-none sm:top-1/2" style={{ left: `${out ? target : 50}%` }}>
                  <span className="h-4 w-4 rounded-full ring-2 ring-[rgb(var(--ink-rgb))]" style={{ background: f === "level" ? "rgb(var(--deck-rgb))" : colorOf(f) }} />
                  <span aria-hidden className={`absolute whitespace-nowrap rounded bg-deck/85 px-1 text-[12px] font-semibold ${f === "p1" ? "right-full mr-1.5" : "left-full ml-1.5"}`}>{word}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-2 text-[12px] text-dim">Each marker leans toward the player that factor favours: one lane for slight, two for moderate, three for strong. Level sits on the net.</figcaption>
    </figure>
  );
}

function Sides({ brief, nm }: { brief: Brief; nm: Record<BSide, string> }) {
  const col = (s: BSide) => {
    const p = brief.players?.[s], ups = p?.upsides ?? [], downs = p?.downsides ?? [];
    return (
      <div className={`min-w-0 ${s === "p2" ? "sm:border-l sm:border-line sm:pl-5" : "sm:pr-5"}`}>
        <h4 className="mb-2 flex items-center gap-2 font-display text-[19px] font-bold"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(s) }} />{nm[s]}</h4>
        {ups.length + downs.length === 0 ? <p className="text-[13.5px] text-mute">—</p> : (
          <ul className="flex flex-col gap-1.5 text-[13.5px] leading-snug">
            {ups.map((t, i) => <li key={`u${i}`} className="flex gap-2"><span aria-hidden className="w-3 shrink-0 text-center font-bold text-win">+</span><span><span className="sr-only">Upside: </span>{t}</span></li>)}
            {downs.map((t, i) => <li key={`d${i}`} className="flex gap-2 text-mute"><span aria-hidden className="w-3 shrink-0 text-center font-bold text-loss">−</span><span><span className="sr-only">Downside: </span>{t}</span></li>)}
          </ul>
        )}
      </div>
    );
  };
  return <div className="grid gap-5 sm:grid-cols-2 sm:gap-0">{col("p1")}{col("p2")}</div>;
}

function Facts({ facts, nm }: { facts: Fact[]; nm: Record<BSide, string> }) {
  if (!facts?.length) return null;
  return (
    <table className="mt-3 w-full max-w-[34rem] border-collapse text-[13px]">
      <thead>
        <tr className="text-[11.5px] text-dim">
          <th scope="col" className="w-[28%] pb-1 text-right font-semibold">{lastName(nm.p1)}</th>
          <th scope="col" className="px-3 pb-1 font-semibold"><span className="sr-only">Measure</span></th>
          <th scope="col" className="w-[28%] pb-1 text-left font-semibold">{lastName(nm.p2)}</th>
        </tr>
      </thead>
      <tbody>
        {facts.map((f, i) => (
          <tr key={i} className="border-t border-line">
            <td className="py-1 text-right font-semibold tnum">{factValue(f.p1)}</td>
            <th scope="row" className="px-3 py-1 text-center text-[12px] font-normal text-mute">{f.label}</th>
            <td className="py-1 text-left font-semibold tnum">{factValue(f.p2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function DeuceBrief({ brief, names }: { brief: Brief; names: Record<BSide, string> }) {
  const nm = { p1: brief.players?.p1?.name || names.p1, p2: brief.players?.p2?.name || names.p2 };
  const pick: BSide = brief.model_pick === "p2" ? "p2" : "p1";
  const w = brief.weather;
  const weather = w ? [w.temp_c != null ? `${Math.round(w.temp_c)}°C` : null, w.humidity != null ? `${Math.round(w.humidity)}% humidity` : null, w.wind_kph != null ? `wind ${Math.round(w.wind_kph)} km/h` : null, w.precip_mm ? `${w.precip_mm} mm rain` : null].filter(Boolean) : [];
  return (
    <div className="flex flex-col gap-6">
      <Agreement a={brief.agreement} pickName={nm[pick]} prob={brief.model_prob} />
      {(brief.buckets ?? []).length > 0 && <Court brief={brief} nm={nm} pick={pick} />}
      <section aria-label="Upsides and downsides"><Sides brief={brief} nm={nm} /></section>
      {brief.bottom_line && <p className="note text-[15px] leading-relaxed"><span><b className="font-display text-[17px] font-bold">Bottom line. </b>{brief.bottom_line}</span></p>}
      <section aria-label="The factors in detail" className="divide-y divide-line border-y border-line">
        {(brief.buckets ?? []).map((b, i) => {
          const f = favoured(b);
          return (
            <details key={b.key ?? i} className="group py-0.5">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 rounded-md [&::-webkit-details-marker]:hidden">
                <span className="text-[14px] font-semibold">{b.title}</span>
                <span className="ml-auto flex items-center gap-1.5 text-[12.5px] text-mute"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: colorOf(f), opacity: f === "level" ? 0.5 : 1 }} />{f === "level" ? "Level" : `${lastName(nm[f])}, ${b.strength ?? "slight"}`}</span>
                <ChevronDown size={16} aria-hidden className="text-dim transition-transform group-open:rotate-180" />
              </summary>
              <div className="pb-4">
                {b.text && <p className="max-w-[68ch] text-[13.5px] leading-relaxed text-mute">{b.text}</p>}
                <Facts facts={b.facts} nm={nm} />
              </div>
            </details>
          );
        })}
      </section>
      <p className="text-[11.5px] text-dim">
        {weather.length || w?.summary ? `${w?.summary ? `${w.summary}: ` : "Forecast: "}${weather.join(", ")}. ` : ""}
        {brief.engine?.startsWith("llm") ? "Written from the numbers by a language model" : "Written from the numbers by rules"}{brief.generated_at ? `, ${new Date(brief.generated_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}. Facts use only matches played before this one.
      </p>
    </div>
  );
}
