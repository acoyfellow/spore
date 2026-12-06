import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_MAX_STATES = 5000;

function canonicalKey(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalKey(v)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalKey(value[k])}`).join(",")}}`;
}

function checkInvariants(spec, state, config) {
  for (const [name, predicate] of Object.entries(spec.invariants)) {
    if (!predicate(state, config)) {
      return name;
    }
  }
  return null;
}

export function exploreSpec(spec, config = spec.validConfig || {}) {
  const maxStates = Number(config.maxStates || spec.maxStates || DEFAULT_MAX_STATES);
  const start = spec.init(config);
  const initViolation = checkInvariants(spec, start, config);
  if (initViolation) {
    return {
      ok: false,
      statesExplored: 1,
      transitionsExplored: 0,
      violatedInvariant: initViolation,
      counterexample: [{ action: "INIT", state: start }],
    };
  }

  const visited = new Set([canonicalKey(start)]);
  const queue = [{ state: start, trace: [] }];
  let transitionsExplored = 0;

  while (queue.length > 0 && visited.size <= maxStates) {
    const { state, trace } = queue.shift();
    const nextSteps = spec.actions(state, config);
    for (const step of nextSteps) {
      transitionsExplored += 1;
      const violation = checkInvariants(spec, step.next, config);
      if (violation) {
        return {
          ok: false,
          statesExplored: visited.size,
          transitionsExplored,
          violatedInvariant: violation,
          counterexample: [...trace, { action: step.action, state: step.next }],
        };
      }
      const key = canonicalKey(step.next);
      if (!visited.has(key)) {
        visited.add(key);
        queue.push({
          state: step.next,
          trace: [...trace, { action: step.action, state: step.next }],
        });
      }
    }
  }

  return {
    ok: true,
    statesExplored: visited.size,
    transitionsExplored,
    violatedInvariant: null,
    counterexample: [],
  };
}

export function verifyTraceAgainstSpec(spec, recordedStates, config = spec.validConfig || {}) {
  if (!Array.isArray(recordedStates) || recordedStates.length === 0) {
    return { ok: false, reason: "empty_trace", stepIndex: 0 };
  }
  for (let i = 0; i < recordedStates.length; i += 1) {
    const item = recordedStates[i];
    const violation = checkInvariants(spec, item.state, config);
    if (violation) {
      return {
        ok: false,
        reason: `invariant_violated:${violation}`,
        stepIndex: i,
        action: item.action,
        state: item.state,
      };
    }
    if (i > 0 && typeof spec.allowsTransition === "function") {
      const prev = recordedStates[i - 1].state;
      const allowed = spec.allowsTransition(prev, item.state, item.action, config);
      if (!allowed) {
        return {
          ok: false,
          reason: `illegal_transition:${item.action}`,
          stepIndex: i,
          prev,
          state: item.state,
        };
      }
    }
  }
  return { ok: true, stepsChecked: recordedStates.length };
}

export async function runAllSpecs(filterIds = null) {
  const registry = JSON.parse(fs.readFileSync(path.join(ROOT, "golden-paths.json"), "utf8"));
  const selected = filterIds && filterIds.length > 0
    ? registry.paths.filter((p) => filterIds.includes(p.id))
    : registry.paths;

  const results = [];
  let allPassed = true;

  for (const entry of selected) {
    const specAbs = path.join(ROOT, entry.spec);
    if (!fs.existsSync(specAbs)) {
      allPassed = false;
      results.push({ id: entry.id, ok: false, error: `Missing spec file: ${entry.spec}` });
      continue;
    }
    const mod = await import(pathToFileURL(specAbs).href);
    const spec = mod.default || mod.spec;
    const validRes = exploreSpec(spec, spec.validConfig);
    const brokenRes = exploreSpec(spec, spec.brokenConfig);
    const brokenCaughtExpected =
      !brokenRes.ok &&
      (!spec.expectedBrokenInvariant || brokenRes.violatedInvariant === spec.expectedBrokenInvariant);

    const ok = validRes.ok && validRes.statesExplored > 1 && brokenCaughtExpected;
    if (!ok) {
      allPassed = false;
    }
    results.push({
      id: entry.id,
      spec: entry.spec,
      ok,
      validStates: validRes.statesExplored,
      validTransitions: validRes.transitionsExplored,
      validViolation: validRes.violatedInvariant,
      brokenCaught: !brokenRes.ok,
      brokenViolation: brokenRes.violatedInvariant,
      expectedBrokenInvariant: spec.expectedBrokenInvariant || null,
    });
  }

  return { ok: allPassed, results };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const { ok, results } = await runAllSpecs(args.length > 0 ? args : null);
  for (const r of results) {
    if (r.ok) {
      console.log(
        `PASS  ${r.id.padEnd(28)} states=${String(r.validStates).padStart(4)} transitions=${String(r.validTransitions).padStart(5)} broken_caught=${r.brokenViolation}`
      );
    } else {
      console.error(
        `FAIL  ${r.id.padEnd(28)} validViolation=${r.validViolation} brokenCaught=${r.brokenCaught} brokenViolation=${r.brokenViolation} expected=${r.expectedBrokenInvariant} ${r.error || ""}`
      );
    }
  }
  if (!ok) {
    console.error("\nFix: inspect the violated invariant above and align the spec or owner implementation (ADR-003).");
    process.exit(1);
  }
}
