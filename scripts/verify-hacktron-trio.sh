#!/bin/sh
set -eu
export PATH="/opt/homebrew/Cellar/node/26.15.0/libexec/bin:/opt/homebrew/bin:/Users/jcoeyman/.nvm/versions/node/v22.23.4/bin:$PATH"
cd /Users/jcoeyman/cloudflare/spore-hacktron-defense
npm run verify
npm run test:workerd
guardrail publish --exit-code
git status -sb
git log -n 1 --oneline
