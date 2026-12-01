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
