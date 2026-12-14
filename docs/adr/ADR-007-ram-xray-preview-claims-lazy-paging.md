# ADR-007: Outside-the-Guest RAM X-Ray, Bitproof Memory Freeze, Agent Preview Claims & 4 KB Lazy SDK Paging

## Status
Accepted

## Context
Spore executes real Linux 7.3 aarch64 workspaces (`unkernel`) and live web/mobile previews inside zero-container Cloudflare Durable Objects with direct host access to linear guest RAM (`this.vm.kernel.memory.buffer`) and bounded 4 KB R2 page stores (`BoundedR2PageStore`). To protect untrusted coding-agent runs below the syscall boundary and verify live UI previews deterministically without brittle screenshot sleeps, Spore needs two formally verified golden-path primitives:
1. **RAM X-Ray & Bitproof Memory Freeze (`src/ram-xray.mjs`):** Outside-the-guest blind RAM scanning (`<=43 KB` quantized int8 scanner + `<=8 KB` zero-multiply certified ternary Bitproof RAM guard), Guest `ps` vs Blind RAM cross-view diffing, physical 4 KB page-level IFC taint tracking (raw/base64/hex/XOR), silent Shadow-Fork Speculation on mid-confidence anomalies, sub-millisecond freeze + Ed25519 signed forensic receipt + rewind, and verified zero-FP Immune Hot-Patching.
2. **Agent Preview Claims & 4 KB Demand-Paged Lazy SDK (`src/preview-claims.mjs`, `src/lazy-sdk-pager.mjs`):** Live preview bridge exposing structured Navigation State, deterministic Animation Settling Awareness (`waitSettled`), and falsifiable UI Claims (`route_is`, `animations_settled`, `no_horizontal_overflow`, `min_touch_target`, `zero_console_errors`, `zero_duplicate_fetches`, `ram_clean`) gating `building` -> `ready_for_human` -> `killed`, paired with 4 KB symbol/function-level demand paging with full local-dev parity.

## Decision
1. Register two new golden paths in `golden-paths.json`:
   - `ram-xray-bitproof-freeze` owned by `src/ram-xray.mjs`
   - `preview-claims-lazy-sdk` owned by `src/preview-claims.mjs` and `src/lazy-sdk-pager.mjs`
2. Lock every safety and liveness invariant in three independent verification layers:
   - Declarative BFS specs (`specs/ram-xray-bitproof-freeze.spec.mjs`, `specs/preview-claims-lazy-sdk.spec.mjs`) with valid and broken configs checked by `npm run specs:check` and drift-locked in `specs/drift-lock.json`.
   - Native **Spock** specs (`specs/ram_xray_freeze.spock`, `specs/preview_claims_gate.spock`) checked by `spock test`, inductively proved by `spock prove`, and trace-checked against real JS execution logs via `spock trace --require-all-actions --require-all-fields`.
   - **Alchemy Domain** aggregates (`domain/src/RamXray/`, `domain/src/PreviewClaims/`) inductively proved with Z3 via `Verify.aggregate` and exercised via `Story.make`.
3. Seed two permanent, editable showcase Spores (`ram-xray-arena`, `peach-claims-demo`) in `src/spores/` wired through `buildLabSeedFiles()` and `SHOWCASE_PUBLIC_BOXES` so local dev and production run identically with zero Cloudflare Containers (ADR-001).

## Consequences
- `golden-paths.json` (a protected guard file under ADR-004) adds `ram-xray-bitproof-freeze` and `preview-claims-lazy-sdk` along with their specs, E2E suites, unit tests, and boundary fuzz coverage.
- Local dev (`http://127.0.0.1:8842`) and production (`https://spore.customer0.dev`) both execute and benchmark all primitives end-to-end.
