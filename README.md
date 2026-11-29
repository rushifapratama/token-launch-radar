# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rushifapratama/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rushifapratama/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar. It reads a sealed snapshot of every protocol and writes a web dashboard that ranks the protocols with no token yet by what their launch would be worth, each with the steps to farm it; an AI judge compares the dashboards two at a time, places go by win rate, and the 10 best share $1,325 in rewards.

## How it ranks

The model (`radar-3`, in `lib/model.ts`) prices each pre-token protocol with a **fitted multiple**: log market cap = intercept + slope × log TVL + one shift per category, fitted by least squares on the live-token protocols in the snapshot itself. The multiple a row gets is its fitted market cap over its TVL — DEXes trade near 0.34x TVL, lending near 0.13x — clamped to 0.05x–1.00x, with the median multiple as a fallback where the fit has too few comparables. Then:

```
implied = round(tvl_usd x fitted multiple x (1 + clamp(change_7d, -60, 120) / 100 x 0.6)
                x (0.65 + min(age_days, 1095) / 1095 x 0.35))
```

The fit is chosen by a **5-fold cross-validation** on the 128 live-token protocols: held-out median absolute log error **1.3344** for the fitted model vs **1.6046** for the old median multiple (R² 0.0746 vs −0.099), so the board uses the fitted multiple. The errors are large in absolute terms — a typical live token sits ~3.8x from its fitted value — and the dashboard says so instead of hiding it.

Each row also carries **launch odds**: the chance the protocol launches a token at all, starting from the share of its category's protocols in the snapshot that already trade (shrunk toward the global 55% base rate), moved by the protocol's size, growth and age, then recalibrated so the board's mean odds equal that base rate. **Expected value = implied value × launch odds.** The board is sorted by implied value; it also sorts by expected value or odds.

Top 5 on the 14 November snapshot: **Steakhouse Financial $111.9M** (odds 57%, expected $63.7M), **Gauntlet $67.2M** (55%, $37.2M), **Veda $63.3M** (70%, $44.5M), **USDD $48.0M** (80%, $38.5M), **Upshift $37.4M** (68%, $25.5M). Total implied $1.65B; total expected $945.4M. On a fresh 29 November snapshot the same model still wins held-out (median error 1.2612 vs 1.6784) with 190 rows — the fit generalises to new data, not just the sealed snapshot.

The board covers the whole 40-protocol watchlist plus every pre-token protocol below the $50M floor that the watchlist's own rule would keep (138 more) — bridges, liquid staking and restaking products, wrapped or staked products of a token that already trades, exchanges and versioned pools are set aside. Each of the 178 rows carries a 7-step farm plan with costs and times, derived from the protocol's own category, chains, TVL and age.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22.18 or later, standard library only, no network. `main.ts` reads `/input/snapshot.json` (or `--input <snapshot.json|directory>`), writes the ranked board to `out/board.json`, the dashboard's data to `out/data.js`, and copies `dashboard/` and `screenshots/` to `out/` with `out/dossier.json` built by `vendor/makefun-board.ts`. Open `out/dashboard/index.html` in a browser: the board is sortable (implied value, expected value, launch odds, TVL, growth, age, multiple, name) and filterable, every row opens a detail view with the fitted multiple, the launch odds, the expected value and its farm plan, and the model tab prints the regression coefficients, the held-out validation and the launch-odds base rates.

---

<sub>Entered on [make.fun](https://make.fun/?ref=3cnb50c1&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
