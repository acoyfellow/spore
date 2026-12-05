# Spore Engineering & Testing Contract

## Non-Negotiable Architecture Rules
1. **Zero Cloudflare Containers:** Never add `@cloudflare/sandbox` or container bindings. Pure Durable Objects (`unkernel` Linux 7.3 `aarch64`, `jit: false`, DO SQLite, Alarms, `env.LOADER`, non-Container CF bindings) only.
2. **Zero Source-Code Comments:** Never add `//` or `/* */` comments in `.js`, `.mjs`, `.ts`, `.rs`, or `.c` files (and never write literal `//` inside strings; use `'https:' + String.fromCharCode(47, 47)` when building URLs in code).
3. **Pure Effect UI:** Frontend (`site/src/`) uses pure `effect/ui` + `effect/ui/html` + Tailwind v4. No React/Preact/Vue.
4. **Lint & Architecture Gates:** Every change must pass `npm run lint` (`@cloudflare/oxlint-config`), `npm run semguard`, `npm test`, `npm run site:typecheck`, `npm run site:build`, and `guardrail publish --exit-code`.

## Mandatory 3-Part Behavioral Test Contract
Never write shallow happy-path or string-scraping tests. Every new or modified `src/` module must have tests that satisfy all three rules:

1. **Parse or Execute Generated Artifacts (No Brittle `.includes()` Scraping):**
   - Never validate generated `cloudflare.config.ts`, JSON, HTML, SQL, C, or Git packfiles by asserting exact code formatting substrings (`output.includes("bindings: {")`).
   - Instead, parse or execute the output: use `test/helpers/validate-cf-config.mjs` (backed by real `@cloudflare/config`) for `cloudflare.config.ts`, `JSON.parse` for JSON, stock `git` for packfiles, real SQLite for stores, and `env.LOADER` mocks/runtime execution for Workers.
2. **Adversarial & Fail-Closed Boundary Tests:**
   - Every security, parsing, or state boundary must include explicit negative tests: forged/expired/replayed tokens or passports, path traversal (`../`, `%2e%2e`), taint escalation, corrupt payloads, missing required inputs, and fail-closed rollback on failure.
3. **Algebraic / Round-Trip Invariants & Mutation Survival:**
   - Assert structural invariants (encode -> decode round-trip, persist -> reload parity, monotonic lattice joins, idempotence, deterministic ranking).
   - Run `/Users/jcoeyman/.local/bin/mutant` against new or modified decision logic in `src/` and kill every non-equivalent survivor before shipping.
