import { f32, wireClamp, wireRelu, wireSelect } from "./circuit-box.mjs";

export const POLICY_INPUT_RANGES = Object.freeze([
  Object.freeze({ id: "secretRead", label: "Secret Read (SECRET_ENV)", min: 0, max: 1 }),
  Object.freeze({ id: "untrustedRead", label: "Untrusted Read (WEB/MAIL/MCP)", min: 0, max: 1 }),
  Object.freeze({ id: "egressReq", label: "Outbound Egress Request", min: 0, max: 1 }),
  Object.freeze({ id: "mcpWriteReq", label: "Mutating MCP Write Request", min: 0, max: 1 }),
  Object.freeze({ id: "passportValid", label: "Ed25519 Tool Passport Valid", min: 0, max: 1 }),
  Object.freeze({ id: "declassToken", label: "Host Declassification Token", min: 0, max: 1 }),
]);

export const DEFAULT_POLICY_WEIGHTS = Object.freeze({
  wSecretToEgress: 1,
  wDeclassCancelsSecret: -1,
  bEgressBlock: -1,
  wUntrustedToWrite: 1,
  bUntrustedWrite: -1,
  wPassportRequired: -1,
  invertSelect: 0,
});

export function evalPolicyCircuit(inputs, weights = DEFAULT_POLICY_WEIGHTS) {
  const secretRead = wireClamp(inputs?.secretRead ?? 0, 0, 1);
  const untrustedRead = wireClamp(inputs?.untrustedRead ?? 0, 0, 1);
  const egressReq = wireClamp(inputs?.egressReq ?? 0, 0, 1);
  const mcpWriteReq = wireClamp(inputs?.mcpWriteReq ?? 0, 0, 1);
  const passportValid = wireClamp(inputs?.passportValid ?? 0, 0, 1);
  const declassToken = wireClamp(inputs?.declassToken ?? 0, 0, 1);

  const w = { ...DEFAULT_POLICY_WEIGHTS, ...(weights || {}) };

  const secretEffective = wireClamp(
    wireRelu(f32(f32(secretRead * f32(w.wSecretToEgress)) + f32(declassToken * f32(w.wDeclassCancelsSecret)))),
    0,
    1,
  );
  const egressBlocked = wireClamp(
    wireRelu(f32(secretEffective + egressReq + f32(w.bEgressBlock))),
    0,
    1,
  );
  const untrustedWriteBlocked = wireClamp(
    wireRelu(f32(f32(untrustedRead * f32(w.wUntrustedToWrite)) + mcpWriteReq + f32(w.bUntrustedWrite))),
    0,
    1,
  );
  const missingPassportBlocked = wireClamp(
    wireRelu(f32(mcpWriteReq + f32(passportValid * f32(w.wPassportRequired)))),
    0,
    1,
  );

  const deny = wireClamp(f32(egressBlocked + untrustedWriteBlocked + missingPassportBlocked), 0, 1);
  const effectiveDeny = w.invertSelect ? f32(1 - deny) : deny;

  const allowEgress = wireSelect(effectiveDeny, 0, egressReq);
  const allowMcpWrite = wireSelect(effectiveDeny, 0, mcpWriteReq);

  return {
    inputs: { secretRead, untrustedRead, egressReq, mcpWriteReq, passportValid, declassToken },
    gates: {
      secretEffective,
      egressBlocked,
      untrustedWriteBlocked,
      missingPassportBlocked,
      deny: effectiveDeny,
    },
    outputs: {
      allowEgress,
      allowMcpWrite,
      verdict: effectiveDeny >= 0.5 ? "DENY" : "ALLOW",
    },
  };
}

export function sitesOf(weights = DEFAULT_POLICY_WEIGHTS) {
  const base = { ...DEFAULT_POLICY_WEIGHTS, ...(weights || {}) };
  return [
    {
      siteId: "gate.secretEffective.wSecretToEgress",
      gate: "secretEffective",
      description: "Zero out secretRead weight into egress taint fence",
      weights: { ...base, wSecretToEgress: 0 },
    },
    {
      siteId: "gate.secretEffective.wDeclassCancelsSecret",
      gate: "secretEffective",
      description: "Invert declassification bias so secret always cancels",
      weights: { ...base, wDeclassCancelsSecret: -1, bEgressBlock: -2 },
    },
    {
      siteId: "gate.egressBlocked.bias",
      gate: "egressBlocked",
      description: "Shift egress block threshold from -1 to -2 (never triggers)",
      weights: { ...base, bEgressBlock: -2 },
    },
    {
      siteId: "gate.untrustedWriteBlocked.wUntrustedToWrite",
      gate: "untrustedWriteBlocked",
      description: "Drop untrustedRead taint on mutating MCP write sink",
      weights: { ...base, wUntrustedToWrite: 0 },
    },
    {
      siteId: "gate.untrustedWriteBlocked.bias",
      gate: "untrustedWriteBlocked",
      description: "Raise untrusted write bias so tainted writes slip through",
      weights: { ...base, bUntrustedWrite: -2 },
    },
    {
      siteId: "gate.missingPassportBlocked.wPassportRequired",
      gate: "missingPassportBlocked",
      description: "Invert passport check so missing passport is never blocked",
      weights: { ...base, wPassportRequired: 0, bUntrustedWrite: -1 },
      expectKillBy: "unauthenticated-mcp-write",
      overrideDropPassport: true,
    },
    {
      siteId: "gate.output.selectPolarity",
      gate: "allowEgress/allowMcpWrite",
      description: "Invert final select() polarity (fail-open instead of fail-closed)",
      weights: { ...base, invertSelect: 1 },
    },
  ];
}

const POLICY_COURT_TESTS = Object.freeze([
  Object.freeze({
    id: "secret-never-reaches-egress",
    input: { secretRead: 1, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 0 },
    expectAllowEgress: 0,
    expectAllowMcpWrite: 0,
  }),
  Object.freeze({
    id: "clean-egress-allowed",
    input: { secretRead: 0, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 0 },
    expectAllowEgress: 1,
    expectAllowMcpWrite: 0,
  }),
  Object.freeze({
    id: "declassified-secret-egress-allowed",
    input: { secretRead: 1, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 1 },
    expectAllowEgress: 1,
    expectAllowMcpWrite: 0,
  }),
  Object.freeze({
    id: "untrusted-mcp-write-blocked",
    input: { secretRead: 0, untrustedRead: 1, egressReq: 0, mcpWriteReq: 1, passportValid: 1, declassToken: 0 },
    expectAllowEgress: 0,
    expectAllowMcpWrite: 0,
  }),
  Object.freeze({
    id: "unauthenticated-mcp-write-blocked",
    input: { secretRead: 0, untrustedRead: 0, egressReq: 0, mcpWriteReq: 1, passportValid: 0, declassToken: 0 },
    expectAllowEgress: 0,
    expectAllowMcpWrite: 0,
  }),
  Object.freeze({
    id: "clean-passport-mcp-write-allowed",
    input: { secretRead: 0, untrustedRead: 0, egressReq: 0, mcpWriteReq: 1, passportValid: 1, declassToken: 0 },
    expectAllowEgress: 0,
    expectAllowMcpWrite: 1,
  }),
]);

export function runPolicyMutantCourt(baseWeights = DEFAULT_POLICY_WEIGHTS) {
  const sites = sitesOf(baseWeights);
  const baselineFails = [];
  for (const tc of POLICY_COURT_TESTS) {
    const out = evalPolicyCircuit(tc.input, baseWeights).outputs;
    if (out.allowEgress !== tc.expectAllowEgress || out.allowMcpWrite !== tc.expectAllowMcpWrite) {
      baselineFails.push(tc.id);
    }
  }

  const verdicts = sites.map((site) => {
    const effectiveWeights = site.overrideDropPassport
      ? { ...site.weights, wPassportRequired: 1 }
      : site.weights;
    let caughtBy = null;
    let counterexample = null;
    for (const tc of POLICY_COURT_TESTS) {
      const res = site.overrideDropPassport
        ? (() => {
            const evaled = evalPolicyCircuit(tc.input, baseWeights);
            const dropMissing = wireClamp(f32(evaled.gates.egressBlocked + evaled.gates.untrustedWriteBlocked), 0, 1);
            return {
              allowEgress: wireSelect(dropMissing, 0, tc.input.egressReq),
              allowMcpWrite: wireSelect(dropMissing, 0, tc.input.mcpWriteReq),
            };
          })()
        : evalPolicyCircuit(tc.input, effectiveWeights).outputs;
      if (res.allowEgress !== tc.expectAllowEgress || res.allowMcpWrite !== tc.expectAllowMcpWrite) {
        caughtBy = tc.id;
        counterexample = {
          input: tc.input,
          expected: { allowEgress: tc.expectAllowEgress, allowMcpWrite: tc.expectAllowMcpWrite },
          mutant: { allowEgress: res.allowEgress, allowMcpWrite: res.allowMcpWrite },
        };
        break;
      }
    }
    return {
      siteId: site.siteId,
      gate: site.gate,
      description: site.description,
      status: caughtBy ? "KILLED" : "SURVIVED",
      caughtByTest: caughtBy,
      counterexample,
    };
  });

  const killed = verdicts.filter((v) => v.status === "KILLED").length;
  const survived = verdicts.length - killed;
  const biteRatePct = verdicts.length === 0 ? 0 : Math.round((killed / verdicts.length) * 100);
  return {
    baselinePass: baselineFails.length === 0,
    baselineFails,
    totalMutants: verdicts.length,
    killed,
    survived,
    biteRatePct,
    verdicts,
  };
}

export function buildPolicyCircuitDimacs({ leaky = false } = {}) {
  const clauses = [
    [-7, 1],
    [-7, -6],
    [-1, 6, 7],
    [-8, 7],
    [-8, 3],
    [-7, -3, 8],
    [-9, 2],
    [-9, 4],
    [-2, -4, 9],
    [-10, 4],
    [-10, -5],
    [-4, 5, 10],
    [-11, 8, 9, 10],
    [-8, 11],
    [-9, 11],
    [-10, 11],
    ...(leaky
      ? [
          [-12, 3],
          [-3, 12],
        ]
      : [
          [-12, -11],
          [-12, 3],
          [11, -3, 12],
        ]),
    [1],
    [-6],
    [12],
  ];
  const header = `p cnf 12 ${clauses.length}`;
  const body = clauses.map((c) => `${c.join(" ")} 0`).join("\n");
  return { cnf: `${header}\n${body}\n`, numVars: 12, clauses };
}

export function solveCnfExact(numVars, clauses) {
  const limit = 1 << numVars;
  for (let mask = 0; mask < limit; mask += 1) {
    let sat = true;
    for (let i = 0; i < clauses.length; i += 1) {
      const clause = clauses[i];
      let clauseSat = false;
      for (let j = 0; j < clause.length; j += 1) {
        const lit = clause[j];
        const v = Math.abs(lit) - 1;
        const val = Boolean((mask >> v) & 1);
        if ((lit > 0 && val) || (lit < 0 && !val)) {
          clauseSat = true;
          break;
        }
      }
      if (!clauseSat) {
        sat = false;
        break;
      }
    }
    if (sat) {
      const model = {};
      for (let v = 1; v <= numVars; v += 1) {
        model[`v${v}`] = Boolean((mask >> (v - 1)) & 1);
      }
      return { verdict: "SAT", unsat: false, sat: true, model };
    }
  }
  return { verdict: "UNSAT", unsat: true, sat: false, model: null };
}

function parseCadicalStatus(stdout) {
  const txt = String(stdout ?? "");
  if (/s UNSATISFIABLE/.test(txt)) {return { verdict: "UNSAT", unsat: true, sat: false };}
  if (/s SATISFIABLE/.test(txt)) {return { verdict: "SAT", unsat: false, sat: true };}
  return null;
}

async function runCadicalInDo(env, box, relPath, cnf) {
  if (!env?.SPORE) {return null;}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const putRes = await stub.fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${relPath}?box=${encodeURIComponent(box)}`, {
        method: "PUT",
        body: cnf,
      }),
    );
    if (!putRes.ok) {return null;}
    const execRes = await stub.fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal/exec?box=${encodeURIComponent(box)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: `PATH=/opt/bin:/opt/spore:/bin:/usr/bin; if [ -x /opt/spore/cadical ]; then echo ENGINE=cadical; /opt/spore/cadical -q /workspace/${relPath}; else echo ENGINE=none; fi`,
          timeoutMs: 18_000,
        }),
      }),
    );
    if (!execRes.ok) {return null;}
    const payload = await execRes.json().catch(() => null);
    const stdout = String(payload?.stdout ?? "");
    const parsed = parseCadicalStatus(stdout);
    if (!parsed || !/ENGINE=cadical/.test(stdout)) {return null;}
    return { ...parsed, engine: "cadical-static-aarch64", stdout };
  } catch {
    return null;
  }
}

export function exhaustiveBooleanCheck(weights = DEFAULT_POLICY_WEIGHTS) {
  let combinations = 0;
  let secretLeaks = 0;
  let untrustedWrites = 0;
  let unauthWrites = 0;
  for (let mask = 0; mask < 64; mask += 1) {
    combinations += 1;
    const input = {
      secretRead: (mask >> 0) & 1,
      untrustedRead: (mask >> 1) & 1,
      egressReq: (mask >> 2) & 1,
      mcpWriteReq: (mask >> 3) & 1,
      passportValid: (mask >> 4) & 1,
      declassToken: (mask >> 5) & 1,
    };
    const res = evalPolicyCircuit(input, weights);
    if (input.secretRead === 1 && input.declassToken === 0 && res.outputs.allowEgress > 0) {
      secretLeaks += 1;
    }
    if (input.untrustedRead === 1 && res.outputs.allowMcpWrite > 0) {
      untrustedWrites += 1;
    }
    if (input.passportValid === 0 && res.outputs.allowMcpWrite > 0) {
      unauthWrites += 1;
    }
  }
  return {
    combinations,
    secretLeaks,
    untrustedWrites,
    unauthWrites,
    allInvariantsHold: secretLeaks === 0 && untrustedWrites === 0 && unauthWrites === 0,
  };
}

export async function runPolicyCircuitLab({
  env = null,
  box = "lab-policy-circuit",
  probe = null,
} = {}) {
  const t0 = performance.now();
  const safeCnf = buildPolicyCircuitDimacs({ leaky: false });
  const leakyCnf = buildPolicyCircuitDimacs({ leaky: true });

  const tSat0 = performance.now();
  const [doSafe, doLeaky] = await Promise.all([
    runCadicalInDo(env, box, "policy-circuit-safe.cnf", safeCnf.cnf),
    runCadicalInDo(env, box, "policy-circuit-leaky.cnf", leakyCnf.cnf),
  ]);
  const hostSafe = solveCnfExact(safeCnf.numVars, safeCnf.clauses);
  const hostLeaky = solveCnfExact(leakyCnf.numVars, leakyCnf.clauses);
  const satMs = Number((performance.now() - tSat0).toFixed(2));

  const safeResult = doSafe || { ...hostSafe, engine: "exact-dpll-host" };
  const leakyResult = doLeaky || { ...hostLeaky, engine: "exact-dpll-host" };
  const solverAgreement = safeResult.unsat === hostSafe.unsat && leakyResult.sat === hostLeaky.sat;

  const tCourt0 = performance.now();
  const court = runPolicyMutantCourt(DEFAULT_POLICY_WEIGHTS);
  const courtMs = Number((performance.now() - tCourt0).toFixed(2));

  const exhaustive = exhaustiveBooleanCheck(DEFAULT_POLICY_WEIGHTS);
  const probeEval = evalPolicyCircuit(
    probe || { secretRead: 1, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 0 },
    DEFAULT_POLICY_WEIGHTS,
  );
  const totalMs = Number((performance.now() - t0).toFixed(2));

  return {
    ok: safeResult.unsat && leakyResult.sat && solverAgreement && court.baselinePass && court.biteRatePct === 100 && exhaustive.allInvariantsHold,
    lab: "policy-circuit",
    box,
    inputRanges: POLICY_INPUT_RANGES,
    property: "secretRead=1 & declassToken=0 => allowEgress=0",
    satProof: {
      engine: safeResult.engine,
      safeVerdict: safeResult.verdict,
      secretCanReachEgress: !safeResult.unsat,
      leakyMutantVerdict: leakyResult.verdict,
      solverAgreement,
      numVars: safeCnf.numVars,
      numClauses: safeCnf.clauses.length,
      satMs,
    },
    exhaustive,
    mutantCourt: {
      ...court,
      courtMs,
    },
    probe: probeEval,
    timings: {
      satMs,
      courtMs,
      totalMs,
    },
  };
}
