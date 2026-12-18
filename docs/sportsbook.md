# The Sportsbook: one place for every game, the bot and your bets

Asked by Shain on 2026-12-13: make the paper bots feel connected, like using a sportsbook where the bots have control, with
graphs and charts for every game at hand. Paper only, as everywhere: no wallet, no keys, no orders.

Build on the D1 Hoops site (root Next app, base path `/Sports-Analytics/d1-hoops`), which already hosts `/bot/`.

Since 2026-12-18 the board covers every league Polymarket lists, not only the bot's games: see docs/BLOCKS.md, "Any-sport
betting". Games from leagues the bot doesn't watch have prices and the slip but no bot column, plan or score.

## Routes

- **`/book/` — the lobby.** Sport tabs (All, CBB, WCBB, CFB, NFL, Tennis when present). Sections: Live now, Starting soon
  (next 3 h), Later today, Tomorrow. One card per game, sportsbook-style: both sides as price buttons showing the live
  Polymarket price (¢ and American odds, refreshed every 20 s for visible live games, 60 s otherwise), the model consensus
  (bot's fair chance), a badge when the bot holds a position or has a bid waiting, and for tennis the tournament/level.
  Tap a price → bet slip (drawer on phones, side panel on desktop): stake, shares, fee, what it pays, place → the existing
  paper wallet (`src/lib/paper-wallet.ts`, localStorage). A top strip: your balance, the bot's balance, open bets for both,
  links to Record and the Bot page. Card → game page.
- **`/book/game/?slug=<polymarket slug>` — the game page.** Header (sides, start, status, live score from ESPN where the
  game has an `espnId`; tennis has none). Charts: Polymarket price over time (CLOB `prices-history` where available, else the
  bot's `path`), win-probability by source (Polymarket, ESPN model, DHR, DraftKings, learning model, Deuce). The bot's plan
  for every strategy with plain reasons, its fills, and your bets on this game with the bet slip. Tennis: the Deuce Match
  Brief embedded (fetch `/Sports-Analytics/tennis/data/app/briefs/<deuceId>.json`, show agreement, factors, each player's
  upsides/downsides, bottom line) and a link to Baseline's Predictions. Basketball/football: link to the site's own game
  page when one exists. Settled games: final, result, every bet's outcome.
- **`/book/record/` — one record.** You vs the bot: balance-over-time chart for both (bot curve from `bot.json`, yours from
  the wallet), records side by side, biggest wins for each, links to All bets. Below, clearly labelled **Backtests (not
  wallets)**: D1 Hoops model picks vs sportsbook lines (from `scripts/paper-bets.mjs`, units) and Deuce's tennis backtest vs
  closing odds (empty until historical odds import works), each with a one-line explanation.
- Nav: Tools → "Sportsbook" (first). `/bot/` gets a prominent link to `/book/` and back.

## Data

- `bot.json` from the `bot-data` branch (same loader as `/bot/`). The running bot may still publish **v1** (no tennis, no
  rules, tuple history) until Shain updates it: every page must work with v1 and v2 (docs/bot-v2.md).
- Live prices in the browser straight from Polymarket's public endpoints, as `src/app/bot/wallet.ts` already does
  (`gamma-api` events by slug → token ids; `clob` books / prices-history). Cache per page view; back off on errors; never
  hammer (max ~1 request/s overall).
- Bot additions (v2, `bot/**`): every game in `upcoming`, `onNow`, `games` and `live` positions carries
  `pm: {slug, tokens: [homeToken, awayToken], outcomes: [homeName, awayName]}` and, for tennis, `deuceId` (the Deuce match id
  the bot paired to). With v1, the page resolves tokens from Gamma by slug.
- Summaries for the Backtests section: `public/data/paper-bets-summary.json` (not `public/data/app/`, which the prebuild deletes; D1 Hoops model vs sportsbook lines: bets,
  record, units, ROI with range, CLV, last 20) written by `scripts/paper-bets.mjs`; Deuce's tennis backtest summary at
  `apps/tennis/public/data/app/paper-bets-summary.json` written by `engine/paper_bets.py`. Add both to the deploy snapshot.

## Ownership (each builder works in its own git worktree and branch; the Commander merges)

| Builder | Worktree / branch | Owns |
| --- | --- | --- |
| Bot data | `/home/claude/sb-bot` / `sb-bot` | `bot/**` |
| Lobby + slip | `/home/claude/sb-lobby` / `sb-lobby` | `src/app/book/page.tsx`, `src/app/book/lobby*`, `src/app/book/slip*`, `src/lib/book-data.ts` (shared types + loaders), `src/lib/paper-wallet.ts`, `src/lib/nav.ts`, link edits in `src/app/bot/**` |
| Game page | `/home/claude/sb-game` / `sb-game` | `src/app/book/game/**`, `src/components/book/**` (charts, forecaster table, brief embed) |
| Links + record | `/home/claude/sb-links` / `sb-links` | `src/app/book/record/**`, `apps/tennis/src/**`, `scripts/paper-bets.mjs` + `scripts/lib/paper-bets.mjs` (summary output only), `apps/tennis/deuce/engine/paper_bets.py` (summary output only), deploy.yml snapshot paths |

Shared contract for `src/lib/book-data.ts` (the lobby builder writes it FIRST and commits within its first steps; others
copy this signature and, until it lands, use a local stub with the same shape):
```ts
export type BookSide = "home" | "away";
export type BookGame = {
  slug: string; sport: string; label: string;          // label: "Alcorn St at FGCU" | "Player A vs Player B"
  home: string; away: string; start: string; status: "upcoming" | "live" | "final";
  espnId: string | null; deuceId: string | null; tournament: string | null; level: string | null;
  tokens: [string, string] | null;                       // [home, away] CLOB token ids, null until resolved
  fair: number | null;                                   // bot's fair chance for home
  sources: Partial<Record<"pm" | "espn" | "dhr" | "book" | "model" | "deuce", number>>;
  bot: { status: "none" | "waiting" | "placed"; side: BookSide | null; usd: number | null; price: number | null; strat: string | null; why: string | null }[];
  final: { home: number; away: number } | null; result: BookSide | "void" | null;
};
export async function loadBook(signal?: AbortSignal): Promise<{ games: BookGame[]; bot: unknown; v: 1 | 2; at: number }>;
export async function resolveTokens(slug: string, signal?: AbortSignal): Promise<{ tokens: [string, string]; outcomes: [string, string] } | null>;
export async function livePrices(tokens: [string, string], signal?: AbortSignal): Promise<{ home: { bid: number | null; ask: number | null }; away: { bid: number | null; ask: number | null }; at: number }>;
export const gameHref: (slug: string) => string;          // "/book/game/?slug=..."
```

## Feel

A sportsbook, built in this site's design system (docs/DESIGN.md): dense but calm game cards, prices as tappable buttons,
the slip always one tap away, numbers first, plain words, theme variables only, no casino gimmicks. Mobile first (390 px),
keyboard accessible, reduced motion. Every page honest about paper money and hindsight.
