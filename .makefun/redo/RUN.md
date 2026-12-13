# token-radar-01 redo — how the last entry was run, and how to run it again

Everything here was read live on 13 Dec 2026 from `andrew-1`
(`/data/workspace/projects/token-radar-01`) and from make.fun's API. Nothing is
from memory.

## The last entry, measured

| fact | value | source |
|---|---|---|
| submission | `01a22810-ce0b-723e-9954-617a66f9a6c2`, "Token Launch Radar", owner `mikehibbert` | `GET /api/submissions/{id}` |
| graded | 29 Nov 2026, dev phase, `status: finished`, `valid: 1` | same |
| win rate | 776,952 micro = **0.777** | same, `scores[0].performance.judge.win_rate_micro` |
| standard error | 30,127 | same |
| 90% interval | 727,395 to 826,508 micro | same |
| games | 12 matches: 10 wins, 1 draw, 1 loss | same |
| money line | `level: 0.900000000` | same |
| cost | 10 sessions, 264 turns, unpriced (`cost_unpriced`) | same, `cost` |
| quota used | 2 of 10 submissions; 5 per UTC day | competition payload |
| entries close | 2026-12-14T10:00:00Z | same |

The first submission that day, `01a227bf-...` at 14:39, scored 0.483102. The
second, at 16:08, scored 0.776952. The gap between them is the ride repairs.

## The run history (all inside andrew_core)

Entry repository on the leader: `/data/workspace/projects/token-radar-01`
(git, `.makefun/`, `dashboard/`, `lib/`, `main.ts`, `out/`, `screenshots/`,
`tools/`). Same tree as `MikeHibbert/token-radar-01` at `9861a661`.

`.makefun/build/` holds the whole build:

| file | what it is |
|---|---|
| `run-20261129T095247Z.jsonl` | the recorded build: 2,237,887 bytes, opencode `--format json`, 09:52:47Z to 10:04:59Z |
| `ride-prompt.md`, `ride-session.log` | ride 1: the first repair pass |
| `ride2-session.log` | ride 2 |
| `ride3-prompt.md`, `ride3-session.log` | ride 3: 4,550,421 bytes, the largest pass |
| `ride4-prompt.md`, `ride4.sh`, `ride4b.log` | ride 4: the launch of the "landing test sent you back" repair |
| `record-prompt.md`, `record.log`, `record.exit` | the final recorded pas |
| `gate.sh` | the local gate wrapper |
| `20261129T100702Z/`, `20261129T100824Z/`, `20261129T1412Z/`, `20261129T1413Z/`, `20261129T1415Z/`, `20261129T1600Z/` | six bundles, each `transcripts.tar.gz` with its `receipt.json` and `check.json` |
| `acceptance-session.log` | `tools/acceptance.mjs` runs, 298,842 bytes |
| `opencode-events.jsonl` | the launch events |

The entered bundle was `20261129T100824Z/transcripts.tar.gz`, 5,117,992 bytes,
sha256 `eb7a930c3d135af0660a144da95c28a050f64142cba0076580975426d80bf549`, per
`docs/landing-evidence/makefun-token-radar-01-20261129.md`. Later bundles exist
because the entry was rebuilt after the landing test failed.

## The chat that drove the work

There is no Andrew chat id on the work item (`work_647d5c582d`,
`originating_chat_id` empty): the build was driven by headless `opencode`
inside andrew_core, and that opencode session IS the recorded chat. Its files:

- First message: `.makefun/brief.md` in the entry repo (3,474 bytes). Uploaded
  to the bundle as the typed prompt.
- System prompt: `.makefun/system-prompt.md` (1,386 bytes), also pointed at by
  `opencode.json` (`"prompt": "{file:./.makefun/system-prompt.md}"`), so the
  prompt the run used and the prompt the bundle uploads are one file.
- Session store: `/root/.local/share/opencode` in the container — opencode's
  own SQLite store, which the kit reads natively as a recorded harness.
- Host copies of the earlier prompt work:
  `.kit-r6/prompt-capture/` (`father-prompt-fresh-build.txt`,
  `opencode-system-prompt.txt`) and `.kit-r6/entry-fresh-01/`.

## How it was launched

The launch pattern, from `ride4.sh` (this is the "very specific way"):

```sh
cd /data/workspace/projects/token-radar-01
opencode run --dir . --agent build --auto --format json \
  -m opencode/deepseek-v4.1-flash-free "$(cat .makefun/build/<prompt>.md)" \
  > .makefun/build/<name>.log 2>&1
echo $? > .makefun/build/<name>.exit
```

Ride 4 added a guard: scan `/proc/*/cmdline` for a live `opencode run` and do
not relaunch while one is alive. Keep that.

Model: `opencode/deepseek-v4.1-flash-free` (free endpoint, cost field 0).
`oc/glm-5.3-flash` returned `UnknownError` on 29 Nov — do not use it.

## How to bundle and check

From `tools/makefun_record.sh` (the repo's own script, and the measured way):

```sh
tools/makefun_record.sh --repo /data/workspace/projects/token-radar-01 \
  --prompt-file /data/workspace/projects/token-radar-01/.makefun/brief.md
```

or by hand:

```sh
node cli/makefun.mjs bundle --no-discover \
  --repo /data/workspace/projects/token-radar-01 \
  --opencode-dir /root/.local/share/opencode \
  --system-prompt /data/workspace/projects/token-radar-01/.makefun/system-prompt.md \
  --mcp none --effort default \
  --out /data/workspace/projects/token-radar-01/.makefun/build/<new>/transcripts.tar.gz \
  --json
```

Three flags are not optional: `--no-discover` (without it every session store on
the machine is swept into the entry — 39,000+ redactions on 28 Nov),
`--system-prompt` (opencode keeps its prompt to itself), `--mcp none`.

Then the site's own gate on the exact commit and the exact bundle:

```sh
node cli/makefun.mjs check --repo <repo> --commit "$(git rev-parse HEAD)" \
  --transcripts <bundle> --json
```

A red row spends a submission. No submit without a green `check`.

## What to do differently this time

1. **Study the field first.** `competitors.json` here is the live top 40. The
   top entry's judged images are linked in `BRIEF.md`; they show exactly what a
   0.97 dashboard is. Read them before choosing a layout.
2. **The missing half is accounting, not code.** The last entry ranked the
   watchlist and 160 early protocols. The 0.97 entries account for all 758 and
   say what happened to every one that is not ranked. That is criterion 1 and
   the first place two entries differ.
3. **Show the tests.** Coefficient tables carry their held-out result and say
   "kept" or "dropped". The judge's criterion 2 is the value model; a table
   with its own error bars is the cheapest way to win it.
4. **Farm plans carry money and minutes.** Net per hour, gas, deposit carry,
   break-even drop. Not "deposit into the pool and claim".
5. **Keep the source under 64 KB** so the judge reads it whole, and keep the
   screenshots at 300 to 350 KB.

## Gates (unchanged)

- New branch in `MikeHibbert/token-radar-01`, PR to `main`, human merge.
- `make fun check` green on the exact commit and bundle.
- Father signs and submits. Nothing here signs, submits, or creates a repo.
