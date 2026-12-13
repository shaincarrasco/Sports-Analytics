import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { watchConfig, writeRules } from "./config.mjs";
import { newState } from "./engine.mjs";
import { version } from "./rules.mjs";
import { CSP, MAX_BODY, startServer } from "./server.mjs";

const tmp = () => mkdtemp(join(tmpdir(), "bot-rules-"));
const write = async (dir, obj, at) => { const f = join(dir, "config.json"); await writeFile(f, typeof obj === "string" ? obj : JSON.stringify(obj)); if (at) await utimes(f, at, at); };

describe("config.json hot reload", () => {
  it("puts the rules in force at start, and again whenever the file changes, logging each change once", async () => {
    const dir = await tmp(), state = newState(0), config = {}, rows = [];
    try {
      await write(dir, { ntfy: "https://x/y" }, 1000);
      const w = watchConfig({ dir, config, state, ledger: async r => rows.push(r), now: () => 5 });
      await w.check();
      expect(config).toEqual({ ntfy: "https://x/y" });
      expect(w.current()).toMatchObject({ version: version({}), updatedAt: 5, error: null });
      expect(state.rulesLog).toEqual([{ at: 5, version: version({}), diff: ["Rules on record from here on: the defaults"] }]);
      expect((await w.check()).changed).toBe(false); // same mtime: no read
      await write(dir, { ntfy: "https://x/z", rules: { strategies: { learner: { minEdge: 0.05 } } } }, 2000);
      const r = await w.check();
      expect(r).toMatchObject({ changed: true, diff: ["Learning model: minimum edge 3¢ → 5¢"] });
      expect(config.ntfy).toBe("https://x/z");
      expect(w.current().rules.strategies.learner.minEdge).toBe(0.05);
      expect(state.rulesLog).toHaveLength(2);
      expect(rows.at(-1)).toMatchObject({ type: "rules", version: version({ strategies: { learner: { minEdge: 0.05 } } }), diff: ["Learning model: minimum edge 3¢ → 5¢"] });
      // Touched but the same rules: nothing logged.
      await write(dir, { ntfy: "https://x/z", rules: { strategies: { learner: { minEdge: 0.05 } } } }, 3000);
      expect((await w.check()).changed).toBe(false);
      expect(state.rulesLog).toHaveLength(2);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("keeps the last good rules when the file is broken or the rules are invalid, and says why", async () => {
    const dir = await tmp(), state = newState(0), config = {};
    try {
      await write(dir, { rules: { paused: true } }, 1000);
      const w = watchConfig({ dir, config, state });
      await w.check(); // a good first read; later bad edits keep it
      expect(w.current().rules.paused).toBe(true);
      await write(dir, "{ not json", 2000);
      expect((await w.check()).error).toMatch(/isn't valid JSON/);
      expect(w.current().rules.paused).toBe(true);
      await write(dir, { rules: { paused: true, strategies: { picks: { usd: 500 } } } }, 3000);
      expect((await w.check()).error).toMatch(/Rules in config.json not used: Market favourite: stake must be between/);
      expect(w.current().rules.strategies.picks.usd).toBe(2);
      expect(state.rulesLog).toHaveLength(1);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("refuses to start on a broken config.json or invalid rules at the first read", async () => {
    const dir = await tmp();
    try {
      await write(dir, "{ \"ntfy\": ", 1000);
      await expect(watchConfig({ dir, config: {}, state: newState(0) }).check()).rejects.toMatchObject({ code: "CONFIG", message: expect.stringMatching(/isn't valid JSON.*start the bot again/) });
      await write(dir, { rules: { strategies: { picks: { usd: 50 } } } }, 2000);
      await expect(watchConfig({ dir, config: {}, state: newState(0) }).check()).rejects.toMatchObject({ code: "CONFIG", message: expect.stringMatching(/can't be used: Market favourite: stake must be between/) });
      await write(dir, [1, 2], 3000);
      await expect(watchConfig({ dir, config: {}, state: newState(0) }).check()).rejects.toMatchObject({ code: "CONFIG" });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("starts from an old ledger and config with no rules at all, unchanged", async () => {
    const dir = await tmp();
    try {
      // A state.json from before rules and tennis existed: no rulesLog, no rulesActive, models with five weights.
      const state = { version: 1, startedAt: 1, start: 1000, cash: 990, twinCash: 0, games: { "cbb-a": { slug: "cbb-a", status: "settled", fills: [{ t: 1, strat: "picks", side: "home", price: 0.6, shares: 3.2, fee: 0.05, cost: 2, pnl: 1.2 }], spent: 2, pnl: 1.2, settledAt: 2, result: "home", home: "Duke", away: "Army", start: "2026-12-01T00:00Z" } }, shouts: [], parlays: [], sent: {}, notes: [], equity: [], predictors: {}, offline: [], models: { cbb: { rows: [], w: [0, 1, 0, 0, 0] } } };
      const before = JSON.stringify(state.games);
      await write(dir, { ntfy: "https://x/y", publishRemote: "git@x" }, 1000);
      const config = {}, w = watchConfig({ dir, config, state });
      await w.check();
      expect(JSON.stringify(state.games)).toBe(before);
      expect(config).toEqual({ ntfy: "https://x/y", publishRemote: "git@x" });
      expect(w.current().version).toBe(version({}));
      // No config.json at all is fine too.
      const empty = await tmp(), s2 = newState(0), w2 = watchConfig({ dir: empty, config: {}, state: s2 });
      expect((await w2.check()).error).toBeNull();
      expect(w2.current().rules.paused).toBe(false);
      await rm(empty, { recursive: true, force: true });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("writes the rules atomically and keeps the other settings", async () => {
    const dir = await tmp();
    try {
      await write(dir, { ntfy: "https://x/y", publish: false });
      await writeRules(dir, { dailyLossLimit: 20 });
      expect(JSON.parse(await readFile(join(dir, "config.json"), "utf8"))).toEqual({ ntfy: "https://x/y", publish: false, rules: { dailyLossLimit: 20 } });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

// ---------- POST /api/rules ----------
const call = (port, { method = "POST", path = "/api/rules", headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = request({ host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } }, res => {
    let data = ""; res.on("data", c => (data += c)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data ? (() => { try { return JSON.parse(data); } catch { return data; } })() : null }));
  });
  req.on("error", reject);
  if (body != null) req.write(body);
  req.end();
});

describe("the dashboard's Settings door", () => {
  let server, port, dir, state, w;
  beforeAll(async () => {
    dir = await tmp(); state = newState(0);
    await write(dir, { ntfy: "https://x/y" });
    w = watchConfig({ dir, config: {}, state });
    await w.check();
    const saveRules = async rules => { await writeRules(dir, rules); const r = await w.check(true); return { ...w.current(), diff: r.diff }; };
    server = startServer({ html: async () => "<!doctype html><p>dashboard</p>", rulesJs: async () => "export const x = 1;", view: () => ({ ok: true }), rulesView: () => w.current(), saveRules }, 0);
    await new Promise(r => server.once("listening", r));
    port = server.address().port;
  });
  afterAll(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
  const json = { "Content-Type": "application/json" };

  it("saves valid rules from the dashboard itself and answers with the rules in force and what changed", async () => {
    const r = await call(port, { headers: { ...json, Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ rules: { dailyLossLimit: 25, strategies: { picks: { usd: 3 } } } }) });
    expect(r.status).toBe(200);
    expect(r.body.diff).toEqual(["Daily loss limit: no limit → $25", "Market favourite: stake $2 → $3"]);
    expect(r.body.rules).toMatchObject({ dailyLossLimit: 25, strategies: { picks: { usd: 3 } } });
    expect(JSON.parse(await readFile(join(dir, "config.json"), "utf8"))).toEqual({ ntfy: "https://x/y", rules: { dailyLossLimit: 25, strategies: { picks: { usd: 3 } } } });
    // Reset to defaults: an empty rules object. No Origin (curl) is allowed.
    const z = await call(port, { headers: json, body: "{}" });
    expect(z.status).toBe(200);
    expect(z.body.rules.dailyLossLimit).toBeNull();
    expect(state.rulesLog.map(e => e.diff.length)).toEqual([1, 2, 2]);
  });
  it("refuses another site, another host name, the wrong type, a big body, bad JSON and invalid rules", async () => {
    const body = JSON.stringify({ paused: true });
    expect((await call(port, { headers: { ...json, Origin: "https://evil.example" }, body })).status).toBe(403);
    expect((await call(port, { headers: { ...json, Origin: `http://localhost:${port}` }, body })).status).toBe(403); // not this origin
    expect((await call(port, { headers: { ...json, "Sec-Fetch-Site": "cross-site" }, body })).status).toBe(403);
    expect((await call(port, { headers: { ...json, Host: "evil.example" }, body })).status).toBe(403);
    expect((await call(port, { headers: { ...json, Host: `attacker.127.0.0.1.nip.io:${port}` }, body })).status).toBe(403);
    expect((await call(port, { headers: { "Content-Type": "text/plain" }, body })).status).toBe(415);
    expect((await call(port, { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "paused=true" })).status).toBe(415);
    expect((await call(port, { headers: json, body: JSON.stringify({ paused: true, pad: "x".repeat(MAX_BODY) }) })).status).toBe(413);
    expect((await call(port, { headers: json, body: "{nope" })).status).toBe(400);
    const bad = await call(port, { headers: json, body: JSON.stringify({ strategies: { picks: { usd: 100 } } }) });
    expect(bad.status).toBe(400); expect(bad.body.errors[0]).toMatch(/stake must be between/);
    expect((await call(port, { method: "PUT", headers: json, body })).status).toBe(405);
    expect((await call(port, { path: "/api", headers: json, body })).status).toBe(404);
    expect(w.current().rules.paused).toBe(false); // nothing got through
  });
  it("serves the page with its content security policy and the rules for the Settings panel", async () => {
    const page = await call(port, { method: "GET", path: "/" });
    expect(page.status).toBe(200); expect(page.headers["content-security-policy"]).toBe(CSP);
    expect(CSP).toMatch(/default-src 'none'/); expect(CSP).toMatch(/connect-src 'self'/);
    const js = await call(port, { method: "GET", path: "/rules.mjs" });
    expect(js.status).toBe(200); expect(js.headers["content-type"]).toMatch(/^text\/javascript/);
    expect(CSP).toMatch(/script-src 'self' 'unsafe-inline'/);
    const r = await call(port, { method: "GET", path: "/api/rules" });
    expect(r.body).toMatchObject({ version: expect.any(String), rules: { paused: false } });
  });
});
