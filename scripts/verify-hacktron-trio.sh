#!/bin/sh
set -eu
export PATH="/opt/homebrew/Cellar/node/26.15.0/libexec/bin:/opt/homebrew/bin:/Users/jcoeyman/.nvm/versions/node/v22.23.4/bin:$PATH"
cd /Users/jcoeyman/cloudflare/spore-hacktron-defense
npm run verify
npm run test:workerd
if command -v guardrail >/dev/null 2>&1; then
  guardrail publish --exit-code
else
  /Users/jcoeyman/.bun/bin/bun /Users/jcoeyman/cloudflare/guardrail/src/cli.ts publish --exit-code
fi
git status -sb
git log -n 1 --oneline
