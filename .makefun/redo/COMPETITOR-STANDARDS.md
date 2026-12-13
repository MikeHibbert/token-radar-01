# What the 0.90+ token-radar dashboards carry

Read from the live field on 13 Dec 2026: `competitors.json` beside this file is
the top 40 entries with their judged scores, and the images below are the
judge's own three screenshots for the top entry. The line for the money places
is 0.900; our last entry is 0.777.

Top of the field (score = judged win rate against the house dashboards):

| score | title |
|---|---|
| 0.9706 | Token Radar v5 — WF median x1.63, odds Brier 0.155 / AUC 0.842, 758 accounting on the cover |
| 0.9683 | Token Radar v2: Huber size-curve value + peer odds (AUC .84/.80), bootstrap rank ranges |
| 0.9675 | Token Radar — every one of 758 protocols accounted for, 198 ranked, size-curve model tested held-out |
| 0.9668 | Token Radar v7: size-curve value tested walk-forward x2.08, 518-peer odds AUC 0.839 |
| 0.9668 | Prelaunch Radar v4: value if launched x 12-month token odds (held-out Brier .180) |

Read the titles carefully: the winning entries put the **measured** claim in the
title. Walk-forward multiplier, Brier, AUC, the number of protocols accounted
for. The judge's rubric rewards a stated model that was tested, so the field
states the test on the cover.

## The images

The top entry's three judged screenshots, public:

    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev
    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev&image=1
    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev&image=2

What is on them, in the order the judge's own criteria run:

### 1. A working radar — the accounting strip

A single band across the top reads: **758 protocols = 198 ranked + 416
live-verified + 144 set aside**, with a table naming each bucket and counting it:

- ranked — watchlist 40, ranked off-list 19, ranked early 20
- rejected — no usable cap 94, out-exchange 32, out-bridge 42,
  out-versioned/wrapped 16

Then a strip of ticks: cross-checked against the board it claims to rank, ranks
1..198 in order with implied value never rising, watchlist 40/40 covered, ledger
758/758 accounted once, board total implied value, placebos rejected.

A separate **Never ranked** block names the 144 set aside and says why (already
trading, a synthetic, a bridge, a wrapped or staked product, or an exchange).

Our last entry ranked the watchlist and 160 early protocols and said nothing
about the remaining 558. This is the first criterion where two dashboards
differ, and it is the cheapest of the big wins.

### 2. The value model — coefficient tables with their tests

Two tables, each term in order:

- **Value model**: log10 TVL (size curve) x3.04, category effects x3.14,
  size-curve curvature x3.18, 7-day TVL growth x3.17, log age x2.37, placebos
  (slug length, robust fit) x3.20. Four columns: multiple, extension, pooled
  multiple, walk-forward multiple. Footnote: one term was dropped because its
  lower bound crossed 1.00.
- **Token odds**: years without a token, log10 TVL, 7-day growth, family already
  records a token, category, yield-family, log chain count, placebos. Columns:
  AUC, lower bound, walk-forward AUC, Brier. Footnote names the two terms that
  did not survive and were dropped.

The point is not the numbers. The point is that every term shows the test that
kept it and one term shows what dropping looks like. The judge's criterion 2
asks whether the value model follows from the snapshot's own figures and not
from a hardcoded list; a table like this is the answer you cannot fake.

### 3. The row, derived

Each protocol's detail view rebuilds its implied value from its own fields:

    curve at its TVL: t^(3.581) + 0.475 x 8.51 = $42.1M
    category effect (Prediction Market): x1.00 → curve value = $42.1M
    value if it launches today: $42.1M
    launch odds, term by term (log-odds): years without a token 5.05 x 0.68,
    log10 TVL x 8.51 x 0.52, 7-day growth ... family already records x 0.84
    honesty band: P25 $16.3M / P75 $48.4M
    implied value = $39.8M at P25 $15.4M, at P75 $45.7M

A reader can redo the arithmetic from the snapshot alone. That is what "the
page and the code agree" means in practice.

### 4. Farm plans with money and time

The detail view carries a farm-economics table: position and horizon, expected
airdrop capture, gas, entry cost, net fees, deposit carry (at a stated rate),
net after carry per hour, time the plan takes, and a verdict (`MARGINAL`,
`THIN`, `FARM`). Below it, a break-even table by drop share and exit position,
and a sensitivity table that says the plan at a 3.0% drop share returns 7.0%
even after a 40% cut.

### 5. A page you can work in

Controls on one row: All / ledger, Farm now (with a position floor), Margin,
Skip, a search box, category, verdict, tier, a position floor number, and CSV.
The table sorts, the rank range is shown per row (rank 1 of 198, a 1-4 range in
200 bootstrap refits), and the last column is the net dollars per hour.

### 6. It looks made

One palette (cream ground, one blue, one gold accent), one type scale, rules
between sections, no shadows, no cards inside cards. The density is the design.

## What to take, and what not to

Take: the accounting, the proof strip, the tested coefficient tables, the
per-row derivation, the farm economics, the controls, and the density.

Do not take: another entrant's words, titles, code, copy or numbers. This file
is the standard, not the source. Everything in the redo must be computed from
`/input/snapshot.json` by our own `main.ts`, and the transcript gate will match
the delivered code against the session that wrote it.
