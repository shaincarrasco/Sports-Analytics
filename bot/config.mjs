// ~/.hoops-bot/config.json, re-read whenever it changes (since 2026-12-13): no restart after editing it or saving the local
// dashboard's Settings. Its `rules` (bot/rules.mjs) are checked before they are used; a file with bad rules is reported and
// the last good rules stay in force. Every change of rules is appended to state.rulesLog and to the ledger with its time,
// version and a plain diff. Other keys (ntfy, publish, site, ...) are updated in place in the same config object.
// The FIRST read (at startup) is strict: a config.json that isn't valid JSON, or has invalid rules, throws (run.mjs refuses
// to start and says why), because nothing says what Shain meant. "Last good" applies only to later edits.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { diff, merge, validate, version } from "./rules.mjs";

export const LOG_MAX = 200;

async function readRaw(file) {
  try { return { text: await readFile(file, "utf8"), mtimeMs: (await stat(file)).mtimeMs }; }
  catch (e) { if (e.code === "ENOENT") return { text: null, mtimeMs: 0 }; throw e; }
}

/**
 * Keeps `config` (the object the rest of the bot holds) in step with config.json, and the rules in force in step with
 * config.rules. check() is cheap (one stat) unless the file changed. ledger(row) appends to ledger.jsonl.
 * Returns { check, current, apply }: current() = { rules (merged), version, updatedAt, error }.
 */
export function watchConfig({ dir, config, state, ledger = async () => {}, log = () => {}, now = Date.now }) {
  const file = join(dir, "config.json");
  let seen = null, error = null, first = true;
  state.rulesLog ??= [];
  const active = () => merge(state.rulesActive ?? {});

  /** Put rules in force; logs the change if there is one. Returns the diff (empty when nothing changed). */
  async function apply(input) {
    const next = merge(input), v = version(next), before = state.rulesActive ? merge(state.rulesActive) : null;
    // Same rules (perhaps a new default appeared in the code): nothing to log, but keep the stored copy and id current.
    if (before && version(before) === v) { if (state.rulesVersion !== v) { state.rulesActive = next; state.rulesVersion = v; } return []; }
    const lines = before ? diff(before, next) : diff({}, next);
    const entry = { at: now(), version: v, diff: before ? lines : lines.length ? ["Rules on record from here on:", ...lines] : ["Rules on record from here on: the defaults"] };
    state.rulesActive = next; state.rulesVersion = v; state.rulesAt = entry.at;
    state.rulesLog.push(entry);
    if (state.rulesLog.length > LOG_MAX) state.rulesLog.splice(0, state.rulesLog.length - LOG_MAX);
    await ledger({ type: "rules", version: v, diff: entry.diff });
    log(`rules ${v}: ${entry.diff.join("; ") || "no change"}`);
    return lines;
  }

  /** Re-read config.json if its modification time changed. Returns { changed, diff, error }. */
  async function check(force = false) {
    const st = await stat(file).catch(() => ({ mtimeMs: 0, size: -1 })), sig = `${st.mtimeMs}:${st.size}`;
    if (!force && sig === seen && state.rulesActive) return { changed: false, diff: [], error };
    seen = sig;
    const raw = await readRaw(file);
    let next = {};
    if (raw.text != null) {
      const bad = async why => {
        if (first) throw Object.assign(new Error(`${why}. Fix ${file} and start the bot again.`), { code: "CONFIG" });
        error = `${why}; the last good settings stay in force`; log(error); if (!state.rulesActive) await apply({}); return { changed: false, diff: [], error };
      };
      try { next = JSON.parse(raw.text); } catch (e) { return bad(`config.json isn't valid JSON (${e.message})`); }
      if (next == null || typeof next !== "object" || Array.isArray(next)) return bad("config.json must hold an object");
    }
    const v = validate(next.rules);
    if (!v.ok && first) throw Object.assign(new Error(`Rules in ${file} can't be used: ${v.errors.join(" ")} Fix them and start the bot again.`), { code: "CONFIG" });
    first = false;
    for (const k of Object.keys(config)) if (!(k in next)) delete config[k];
    Object.assign(config, next, v.ok ? {} : { rules: state.rulesActive ?? {} });
    if (!v.ok) {
      error = `Rules in config.json not used: ${v.errors.join(" ")} The last good rules stay in force.`; log(error);
      if (!state.rulesActive) await apply({});
      return { changed: false, diff: [], error };
    }
    error = null;
    const d = await apply(next.rules ?? {});
    return { changed: d.length > 0, diff: d, error };
  }

  const current = () => ({ rules: active(), version: state.rulesVersion ?? version({}), updatedAt: state.rulesAt ?? null, error });
  return { check, current, apply };
}

/** Write `rules` into config.json atomically (a temporary file, then a rename), keeping every other key. */
export async function writeRules(dir, rules) {
  const file = join(dir, "config.json"), raw = await readRaw(file);
  let cfg = {};
  if (raw.text != null) { cfg = JSON.parse(raw.text); if (cfg == null || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error("config.json must hold an object"); }
  cfg.rules = rules;
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(cfg, null, 2) + "\n");
  await rename(tmp, file);
}
