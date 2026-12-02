# D1 Hoops

Free, transparent analytics for every NCAA Division I men's basketball team: opponent-adjusted power ratings, walk-forward game predictions with a live backtest, team scouting pages, player leaderboards, a matchup simulator and conference standings.

**Live sites:** D1 Hoops https://shaincarrasco.github.io/Sports-Analytics/d1-hoops/ · The Install (NFL) https://shaincarrasco.github.io/Sports-Analytics/nfl/ · Baseline (tennis) https://shaincarrasco.github.io/Sports-Analytics/tennis/ · hub https://shaincarrasco.github.io/Sports-Analytics/

This repo is a monorepo of sports sites built from shared blocks; see [docs/BLOCKS.md](docs/BLOCKS.md).

## What's in it
| Page | What it does |
|---|---|
| Home | Tonight's slate ranked by watchability, DHR top 25, model scorecard, biggest upsets, leaders |
| Rankings | All D-I teams in four views (ratings, four factors, shooting, résumé), conference filter, CSV |
| Team pages | Rating profile with national ranks, game-by-game adjusted performance, full schedule with win probabilities, roster, résumé quadrants, statistical comps |
| Games | Day-by-day scoreboard with projections, filters, upset flags and box-score detail |
| Players | Leaderboards with presets, filters, percentiles; player profiles with bio, game-by-game log and shot diet |
| Matchup | Project any two teams on any floor |
| Parlay advisor | Sportsbook prices checked live against Polymarket, parlays built only from prices above fair, and a slip checker (behind the Projections switch) |
| Paper bot | A $1,000 paper-money bot on Polymarket's real order books: balance, settled trades, strategies, forecast grades |
| Conferences | Strength rankings, depth chart, standings with projected records |
| Methodology | How DHR v2 works, live calibration, glossary |

## How it works
1. GitHub Actions (daily at 11:30 UTC, on demand, and on `[refresh-data]` commits) pulls season data from [College Basketball Data](https://collegebasketballdata.com) with the `CBBD_API_KEY` secret.
2. `scripts/fetch-espn-player-games.mjs` adds per-game player box scores and roster bios from ESPN's public site API (incremental; completed games are cached in `.cache/`).
3. `scripts/build-power-ratings.mjs` fits DHR v2 and writes walk-forward predictions + backtest to `public/data/model-2027.json`.
4. `scripts/build-app-data.mjs` (runs automatically before `next build`) turns the raw feeds into compact page data under `public/data/app/`.
5. Next.js exports a static site to GitHub Pages; team pages are pre-rendered.

Method details: [METRICS.md](./METRICS.md). Design + code conventions: [docs/DESIGN.md](./docs/DESIGN.md).

## Paper bot
`bot/` is a $1,000 paper-money bot that trades every D-I game on Polymarket's real order books. No real orders. Its record is public on the site's `/bot/` page, published from the bot to the `bot-data` branch. See [bot/README.md](./bot/README.md) and the tests behind it in [docs/parlay-advisor.md](./docs/parlay-advisor.md).

## Run locally
```bash
npm install
npm run data   # re-fit ratings + rebuild page data from the committed snapshots
npm run dev    # http://localhost:3000
```
`npm run build` produces the static site in `out/`.
