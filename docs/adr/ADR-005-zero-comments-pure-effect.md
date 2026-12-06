# ADR-005: Zero Source Comments & Pure Effect UI

## Status
Accepted

## Law
1. Source files (`.js`, `.mjs`, `.ts`, `.rs`, `.c`) must contain zero comments (`//` or `/* */`). Build URLs without literal `//` (`'https:' + String.fromCharCode(47, 47)`).
2. The browser UI (`site/src/`) uses pure `effect/ui` + `effect/ui/html` + Tailwind v4. Never add React, Preact, or Vue dependencies or imports.

## Enforcement
- Global Git pre-commit hook rejects added source comments.
- `scripts/check-adr-guards.mjs` rejects forbidden UI framework imports and packages.
- `.semguard/rules/no-worker-imports-in-site.dl` and `.semguard/rules/no-host-node-in-worker.dl` enforce strict Worker/UI runtime isolation.
