# ADR-001: One Canonical Path & Zero Containers

## Status
Accepted

## Law
1. Every golden user flow in `golden-paths.json` has **one** canonical entry path and **one** authoritative state transition pipeline. Never add parallel shadow routes or fallback execution paths that bypass authorization, IFC tainting, or receipt signing.
2. Spore runs **zero Cloudflare Containers**. Never import `@cloudflare/sandbox` or declare container bindings in `wrangler.jsonc`, `cloudflare.config.ts`, `src/`, or `site/src/`.

## Enforcement
- `scripts/check-adr-guards.mjs` fails CI on any `@cloudflare/sandbox` or container binding declaration.
- `test/cell-deployer.test.mjs` and `test/rail-gate.test.mjs` assert zero-container rejection at runtime.
