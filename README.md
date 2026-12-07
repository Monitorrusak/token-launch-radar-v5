# token-launch-radar-v4

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Monitorrusak/token-launch-radar-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Monitorrusak/token-launch-radar-v4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Launch Radar** reads DefiLlama's sealed snapshot and accounts for all 758 protocols exactly once: 198 that record no token are ranked, 416 whose token already trades are the price comparables (grouped by ticker into 96 priced tokens), and 144 are set aside by a stated rule and listed with their reasons (bridges, liquid staking and restaking, exchange products, versioned and wrapped names). All 40 watchlist protocols are on the board.

An implied value is built from the protocol's own figures:

`implied value = TVL x 7-day carry x multiple x launch odds`

- **Carry**: TVL carried four weeks at half its 7-day pace. It stays because it lowers both held-out misses; its gain (x1.006) is smaller than the best of 20 noise columns (x1.009 and x1.023), and the page says so.
- **Multiple**: a Huber ridge fit of log(market cap / TVL) on the priced tokens. Candidate terms (size curve, category, 7-day growth, months tracked, chain count, products per token) are tried in a fixed order and kept only if both held-out misses fall by more than the best of 20 hashed-noise columns. One survives, the size curve. The held-out miss is x4.1 walk-forward against x5.3 for a flat multiple (x4.4 against x5.3 leave-one-out); the median miss is x2.7 against x4.5. The placebo column is rejected, and the page prints every verdict.
- **Odds**: a ridge logit of which protocols record a token, by months with no token, category and 7-day growth, turned into the chance of a launch in 12 months. Held-out Brier is 0.178 against 0.249 for the base rate; the AUC is 0.81 leave-one-out and 0.67 walk-forward. The score is for "has a token now", not for the 12-month event, and the page says that. Odds are halved for a traded sibling name and for an inferred parent (at or above the floor, passing every visible rule, yet off the watchlist).
- **Farm plan**: eleven dated steps per protocol, each with its dollar cost and its hands-on and elapsed time (verify, size, fund, position, points, weekly cadence, holding cost, risk cap, exit trigger in dollars of TVL, claim and sell with slippage and vest drift, verdict). The deposit is capped at 0.25% of the protocol's TVL; the plan lists the net for six deposits at three drop shares, the best deposit, and the dates from the snapshot day. At the stated scenario ($10,000, 10% of the launch to depositors, 12 months) every row carries the expected drop, fees, holding cost against the T-bill, expected loss, hands-on hours, net dollars and net dollars an hour, and a FARM, MARGINAL or SKIP call whose rule is printed under the board. The exit trigger (out if TVL falls below a floor, a weekly check) is credited with 25% of the expected loss; that share is an assumption, because a slow drain or a depeg shows in TVL and a one-block exploit does not. Every plan also states its chance of a net gain: the launch odds times the share of the value model's held-out misses under which the drop still covers the costs (median 14%, at most 31%), before and after the credit and for each deposit. The board prints how the calls move with the credit: FARM 0 / 3 / 6 / 20 at 0 / 25 / 50 / 75%. Most calls are SKIP (3 FARM, 32 MARGINAL, 163 SKIP at $10,000; 6 FARM at each protocol's best deposit), and even a FARM call is a positive expectation rather than a likely win.

Each implied value carries a P25–P75 range, the held-out miss of the multiple only. A rank band from 200 seeded refits (P10–P90) sits under every rank. The board filters by chain, category, tier, call and quick chips (rising 7 days, under 6 months, odds halved), re-costs every farm at a chosen deposit and drop share, and exports the rows in view as CSV or JSON, steps included.

The model is a set of plain scripts in `dashboard/` that share one scope. `main.ts` runs them in Node to write `board.json`, and the static page runs the same files in the browser on the same snapshot and shows whether its table equals `board.json` row for row, and whether each row's factors multiply to its value. That check proves file, page and code agree; it does not prove the model right, and the page says so. There is no clock and no network, so two runs write the same bytes.

## Run it

```sh
mkdir out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

Open `out/dashboard/index.html` (no network needed). `node tools/shoot.mjs --out out` retakes the three screenshots at 1440x900 with headless Edge or Chrome; run `main.ts` again afterwards so they land in the dossier.

- `main.ts`: the entrypoint (Node 22, standard library only): board.json, data.js, dashboard/, screenshots/, dossier.json.
- `dashboard/core.js`: the stated scenario, small maths, ridge fits, held-out tests and the term chooser.
- `dashboard/ledger.js`, `value.js`, `odds.js`, `farm.js`: buckets and token families; the multiple and its tests; the launch odds; the farm plans. `model.js` composes the board.
- `dashboard/page.js`, `style.css`, `index.html`: the board, the filters, the traded and set-aside lists, and the detail view (`#/p/<slug>`).
- `lib/gate.ts`: the gate's board rules, checked before anything is written.
- `vendor/makefun-board.ts`: make.fun's dossier library, unchanged from the kit.

Implied values are this board's own claim from the snapshot, not a forecast that any token will launch, and not financial advice. DefiLlama recording no token is not proof that none exists.

---

<sub>Entered on [make.fun](https://make.fun/?ref=p10r0j8a&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
