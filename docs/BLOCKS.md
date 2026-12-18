# Building blocks: one repo, many sports sites

D1 Hoops and Baseline (tennis) are two separate sites built from the same blocks. A new sport site is a **pack** (what the sport is) plus a **site** (brand, nav, sport-specific pages). Everything else is shared.

```
packages/
  ui/       @sports/ui     look and feel: palettes + fonts (theme.css), Tailwind preset,
                           site shell (nav, tab bar, slots), colour picker, data table,
                           page header, loading/error states, JSON loading, polling
  kit/      @sports/kit    the engine: SportPack contract, percentiles, ranking lenses,
                           chart specs + share links, validator, conformance tests,
                           and its UI: chart gallery, chart builder, rankings board,
                           "where they rank" block, generic data hook
  packs/    @sports/packs  ready-made sports: tennis, soccer, football
apps/
  tennis/   Baseline       site.tsx + live scores, world rankings, player pages
(repo root) D1 Hoops       the basketball site (moves to apps/hoops later)
scripts/
  new-pack.mjs             npm run new-pack -- <sport> "<Name>"
  new-site.mjs             npm run new-site -- <id> "<Brand>" --pack <sport>
```

## Make a site for a new sport

```bash
npm run new-pack -- hockey "College hockey"            # 1. the sport (stats, lenses, charts)
npm run new-site -- hockey "Biscuit" --pack hockey --accent "#4DE1FF"   # 2. the site
npm install                                            # 3. link the workspace
npm run dev -w @sites/hockey                           # 4. run it
```

Both scaffolds produce working code that passes the tests on day one. Then:

1. Replace the starter stats in `packages/packs/hockey/` with real ones (`SPORT=hockey npm test` keeps you honest).
2. Write a fetcher that fills `apps/hockey/public/data/app/players.json` (`{ "rows": [...] }`). See `apps/tennis/scripts/fetch-tennis.mjs`.
3. Add the sport's own pages under `apps/hockey/src/app/` (scores, player pages), composing blocks from `@sports/ui` and `@sports/kit`.
4. Add a build step to `.github/workflows/deploy.yml` (copy the tennis lines).

## How the blocks fit

A site's `src/site.tsx` is the whole wiring:

```tsx
const pack = withEntity(tennisPack, { href: r => `/player/?id=${r.id}` }); // shared pack + site links
<SiteShell config={{ brand, nav, mobile, footer }} picker={<ThemePicker />} />  // shared chrome
<RankingsBoard pack={pack} data={useSportData(pack)} routes={routes} />        // shared engine
```

- **Shell slots.** `SiteShell` takes `brand`, `nav`, `mobile` and `footer`, plus optional `picker`, `account` and `search`. D1 Hoops passes its account button and search, and Baseline doesn't need them yet.
- **Colour picker.** `useSwatches` is optional. D1 Hoops feeds in followed teams' colours.
- **Data.** `useSportData(pack)` loads `players.json`. Sites with richer data, such as basketball joining teams, write their own hook that returns `SportData`.
- **Live.** `usePolledJson(url, ms)` polls a scoreboard and pauses while the tab is hidden.
- **Look.** Every site gets every palette. A site's default accent is one `--bulb-rgb` override (the `--accent` flag).

## Pack rules (enforced by `npm test`)

`validatePack` and `conformance()` run on every pack in `packages/packs/` and on basketball. They fail on any of the following:

- Unknown stats in lenses or presets.
- Filter keys that collide with engine URL parameters.
- Captions over 32 characters.
- Unsorted tiers.
- Stats with no data.
- Lenses that can't rank a real field.
- Charts with fewer than 10 points.
- Share links that don't survive a round trip.

Metric and filter keys are URL parameters, so never rename one after shipping.

## Any-sport betting (since 2026-12-18)

The betting side uses its own blocks, shared by the Sportsbook (`/book/`), the paper bot (`bot/`) and My parlays.

- **Leagues** (`scripts/lib/leagues.mjs`): every league Polymarket lists (477 today, 458 with head-to-head games), each with its
  sport group, Polymarket series id, the side Polymarket names first, and ESPN's site-API path where ESPN covers it
  (`ESPN_PATHS`). Races, golf and other many-entrant events are `kind: "outright"` and stay off the board. The list is a
  committed snapshot: `node scripts/refresh-leagues.mjs` refreshes it when Polymarket adds leagues. League codes are URL
  values (`/book/?sport=epl`), so never rename one.
- **Markets** (`scripts/lib/polymarket.mjs`): `compactEvent` reads two-way moneylines as before and 3-way games (soccer and
  anything with a draw: three Yes/No markets) as the two teams' Yes tokens plus `draw`. The two team prices of a 3-way game do
  not add up to 1, so `openGames` leaves them out unless `{ draws: true }`; the paper bot's engine only prices complements.
  `payoutOf` returns `[team 0, team 1, draw]` for them.
- **Board** (`src/lib/book-leagues.ts`): a league's games straight from Polymarket (through the page's pacer), named the
  league's way ("Bulls at Hornets", "Aston Villa vs Leeds United"), merged with the bot's games by slug. The reader pins
  leagues to the tab row (localStorage `book-leagues`); "All sports" opens the full, searchable list.
- **Wallet** (`src/lib/paper-wallet.ts`): a bet's side can be `"draw"`; a team bet on a 3-way game loses on a draw.
- **Paper bot**: trades the two-way leagues ESPN covers (`bot/sports.mjs`: CBB, WCBB, CFB, NFL, NBA, NHL, WNBA, MLB, men's
  college hockey) plus tennis via Deuce. Adding one is one line there taking series and ESPN path from `leagueOf(id)`, plus its
  key in `bot/rules.mjs`. Soccer stays watch-and-bet-yourself until the engine prices a draw.
- **My parlays** (`src/lib/my-parlays.ts`): 25 ESPN leagues; old keys (`wcbb`, not `cwbb`) never change because share links
  carry them.

Not yet: live scores on games from leagues the bot doesn't watch (Polymarket's lists carry no score), a draw bet from the game
page (the board's slip takes it), and forecasts outside the bot's leagues.

## Not shared yet

- **Accounts and Pro billing.** These run through D1 Hoops' live service (`live/`). Making them a block means giving that service a site id.
- **The live relay.** `live/src/relay.rs` hardcodes the ESPN basketball scoreboard URL. Baseline polls ESPN from the browser every 30 seconds instead.
- **D1 Hoops' location.** The site still lives at the repo root. Moving it to `apps/hoops` is a mechanical follow-up that also touches the deploy paths.
