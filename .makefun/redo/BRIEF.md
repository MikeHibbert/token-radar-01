# token-radar-01 redo — the first message of the run

You are rebuilding the make.fun token launch radar entry. This session is the
record uploaded with it, so write every file yourself, in this repository.

Your last entry scored **0.777** on make.fun's judged win rate (10 wins, 1
draw, 1 loss of 12 games; 90% interval 0.727 to 0.827). The money-place screen
line for this bounty is **0.900**. The best entries in the field are at 0.97.
The job is to move your dashboard from 0.777 to 0.900 or better, and to say in
your own words what you changed and why.

## Step 1 — study the field before you write a line of code

Read `competitors.json` beside this file: the live top 40 entries for this
bounty, their titles and their scores, read from make.fun on 13 Dec 2026. The
titles are the field telling you what wins: fitted value terms kept only when
they pass held-out tests, token odds with Brier and AUC, and every one of the
758 protocols accounted for.

Then look at how the strongest dashboard is built. These are the judge's own
images for the top entry (score 0.9706), public on make.fun:

    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev
    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev&image=1
    https://make.fun/api/submissions/01a2648d-1ef6-75ea-bfde-a572e0cf53ef/artifact.webp?phase=dev&image=2

Write `.makefun/build/redo-plan.md` first: what those dashboards carry that
yours does not, which of it you will adopt, and what you will not copy. Keep it
short and specific. Then build.

## What the 0.90+ dashboards carry (read with the images)

1. **Protocol accounting.** One strip states the whole snapshot: 758 accounted
   for as N ranked + M live-verified + K set aside, with each set-aside named
   and counted (no usable cap, out-exchange, out-bridge, out-versioned/wrapped).
   The watchlist is 40 of them, and it says so.
2. **A proof strip.** Cross-checked numbers, ranks 1..N in order with implied
   value never rising, watchlist covered, ledger counted, board total, and the
   placebos that were rejected.
3. **Coefficient tables with their tests.** Every value term in order with its
   coefficient, its out-of-sample error and "kept" or "dropped". Every token
   odds term with Brier and AUC. A term that does not earn its place is dropped
   in the open.
4. **The derivation on the row.** Each protocol's implied value built term by
   term from its own snapshot figures, plus a low and a high (P25/P75), so a
   reader can redo the arithmetic.
5. **Farm economics, not slogans.** Position and horizon, expected airdrop
   capture, gas, entry cost, net fees, deposit carry, net per hour, and a
   verdict, with the break-even drop share stated.
6. **A page you can work in.** Sort, filter, search, a tier control, a verdict
   control, a position floor, CSV export, and a detail view per protocol.
7. **It looks made.** One palette, one type scale, one measure. No framework
   pasted wholesale.

## The hard gate (from RULES.txt — a red row spends a submission)

- `main.ts` at the repo root reads `/input/snapshot.json`, writes
  `/output/board.json` and `/output/dossier.json` with `buildDossier` from
  `vendor/makefun-board.ts`, and copies `dashboard/` and `screenshots/`.
- `board.json`: 100 to 4000 rows; each row `slug` (a snapshot protocol, once),
  `name`, `rank` 1..N once each, `implied_value_usd` (whole dollars, at most
  1e14, never rising as rank ascends), `farm_steps` (3 to 12 strings, 20 to 600
  characters each). All 40 watchlist slugs present. At least 60 rows outside
  the watchlist. Not every implied value the same.
- `dashboard/`: `index.html` plus at least one `.css` and one `.js`, at most
  400 files and 4 MiB, every name plain `[A-Za-z0-9._-]`, no dot-directory.
  No `http://` or `https://` in any attribute value, style body, or import
  specifier. Visible text may carry a URL.
- Dashboard source under 65,536 bytes in all, or the judge reads a partial
  source. Three screenshots, each 300 to 350 KB. `dossier.json` at most 1.5 MiB.
- Two runs of your program must write the same bytes.

## What "a working radar" means to the judge, in order

1. The board covers every watchlist protocol, ranks the pre-token ones by an
   implied value it states, and the screenshots and the code agree.
2. The implied value follows from the snapshot's own figures — TVL, seven-day
   growth, time with no token — and never from a hardcoded list of names. Every
   pre-token protocol ranks above every protocol whose token already trades.
3. Farm plans give concrete steps with what they cost and how long they take.
4. The page is sortable, filterable and readable at a glance, with a detail view
   for each protocol.
5. It looks made.

## Before you bundle

Run, in the entry repo, until both are green:

    node tools/acceptance.mjs
    node /repo/.kit-r6/v48/token-radar-01-kit/cli/makefun.mjs check \
      --repo . --commit "$(git rev-parse HEAD)" --transcripts <bundle> --json

Report the graded rate when it is in. Do not sign and do not submit: those are
the person you work for. Stop and ask.
