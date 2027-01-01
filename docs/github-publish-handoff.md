# Handoff: Spore → GitHub publish/sync via MCP (`rindle/github-publish`)

For: Jordan (final gate + deploy go) and the internal agent (land/verify).
From: Rindle, 2027-01-01. Base: `main` `4cef40a` (prod `/health` gitSha verified identical before building; no drift).
Claim + handoff are in the spore box contract log (run `github-publish-2027-01-01`), noting Jordan's execution-risk approval for clone/test/build.

## Why

Rindle could not create `acoyfellow/subpixel` from outside: the Muse GitHub App lacks repo-creation permission and its push is UTF-8-only, so the 638 B `.gz` could not move byte-identical. Spore is source, GitHub is distribution. Distribution is now one MCP call from the source, credential held by the cell, never by agents.

## What is on this branch

- `src/github-publish.mjs` — core logic, injected deps, no ambient credential access.
  - `github_sync_status` data: linked repo, last synced Spore/GitHub SHAs, drift (`in-sync | spore-ahead | github-ahead | diverged | unlinked | credential-missing`), credential kind/expiry (never the secret), last receipt.
  - `github_publish`: `dry-run | publish | sync`. Dry-run returns the exact plan (target, repo create/push, commits, bytes, file count, binary files with SHA-256, drift) with zero writes, and works with no credential configured.
  - Binary-exact push: packfile built from git-engine objects (`readGitEngineObjects`) and sent over Git Smart HTTP `git-receive-pack`; commit SHAs preserved, author/committer as recorded. Bytes never transit MCP arguments.
  - Credential vault interface, GitHub App installation model: cell stores installation id + login only (`.spore/github-vault.json` in the box workspace); app id + private key are Worker secrets (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, PKCS#8 PEM); 1-hour installation tokens minted server-side per call (RS256 JWT). Token never reaches tool results, receipts, contract log, or the Linux guest.
  - Fail-closed named codes: `CREDENTIAL_MISSING` (with `credentialCode`: `GITHUB_APP_NOT_CONFIGURED | GITHUB_INSTALLATION_MISSING | GITHUB_APP_AUTH_FAILED`), `DESCRIPTION_REQUIRED`, `VISIBILITY_CONFIRMATION_REQUIRED`, `SECRET_SUSPECTED` (paths only, values never printed), `FILE_TOO_LARGE` (>100 MB, LFS out of scope), `TARGET_NOT_EMPTY`, `GITHUB_AHEAD`, `DIVERGED`, `OWNER_AUTHORIZATION_REQUIRED` (dry-run plan attached), `TARGET_OWNER_MISMATCH`, `REPO_CREATE_FAILED`, `PUSH_FAILED`, `PUSH_VERIFY_FAILED`, `NO_TRUNK_HEAD`, `INVALID_TARGET`.
  - Idempotent: re-run at same SHA is `in-sync`, zero GitHub writes (metadata PATCH/topics PUT only when they differ). Partial failure re-runs resume (check-then-create, SHA-addressed push, post-push ref verification).
  - Drift refuse: github-ahead/diverged never silently overwritten. Owner `force: true` is the only override; crew can never force.
  - Gate: owner session executes; crew passport may dry-run/request and executes only with gate-green exact SHA (2 distinct AGREEs, `mergeGate.readyForOwner`) plus per-box `policy.autoSync` in the link record.
  - Receipt every attempt, including refusals: contract log line `github_publish verdict=… mode=… target=… spore=… github=… receipt=…`, server-stamped actor. Link record `.spore/github-link.json` `{githubRepo, branch, lastSyncedSporeSha, lastSyncedGithubSha, policy, createdAt, lastReceipt}`.
- `src/mcp.mjs` — `GITHUB_MCP_TOOLS` (`github_sync_status` readOnlyHint, `github_publish` destructiveHint false / openWorldHint true), listed only for authenticated sessions, `classifyMcpToolAction`: publish = `write`, status = `read`, crew scope checked before callback, anonymous call returns `AUTH_REQUIRED`.
- `src/index.mjs` — `onGithubSyncStatus` / `onGithubPublish` callbacks beside the crew-tool callbacks: registry record (description/visibility/labels), git-engine head + objects, vault/link files, gate check, contract-log append.
- `test/github-publish.test.mjs` — kill tests first, all passing: (1) 638 B `.gz` SHA-256 exact through the captured packfile, (2) token absent from result/receipt/log/link, (3) github-ahead + diverged refuse with zero writes, (4) idempotent second run zero writes, (5) no-app/revoked fails closed `credential-missing`, no partial repo, (6) secret block, value never printed; plus description/visibility/target-not-empty/crew-authorization, dry-run without credential, drift classifier, MCP wiring.

Reused, not duplicated: `github-sync.mjs` import + sync-back draft-PR path (import direction; its secret scanner and target parser are reused here), `git-smart-http.mjs` packfile builder, `git-commit.mjs` receive-pack body/report parser, `trunk-sync.mjs` mirror-workflow prior art (Actions-based, different mechanism).

## Honest gaps / unknowns

- **No GitHub App exists yet.** Until Jordan registers one, every real publish fails closed `CREDENTIAL_MISSING / GITHUB_APP_NOT_CONFIGURED`. That is intended, not a bug. Setup: register GitHub App (permissions: Administration write, Contents write, Metadata read — nothing else), install on the account, `wrangler secret put GITHUB_APP_ID` + `GITHUB_APP_PRIVATE_KEY` (convert key to PKCS#8), write `.spore/github-vault.json` `{"installationId": …, "login": "acoyfellow"}` in the box. No app secret ever goes through MCP arguments or chat.
- **Repo creation via installation token is unverified** against a real installation (`POST /user/repos` with Administration write). First live proof must confirm; if GitHub refuses, the code surfaces `REPO_CREATE_FAILED` and the fallback is pre-creating the empty repo (push-to-empty path already works) or OAuth fallback per spec, scope labeled honestly.
- Link/vault records live as workspace files, not DO SQLite. Installation id is not a secret, but a box reader can see it and the link record; moving both behind the registry DO is the v2 hardening.
- Pack sends all trunk objects every push (correct, SHA-preserving; cost grows with box size — spore trunk itself is the stress case, small fleet boxes are fine). Incremental pack (exclude GitHub-known objects) is an optimization, not correctness.
- Metadata PATCH/topics failures are swallowed after a verified push; next publish re-syncs them. Receipt does not claim metadata success.
- Org targets are v2 (`TARGET_OWNER_MISMATCH` in v1). LFS out of scope. Diverged resolution stays human (owner force or existing sync-back draft PR).

## Smallest live proof (after deploy + App setup)

1. `github_sync_status` on box `subpixel` → `unlinked`, credential configured.
2. `github_publish` `mode=dry-run` → plan shows create `acoyfellow/subpixel`, binary manifest with the 638 B `.gz` SHA-256.
3. `github_publish` `mode=publish` as owner → receipt with `githubSha == sporeSha`.
4. Verify on GitHub: `model/model.py.gz` is 638 B and SHA-256 equals the manifest hash.
5. Re-run `mode=sync` → `in-sync`, zero writes. File the byte-golf issue linking the GitHub file. Contract log holds every attempt.

## Deploy gate (Jordan)

Merge and deploy stop at Jordan. Rindle deploys on his go; he is the final gate.

- Deploy path: merge branch to `main` in Spore first (deploy clones `main` from Spore, not the branch), then `npm run deploy` = `node scripts/deploy-from-spore.mjs`: clones `https://spore.customer0.dev/acoyfellow/spore.git` ref `main`, `npm ci` (postinstall prepare), `npm run verify` + `test:workerd`, CAS preflight, `npx wrangler deploy` with the repo `wrangler.jsonc`. Bindings are preserved because the config in the repo declares them all (SPORE DO, SPORE_BINS R2, ARTIFACTS, ANALYTICS, AI, LOADER, BROWSER, SPORE_QUEUE + DLQ, SPORE_VEC Vectorize, SPORE_WORKFLOW, service bindings incl. GIT_ENGINE). This branch changes no bindings, no migrations, no wrangler config. Do not provision a self-deploy token for this.
- Health assert (script checks `/health` ok + `/api/spores` 3× but does **not** assert gitSha): after deploy, `curl https://spore.customer0.dev/health` must show `gitSha` == merged main SHA and a new `versionId`; then MCP `tools/list` on box `spore` shows 44 tools including both github tools, and `github_sync_status` returns `credential-missing` (until the App exists) rather than an error.
- Rollback: `npx wrangler rollback <previous-versionId>` (record current prod `versionId` before deploying), or revert the merge on Spore main and redeploy. No schema/data migration in this branch, so rollback is code-only; link/vault workspace files are inert if the tools disappear.
- Risks: verify gate inside deploy script runs the full suite (CI has been red since 2026-12-20; local baseline vs branch is the bar — see branch report); CAS preflight can refuse if prod/trunk moved; first real publish depends on the unverified App repo-creation behavior above.
