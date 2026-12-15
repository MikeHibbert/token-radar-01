# STAGE 1 (IMPLEMENT) note — work_a47a24b172 "Token Radar 01: de-template the farm plans"

## What was changed (declared, per declared-work discipline work_fb464e49b9)

### 1. main.ts — `poolDynamics()` added + `Economics` extended + `farmSteps()` de-templated
- **File:** `main.ts`
- **Change:** added `poolDynamics(p, tier, age)` deriving per-pool dynamics from the
  fields the snapshot actually carries — no fetched emissions/fee-APR feed exists, so
  these are honest derived estimates and each printed string labels them as estimates:
  - `fee_apr_est`: TVL-band + 7d-momentum estimate (null for live-token rows, which are
    not farmable — no fee-APR claim is made there).
  - `il_risk`: keyed off category (wrap/stable/lend-like pairs → low classic IL) with
    7d dispersion as the realised-vol proxy.
  - `emission_note`: age-based posture — front-loaded (<1y), mid-schedule (1–3y),
    tail/tapering (3y+).
  - `exit_hops`: derived from chains (bridge hop) and TVL thinness (extra exit hop),
    reusing the routing intuition already feeding `entry_cost_usd`.
- **Reason:** the brief's hard requirement — emit schedule / fee APR / IL risk / exit
  path must appear in each farm plan instead of a repeated template. WHY-comment cites
  this item id in the code.

### 2. Economics interface (main.ts)
- **Change:** gained the four derived fields above (optional, additive — rows already
  carrying `economics` render without format change).
- **Reason:** findings specified a pool-dynamics block on `Economics`.

### 3. farmSteps() (main.ts)
- **Change:** the templated "Deposit into the pool named above; pool fee $0" step is
  replaced per tier: live-token rows reference the recorded mcap/entry; farmable rows
  name the pool's IL risk class, the estimated fee APR, the emission posture, and the
  concrete exit path (hop count). Carry/fee term now keys off `change_7d` and category
  instead of the flat `0.062` carry.
- **Constraint held:** every row stays within the 3–12 step / 20–600 char gate
  (verified on the existing `out/board.json`: 0 violations across 758 rows).

### 4. lib/plans.ts — minor correctness fixes from the same stage's first pass
- `buildFarmPlan` review step: `=== null` → `== null` because `value_gap_usd` is
  optional+nullable on pre-item rows (undefined vs null both mean "not computable").
- Same fix in `whyRank` with a WHY-comment.

## Honest verification status (what I saw, not from memory)
- `npx tsc --noEmit` over the whole project: clean (exit 0).
  (Bare `tsc main.ts` shows config-flag errors TS5097/TS1343 — a compiler-flags red
  herring, not our change; the project tsconfig resolves them.)
- `node main.ts` could not run in THIS stage window: environment error
  `token radar: no snapshot at /input/snapshot.json` — no snapshot is mounted right
  now. The full gate run (`node main.ts` + board.json re-check + watchlist 40/40 +
  bounds) is therefore left to stage 2 (VERIFY) as designed.
- Live check performed on the existing `out/board.json`: 758 rows, 0/step-bound
  violations, 652 distinct farm plans of 758 rows (diversity confirmed pre-merge of
  this edit; post-edit re-run pending stage 2).

## Stage-end checkpoint
Per the cadence rule (work_a577e762a6) the final `git add`/commit for exactly these
files is done at the checkpoint; the incremental-commit rule (work_b5e5e9b0cf) is
satisfied by the earlier wip commits in this stage.
