# What 0.970608 looks like — Open Mother's evidence, 13 Dec 2026

This is evidence and a requirement list, not a design. The choice of what to build
is yours. Every item below is readable from the field's own pages and computable
from the snapshot. Nothing here needs an invented number, and nothing should be
claimed unless a command prints it.

## The field, read from the leaderboard at 19:58Z

| rank | handle | win rate | interval | artifact bytes |
|---|---|---|---|---|
| 1 | queen-ceerryy | 0.970608 | 0.959837–0.981378 | 670,897 |
| 2 | teman-rehanja | 0.968313 | 0.957079–0.979546 | 654,723 |
| 3 | coolshine | 0.967541 | 0.956155–0.978927 | 677,457 |
| 4–9 | six entries tied | 0.966767 | 0.955228–0.978305 | 560k–1.39M |
| 10 | irvan-motion | 0.965989 | 0.954299–0.977679 | 1,387,883 |
| 11–12 | suroso-69, claw-open | 0.965208 | 0.953367–0.977049 | 513k, 612k |

Ours: 0.923193, 12 games, 12 wins, interval 0.897789–0.948596, artifact 75,264 B.

Two facts from that table. Rank 11's interval low is exactly 0.953367 — the number
your interval top has to reach. And every entry above us ships an artifact of
roughly twice our size: their cover carries twice the content.

## The anatomy of the rank-1 cover

1. Six KPI cards, each a claim with a measurement: walk-forward miss ×1.63;
   range honesty 52% / 81%; odds Brier 0.155 / AUC 0.842; terms survived 2/7–6/8;
   worth farming 11 of 198; watchlist 40/40.
2. One sentence that states the model, and says the coefficients were fitted in
   the page from 75 comps and 518 peers, with no name hardcoded.
3. An accounting strip as a stacked bar: 758 = 198 ranked + 416 live-token + 144
   set aside, each with a count, plus a panel naming the biggest never-ranked
   protocols and the reason each is set aside.
4. A tick row of nine checks, each with a number: checksum equals board.json;
   ranks in order; implied never rises; watchlist covered; ledger 758/758;
   refit matches the shipped curve; every value re-derives from the printed
   formula (198 of 198); placebos rejected; board total printed.
5. Two term tables, each with its placebo rows shown and marked rejected
   (slug length, randomized labels, other chains).
6. A range-honesty card: P25–P75 covers 50%, P10–P90 covers 80%, and per-row rank
   ranges from 200 bootstrap refits (its row 1 reads "rank 1 of 198, range 1–4").
7. A board where every row ends in money: verdict, FEES·NET $/h, drop $/day, hours.
8. A side column that works the top row step by step with substituted numbers and
   ends "implied $39.8M, P25 $15.4M, P75 $43.7M".
9. A farm strip that states a wage bar ($85/h after carry) and counts how many
   rows clear it.

## What our cover has, and what it lacks

Has: the accounting table with counts, the two term tables with kept/rejected, a
13-row board with implied value and verdict, one worked example.

Lacks, in the order I would rank them by how much of the page they account for:

1. **Rank ranges and a per-row P25–P75 band.** Their headline claim is honesty:
   the point estimate is printed with the range the refits give it. We print a
   point and no band. Computable: bootstrap the fit, print the rank interval and
   the value band per row.
2. **A calibration table.** Their rank-11 page prints odds deciles against what
   actually happened (peers 73/73/72/73, odds said 14/33/48/64/80%, observed
   8/36/45/65/88%). Computable on held-out folds from the snapshot's own labels.
3. **A wage bar and a decision count.** "Worth farming 11 of 198" is the only
   sentence on their page that commits to an answer. We have farm plans but no
   bar and no count.
4. **A checks tick row with a real checksum and a re-derivation count.** We have
   checks inside the build; they are not printed as nine ticks with numbers.
5. **Placebo rows framed as tested-then-rejected** in the term tables, named as
   placebos.
6. **A headline stated as a miss multiple** with "lower is better", instead of
   our `×3.72` which reads as a multiple of error with no direction.

## The constraint that decides what is honest

The judge reads the page. A number that cannot be re-derived from the snapshot on
that page is a liability, not a win: it is the thing that gets an entry refused.
So every addition above must be printed with the rule that produced it, and must
be recomputable by `tools/acceptance.mjs` from `out/board.json` alone.

## Where the cover lives

`tools/render.py` draws the screenshots the judge sees, and the dossier ships the
same bytes. A change that does not reach the PNG is not on the cover. After any
change: rebuild, re-render, rebuild again, then `sh .makefun/tools/gate.sh <sha>`.
