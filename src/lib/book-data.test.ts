import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import v1 from "./__fixtures__/book-v1.json";
import v2 from "../app/bot/__fixtures__/bot-v2.json";
import { botHolding, bookFromSnapshot, gameHref, isUnderWay, livePrices, livePricesMany, loadBook, orderTokens, paced, resetPacer, resolveMany, resolveTokens } from "./book-data";

describe("bookFromSnapshot, v1 (the running bot today)", () => {
  const b = bookFromSnapshot(v1);
  const by = (slug: string) => b.games.find(g => g.slug === slug)!;
  it("reads the version and time and keeps every game once", () => {
    expect(b.v).toBe(1);
    expect(b.at).toBe(v1.at);
    expect(new Set(b.games.map(g => g.slug)).size).toBe(b.games.length);
    expect(b.games.length).toBeGreaterThan(15);
  });
  it("maps onNow to live games, with the bot's homeIdx and no tokens yet", () => {
    const g = by("cbb-wcar-vir-2026-12-13");
    expect(g).toMatchObject({ status: "live", sport: "cbb", homeIdx: 1, tokens: null, deuceId: null, tournament: null, label: `${g.away} at ${g.home}` });
  });
  it("maps a plan to an upcoming game with the bot's fair chance, sources and last asks", () => {
    const p = v1.upcoming.find(u => !v1.live.positions.some(x => x.slug === u.slug) && !v1.live.waiting.some(x => x.slug === u.slug))!;
    const g = by(p.slug);
    expect(g.status).toBe("upcoming");
    expect(g.fair).toBe(p.fair);
    expect(g.sources.pm).toBe(p.sources.pm ?? undefined);
    expect(g.sources.espn).toBe(p.sources.espn ?? undefined);
    expect(g.ask).toEqual(p.ask);
    expect(g.bot.length).toBe(p.bets.length);
  });
  it("uses the open positions and waiting bids for the bot's money, not the plan's copy of it", () => {
    const g = by("cbb-lsu-hou-2026-12-13");
    const h = botHolding(g);
    expect(h.placed).toBeGreaterThan(0);
    expect(h.waiting).toBeCloseTo(0.8);
    expect(g.bot.filter(e => e.status === "waiting")).toHaveLength(1);
    expect(g.bot.find(e => e.status === "waiting")).toMatchObject({ side: "away", price: 0.16, strat: "maker_join" });
    expect(h.sides.sort()).toEqual(["away", "home"]);
  });
  it("marks a held game whose score is final as final, with the score", () => {
    const g = by("cbb-alcst-flgc-2026-12-13");
    expect(g.status).toBe("final");
    expect(g.score).toEqual({ home: 87, away: 76, state: "post" });
    expect(g.result).toBeNull();
  });
  it("maps settled games with final [home, away], result and profit", () => {
    const raw = v1.games.find(x => x.final)!;
    const g = by(raw.slug);
    expect(g).toMatchObject({ status: "final", result: raw.result, final: { home: raw.final![0], away: raw.final![1] }, pnl: raw.pnl, settledAt: raw.settledAt });
    expect(g.bot.every(e => e.status === "placed")).toBe(true);
  });
  it("orders live, then upcoming by start, then settled newest first", () => {
    const st = b.games.map(g => g.status);
    expect(st.indexOf("upcoming")).toBeGreaterThan(st.lastIndexOf("live"));
    const ups = b.games.filter(g => g.status === "upcoming").map(g => Date.parse(g.start));
    expect(ups).toEqual([...ups].sort((x, y) => x - y));
  });
});

describe("bookFromSnapshot, v2", () => {
  it("reads tennis with its label, tour and Deuce source", () => {
    const b = bookFromSnapshot(v2);
    expect(b.v).toBe(2);
    const t = b.games.find(g => g.slug === "atp-maia-fonseca-fils")!;
    expect(t.status).toBe("upcoming");
    expect(t.label).toBe("Arthur Fils vs Joao Fonseca");
    expect(t.tour).toBe("ATP");
    expect(t.sources.deuce).toBe(0.53);
    expect(t.espnId).toBeNull();
  });
  it("takes tokens, deuceId, tournament and level when the bot publishes them", () => {
    const snap = structuredClone(v2) as typeof v2 & { upcoming: Record<string, unknown>[] };
    Object.assign(snap.upcoming[0], { pm: { slug: snap.upcoming[0].slug, tokens: ["H", "A"], outcomes: ["Arthur Fils", "Joao Fonseca"] }, deuceId: 187600, tournament: "Maia", level: "Challenger", tour: "ATP" });
    const g = bookFromSnapshot(snap).games.find(x => x.slug === snap.upcoming[0].slug)!;
    expect(g).toMatchObject({ tokens: ["H", "A"], deuceId: "187600", tournament: "Maia", level: "Challenger", tour: "ATP" });
  });
  it("survives junk", () => {
    expect(bookFromSnapshot(null).games).toEqual([]);
    expect(bookFromSnapshot({ v: 2, upcoming: [{ slug: 1 }, null], live: "x" }).games).toEqual([]);
  });
});

describe("helpers", () => {
  it("links to the game page", () => expect(gameHref("cbb-a b")).toBe("/book/game/?slug=cbb-a%20b"));
  it("counts a v1 upcoming game whose start has passed as under way", () => {
    const start = "2026-12-13T20:00:00Z";
    expect(isUnderWay({ status: "upcoming", start }, Date.parse(start) + 1)).toBe(true);
    expect(isUnderWay({ status: "upcoming", start }, Date.parse(start) - 1)).toBe(false);
    expect(isUnderWay({ status: "final", start }, Date.parse(start) + 1)).toBe(false);
  });
  it("orders tokens by homeIdx, or by name when there is none", () => {
    const r = { tokens: ["T0", "T1"] as [string, string], outcomes: ["LSU Tigers", "Houston Cougars"] as [string, string] };
    expect(orderTokens({ home: "Houston", away: "LSU", homeIdx: 1 }, r)).toEqual({ tokens: ["T1", "T0"], homeIdx: 1 });
    expect(orderTokens({ home: "Houston", away: "LSU", homeIdx: null }, r)).toEqual({ tokens: ["T1", "T0"], homeIdx: 1 });
    expect(orderTokens({ home: "Nobody", away: "Else", homeIdx: null }, r)).toBeNull();
  });
});

const event = (slug: string, teams: string[], tokens: string[]) => ({ slug, startTime: "2026-12-13T20:30:00Z", markets: [{ sportsMarketType: "moneyline", outcomes: JSON.stringify(teams), clobTokenIds: JSON.stringify(tokens), outcomePrices: "[\"0.2\",\"0.8\"]" }] });

describe("Polymarket calls", () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  beforeEach(() => { resetPacer(); calls.length = 0; });
  afterEach(() => vi.unstubAllGlobals());
  const stub = (body: unknown, ok = true) => vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, init }); return { ok, status: ok ? 200 : 500, json: async () => body } as Response; }));

  it("loadBook reads bot.json", async () => {
    stub(v1);
    const b = await loadBook();
    expect(calls[0].url).toMatch(/bot\.json$/);
    expect(b.games.length).toBeGreaterThan(0);
  });
  it("resolveTokens asks Gamma by slug once and caches the answer", async () => {
    stub([event("cbb-x-y-1", ["X", "Y"], ["tx", "ty"])]);
    expect(await resolveTokens("cbb-x-y-1")).toEqual({ tokens: ["tx", "ty"], outcomes: ["X", "Y"], draw: null });
    expect(calls[0].url).toContain("gamma-api.polymarket.com/events?slug=cbb-x-y-1");
    resetPacer();
    await resolveTokens("cbb-x-y-1");
    expect(calls).toHaveLength(1);
  });
  it("resolveMany batches slugs and returns null for unlisted ones", async () => {
    stub([event("cbb-a-b-2", ["A", "B"], ["ta", "tb"])]);
    const m = await resolveMany(["cbb-a-b-2", "cbb-none-3"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("slug=cbb-a-b-2&slug=cbb-none-3");
    expect(m.get("cbb-a-b-2")?.tokens).toEqual(["ta", "tb"]);
    expect(m.get("cbb-none-3")).toBeNull();
  });
  it("livePrices reads both books in one POST and maps them home, away", async () => {
    stub([{ asset_id: "H", bids: [{ price: "0.41", size: "10" }], asks: [{ price: "0.43", size: "10" }, { price: "0.42", size: "5" }] }, { asset_id: "A", bids: [], asks: [{ price: "0.6", size: "3" }] }]);
    const p = await livePrices(["H", "A"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://clob.polymarket.com/books");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual([{ token_id: "H" }, { token_id: "A" }]);
    expect(p.home).toEqual({ bid: 0.41, ask: 0.42 });
    expect(p.away).toEqual({ bid: null, ask: 0.6 });
  });
  it("livePricesMany splits more than 100 tokens across requests", async () => {
    vi.useFakeTimers();
    try {
      stub([]);
      const run = livePricesMany(Array.from({ length: 150 }, (_, i) => `t${i}`));
      await vi.advanceTimersByTimeAsync(2000);
      await run;
      expect(calls).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });
  it("paces requests a second apart and backs off after an error", async () => {
    vi.useFakeTimers();
    try {
      const starts: number[] = [];
      const t0 = Date.now();
      const ok = () => paced(async () => { starts.push(Date.now() - t0); });
      await Promise.all([ok(), ok(), (async () => { await vi.advanceTimersByTimeAsync(2500); })()]);
      expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(1000);
      await expect(paced(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
      const before = Date.now();
      let at = 0;
      const next = paced(async () => { at = Date.now(); });
      await vi.advanceTimersByTimeAsync(5000);
      await next;
      expect(at - before).toBeGreaterThanOrEqual(1900);
    } finally { vi.useRealTimers(); }
  });
});
