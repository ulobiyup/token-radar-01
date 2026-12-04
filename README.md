# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ulobiyup/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ulobiyup/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar: a token launch radar built from one sealed DefiLlama snapshot. It finds every
protocol that still records no token — and is not a wrapped, staked or bridged product of one
that trades — then prices each one's launch by comparables: for every category, the median
market-cap/TVL multiple of the protocols in it that already have a token, adjusted for the
protocol's own 7-day TVL growth and its maturity. The ranked board covers the whole house
watchlist and keeps going below its floor, where the early finds are.

The hand-in is a static dashboard (no network needed) with the board, a detail view for every
protocol — the model's working for its price, and a six-step farm plan sized from its own
record — a filterable board, the live-token comparables behind the model, and a sandbox that
re-ranks the board live under different model constants.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

`main.ts` (Node 22, standard library only) reads the snapshot, writes `out/board.json`,
`out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`. Open
`out/dashboard/index.html` in a browser to use the radar.

## Layout

- `main.ts` — the entrypoint: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the comparables model (comps-radar-2), the board builder and the farm plans.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored from the competition kit.
- `dashboard/` — the static page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, a protocol detail view and a filtered view, captured from this dashboard.

---
<sub>Entered on [make.fun](https://make.fun/?ref=9rf7h7ef&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
