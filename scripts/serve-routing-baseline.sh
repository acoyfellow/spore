#!/usr/bin/env bash
# Run from repository root after prepare:vendor and site:install. Extract a
# read-only Git snapshot, not another checkout. Only generated build output,
# isolated test persistence and the local seed wrapper are added to it.
set -euo pipefail
export CLOUDFLARE_ACCOUNT_ID=29db7c74093386544fed8046ef083a4b WRANGLER_SEND_METRICS=false CI=1
rev=2e896ac815385c6d744944c7d1065f33f46b2f90
here=$PWD
# Do not silently reuse dependencies or generated inputs after a version change.
git diff --exit-code "$rev" -- package-lock.json site/package-lock.json scripts/prepare.mjs
mkdir -p .git/mission
b=$(mktemp -d .git/mission/routing-baseline-XXXXXXXX)
printf 'Baseline %s archive %s\n' "$rev" "$b"
git archive "$rev" | tar xf - -C "$b"
cp -a vendor "$b/"
cp test/workerd/branch-fixture.mjs "$b/test/workerd/"
cd "$b"
ln -s "$here/node_modules" node_modules
ln -s "$here/site/node_modules" site/node_modules
npm --prefix site run build
exec node_modules/.bin/wrangler dev test/workerd/branch-fixture.mjs --local --ip 127.0.0.1 --port "${BASELINE_PORT:-8831}" --inspector-port 0 --persist-to .local --show-interactive-dev-session=false
