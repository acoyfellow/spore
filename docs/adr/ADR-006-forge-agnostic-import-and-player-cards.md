# ADR-006: Forge-Agnostic External Import, Git-Tag Claiming, Calm Connect UX, and X.com Player Cards

## Status
Accepted

## Context
Spore previously inferred GitHub repositories on missing `/:owner/:repo` routes and used a GitHub-specific tarball path (`codeload.github.com`) with `gh--<owner>--<repo>` box keys. That design coupled Spore to GitHub, returned HTTP `200` ghost pages on nonexistent native routes, leaked internal storage labels ("Git · Artifacts") in the repository right rail, and emitted generic static OG tags instead of per-Spore interactive cards.

## Decision
1. **Strict Namespace Split:**
   - Native Spore handles match `^[a-z0-9-]+$` and never contain dots.
   - `/:owner/:repo` resolves strictly against Spore's native registry. Missing or unauthorized private Spores return a real HTTP `404` with byte-identical responses.
   - Paths whose first segment contains a dot (`/<host.tld>/<path...>`, e.g. `/github.com/owner/repo`, `/gitlab.com/group/subgroup/repo`, `/codeberg.org/user/repo`) identify external public Git repositories.
2. **One Canonical Import Transport (Git Smart HTTP):**
   - External repositories are probed (`GET` only, never cloning on `GET`) and shallow-cloned (`POST /api/import`) via standard Git Smart HTTP (`info/refs?service=git-upload-pack` + `git-upload-pack`), keyed collision-free as `ext--<sha256-16>`.
   - SSRF checks require HTTPS and reject IP literals, credentials, custom ports, and local/internal hosts on every hop.
3. **Read-Only Unclaimed Previews & Forge-Agnostic Git-Tag Claim:**
   - Unclaimed external previews carry a 24-hour TTL, refuse writes (`git-receive-pack` and mutating `/api/*` return `403`), and display a pinned `UNCLAIMED` banner with **Fork to Spore** and **Claim with Git**.
   - Claiming issues a 128-bit single-use nonce bound to `(userSub, canonicalUrl)`. Verification performs a fresh, cache-bypassed, redirect-disabled (`redirect: "manual"`) Smart HTTP ref discovery and accepts only the exact tag `refs/tags/spore-claim-<nonce>` (never `refs/pull/*` or `refs/merge-requests/*`). Successful claim creates an independent permanent native Spore with verified provenance (`upstreamSync: "none"`).
4. **Calm Connect UX & Per-Spore X.com Player Cards:**
   - Repository right rails display passive facts only (`About`, `Live`, `Languages`). Connection actions live in the header `Connect ▾` popover (`Agent` + `Git` tabs) and MCP `instructions`.
   - Public Spores emit dynamic per-Spore OpenGraph, JSON-LD (`SoftwareSourceCode`), `twitter:card="player"`, `/og/spore/<box>.png`, and `/embed/<box>` (`Content-Security-Policy: frame-ancestors *`) so live apps and code previews run directly inside the X.com timeline.

## Consequences
- `golden-paths.json` adds the `source-import-claim` golden path (`src/source-import.mjs`, `src/player-card.mjs`, `specs/source-import-claim.spec.mjs`, `test/golden-e2e/source-import-claim.e2e.test.mjs`).
