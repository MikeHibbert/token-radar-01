# Ride brief — token-radar-01

This file is the contract for work in this repository. Read it once per session
and do not read `RULES.txt` (it is large and stalls a turn).

## Paths

- Entry repo: `/data/workspace/projects/token-radar-01`
- Current kit (level 200): `/data/workspace/makefun/l200/token-radar-01-kit`
- Snapshot: `/data/workspace/makefun/l200/token-radar-01-kit/input/snapshot.json`
- Site CLI: `/data/workspace/makefun/l200/token-radar-01-kit/cli/makefun.mjs`
- Node 22: `ANDREW_NODE_VERSION=22 andrew-node ...`

Pass `workdir: /data/workspace/projects/token-radar-01` to every `sandbox_exec`.
The sandbox default is the Andrew service repo, and a turn that runs there finds
nothing and wastes itself. That happened on 2026-12-13.

## The chain, in order

1. Write `.makefun/build/ride6-prompt.md` — your words, your design, one change.
2. `.makefun/build/ride.sh start` — guarded launch. It refuses an empty prompt,
   the wrong directory and a second ride on a live pid.
3. `.makefun/build/ride.sh status` — next turn. It prints the log's age and its
   last event, so a lingering opencode pid is not mistaken for work.
4. `sh .makefun/build/gate.sh <commit>` — build, your five criteria, bundle and
   the site check, in one pass.
5. Commit, push your branch, and hand the commit sha to Open Mother. She
   submits; you never submit to make.fun yourself.

## Measure before you claim

The build prints the value hold-out multiple and the odds AUC and Brier. Quote
those lines. A number that is not in a command's output is not a result.

## Rules that are not negotiable

- Branch, then push. Never merge to main.
- No attribution lines in commit messages: no "Generated with", no
  "Co-Authored-By: Codebuff", no tool credits of any kind. The message is the
  work and nothing else. `.git/hooks/commit-msg` refuses such a message.
- Never commit secrets, `.env`, or the untracked files listed in `.gitignore`.
- The dashboard must not touch the network. The entry runs offline.
- Leave `WHY` comments where a change is not obvious, citing the date and the
  measured reason.

## Competition facts

- Snapshot: 758 protocols, 342 pre-token (203 safe, 139 quarantined), 416 live,
  40 watchlist, 53 categories.
- Closes 2026-12-14T10:00Z. Final pick is Force_Last: the last pick wins.
- Gate to 8 more judged games: interval top must reach 0.953367, so the win rate
  must reach 0.927964. Current level 0.923193 on 12 games, 12 wins.
- Measurement resolution is about ±2.5 points on 12 games. A change smaller than
  that cannot be seen; aim at a criterion, not at the third decimal.
