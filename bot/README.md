# Hoops paper bot

$1,000 of **paper** money, every D-I game that has a live Polymarket market, $10 per game at most, in small pieces at separate moments.
It reads public order books and scores. It holds no wallet or key and contains no order-placement code.

```bash
bot/install.sh               # install or update, start now and at login
open http://127.0.0.1:4790   # dashboard
bot/install.sh --uninstall   # stop (the ledger stays in ~/.hoops-bot)
npx vitest run bot           # tests
```

## What it does
| Strategy | When | Size | Backtest (docs/parlay-advisor.md) |
| --- | --- | --- | --- |
| `maker_join` | Pregame, joins the best bid on a coin-flip side, pulled 5 min before the tip | 5 shares, $0.25 to $4.75 | not testable on history, forward test |
| `live_blend` | Live, the combined model (price, tip-off price, score, clock) beats the ask by 5 cents on two looks | $1, three times at most | predicts better than the price (T8), bets not proven (T9) |
| `every_game` | Nothing else traded the game: second half, or just before the tip for a heavy favourite | $1 | expected to lose the costs |
| `picks` | Pregame, 30 to 10 min before the start, the Picks page's pick (the market favourite), every sport | $2 | forward test, against its coin-flip twin |
| `learner` | Pregame, 12 to 3 min out, when the sport's learning model beats the all-in price by 3 cents | $1 until proven, then quarter Kelly up to $5 | forward test, graded out of sample |

Two earlier strategies were dropped before any fill: `live_swing` (lost money in every backtest) and `book_gap` (DraftKings got zero weight
when the fit saw 5,584 games). `every_game` was retired on 2026-12-07 after losing $19.84 on 179 games, mostly on longshots; `picks`
now trades every game.

**Sports** (`bot/sports.mjs`): men's and women's college basketball, college football, the NFL, and since 2026-12-18 the NBA, NHL,
WNBA, MLB and men's college hockey (series and ESPN paths from `scripts/lib/leagues.mjs`), each paired with ESPN's scoreboard.
The new sports are on by default in the rules and trade with the waiting-bid, market-favourite and learning-model strategies. The live strategies and the shouts stay in men's college basketball, where their models were fitted. Tennis waits
for a score feed: most of Polymarket's tennis markets are Challenger and ITF matches that ESPN doesn't cover.

**Learning models** (`bot/learner.mjs`): one logistic regression per sport on Polymarket's price and on how far ESPN's model
(BPI/FPI), DHR (men's college basketball) and DraftKings' de-vigged moneyline disagree with it, fitted with a prior that says
"the price is right". It learns from every finished game, bet on or not. Each game is predicted before the model learns from it
and scored against the price; a model is proven after 150 such games with the 95% range of its gain above zero. The men's
college basketball model starts from the bot's past games (298 on 2026-12-07: no gain over the price yet, DHR slightly faded).

The dashboard also grades every predictor on the same games as they finish: Polymarket, DraftKings, DHR, and the combined live model.

A game with no two-sided Polymarket market, or a spread over 6 cents, can't be traded; the dashboard says why.

Since 2026-12-13 (docs/bot-v2.md): **tennis** (`bot/tennis.mjs`) lists Polymarket's ATP (series 10365) and WTA (10366) matches and
pairs each with Deuce's published `tennis/data/app/predictions.json` (fetched at most every 20 minutes) by tour, normalised names and
a start within 36 hours. A strategy `deuce` ($1, once per match, 60 to 5 minutes out, when Deuce beats the price plus fee by 4 cents
and the match isn't `low_data`) joins `picks`, `maker_join` and the tennis learner (price + Deuce). Unpaired matches (most
Challenger and ITF) are watched but not bet ("no Deuce forecast"); tennis has no ESPN feed, so it never goes live in the bot and
settles on Polymarket's result. **Rules** (`bot/rules.mjs`): `rules` in `config.json` (all optional, defaults = the behaviour
above, checked against hard bounds) sets every stake, edge, price bound and switch, plus `paused`, `dailyLossLimit` (settled
losses since midnight Eastern) and `maxOpenUsd`. The bot re-reads `config.json` when it changes (`bot/config.mjs`), logs each
change with a version id to `state.rulesLog` and the ledger, and stamps that id on every new fill. The dashboard's Settings
panel edits them (POST `/api/rules`, loopback and same-origin only, `bot/server.mjs`).

## Honest fills
- A taker order fills at the next look (20 s or more later), at that look's asks, and only within 1 cent of the decision price.
- A resting bid fills only once the best ask has come down to it. Fees are Polymarket's own rate for that market.
- Payouts come from Polymarket's settlement, not from the score.
- Every taker fill has a coin-flip twin (same dollars, same moment, random side). A strategy earns "edge shown" when an
  anytime-valid betting test reaches 20, one result per game.

## Alerts
macOS banners, plus phone pushes when `~/.hoops-bot/config.json` holds `{"ntfy": "https://your-ntfy-host/your-topic"}` (restart after
editing). Alerts: shouts (DraftKings above Polymarket), parlay of the day, game on (bot has money in it), close games, overtime,
upsets, payouts of $3 or more, and a 4 a.m. Eastern summary. Twelve an hour at most, apart from the summary and outages.
"Game on" names the side the bot holds, its price and what it pays; a bet made during a game gets its own alert with a one-line
reason. Tapping a phone push opens the site's bot page, whose Live bets tab has every open bet in full.
Since 2026-12-13 also one alert a day when the daily loss limit or the money-riding cap stops new bets, and `config.json` changes
(ntfy included) apply without a restart. `node bot/run.mjs --once` sends no alerts (it logs them) and reports tennis pairing.

## Public page
The bot writes its record to `bot.json` on the repo's data-only `bot-data` branch (`bot/publish.mjs`), and the site's `/bot/`
page reads it from GitHub at runtime, so the page is fresh without a rebuild. It publishes every 5 minutes while anything is open
and every half hour otherwise. The record has settled trades, graded shouts and parlays, totals, the balance curve and the
stretches the bot was offline. Since 2026-12-02 it also has the open business for the page's Live bets tab (`bot/why.mjs`):
each position with what it pays if either side wins and its value at the best bid, each waiting bid or order, open shouts and
the open parlay, all with the reason the bot placed them. Since 2026-12-07 it also has `upcoming` (`bot/plan.mjs`: for every
game not started yet, each forecaster's chance and what each strategy would bet at the latest look, and when), `games` (the
last 120 traded and 60 untraded finished games: forecasts at the start, every bet with its reason, the price path and the
final score; `bot/story.mjs` turns one into "why it won or lost"), `history` (every settled bet) and `calib` (every graded
forecast). The page's Up next and Games tabs chart them. The engine keeps each game's latest pregame look (`g.look`) and
samples the home price into `g.path` every 15 minutes before the start and every 2 during it. GitHub's cache can hold an
old copy for up to about 5 minutes. Each plan also carries `homeIdx` (which Polymarket outcome is the home side), and
`onNow` lists the games under way: together they let a visitor bet $1,000 of their own pretend money in the page's My bets
tab, priced from Polymarket's live order book in the browser and kept in that browser only (`src/lib/paper-wallet.ts`).
The branch is one commit, amended and force-pushed each time; a clone lives in
`~/.hoops-bot/publish`. `{"publish": false}` in `config.json` turns it off. The page says the bot is offline when the last
check is over 75 minutes old.
Since 2026-12-13 the file is `v: 2` (docs/bot-v2.md): `history` holds one object per settled bet (team, opponent, price, payout,
won, fee, edge, phase, reason, rules version; newest first, up to 4,000), plus `strategies` (plain names), `rules` and
`rulesLog`, tennis with `coverage: {pm, paired}`, and Deuce in `models`, `predictors` and a trailing tennis `calib` column.
Unforecast tennis matches stay out of `upcoming`, `onNow`, `games` and `calib`. About 0.7 MB on 2026-12-13's ledger, about
2.4 MB (0.24 MB gzipped) once `history` reaches 4,000 bets. Each history row also has `placed`, the time the bet was made
(ms; `t` is when it settled), so the site's what-if can apply a daily loss limit the way the bot does.
For the site's Sportsbook (docs/sportsbook.md), every game in `upcoming`, `onNow`, `games` and `live` positions and waiting
also has `label` ("Away at Home", tennis "Home vs Away"), `status` ("upcoming", "live" or "final") and
`pm: {slug, tokens: [home, away], outcomes: [home, away]}`, Polymarket's CLOB token ids and outcome names put home first by
`homeIdx` (`pmOf` in `bot/sports.mjs`; the bot stores them in Polymarket's order as `pmTokens`/`pmOutcomes` each pass, so
games from before the update have `pm: null`). Tennis games add `deuceId` (kept once paired, so a match under way or finished
still points at its Deuce brief), `tour`, `tournament` and Deuce's `level`. About 330 bytes a game (80 gzipped), roughly
0.13 MB on a full day's 400 listed games.

## Staying up
On the Mac the bot holds a no-sleep assertion while the Mac is on its charger (`caffeinate -s`, tied to the bot's process, no
sudo; `{"caffeinate": false}` turns it off) and sends a priority alert when the battery drops to 25% and 10%. It still stops
when the Mac is unplugged and the battery runs out, and after a reboot it waits for a login (FileVault). Positions still
settle when it comes back, and the outage shows as a dashed stretch on the public balance chart.

For round-the-clock running, move it to the Raspberry Pi once the Pi has its own power supply:

```bash
bot/install-pi.sh --move     # first time: deploy key, ntfy alerts, stop the Mac copy, carry the ledger, start the service
bot/install-pi.sh            # later updates
ssh pi4 journalctl -u hoops-bot    # or ~/.hoops-bot/bot.log on the Pi
```

It runs there as the systemd service `hoops-bot` (starts at boot, restarts itself, no login needed), alerts go to the Pi's
ntfy topic `hoops-bot`, and it publishes with its own deploy key. Run only one copy: two bots on one ledger trade twice.
