// The local dashboard's web server (http://127.0.0.1:4790). Read-only apart from one door, since 2026-12-13: POST /api/rules
// saves the Settings panel's rules. A web page Shain visits must not be able to reach that door, so every request needs a
// loopback Host header (no DNS-rebinding), and a POST also needs no Origin or this very origin, no cross-site fetch marker,
// Content-Type application/json and a body of 16 KB at most; the rules are validated (bot/rules.mjs) before they are saved.
// The public site never controls the bot.
import { createServer } from "node:http";
import { validate } from "./rules.mjs";

export const MAX_BODY = 16 * 1024;
const HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
export const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

const json = (res, code, body) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(JSON.stringify(body));

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0, over = false;
    req.on("data", c => { if (over) return; size += c.length; if (size > max) { over = true; reject(Object.assign(new Error("too large"), { code: 413 })); req.resume(); return; } parts.push(c); });
    req.on("end", () => { if (!over) resolve(Buffer.concat(parts).toString("utf8")); });
    req.on("error", reject);
  });
}

/**
 * The request handler. deps: html() → the dashboard page, rulesJs() → bot/rules.mjs (the Settings panel's import box checks
 * pasted rules with the very same code before sending them), view() → /api, rulesView() → GET /api/rules,
 * saveRules(rules) → { rules, version, updatedAt, diff } after writing config.json (throws on failure).
 */
export function makeHandler({ html, rulesJs, view, rulesView, saveRules }) {
  return async (req, res) => {
    const host = req.headers.host ?? "";
    if (!HOST.test(host)) { res.writeHead(403).end(); return; }
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET") {
      if (path === "/api") return json(res, 200, view());
      if (path === "/api/rules") return json(res, 200, rulesView());
      if (path === "/rules.mjs" && rulesJs) { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(await rulesJs()); return; }
      if (path === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP, "X-Frame-Options": "DENY", "Cache-Control": "no-store" }).end(await html()); return; }
      res.writeHead(404).end(); return;
    }
    if (req.method !== "POST" || path !== "/api/rules") { res.writeHead(req.method === "POST" ? 404 : 405).end(); return; }
    const origin = req.headers.origin, site = req.headers["sec-fetch-site"];
    if ((origin != null && origin !== `http://${host}`) || (site != null && site !== "same-origin" && site !== "none")) return json(res, 403, { error: "Settings can only be changed from the dashboard on this computer." });
    if (!/^application\/json(\s*;|$)/i.test(req.headers["content-type"] ?? "")) return json(res, 415, { error: "Send the rules as application/json." });
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return json(res, 413, { error: "Too large." });
    let body;
    try { body = JSON.parse(await readBody(req, MAX_BODY)); }
    catch (e) { return json(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? "Too large." : "That isn't valid JSON." }); }
    const rules = body && typeof body === "object" && !Array.isArray(body) && "rules" in body && Object.keys(body).length === 1 ? body.rules : body;
    const v = validate(rules);
    if (!v.ok) return json(res, 400, { error: "Not saved.", errors: v.errors });
    try { return json(res, 200, await saveRules(rules ?? {})); }
    catch (e) { return json(res, 500, { error: `Not saved: ${e.message}` }); }
  };
}

export const startServer = (deps, port, onError = () => {}, onListen = () => {}) => createServer(makeHandler(deps)).on("error", onError).listen(port, "127.0.0.1", onListen);
