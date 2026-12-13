#!/bin/sh
# token-radar-01 redo gate: bundle this ride's own session, then run the site's
# check on the exact commit and the exact bundle.
# WHY Node 22: the kit CLI imports zlib.createZstdCompress, which node 20 (the
# image default) does not have; andrew-node supplies 22.24.0 from nvm.
set -u
R=/data/workspace/projects/token-radar-01
K=/data/workspace/makefun/kit/cli/makefun.mjs
B=$R/.makefun/build
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT=$B/$STAMP
mkdir -p "$OUT"
cd "$R" || exit 2

COMMIT=$(git rev-parse HEAD)
echo "commit=$COMMIT"

echo "--- bundle ---"
ANDREW_NODE_VERSION=22 andrew-node "$K" bundle --no-discover \
  --repo "$R" \
  --opencode-dir /root/.local/share/opencode \
  --system-prompt "$R/.makefun/system-prompt.md" \
  --mcp none --effort default \
  --out "$OUT/transcripts.tar.gz" --json > "$OUT/bundle.json" 2>&1
echo "bundle_exit=$? file=$(ls -l "$OUT/transcripts.tar.gz" 2>/dev/null | awk '{print $5}')"

echo "--- check ---"
ANDREW_NODE_VERSION=22 andrew-node "$K" check --repo "$R" --commit "$COMMIT" \
  --transcripts "$OUT/transcripts.tar.gz" --json > "$OUT/check.json" 2>&1
echo "check_exit=$?"
echo "--- check.json (tail) ---"
tail -c 2000 "$OUT/check.json"
