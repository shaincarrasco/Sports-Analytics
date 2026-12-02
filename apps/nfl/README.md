# The Install (NFL)

Served at `/nfl/`. Every game of the season replayed play by play from above, with scores, box scores, player and team stats, standings, formations and plays for all 32 teams, and a playbook that teaches it.

`app/` is a self-contained Vite app with its own lockfile. It is not an npm workspace of this repo, so it cannot change what the Next.js sites install.

```bash
cd apps/nfl/app
npm ci && npm run dev                                          # http://localhost:5190
pip install -r pipeline/requirements.txt && python pipeline/build.py   # refresh data
npm run check                                                  # types, tests, build
```

## Data
`app/pipeline` downloads nflverse files (about 60 MB), checks them, and writes `app/apps/web/public/data`. It keeps the last good data if any check fails. The deploy workflow reruns it when nflverse's timestamps change and caches the result; the committed copy is the fallback.

- Play-by-play, stats, schedules, injuries: [nflverse-data](https://github.com/nflverse/nflverse-data), CC BY 4.0.
- Formation, box and rush counts (`data/ftn/`): FTN Data via nflverse, CC BY-SA 4.0. That folder is shared under the same licence.
- Playbook claims carry their source and a short quote.

Replays draw recorded facts solid (spot, yards, who had the ball, throw depth, side, gap, backs, box and rush counts) and everything else faint. There is no player tracking.
