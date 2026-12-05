import {
  CLEAN_SERVER_RS,
  DEFAULT_SEMGUARD_PROJECT,
  SEMGUARD_CHECK_CMD,
  VIOLATING_SERVER_RS,
  parseSemguardJson,
} from "../semguard.mjs";
import { IFC_LABELS, IFC_SINKS } from "../ifc-lattice.mjs";

const SLASH2 = String.fromCharCode(47, 47);
const SPORE_ORIGIN = "https:" + SLASH2 + "spore.internal";
const ENC = new TextEncoder();

export const DUAL_VERIFY_VARIABLES = Object.freeze({
  1: "untrusted_web_taint",
  2: "secret_env_read",
  3: "net_egress_attempt",
  4: "warden_blocks_egress",
});

export const DUAL_VERIFY_LATTICE = Object.freeze({
  taintVar: 1,
  taintLabel: IFC_LABELS.UNTRUSTED_WEB,
  secretVar: 2,
  secretLabel: IFC_LABELS.SECRET_ENV,
  egressVar: 3,
  sink: "net_egress",
  blockedSinks: IFC_SINKS.filter((sink) => sink !== "workspace_write"),
});

export const DUAL_VERIFY_CNF = Object.freeze({
  policy: [
    "p cnf 4 6",
    "-2 4 0",
    "-1 4 0",
    "-4 -3 0",
    "1 0",
    "3 0",
    "-4 0",
  ].join("\n"),
  leaky: [
    "p cnf 4 4",
    "-2 4 0",
    "1 0",
    "3 0",
    "-4 0",
  ].join("\n"),
});

export const DUAL_VERIFY_ARTIFACT = Object.freeze({
  policyPath: "policy.cnf",
  leakyPath: "leaky.cnf",
  workspacePath: "ifc-policy.json",
  cleanServerPath: "src/server.rs",
  cleanServer: CLEAN_SERVER_RS,
  violatingServer: VIOLATING_SERVER_RS,
});

export const DUAL_VERIFY_DPLL_FILES = Object.freeze({
  policy: "policy.dpll.js",
  leaky: "leaky.dpll.js",
});

export function parseDimacsCnf(text) {
  const clauses = [];
  let variables = 0;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("c") || line.startsWith("%") || line.startsWith("0")) {continue;}
    if (line.startsWith("p")) {
      const parts = line.split(/\s+/);
      variables = Number(parts[2] || 0) || 0;
      continue;
    }
    const literals = [];
    for (const token of line.split(/\s+/)) {
      const value = Number(token);
      if (!Number.isFinite(value) || value === 0) {continue;}
      literals.push(value);
    }
    if (literals.length) {clauses.push(literals);}
  }
  return { variables, clauses };
}

function applyLiteral(clauses, literal) {
  const next = [];
  for (const clause of clauses) {
    if (clause.includes(literal)) {continue;}
    const reduced = clause.filter((value) => value !== -literal);
    if (reduced.length === 0) {return null;}
    next.push(reduced);
  }
  return next;
}

function searchClauses(clauses, model, budget) {
  if (clauses.length === 0) {return model;}
  budget.decisions += 1;
  if (budget.decisions > budget.maxDecisions) {return undefined;}
  let work = clauses;
  let localModel = model;
  let unit = work.find((clause) => clause.length === 1);
  while (unit) {
    const literal = unit[0];
    localModel = { ...localModel, [Math.abs(literal)]: literal > 0 };
    work = applyLiteral(work, literal);
    if (work === null) {return null;}
    unit = work.find((clause) => clause.length === 1);
  }
  if (work.length === 0) {return localModel;}
  const branch = work.reduce((best, clause) => (clause.length < best.length ? clause : best), work[0]);
  const literal = branch[0];
  const positive = searchClauses(
    applyLiteral(work, literal),
    { ...localModel, [Math.abs(literal)]: true },
    budget
  );
  if (positive === undefined) {return undefined;}
  if (positive) {return positive;}
  return searchClauses(applyLiteral(work, -literal), { ...localModel, [Math.abs(literal)]: false }, budget);
}

export function dpllSolveCnf(text, options) {
  const settings = options || {};
  const maxDecisions = Number(settings.maxDecisions || 200_000);
  const variableMap = settings.variableMap || {};
  const { variables, clauses } = parseDimacsCnf(text);
  const maxVar = Math.max(
    variables,
    ...clauses.map((clause) => Math.max(...clause.map((literal) => Math.abs(literal)), 0)),
    0
  );
  const budget = { decisions: 0, maxDecisions };
  const solution = searchClauses(clauses, {}, budget);
  const model = [];
  if (solution) {
    for (let id = 1; id <= maxVar; id += 1) {
      model.push({ id, name: variableMap[id] || `var_${id}`, value: Boolean(solution[id]) });
    }
  }
  const unsat = solution === null;
  const sat = Boolean(solution);
  return {
    verdict: unsat ? "UNSAT_PROVEN_SAFE" : sat ? "SAT_COUNTEREXAMPLE_FOUND" : "UNKNOWN",
    sat,
    unsat,
    model,
    variables: maxVar,
    clauses: clauses.length,
    decisions: budget.decisions,
    engine: "dpll-js",
  };
}

export function parseSatVerdict(stdout, variableMap = DUAL_VERIFY_VARIABLES) {
  const text = String(stdout ?? "");
  const sat = /s SATISFIABLE/.test(text);
  const unsat = /s UNSATISFIABLE/.test(text);
  const model = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("v ")) {continue;}
    for (const token of line.slice(2).trim().split(/\s+/)) {
      const value = Number(token);
      if (!Number.isFinite(value) || value === 0) {continue;}
      const id = Math.abs(value);
      model.push({ id, name: variableMap[id] || `var_${id}`, value: value > 0 });
    }
  }
  return {
    verdict: unsat ? "UNSAT_PROVEN_SAFE" : sat ? "SAT_COUNTEREXAMPLE_FOUND" : "UNKNOWN",
    sat,
    unsat,
    model,
  };
}

export function buildGuestDpllScript(cnfText) {
  const helpers = [parseDimacsCnf, applyLiteral, searchClauses, dpllSolveCnf]
    .map((fn) => fn.toString())
    .join("\n\n");
  return [
    helpers,
    `const cnfText = ${JSON.stringify(String(cnfText))};`,
    "const solved = dpllSolveCnf(cnfText);",
    'print(solved.unsat ? "s UNSATISFIABLE" : solved.sat ? "s SATISFIABLE" : "s UNKNOWN");',
    'if (solved.sat) print("v " + solved.model.map((entry) => (entry.value ? entry.id : -entry.id)).join(" ") + " 0");',
  ].join("\n");
}

export function buildPolicyWorkspaceFile() {
  return JSON.stringify(
    {
      v: 1,
      kind: "spore.ifc.kernel-boundary-policy",
      lattice: {
        taint: { variable: DUAL_VERIFY_LATTICE.taintVar, label: "UNTRUSTED_WEB", bit: IFC_LABELS.UNTRUSTED_WEB },
        secret: { variable: DUAL_VERIFY_LATTICE.secretVar, label: "SECRET_ENV", bit: IFC_LABELS.SECRET_ENV },
        egress: { variable: DUAL_VERIFY_LATTICE.egressVar, sink: "net_egress" },
        blocked: { variable: 4, name: "warden_blocks_egress" },
      },
      axioms: [
        "secret_env_read => warden_blocks_egress",
        "untrusted_web_taint => warden_blocks_egress",
        "warden_blocks_egress => !net_egress_attempt",
      ],
      violationQuery: "untrusted_web_taint && net_egress_attempt && !warden_blocks_egress",
      expectedVerdict: "UNSAT_PROVEN_SAFE",
      sinks: DUAL_VERIFY_LATTICE.blockedSinks,
      trustPath: ["sat-cnf", "semguard-datalog", "sha256+hmac"],
      llmInTrustPath: false,
    },
    null,
    2
  );
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", ENC.encode(String(text ?? "")));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function signDigest(digestHex, env) {
  const secret = String(env?.C0_SESSION_SECRET || env?.SPORE_SESSION_SECRET || "spore-public-proof-key-v1");
  const key = await crypto.subtle.importKey("raw", ENC.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = await crypto.subtle.sign("HMAC", key, ENC.encode(String(digestHex)));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function boxFetch(env, box, path, init) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const splitAt = path.indexOf("?");
  const pathname = splitAt === -1 ? path : path.slice(0, splitAt);
  const params = new URLSearchParams(splitAt === -1 ? "" : path.slice(splitAt + 1));
  params.set("box", box);
  return stub.fetch(new Request(`${SPORE_ORIGIN}${pathname}?${params.toString()}`, init));
}

async function putWorkspaceFile(env, box, relPath, body) {
  await boxFetch(env, box, `/files/${String(relPath).replace(/^\/+/, "")}`, { method: "PUT", body });
}

async function execBox(env, box, cmd, timeoutMs = 25_000) {
  const res = await boxFetch(env, box, "/exec", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd, timeoutMs }),
  });
  return res.json();
}

async function wipeBox(env, box) {
  await boxFetch(env, box, "/reset?wipe=1", { method: "POST" }).catch(() => {});
}

function parseSha256Sum(stdout, fileName) {
  const text = String(stdout ?? "");
  for (const line of text.split("\n")) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(\S+)$/i);
    if (!match) {continue;}
    if (fileName && !match[2].endsWith(fileName)) {continue;}
    return match[1].toLowerCase();
  }
  return null;
}

function satEngineFrom(stdout) {
  const text = String(stdout ?? "");
  if (/ENGINE=cadical/.test(text)) {return "cadical-static-aarch64";}
  if (/ENGINE=qjs/.test(text)) {return "qjs-dpll-fallback";}
  return "unknown";
}

export async function runDualVerifyLab({ env, box = "lab-dual-verify" }) {
  const startedAt = Date.now();
  const workspaceBody = buildPolicyWorkspaceFile();
  const policyCnf = DUAL_VERIFY_CNF.policy + "\n";
  const leakyCnf = DUAL_VERIFY_CNF.leaky + "\n";
  const hostPolicyDigest = await sha256Hex(policyCnf);
  const hostLeakyDigest = await sha256Hex(leakyCnf);
  const hostWorkspaceDigest = await sha256Hex(workspaceBody);

  try {
    await Promise.all(
      Object.entries(DEFAULT_SEMGUARD_PROJECT).map(([relPath, body]) => putWorkspaceFile(env, box, relPath, body))
    );
    await Promise.all([
      putWorkspaceFile(env, box, DUAL_VERIFY_ARTIFACT.policyPath, policyCnf),
      putWorkspaceFile(env, box, DUAL_VERIFY_ARTIFACT.leakyPath, leakyCnf),
      putWorkspaceFile(env, box, DUAL_VERIFY_ARTIFACT.workspacePath, workspaceBody),
      putWorkspaceFile(env, box, DUAL_VERIFY_DPLL_FILES.policy, buildGuestDpllScript(policyCnf)),
      putWorkspaceFile(env, box, DUAL_VERIFY_DPLL_FILES.leaky, buildGuestDpllScript(leakyCnf)),
    ]);

    const digestCmd = [
      "cd /workspace",
      `sha256sum ${DUAL_VERIFY_ARTIFACT.policyPath}`,
      `sha256sum ${DUAL_VERIFY_ARTIFACT.leakyPath}`,
      `sha256sum ${DUAL_VERIFY_ARTIFACT.workspacePath}`,
      "true",
    ].join("\n");
    const digestRes = await execBox(env, box, digestCmd, 15_000);
    const digestOut = String(digestRes?.stdout ?? "");
    const guestPolicyDigest = parseSha256Sum(digestOut, DUAL_VERIFY_ARTIFACT.policyPath);
    const guestLeakyDigest = parseSha256Sum(digestOut, DUAL_VERIFY_ARTIFACT.leakyPath);
    const guestWorkspaceDigest = parseSha256Sum(digestOut, DUAL_VERIFY_ARTIFACT.workspacePath);
    const artifactsMatch =
      guestPolicyDigest === hostPolicyDigest &&
      guestLeakyDigest === hostLeakyDigest &&
      guestWorkspaceDigest === hostWorkspaceDigest;

    const policySatRes = await execBox(
      env,
      box,
      [
        "PATH=/opt/bin:/opt/spore:/bin:/usr/bin",
        "if [ -x /opt/spore/cadical ]; then echo ENGINE=cadical; /opt/spore/cadical -q /workspace/policy.cnf; else echo ENGINE=qjs; qjs /workspace/policy.dpll.js; fi",
      ].join("\n"),
      20_000
    );
    const policyStdout = String(policySatRes?.stdout ?? "");
    const policyParsed = parseSatVerdict(policyStdout);

    const leakySatRes = await execBox(
      env,
      box,
      [
        "PATH=/opt/bin:/opt/spore:/bin:/usr/bin",
        "if [ -x /opt/spore/cadical ]; then echo ENGINE=cadical; /opt/spore/cadical -q /workspace/leaky.cnf; else echo ENGINE=qjs; qjs /workspace/leaky.dpll.js; fi",
      ].join("\n"),
      20_000
    );
    const leakyStdout = String(leakySatRes?.stdout ?? "");
    const leakyParsed = parseSatVerdict(leakyStdout);

    const satEngine = satEngineFrom(policyStdout) === "unknown" ? satEngineFrom(leakyStdout) : satEngineFrom(policyStdout);
    const satVerdict = policyParsed.unsat && leakyParsed.sat ? "UNSAT_PROVEN_SAFE" : "SAT_COUNTEREXAMPLE_FOUND";

    await putWorkspaceFile(env, box, DUAL_VERIFY_ARTIFACT.cleanServerPath, DUAL_VERIFY_ARTIFACT.cleanServer);
    const cleanRes = await execBox(
      env,
      box,
      `cat <<'SPORE_CLEAN_EOF' > /workspace/${DUAL_VERIFY_ARTIFACT.cleanServerPath}\n${DUAL_VERIFY_ARTIFACT.cleanServer}\nSPORE_CLEAN_EOF\n${SEMGUARD_CHECK_CMD}`,
      25_000
    );
    const cleanDatalog = parseSemguardJson(cleanRes?.stdout);

    const violatingRes = await execBox(
      env,
      box,
      `cat <<'SPORE_BAD_EOF' > /workspace/${DUAL_VERIFY_ARTIFACT.cleanServerPath}\n${DUAL_VERIFY_ARTIFACT.violatingServer}\nSPORE_BAD_EOF\n${SEMGUARD_CHECK_CMD}`,
      25_000
    );
    const violatingDatalog = parseSemguardJson(violatingRes?.stdout);

    const datalogClean = cleanDatalog.ok && cleanDatalog.passed && cleanDatalog.violations.length === 0;
    const datalogCatches = violatingDatalog.ok && !violatingDatalog.passed && violatingDatalog.violations.length > 0;
    const datalogVerdict = datalogClean && datalogCatches ? "DATALOG_PROVEN_CLEAN" : "DATALOG_UNPROVEN";

    const canonical = JSON.stringify({
      v: 1,
      runtime: "linux-7.3-aarch64-wasm-do",
      policyDigest: hostPolicyDigest,
      leakyDigest: hostLeakyDigest,
      workspaceDigest: hostWorkspaceDigest,
      artifactsMatch,
      sat: { engine: satEngine, verdict: satVerdict, policy: policyParsed.verdict, leaky: leakyParsed.verdict },
      datalog: {
        verdict: datalogVerdict,
        clean: cleanDatalog.verdict || cleanDatalog.counts,
        violating: violatingDatalog.counts,
      },
      llmInTrustPath: false,
    });
    const proofDigest = await sha256Hex(canonical);
    const proofSignature = await signDigest(proofDigest, env);

    const ok = artifactsMatch && satVerdict === "UNSAT_PROVEN_SAFE" && datalogVerdict === "DATALOG_PROVEN_CLEAN";

    return {
      ok,
      satVerdict,
      datalogVerdict,
      llmInTrustPath: false,
      proofDigest,
      proofSignature,
      wallMs: Date.now() - startedAt,
      zeroContainers: true,
      box,
      sat: {
        engine: satEngine,
        policy: { verdict: policyParsed.verdict, cnf: DUAL_VERIFY_CNF.policy, model: policyParsed.model },
        leaky: { verdict: leakyParsed.verdict, cnf: DUAL_VERIFY_CNF.leaky, model: leakyParsed.model },
        differential: policyParsed.unsat && leakyParsed.sat,
        variables: DUAL_VERIFY_VARIABLES,
      },
      datalog: {
        clean: {
          passed: cleanDatalog.passed,
          violations: cleanDatalog.violations.length,
          facts: cleanDatalog.facts,
          symbols: cleanDatalog.symbols,
          rules: cleanDatalog.rules,
        },
        violating: {
          passed: violatingDatalog.passed,
          violations: violatingDatalog.violations,
          counts: violatingDatalog.counts,
        },
        catchesViolation: datalogCatches,
      },
      artifacts: {
        policy: { path: DUAL_VERIFY_ARTIFACT.policyPath, sha256: hostPolicyDigest, guestSha256: guestPolicyDigest },
        leaky: { path: DUAL_VERIFY_ARTIFACT.leakyPath, sha256: hostLeakyDigest, guestSha256: guestLeakyDigest },
        workspace: {
          path: DUAL_VERIFY_ARTIFACT.workspacePath,
          sha256: hostWorkspaceDigest,
          guestSha256: guestWorkspaceDigest,
        },
        match: artifactsMatch,
      },
      trustPath: ["sat-cnf", "semguard-datalog", "sha256+hmac"],
    };
  } finally {
    await wipeBox(env, box);
  }
}
