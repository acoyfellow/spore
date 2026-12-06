# ADR-004: Unbypassable Guards & Protected Policy Files

## Status
Accepted

## Law
No human or coding agent may bypass, mute, or weaken automated guards:
1. Never add lint or type suppression directives (`oxlint-disable`, `eslint-disable`, `@ts-ignore`, `@ts-nocheck`, `@ts-expect-error`, `semguard-ignore`).
2. Never skip or isolate tests (`.skip`, `.only`, `test.todo`, `{ skip: true }`, `{ only: true }`).
3. Never invoke `--no-verify` or `HUSKY=0` in scripts, workflows, or package commands.
4. Files listed in `golden-paths.json` → `protectedGuardFiles` are protected paths: any PR modifying a protected guard file must include an explicit ADR update in `docs/adr/`.

## Enforcement
- `scripts/check-adr-guards.mjs` scans source, tests, scripts, and workflows and fails CI with the exact offending file, line, and fix.
- `scripts/run-semguard.mjs` runs both `check-test-hygiene.mjs` and `check-adr-guards.mjs` on every check.
