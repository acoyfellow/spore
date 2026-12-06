# ADR-003: Golden Paths Change Only With Proofs Passing

## Status
Accepted

## Law
Every golden user path in `golden-paths.json` must maintain:
1. A declarative finite-state formal spec (`specs/<id>.spec.mjs`) with both a valid config (exhaustively verified by `scripts/model-check.mjs`) and a broken config that **must** fail on its named safety invariant.
2. A drift lock entry in `specs/drift-lock.json` mapping each spec to the exact SHA-256 of its owner files. Any change to a modeled owner file requires reviewing/updating its spec, passing `npm run specs:check`, and refreshing `specs/drift-lock.json`.
3. One seeded end-to-end test (`test/golden-e2e/<id>.e2e.test.mjs`) that records real SQLite/runtime state transitions and verifies them against the formal spec.
4. Boundary fuzz coverage (`test/golden-fuzz/boundaries.fuzz.test.mjs`) proving hostile input fails closed while valid input passes.

## Enforcement
- `npm run specs:check` runs exhaustive BFS model checking on valid and broken configs.
- `npm run drift:check` blocks unaligned edits to modeled owner files in CI.
- `npm run test:affected` runs affected golden path proofs on targeted PRs and all proofs on core changes.
