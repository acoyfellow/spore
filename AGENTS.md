# Spore Agent Guide

Follow the golden path. Every architectural law is enforced in code, lint, specs, and CI.

## What Done Looks Like
A change is done only when:
1. `npm run lint` (`@cloudflare/oxlint-config`) passes with 0 errors.
2. `npm run guards` passes (ADRs 001–005, zero suppressions, zero skipped tests, protected guard checks).
3. `npm run specs:check` passes (every formal spec passes its valid config and catches its broken config).
4. `npm run drift:check` passes (every changed golden-path owner file has its spec reviewed and `specs/drift-lock.json` updated).
5. `npm run semguard` passes (Datalog layer rules + test hygiene + ADR guards).
6. `npm run test:affected` (or full `npm test && npm run test:golden`) passes, plus `npm run site:typecheck && npm run site:build`.
7. `guardrail publish --exit-code` passes.

## Golden Path Registry
Single source of truth: [`golden-paths.json`](./golden-paths.json).

| Path ID | Owner Files | Formal Spec | Seeded E2E |
| :--- | :--- | :--- | :--- |
| `auth-session` | `src/auth.mjs` | `specs/auth-session.spec.mjs` | `test/golden-e2e/auth-session.e2e.test.mjs` |
| `box-rbac-registry` | `src/box-registry.mjs` | `specs/box-rbac-registry.spec.mjs` | `test/golden-e2e/box-rbac-registry.e2e.test.mjs` |
| `workspace-core-loop` | `src/workspace-store.mjs`, `src/shell.mjs`, `src/mcp.mjs` | `specs/workspace-core-loop.spec.mjs` | `test/golden-e2e/workspace-core-loop.e2e.test.mjs` |
| `git-smart-http` | `src/git-smart-http.mjs` | `specs/git-smart-http.spec.mjs` | `test/golden-e2e/git-smart-http.e2e.test.mjs` |
| `security-ifc-verified-run` | `src/verified-run.mjs`, `src/ifc-lattice.mjs`, `src/bitproof-model.mjs`, `src/receipt-chain.mjs`, `src/net-proxy.mjs`, `src/kw-warden-host.mjs` | `specs/security-ifc-verified-run.spec.mjs` | `test/golden-e2e/security-ifc-verified-run.e2e.test.mjs` |
| `rail-deploy-gate` | `src/rail-gate.mjs`, `src/rail-triad.mjs`, `src/box-preview.mjs`, `src/hot-reload.mjs` | `specs/rail-deploy-gate.spec.mjs` | `test/golden-e2e/rail-deploy-gate.e2e.test.mjs` |
| `community-explore-profile` | `src/community.mjs`, `site/src/spores/stage-community.ts`, `site/src/spores/stage-profile.ts`, `site/src/spores/stage-repo.ts` | `specs/community-explore-profile.spec.mjs` | `test/golden-e2e/community-explore-profile.e2e.test.mjs` |
| `cell-onboarding-admin` | `src/cell/deployer.mjs`, `src/cell/proxy.mjs`, `src/admin.mjs` | `specs/cell-onboarding-admin.spec.mjs` | `test/golden-e2e/cell-onboarding-admin.e2e.test.mjs` |

Boundary fuzz suite: `test/golden-fuzz/boundaries.fuzz.test.mjs`.
Core primitive owner: `src/core/primitives.mjs`.

## Commands
- `npm run test:affected` — fast path-scoped run (only touched golden paths, full on core changes, instant on non-golden edits)
- `npm run specs:check` — exhaustive BFS model checker on all specs (valid + broken configs)
- `npm run drift:check` / `npm run drift:update` — verify or refresh `specs/drift-lock.json` after updating a spec
- `npm run guards` — enforce all ADRs, ban suppressions/skips/bypasses, protect guard configs
- `npm run verify` — full local verification gate before pushing

## Laws (ADRs)
- [`docs/adr/ADR-001-one-canonical-path.md`](./docs/adr/ADR-001-one-canonical-path.md) — One canonical path & zero Cloudflare Containers
- [`docs/adr/ADR-002-one-owner-per-concept.md`](./docs/adr/ADR-002-one-owner-per-concept.md) — One owner per core primitive (`src/core/primitives.mjs`)
- [`docs/adr/ADR-003-golden-path-proof-gate.md`](./docs/adr/ADR-003-golden-path-proof-gate.md) — Golden paths change only with formal specs, drift lock, E2E & fuzz passing
- [`docs/adr/ADR-004-unbypassable-guards.md`](./docs/adr/ADR-004-unbypassable-guards.md) — Unbypassable guards & protected policy files
- [`docs/adr/ADR-005-zero-comments-pure-effect.md`](./docs/adr/ADR-005-zero-comments-pure-effect.md) — Zero source comments & pure `effect/ui` frontend
