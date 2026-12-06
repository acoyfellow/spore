# ADR-002: One Owner Per Core Concept

## Status
Accepted

## Law
Shared primitives used by golden user paths have **one** canonical owner in `src/core/primitives.mjs`:
- `sha256Hex` / `bytesToHex`
- `canonicalizeJsonValue` / `canonicalJsonString`
- `sanitizeBoxName` / `sanitizeRegistryBoxName`
- `normalizeWorkspacePath`

Golden-path owner files must import these primitives from `src/core/primitives.mjs` and must never re-declare local copies.

## Enforcement
- `scripts/check-adr-guards.mjs` rejects duplicate declarations of canonical primitives in golden-path owner files.
- `.semguard/rules/core-layer-boundary.dl` enforces that `src/core/` never imports front doors or `src/index.mjs`.
