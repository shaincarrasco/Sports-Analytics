// One pacer for every Polymarket request a page makes (docs/sportsbook.md: "never hammer, max ~1 request/s overall"):
// the Sportsbook's prices and token lookups (src/lib/book-data.ts) and the paper wallet's settler (src/app/bot/wallet.ts)
// all wait their turn here. Module state, so it is shared by everything on the page.

const GAP_MS = 1000, MAX_BACKOFF_MS = 60e3;
let nextAt = 0, backoff = 0;
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  if (signal?.aborted) { rej(signal.reason ?? new DOMException("Aborted", "AbortError")); return; }
  const id = setTimeout(() => { signal?.removeEventListener("abort", stop); res(); }, ms);
  const stop = () => { clearTimeout(id); rej(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
  signal?.addEventListener("abort", stop, { once: true });
});
/**
 * Runs one Polymarket request in turn: one start a second at most for the whole page, and after an error a pause that
 * doubles (2 s, 4 s … up to a minute) until a request succeeds again.
 */
export async function paced<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const now = Date.now(), at = Math.max(now, nextAt);
  nextAt = at + GAP_MS;
  if (at > now) await sleep(at - now, signal);
  try {
    const out = await fn();
    backoff = 0;
    return out;
  } catch (e) {
    if ((e as Error)?.name !== "AbortError") { backoff = Math.min(MAX_BACKOFF_MS, backoff ? backoff * 2 : 2000); nextAt = Math.max(nextAt, Date.now() + backoff); }
    throw e;
  }
}
/** For tests: forget the pacer's state. */
export const resetPacer = () => { nextAt = 0; backoff = 0; };
