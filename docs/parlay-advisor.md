# Parlay advisor and paper bot: design and pre-registration

Written 2026-12-01, before any Polymarket result was looked at.

## What was asked for
- A parlay generator/advisor for D1 Hoops that finds +EV picks by comparing prices against Polymarket.
- Notifications for live games and for picks ("shouts").
- A bot with $1,000 that trades every game, $10 limit per game, staged rather than all at once.

## Decisions
- **Paper money.** Polymarket geoblocks orders from the US (`/api/geoblock` returns `blocked: true`). The bot reads public
  order books and simulates fills. There is no order-placement code in this repo and no wallet or key is read.
- **The model alone is not an edge.** `docs/paper-bets-backfill.md`: -4.3% ROI (95% range -8.2% to -0.4%) against the close, and bigger
  model disagreements did worse. So DHR is one input to a blended fair price, with its weight fitted on data, not assumed.
- **Projection switch.** The page follows the site's rule: nothing forecast shows until the reader turns projections on.

## Pre-registered tests (trial ids are permanent; changing a rule is a new trial)
Data: 2026-27 finals with a Polymarket moneyline, the model's walk-forward prediction and a DraftKings line.
Train: before 2026-11-20 (Eastern). Holdout: 2026-11-20 to 2026-11-30. Costs: buy at mid + 1 cent, plus taker fee 0.05 x p x (1-p) per share.

| Trial | Rule | Pass |
| --- | --- | --- |
| T1 | Logit blend of Polymarket mid 10 minutes before tip, DraftKings no-vig and DHR, fitted on train | Holdout log loss below Polymarket alone |
| T2a-c | Pregame: buy a side when blended fair minus all-in cost is at least 1 / 2 / 3 cents | Holdout ROI above 0, 95% range reported |
| T3a-c | Live: win probability anchored on Polymarket's own tip-off price, buy when fair minus all-in cost is at least 3 / 5 / 8 cents, filled at the next minute's price | Holdout ROI above 0, 95% range reported |

| T4a-c | Sportsbook vs Polymarket: at the moment the DraftKings moneyline was frozen, treat Polymarket's mid as fair and bet DraftKings when the expected return is at least 0% / 2% / 4% | ROI above 0 with the 95% range above 0; closing-line value above 0 |

T1-T3 were registered before any result was seen. T4 was registered after T1-T3 ran (they showed Polymarket is the sharpest
input) and before T4 ran. T4 has no fitted parameter, so all live-captured games (since 2026-11-16) are used.

Ten trials. With this many, one lucky pass is likely, so a pass earns normal size and a fail earns minimum size, nothing more.

## Fair price
`logit(fair) = a*logit(polymarket) + b*logit(book) + c*logit(model)`, weights from T1 (see `scripts/lib/edge.mjs`).

## Results (2026-12-01)
1,277 finals with a Polymarket moneyline, 795 train, 482 holdout. Reproduce: `node bot/research/fetch-history.mjs`, then
`python3 bot/research/backtest.py` and `node bot/research/t4.mjs`.

| Trial | Holdout result | Verdict |
| --- | --- | --- |
| T1 blend | Log loss 0.5220 against 0.5155 for Polymarket alone (gain -0.0065, range -0.0218 to +0.0064). The fit gave DHR a weight of -0.52: noise | Fail |
| T2a pregame, 1c | 234 bets, ROI -4.7% (-21.9% to +14.6%). Train was +19.4% | Fail |
| T2b pregame, 2c | 184 bets, +1.6% (-18.6% to +25.0%). Train was +28.1% | Above 0, range spans it |
| T2c pregame, 3c | 131 bets, +10.0% (-15.2% to +37.4%). Train was +26.5% | Above 0, range spans it |
| T3a live, 3c | 396 bets, -6.0% (-15.7% to +4.0%). Train -12.8% (-22.0% to -3.0%) | Fail |
| T3b live, 5c | 370 bets, -2.0% (-11.6% to +7.9%). Train -9.1% | Fail |
| T3c live, 8c | 336 bets, -2.4% (-11.8% to +7.3%). Train -8.1% | Fail |
| T4a book vs Polymarket, 0% | 50 bets, claimed EV 9.2%, EV at Polymarket's close 2.1% (-2.8% to +7.1%), ROI -1.6% | Fail |
| T4b 2% | 22 bets, at the close 4.5% (-2.7% to +11.7%), ROI +39% (-44% to +123%) | Fail, too few |
| T4c 4% | 10 bets, at the close 2.6% (-11.4% to +16.6%) | Fail, too few |

Reference: raw DHR against Polymarket at 3c, 228 bets, ROI -12.5% (-26.7% to +1.7%).

What follows from it:
- Log loss on the holdout: Polymarket 0.5155, DraftKings no-vig 0.5185, DHR 0.5462. Live, Polymarket 0.3600 against our win probability 0.3623.
- T2b and T2c pass on the letter of the rule but lean on a blend that failed T1, so they get no extra size.
- The page uses Polymarket's mid as fair and cuts every claimed edge to 23% (2.1 / 9.2).
- The bot's sizes are the minimum, and its forward record (one result per game, betting test of 20) decides from here.

Limits: historical prices are midpoints, so costs are assumed (1 cent plus fee). DraftKings lines come through ESPN and can be stale.
The seven-week sample is all non-conference play.

## Round 2: many signals together (registered 2026-12-01, before any 2025-26 price or result was looked at)
Round 1 fitted on 795 games. Round 2 learns on the whole 2025-26 season and is judged on 2026-27.
- **Train**: 2025-26 finals (Nov 2025 to Apr 2026) with a Polymarket moneyline. Model choice and every setting come from
  time-ordered cross-validation inside that season only (later months predicted from earlier ones).
- **Test**: 2026-27 finals through 2026-11-30, scored once per trial with weights frozen from train. Round 1 already looked at
  these games' outcomes through other models, so this is a clean test of the new weights but not a virgin sample. The virgin
  sample is every game from 2026-12-01 on, which the bot records.
- **Costs** as in round 1. Ranges are bootstrap by day, since one night's games share a market mood.

Signals: Polymarket 10 minutes before the tip; its drift over the last 50 minutes; how many times it changed in the last 50 minutes (how far to trust it; total volume was
the first idea and was dropped before any result because it includes in-game trading, which leaks the outcome);
DraftKings closing no-vig moneyline; DraftKings spread; DraftKings open-to-close move; the walk-forward DHR margin (2025-26 rebuilt
with the same code and the 2025 prior); a margin-capped DHR; rest days; neutral floor; hot or cold 3-point shooting so far (luck that
should fade). Injuries are left out of the fit: the ledger starts this season.

| Trial | Rule | Pass |
| --- | --- | --- |
| T5a | Ridge logistic stack of all signals, pulled toward "Polymarket alone" | Test log loss below Polymarket alone, range above 0 |
| T5b | Same signals, gradient boosting on top of the Polymarket logit | same |
| T5c | Polymarket and DraftKings only (2 signals) | same |
| T6a-b | DHR with margins capped at 20 / 30 (chosen against uncapped on 2025-26) | Test log loss below published DHR |
| T7a-b | Pregame bets from the best of T5 at 2 / 3 cents after costs | Test ROI range above 0 |
| T8 | Live: logistic on the live state, tip-off price and Polymarket's live price, learned on 2025-26 | Test log loss below Polymarket's live price, range above 0 |
| T9a-b | Live bets from T8 at 3 / 5 cents, filled a minute later | Test ROI range above 0 |

Ten more trials, twenty in all. A pass at this size means the range clears 0, not just the middle.

### Registered after T5-T9 ran, before these did
| Trial | Rule | Pass |
| --- | --- | --- |
| T10 | Forward only: the bot's `live_blend` ($1, 5 cents, two looks in a row) replaces `live_swing` and `book_gap` before any of them had a fill | Betting test of 20, one result per game |
| T11 | DHR settings (season prior weight and carry-over, margin noise, home edge) tuned by coordinate search on 2025-26 only | 2026-27 log loss below published DHR, range by day above 0 |

## Round 2 results (2026-12-01)
Train 5,584 games of 2025-26, test 1,280 games of 2026-27. Reproduce: `fetch-season.mjs` and `build-features.mjs` for both seasons, then
`round2.py`, `t8_check.py` and `tune-dhr.mjs` in `bot/research/`.

| Trial | Result | Verdict |
| --- | --- | --- |
| T5a all signals | Cross-validation wanted none of them (0.5423, the same as Polymarket alone; every looser setting was worse). Test gain 0.0000 | Fail |
| T5b boosting | Test gain +0.0002 (-0.0004 to +0.0008) | Fail |
| T5c Polymarket + DraftKings | Weight on DraftKings 0. Test gain 0.0000 | Fail |
| T6a DHR capped at 20 | Train -0.0050 (-0.0084 to -0.0018), test -0.0078 (-0.0145 to -0.0009): worse | Fail |
| T6b DHR capped at 30 | Train +0.0002 (-0.0016 to +0.0022), test -0.0003 (-0.0046 to +0.0045): no difference | Fail |
| T7a-b pregame bets | No bet qualifies, because the best model is Polymarket itself | Fail |
| T8 live combined model | Test gain +0.0036 (+0.0019 to +0.0050) over Polymarket's live price; same direction in 2025-26 cross-validation (0.4114 against 0.4152) | Pass |
| T9a live bets, 3c | 486 bets, ROI -0.6% (-7.6% to +6.0%) | Fail |
| T9b live bets, 5c | 274 bets, ROI +6.2% (-0.4% to +11.6%) | Fail, close |
| T11 tuned DHR | 2025-26 0.5345 to 0.5333, but 2026-27 0.4713 to 0.4757, gain -0.0044 (-0.0090 to +0.0002) | Fail; settings unchanged |

Checks on the result (`t8_check.py`, after the fact, so they can only weaken T8): the gain survives a price no older than 20 s
(+0.0024, +0.0006 to +0.0040) and a score 90 s old (+0.0023, +0.0006 to +0.0038). The price one minute later beats the model in every
variant (by 0.0044 to 0.0058), and with a score 45 to 90 s old the 5c bets return -4.8% to -0.1%. So the combined number is the better
forecast of the moment, and the market catches up before a slow bettor can use it.

Sanity: starting from DHR and offered Polymarket, the stack gives it weight 1.01 and drops test log loss from 0.4705 to 0.4343, so the
machinery finds signal when there is some. DraftKings data was checked on identical games (spread 0.5414 against Polymarket 0.5407).

What is wired in: the live combined model (bot `live_blend`, page Live tab), a pregame fallback chain (Polymarket, then DraftKings spread,
then DHR) and a forward scoreboard of every predictor. What is not: anything that failed.

## Round 3: schedule and situation (registered 2026-12-02, before any of these factors was computed or looked at)
Asked for: tired teams (games packed into a few days), bounce-back games and similar, and a reason for every pick.
Round 2 already tried rest days (one number, home minus away) inside the all-signals stack, and cross-validation dropped it.
This round looks at a wider set, each from the team's own schedule before the game day, as home minus away:
- **Fatigue**: days since the last game (capped at 7), second game of a back-to-back, games in the previous 4 days, games in
  the previous 7 days, consecutive games away from home before this one (capped at 4; 0 if this one is at home).
- **Last game**: lost it; its margin (capped at 25); how far it beat or missed the walk-forward DHR expectation (capped at 25);
  an upset loss (lost while DHR gave at least 65%); an upset win (won while DHR gave at most 35%; the "letdown" idea).
- **Form**: mean of the last 3 games against DHR expectation; win or loss streak (signed, capped at 5).
- **Altitude**: the home team plays at about 4,000 ft or higher (home games only).
Travel distance and time zones are left out: the history has no venue locations. Injuries are left out of the tests (the
ledger starts this season) and shown on the page as an untested estimate.
Same split as round 2: learn on 2025-26 (time-ordered cross-validation picks the ridge strength), score once on 2026-27 to date.

| Trial | Rule | Pass |
| --- | --- | --- |
| T12 | Logistic on the DHR logit plus the factors | 2026-27 log loss below DHR alone, range by day above 0 |
| T13 | Logistic on Polymarket's logit 10 minutes before the tip plus the factors | 2026-27 log loss below Polymarket alone, range above 0 |
| T14 | Per factor: points it adds to the margin beyond DHR (least squares on the DHR miss), learned on 2025-26 | Reported, with the 2026-27 sign; this sizes the reasons shown, it is not a pass/fail |

A failed T12 or T13 still allows the page to show the factors as reasons, labelled with their measured size, but they don't
move a pick and the bot doesn't bet on them.

### Registered 2026-12-02 after T12-T14 ran, before any mid-major split was looked at
Mid-major = any conference outside the ACC, Big Ten, Big 12, Big East and SEC. Smaller markets get less money and attention,
so the market price might be beatable there even though it isn't overall. Same split and costs as round 2.

| Trial | Rule | Pass |
| --- | --- | --- |
| T15a | Games between two mid-majors: logistic on Polymarket's logit plus (DHR logit minus Polymarket logit), ridge by cross-validation | 2026-27 log loss below Polymarket alone, range above 0 |
| T15b | Mid-major against a power-conference team: same | same |
| T15c | Bets from T15a or T15b, whichever passes, at 2 cents after costs | ROI range above 0 |

If T15a and T15b fail, "mid-major specials" on the page are highlights (upset chances, rated mid-majors), not edges.

## Round 3 results (2026-12-02)
Trained on 5,584 priced games from 2025-26 and tested on 1,280 from 2026-27 to date. Ranges are 95% day-bootstrap intervals.
Code: `bot/research/situational.mjs`, `bot/research/round3.py`, `bot/research/t15.py`; fitted sizes in
`scripts/lib/situational-model.json`.

| Trial | Result | Verdict |
| --- | --- | --- |
| T12 | Situation factors added to DHR: test log loss gain +0.0003 (−0.0006 to +0.0012) | fail |
| T13 | Situation factors added to Polymarket: gain +0.0001 (−0.0001 to +0.0004) | fail |
| T14 | Sizes in points against DHR's margin. Only long road trips were clearly measured last season and kept their sign this season (−0.4 a game per straight road game, then −0.2). Back-to-backs, last margin, bounce-backs after an upset loss and altitude kept their sign but were too small to trust last season; rest, games packed into a few days, bounce-backs after any loss, letdowns after an upset win, form and streaks flipped sign | sizes shown, not used |
| T15a | Two mid-majors: DHR scored 0.585 log loss against Polymarket's 0.543; the fitted weight on DHR went to zero | fail (no difference) |
| T15b | Mid-major against a power team: gain −0.0020 (−0.0055 to +0.0021) | fail |
| T15c | Not run: needs T15a or T15b to pass | — |

So the picks page (`/picks/`) takes the market price when there is one and DHR otherwise. Schedule, situation, injuries,
playing style and coaching records are shown as reasons with what they measured; none of them moves a pick or a bot bet.
Mid-major specials are highlights, not edges.

Coaching records come from ESPN's season-by-season head-coach lists (`scripts/fetch-coaches.mjs`). Those lists often
file a coach hired in the spring under the season that just ended, and the 2023-24 list names long-retired coaches for
some teams. The page therefore gives time in the job as a range, leaves each coach's first listed season out of the
averages, and treats a single odd season between two with the same coach as noise. Checked by hand against known hires:
the current coach's name was right in every case checked; the start season was a year early in about half of recent hires.
