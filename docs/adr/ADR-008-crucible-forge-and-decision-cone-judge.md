# ADR-008: Crucible Custom Hypothesis Spin, Live Forge Materializer, and Decision-Cone Judge (arXiv:2612.19660v1)

## Status
Accepted

## Context
Live dogfooding of `https://spore.customer0.dev/api/crucible/*` exposed three concrete friction seams:
1. `POST /api/crucible/spin` rejected custom engineering hypotheses (only accepting `arxiv:*`, `archive:*`, or existing ledger slugs).
2. `POST /api/crucible/spin` stopped at a static boilerplate blueprint with no API to materialize an editable, runnable C99 workspace inside a `SPORE` Durable Object.
3. `scoreSporePressure()` misrouted agent safety-judge papers (such as `arXiv:2612.19660v1`, *"Decision Models as Safety Judges for LLM Agents"*) away from the `kw_warden` syscall taint fence primitive because `safety`, `judge`, `guard`, and `exfil` were absent from the `X` security axis.

At the same time, Multi-SWE-bench TS runs exposed the Day-One **False-Green Early-Abort** failure mode: a shallow fast-proxy judge that approves candidates on targeted test pass alone aborts valid sibling trajectories on false greens and leaks tainted external sinks.

## Decision
1. Add a new golden path `crucible-forge-decision-cone` in `golden-paths.json` owned by `src/crucible.mjs` and `src/spores/judge-seed-files.mjs`.
2. Extend `POST /api/crucible/spin` to accept custom hypotheses (`{ title, hypothesis, control?, treatment?, winCriterion? }` or `source: "custom:<slug>"`) while continuing to fail closed (`400`) on malformed inputs.
3. Add `POST /api/crucible/forge` to synthesize and seed real editable C99 workspace files (`main.c`, `run.sh`, `crucible.json`, `TRIAGE.md`) into the target `SPORE` Durable Object (failing closed with `500` when `SPORE` is unavailable).
4. Add Crucible #5 `JUDGE` (`arXiv:2612.19660v1`) with real editable C99 seed files (`src/spores/judge-seed-files.mjs`), `POST /api/crucible/judge/run`, `ensureLabSeedFiles()` auto-backfill, and a pure runtime decision-cone evaluator (`evaluateDecisionConeCase` / `runDecisionConeSuite`).
5. Lock the behavioral and data invariants with:
   - Spock protocol model `specs/crucible_judge.spock` (positive model + two negative bug models) and live runtime trace conformance (`test/spock-crucible-judge.test.mjs`).
   - Alchemy Domain Z3 inductive proofs in `domain/src/CrucibleJudge/` and `domain/test/SporeCrucibleJudge.test.ts`.
   - BFS model spec `specs/crucible-forge.spec.mjs` and golden E2E suite `test/golden-e2e/crucible-forge.e2e.test.mjs`, locked in `specs/drift-lock.json`.

## Consequences
- Any research paper or internal engineering hypothesis can be spun, forged into an editable 64 MiB Linux DO workspace, and verified against a control policy.
- False-green early aborts and external taint exfiltration bypasses are formally ruled out across Spock, Alchemy Domain Z3 proofs, and live C99 execution.
