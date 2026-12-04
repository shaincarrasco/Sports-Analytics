// Notifications: macOS banner always, phone push through ntfy when ~/.hoops-bot/config.json has {"ntfy": "https://host/topic"}.
// Each key is sent once. More than PER_HOUR in an hour is held back and rolled into one line, so a 60-game night stays readable.
import { execFile } from "node:child_process";

export const PER_HOUR = 12;
/** Pure gate: what to do with one message. Mutates `sent` (key → time). Priority messages skip the hourly cap. */
export function gate(sent, key, now, priority = false) {
  if (sent[key]) return "dup";
  sent[key] = now;
  for (const [k, t] of Object.entries(sent)) if (now - t > 4 * 864e5) delete sent[k];
  if (priority) return "send";
  const recent = Object.entries(sent).filter(([k, t]) => now - t < 3600e3 && !k.startsWith("held:")).length;
  if (recent > PER_HOUR) { delete sent[key]; sent[`held:${key}`] = now; return "held"; }
  return "send";
}
export function makeNotifier({ state, config, log, now = Date.now, click = null }) {
  // `click`: the page a phone push opens when tapped (the site's Live bets tab), sent as ntfy's Click header.
  return (key, title, body, { priority = false } = {}) => {
    if (state.sent[`held:${key}`] || gate(state.sent, key, now(), priority) !== "send") return false;
    log(`notify: ${title} | ${body}`);
    // Arguments go through argv, never into the script text: team names come from the network.
    execFile("/usr/bin/osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body], () => {});
    if (config.ntfy) fetch(config.ntfy, { method: "POST", body, headers: { Title: title.replace(/[^\x20-\x7e]/g, "-"), ...(priority ? { Priority: "high" } : {}), ...(click ? { Click: click } : {}) }, signal: AbortSignal.timeout(10000) }).catch(e => log(`ntfy failed: ${e.message}`));
    return true;
  };
}
