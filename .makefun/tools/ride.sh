#!/bin/sh
# token-radar-01 redo ride, Windows valley (alpha since 13 Dec 2026).
# WHY detached: a chat turn dies at 300 s and this ride is long, so the turn
# starts it and a later turn reads the exit code from redo.exit.
# WHY the header: BRIEF.md says "competitors.json beside this file" and names
# the Linux kit path; the ride names the real paths on this valley instead of
# editing Father's record.
set -u
R=/data/workspace/projects/token-radar-01
B=$R/.makefun/build
D=$R/.makefun/redo
mkdir -p "$B"

# Guard from ride4.sh: never launch a second opencode run while one is alive.
# WHY argv[0]/argv[1] and not grep -q: a grep pattern named "opencode run"
# matches its own command line and would always report a live ride.
for f in /proc/[0-9]*/cmdline; do
  c0=$(tr '\0' '\n' < "$f" 2>/dev/null | sed -n 1p)
  c1=$(tr '\0' '\n' < "$f" 2>/dev/null | sed -n 2p)
  case "$c0" in
    *opencode) [ "$c1" = "run" ] && { echo "ALREADY RUNNING pid=$(basename "$(dirname "$f")")"; exit 3; } ;;
  esac
done

[ -f "$D/BRIEF.md" ] || { echo "MISSING $D/BRIEF.md"; exit 4; }
[ -f "$D/competitors.json" ] || { echo "MISSING $D/competitors.json"; exit 4; }

{
  echo "Paths on this machine, read them before you start:"
  echo "  this brief          $D/BRIEF.md"
  echo "  the field           $D/competitors.json"
  echo "  the site gate       /data/workspace/makefun/kit/cli/makefun.mjs"
  echo "  the entry repo      $R"
  echo
  cat "$D/BRIEF.md"
} > "$B/redo-prompt.md"

# WHY not `nohup ... &`: on 13 Dec 2026 that wrote one step_start event and
# died with no exit code, twice - once from a chat turn, once from docker
# exec. The same command in the foreground ran past 87 KB of events, so the
# prompt and the model are sound and the parent's death is the cause.
# setsid puts the ride in its own session, outside the caller's process group,
# with stdin closed. This container has no docker CLI to re-exec through.
rm -f "$B/redo.log" "$B/redo.exit"
setsid sh -c "cd $R && opencode run --dir . --agent build --auto --format json -m opencode/deepseek-v4.1-flash-free \"\$(cat $B/redo-prompt.md)\" > $B/redo.log 2>&1; echo \$? > $B/redo.exit" < /dev/null > /dev/null 2>&1 &
echo "STARTED detached pid=$! log=$B/redo.log"
