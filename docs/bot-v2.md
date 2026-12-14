# Paper bot v2: tennis via Deuce, clear bets, sortable record, controls

Asked by Shain on 2026-12-13: bring the Deuce tennis model (`apps/tennis/deuce`, docs/tennis-deuce.md) into the paper bot,
make every bet much clearer, let him sort bets, see all wins and the biggest wins, and control and alter the betting patterns.

Still paper only: no wallet, no keys, no order code. Branch `bot-tennis-controls`.

## Who owns what

| Path | Owner |
| --- | --- |
| `bot/**` (engine, run, sports, learner, plan, why, publish, dashboard.html, new rules.mjs, tests) | Bot agent |
| `src/app/bot/**`, `src/lib/paper-wallet*` (only if needed), `src/lib/bot-*.ts` (new) | Page agent |
| `docs/bot-v2.md`, `bot/README.md` final edits, merges | Commander |

## The rollout problem (both agents must handle it)

The site deploys when this branch merges, but the bot on Shain's Mac or Pi keeps running the OLD code (and publishing the old
`bot.json`, `v: 1`) until he runs `bot/install.sh` (or `bot/install-pi.sh`). So:
- The page must work with `v: 1` (today's live file: `history` rows are tuples `[settledAt, strat, sport, price, cost, pnl]`,
  no `rules`, no tennis) and with `v: 2` below. Old data shows with what it has; new features say "updates when the bot is
  updated" instead of breaking.
- The bot must read Shain's existing `~/.hoops-bot/state.json` and `config.json` unchanged (no migration that can lose the
  ledger), and default every new rule to today's behaviour.

## Tennis (bot agent)

- Polymarket series: ATP `10365`, WTA `10366` (verified 2026-12-13 via `GET gamma-api.polymarket.com/sports`; events are titled
  `"<Tournament>: <Player A> vs <Player B>"`, mostly Challenger/ITF men and WTA 125/ITF women).
- No ESPN scoreboard for most of these. The tennis "score feed" and forecaster is Deuce's published file
  `${SITE_ROOT}/tennis/data/app/predictions.json` (shape in docs/tennis-deuce.md: `matches[]` with `id`, `date`, `status`,
  `tour`, `level`, `tournament`, `p1/p2 {name, country}`, `p1_prob`, `p2_prob`, `low_data`, `winner`), refreshed hourly by CI.
  Fetch it like DHR (`config.site` root, default `https://shaincarrasco.github.io/Sports-Analytics`), at most every 20 min.
- Pair a Polymarket event to a Deuce match by tour + normalised player names (same rule as Deuce: lowercase, accents
  stripped, punctuation to spaces, tokens sorted; allow a surname + first-initial match only when unique) and start within
  ±36 h. Unpaired events are watched but not traded, with the skip reason "no Deuce forecast".
- Settlement stays Polymarket's own. Start time from Polymarket (`startTime`), falling back to Deuce's `date`.
- Sides: keep the bot's two-sided model. Map Polymarket outcome order onto the existing `away`/`home` slots (record
  `homeIdx` as today) and store player names in `away`/`home`, so engine, plan, why, publish and the page work unchanged.
- Forecaster `deuce` = Deuce's chance for the player in the home slot. Feeds the tennis learner (`price` + `deuce`
  disagreement) like ESPN/DHR/DraftKings feed the others, and is graded in `predictors`/`calib`.
- New strategy `deuce`: pregame, 60 to 5 min before the start, when Deuce's chance beats the ask by >= `minEdge` (default
  4 cents) and the match isn't `low_data`: $1, once per match. Coin-flip twin as for every taker strategy. `picks` (the
  market favourite) also covers tennis. Live strategies stay men's college basketball.
- Without the Challenger/ITF keys Deuce only covers tour events and WTA 125: say so on the board ("covers N of M
  Polymarket tennis matches; Challenger/ITF need the Live Tennis API and Tennis API keys").

## Rules: real controls (bot agent)

`~/.hoops-bot/config.json` gains `rules` (all optional, defaults = today's behaviour):
```json
{
  "rules": {
    "paused": false,
    "sports": {"cbb": true, "cwbb": true, "cfb": true, "nfl": true, "tennis": true},
    "dailyLossLimit": null,
    "maxOpenUsd": null,
    "strategies": {
      "maker_join": {"on": true, "usd": null, "maxPerGame": null},
      "picks":      {"on": true, "usd": 2, "minPrice": null, "maxPrice": null},
      "learner":    {"on": true, "minEdge": 0.03, "usdUnproven": 1, "kelly": 0.25, "maxUsd": 5},
      "live_blend": {"on": true, "minEdge": 0.05, "usd": 1, "maxTimes": 3},
      "deuce":      {"on": true, "minEdge": 0.04, "usd": 1}
    }
  }
}
```
- `bot/rules.mjs`: defaults, validation with hard bounds (stake <= $25 a bet, edges 0..0.5, prices 0.01..0.99, unknown keys
  rejected), merge over defaults, a stable `version` hash, a human diff ("Learning model: minimum edge 3¢ → 5¢").
- Hot reload: the bot re-reads `config.json` when its mtime changes (no restart). Every change is appended to
  `state.rulesLog` and the ledger with time, version and diff. Each new fill records the `rules` version it was made under.
- `paused` stops new bets (existing ones still settle). `dailyLossLimit` (dollars, settled losses since 00:00 ET) and
  `maxOpenUsd` (money riding) stop new bets for the day/while exceeded, with a skip reason and one alert.
- Local dashboard (`bot/dashboard.html`, 127.0.0.1:4790) gets a Settings panel: every rule above with plain labels,
  current values and defaults, Save (POST `/api/rules`, JSON, loopback Host + same-origin Origin required, validated,
  written atomically to config.json), "Reset to defaults", and the change log. The public site never controls the bot.

## bot.json v2 (bot agent writes, page agent reads)

Everything in v1 stays, plus:
- `v: 2`.
- `history`: array of objects, newest first, up to 4000:
  `{t, strat, sport, slug, game, team, opp, side, price, cost, pnl, payout, won, fee, edge, phase, start, why, rules}`
  - `t` settled ms; `game` e.g. "Alcorn St at FGCU" (tennis "Player A vs Player B"); `team` the side backed; `opp` the other;
    `price` average 0..1 paid; `payout` dollars returned (0 on a loss); `won` true/false, null for a void; `edge` model edge
    at the decision when the strategy had one, else null; `phase` "pre" | "live"; `why` one plain sentence; `rules` version.
- `strategies`: `[{key, label, plain, on, sports}]` from the bot, so labels match everywhere. Plain names:
  maker_join "Waiting bids", picks "Market favourite", learner "Learning model", live_blend "Live model",
  every_game "Every game (retired)", deuce "Deuce tennis model".
- `rules`: the active rules (merged with defaults) + `version`, `updatedAt`; `rulesLog`: last 50 `{at, version, diff}`.
- `sports` gains `tennis` ("Tennis", short "TEN") once any tennis match is watched, with `coverage: {pm, paired}`.
- `models`/`predictors`/`calib` include the `deuce` forecaster for tennis (calib rows keep their tuple order; append
  `deuce` as an extra trailing column only for tennis rows, page treats a missing column as null).

## Page (page agent)

On `/bot/` (D1 Hoops site), sport chips gain Tennis when present.
1. **All bets** tab (new, the main ask): every settled bet as a sortable, filterable table.
   - Sort by date, profit, stake, odds (price), payout, edge; click a header to toggle.
   - Quick views: All, Wins, Losses, Biggest wins, Biggest losses, Longshots that hit (price < 35¢ and won).
   - Filters: sport, strategy, phase (before/during), date range, text search on team/game.
   - Totals for the filtered set: bets, record, staked, profit, return per $ staked, best and worst bet.
   - Each row in plain words: "Bought FGCU to beat Alcorn St at 96¢ (about −2400), $2.00 → won $2.08, +$0.08", strategy
     name, sport, date, and the reason on expand. Odds shown as cents and American odds. CSV download of the filtered rows.
   - v1 data: rows from the tuple history (no team names) plus the richer `games` list where it overlaps; label the rest
     "details arrive when the bot is updated".
2. **Clearer bets everywhere**: plain strategy names from `strategies` (fallback to a local map), every bet line states
   what was bought, at what price, for how much, what it pays and the result. Fewer words, numbers first. Apply to Live bets,
   Games and Up next cards.
3. **Try your own rules** (what-if): replay settled bets with the user's choices: strategies on/off, sports, price range
   (skip longshots/heavy favourites), minimum edge (bets with an edge), stake per bet (flat $, or x the original), daily
   loss limit. Show the result vs what actually happened (profit, record, a cumulative line for both). Label it clearly:
   hindsight on past bets, not a forecast. "Copy as bot settings" outputs the matching `rules` JSON to paste into the local
   dashboard's Settings, with one line on how.
4. **Rules in force**: read-only panel from `rules` + `rulesLog` (when the bot is v2), with the local dashboard address
   and "change these on the Mac/Pi running the bot".

Static export rules, theme variables only, mobile first, keyboard accessible, no betting jargon (no "maker", "taker",
"twin" in visible copy without a one-line explanation).
