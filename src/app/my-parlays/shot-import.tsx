"use client";
// Adds a bet from a screenshot of a Polymarket slip: read it here, find each game on ESPN, then show everything that was
// read so it can be corrected before it's saved.
import { useEffect, useMemo, useRef, useState } from "react";
import { ImageUp, X } from "lucide-react";
import { compactEvents, comboChance, legText, parseLine, parseOdds, scoreboardUrl, signedLine, type Leg, type MyParlay } from "@/lib/my-parlays";
import { ALL_LEAGUES, daysOf, matchLeg, type Shot, type Slate } from "@/lib/bet-shot";
import { readShots } from "./read-shot";
import { chanceText, money, when } from "./slip";
import css from "./slip.module.css";

type Row = { leg: Leg; found: boolean; price: string; line: string };
const LABEL = "block text-[13px] font-medium text-mute";
const dollars = (s: string) => { const v = Number(s.replace(/[$,\s]/g, "")); return s.trim() && Number.isFinite(v) && v > 0 && v < 1e7 ? v : null; };
const lined = (l: Leg) => l.market === "spread" || l.market === "total";
const iso = (d: Date) => d.toLocaleDateString("en-CA");

async function slatesFor(days: string[]): Promise<Slate[]> {
  const jobs = days.flatMap(day => ALL_LEAGUES.map(async league => {
    const r = await fetch(scoreboardUrl(league, day), { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    return { league, day, events: compactEvents(await r.json()) };
  }));
  return (await Promise.allSettled(jobs)).flatMap(r => (r.status === "fulfilled" ? [r.value] : []));
}

export default function ShotImport({ onSave, onCancel }: { onSave: (p: MyParlay) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [taken, setTaken] = useState(() => iso(new Date()));
  const [rows, setRows] = useState<Row[]>([]);
  const [stake, setStake] = useState("");
  const [pays, setPays] = useState("");
  const [rest, setRest] = useState<"won" | "open" | null>(null);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);

  const match = async (s: Shot, day: string) => {
    const at = new Date(`${day}T12:00:00`);
    setBusy("Finding the games…");
    const slates = await slatesFor(daysOf(s.legs, at));
    if (gone.current) return;
    setRows(s.legs.map(l => {
      const m = matchLeg(l, slates, at);
      return { ...m, price: l.price != null ? `${Math.round(l.price * 1000) / 10}%` : "", line: m.leg.line != null ? (m.leg.market === "total" ? String(m.leg.line) : signedLine(m.leg.line)) : "" };
    }));
  };
  const pick = async (list: FileList | null) => {
    const files = [...(list ?? [])].slice(0, 6);
    if (input.current) input.current.value = "";
    if (!files.length) return;
    setErr(null); setBusy("Reading your screenshot…");
    try {
      const s = await readShots(files, share => !gone.current && setBusy(`Reading your screenshot… ${Math.round(share * 100)}%`));
      if (gone.current) return;
      if (!s.legs.length) { setErr("No legs found in that picture. Use a screenshot of the open slip, where each game and its percentage are showing."); return; }
      setShot(s); setRest(null);
      setStake(s.stake != null ? s.stake.toFixed(2) : ""); setPays(s.pays != null ? s.pays.toFixed(2) : "");
      await match(s, taken);
    } catch { if (!gone.current) setErr("That picture couldn't be read. Try again, or add the legs by hand."); }
    finally { if (!gone.current) setBusy(null); }
  };
  const redate = async (day: string) => {
    setTaken(day);
    if (shot && /^\d{4}-\d{2}-\d{2}$/.test(day)) { try { await match(shot, day); } finally { if (!gone.current) setBusy(null); } }
  };
  const edit = (i: number, x: Partial<Row>) => setRows(r => r.map((y, j) => (j === i ? { ...y, ...x } : y)));

  const legs = useMemo(() => rows.map(r => {
    const o = r.price.trim() ? parseOdds(r.price) : null, line = lined(r.leg) ? parseLine(r.line) : null, leg: Leg = { ...r.leg, line, american: null };
    delete leg.price;
    // American odds typed here are still a chance, so every leg ends up with a price.
    if (o) leg.price = o.price ?? (o.american > 0 ? 100 / (o.american + 100) : -o.american / (100 - o.american));
    return { leg, ok: (!r.price.trim() || !!o) && (!lined(r.leg) || line != null) };
  }), [rows]);
  const stakeV = dollars(stake), paysV = dollars(pays), missing = shot?.markets != null ? Math.max(0, shot.markets - rows.length) : 0;
  const bad = legs.some(l => !l.ok) || (!!stake.trim() && stakeV == null) || (!!pays.trim() && paysV == null);
  const c = comboChance(legs.map(l => l.leg), legs.map(() => ({ state: "pre", ahead: null, note: "" })));
  const why = bad ? "Fix the highlighted boxes to save." : missing && rest == null ? `Say what happened to the other ${missing === 1 ? "leg" : `${missing} legs`} to save.`
    : missing && rest === "open" ? "Add every part of the slip to save: choose all its screenshots at once." : null;
  const save = () => {
    const dec = stakeV && paysV ? paysV / stakeV : null;
    onSave({
      id: `p${Date.now().toString(36)}`, name: "", stake: stakeV, american: dec && dec > 1 ? Math.round(dec >= 2 ? (dec - 1) * 100 : -100 / (dec - 1)) : null,
      legs: legs.map(l => l.leg), at: Date.now(), ...(missing ? { hit: missing } : {}), ...(paysV ? { pays: paysV } : {}),
    });
  };

  return (
    <div className={`deck ${css.builder} space-y-5 p-4 sm:p-6`}>
      <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-label="Bet screenshot" onChange={e => pick(e.target.files)} />
      {!rows.length && (
        <>
          <p className="text-[14px] leading-relaxed text-mute">Choose a screenshot of your Polymarket slip. If it scrolls, choose all the shots at once. It&apos;s read on your device and never uploaded.</p>
          <button type="button" className="btn btn-primary h-11 px-5 disabled:opacity-40" disabled={!!busy} onClick={() => input.current?.click()}><ImageUp size={16} aria-hidden />Choose screenshot</button>
        </>
      )}
      <div role="status" aria-live="polite">{busy && <p className="text-[14px] text-mute tnum">{busy}</p>}</div>
      {err && <p className="text-[14px] text-ink" role="alert">{err}</p>}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-line rounded-[12px] bg-deck2/50">
            {rows.map((r, i) => {
              const l = legs[i], priceOk = !r.price.trim() || !!parseOdds(r.price), lineOk = !lined(r.leg) || parseLine(r.line) != null;
              const name = legText({ ...r.leg, line: l.leg.line ?? r.leg.line });
              return (
                <li key={i} className="flex items-center gap-2 py-2 pl-3.5 pr-1">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-semibold leading-snug">{name}</p>
                    <p className="text-[12.5px] text-mute">{r.leg.away} at {r.leg.home}{r.found ? `, ${when(r.leg.start)}` : ""}</p>
                    {!r.found && <p className="text-[12.5px] text-ink">Not found on ESPN, so its score won&apos;t be followed.</p>}
                  </div>
                  {lined(r.leg) && <input className="field min-h-[44px] w-[4.25rem] !px-2 text-center tnum" value={r.line} onChange={e => edit(i, { line: e.target.value })} aria-label={`Line for ${name}`} aria-invalid={!lineOk} />}
                  <input className="field min-h-[44px] w-[4.25rem] !px-2 text-center tnum" value={r.price} placeholder="61%" onChange={e => edit(i, { price: e.target.value })} aria-label={`Odds for ${name}`} aria-invalid={!priceOk} />
                  <button type="button" className="inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-mute transition-colors hover:bg-deck2 hover:text-ink" aria-label={`Remove ${name}`} onClick={() => setRows(x => x.filter((_, j) => j !== i))}><X size={16} aria-hidden /></button>
                </li>
              );
            })}
          </ul>
          {missing > 0 && (
            <fieldset>
              <legend className="text-[14px] leading-snug">Your slip has {shot?.markets} legs and {rows.length} {rows.length === 1 ? "is" : "are"} listed. What about the other {missing === 1 ? "one" : missing}?</legend>
              <div className="seg mt-2 bg-deck2/60">
                <button type="button" className="min-h-[44px]" aria-pressed={rest === "won"} onClick={() => setRest("won")}>Already won</button>
                <button type="button" className="min-h-[44px]" aria-pressed={rest === "open"} onClick={() => setRest("open")}>Still to play</button>
              </div>
            </fieldset>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className={LABEL}>Cost<input className="field mt-1.5 min-h-[44px] w-full tnum" inputMode="decimal" value={stake} onChange={e => setStake(e.target.value)} placeholder="9.80" aria-invalid={!!stake.trim() && stakeV == null} /></label>
            <label className={LABEL}>To win<input className="field mt-1.5 min-h-[44px] w-full tnum" inputMode="decimal" value={pays} onChange={e => setPays(e.target.value)} placeholder="756.75" aria-invalid={!!pays.trim() && paysV == null} /></label>
            <label className={LABEL}>Screenshot taken<input type="date" className="field mt-1.5 min-h-[44px] w-full" value={taken} onChange={e => redate(e.target.value)} /></label>
          </div>
          <p className="text-[14px] text-mute tnum" aria-live="polite">
            {c.chance != null ? <>Chance the listed legs all hit: <b className="font-semibold text-ink">{chanceText(c.chance)}</b>{paysV && !(missing && rest !== "won") ? <>, worth about <b className="font-semibold text-ink">{money(paysV * c.chance)}</b></> : null}</> : `Add odds for ${c.missing} more ${c.missing === 1 ? "leg" : "legs"} to see the chance.`}
          </p>
          {why && <p className="text-[13px] text-mute">{why}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary h-11 px-5 disabled:opacity-40" disabled={!!busy || !!why} onClick={save}>Save bet</button>
            <button type="button" className="btn h-11" disabled={!!busy} onClick={() => input.current?.click()}>Choose again</button>
          </div>
        </>
      )}
      <button type="button" className="-ml-3 inline-flex h-11 items-center rounded-full px-3 text-[13.5px] font-semibold text-mute transition-colors hover:bg-deck2 hover:text-ink" onClick={onCancel}>Cancel</button>
    </div>
  );
}
