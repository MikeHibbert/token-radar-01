#!/bin/sh
# Read the token-radar redo ride back from a chat turn, without waiting.
set -u
R=/data/workspace/projects/token-radar-01
B=$R/.makefun/build
if [ -f "$B/redo.exit" ]; then
  echo "DONE exit=$(cat "$B/redo.exit")"
else
  echo "RUNNING"
fi
echo "log_bytes=$(wc -c < "$B/redo.log" 2>/dev/null || echo missing)"
echo "json_events=$(grep -c '\"type\"' "$B/redo.log" 2>/dev/null || echo 0)"
echo "plan=$(wc -c < "$R/.makefun/build/redo-plan.md" 2>/dev/null || echo missing)"
echo "--- last 3 events ---"
tail -c 1200 "$B/redo.log" 2>/dev/null
