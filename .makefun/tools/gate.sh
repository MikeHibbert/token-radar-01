#!/bin/bash
# One-pass gate for the token-radar-01 entry, against the current kit.
# WHY (2026-12-13): the old gate.sh pointed at a kit path that no longer exists,
# so a check could not run and a turn ended without a verdict.
#
# Usage: sh .makefun/build/gate.sh <commit-sha>
set -u
COMMIT="${1:?usage: gate.sh <commit-sha>}"
KIT=/data/workspace/makefun/l200/token-radar-01-kit
ENTRY=/data/workspace/projects/token-radar-01
SNAP=$KIT/input/snapshot.json
OUT=$ENTRY/.makefun/build/gate-$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$OUT"

cd "$ENTRY" || exit 2
echo "repo=$(pwd) branch=$(git rev-parse --abbrev-ref HEAD) head=$(git rev-parse --short HEAD)"
echo "commit_under_test=$COMMIT kit=$KIT"

echo "--- build"
ANDREW_NODE_VERSION=22 andrew-node --experimental-strip-types main.ts \
  --input "$SNAP" --output out 2>&1 | tail -3
echo "build_exit=$?"

if [ -f tools/render.py ]; then
  echo "--- render"
  python3 tools/render.py 2>&1 | tail -3
  echo "render_exit=$?"
  # WHY the rebuild: looks-made compares the screenshot the dossier ships with
  # the one in the tree, so they must come from the same build.
  ANDREW_NODE_VERSION=22 andrew-node --experimental-strip-types main.ts \
    --input "$SNAP" --output out 2>&1 | tail -2
fi

echo "--- five criteria"
export MAKEFUN_SNAPSHOT="$SNAP"
FAILED=0
for c in working-radar value-model farm-plans dashboard-as-a-page looks-made; do
  ANDREW_NODE_VERSION=22 andrew-node tools/acceptance.mjs --criterion "$c" \
    >"$OUT/$c.log" 2>&1
  rc=$?
  echo "$c exit=$rc"
  [ "$rc" -ne 0 ] && FAILED=$((FAILED+1))
done
echo "criteria_failed=$FAILED"

echo "--- bundle"
ANDREW_NODE_VERSION=22 andrew-node "$KIT/cli/makefun.mjs" bundle \
  --repo "$ENTRY" --out "$OUT/transcripts.tar.gz" \
  --system-prompt "$ENTRY/.makefun/system-prompt.md" --effort default --mcp none \
  --opencode-dir /data/workspace/token-radar-store/opencode \
  --opencode-dir /root/.local/share/opencode --redact 'Mike Hibbert' 2>&1 | tail -3

echo "--- site check"
ANDREW_NODE_VERSION=22 andrew-node "$KIT/cli/makefun.mjs" check \
  --kit "$KIT" --repo "$ENTRY" --commit "$COMMIT" \
  --transcripts "$OUT/transcripts.tar.gz" --json >"$OUT/check.json" 2>"$OUT/check.err"
echo "check_exit=$?"
python3 - "$OUT/check.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
print("ok:", d.get("ok"), "failed:", d.get("failed"))
for c in d.get("checks", []):
    if c.get("status") == "fail":
        print("FAIL", c.get("check"), "->", str(c.get("reason"))[:300])
PY
echo "artifacts=$OUT"
