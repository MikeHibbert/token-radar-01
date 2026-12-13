#!/bin/sh
# Install the commit-message guard into this clone's hooks.
# WHY: the guard lives in the repo so a fresh clone can put it back with one
# command; .git/hooks is not versioned.
set -u
R=$(cd "$(dirname "$0")/../.." && pwd)
H="$R/.git/hooks/commit-msg"
cp "$R/.makefun/tools/commit-msg-guard" "$H" || exit 2
chmod +x "$H"
echo "installed $H"
echo "test it with: printf 'x\\n\\nGenerated with Codebuff\\n' > /tmp/m && sh $H /tmp/m; echo exit=\$?"
