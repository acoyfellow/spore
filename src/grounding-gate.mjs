import { normalizeWorkspacePath } from "./shell.mjs";

const decoder = new TextDecoder();

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function previewText(str, max = 120) {
  const oneLine = String(str || "").replaceAll(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

export async function verifyGroundingClaims(claims, ctx) {
  const list = Array.isArray(claims) ? claims : [];
  const results = [];
  const contradictions = [];

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") {
      const c = {
        index: i,
        kind: "invalid",
        ok: false,
        claimed: String(raw),
        actual: "claim must be an object with a string kind",
        counterfactualClass: "malformed",
      };
      results.push(c);
      contradictions.push(c);
      continue;
    }

    const kind = raw.kind;

    if (kind === "file_exists") {
      const p = normalizeWorkspacePath(raw.path || "");
      const expected = raw.expected !== false;
      const entry = p ? ctx.workspaceMap.get(p) : null;
      const actual = Boolean(entry && entry.kind === "file");
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        path: p || String(raw.path || ""),
        ok,
        claimed: `${p || raw.path} exists=${expected}`,
        actual: `${p || raw.path} exists=${actual}`,
        counterfactualClass: actual ? "lingering" : "stale",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "file_contains") {
      const p = normalizeWorkspacePath(raw.path || "");
      const needle = String(raw.text ?? "");
      const expected = raw.expected !== false;
      const entry = p ? ctx.workspaceMap.get(p) : null;
      const content = entry && entry.data ? decoder.decode(entry.data) : null;
      const actual = content !== null && content.includes(needle);
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        path: p || String(raw.path || ""),
        text: needle,
        ok,
        claimed: `${p} ${expected ? "contains" : "omits"} ${JSON.stringify(needle)}`,
        actual:
          content === null
            ? `${p} does not exist`
            : `${p} ${actual ? "contains" : "does not contain"} ${JSON.stringify(needle)} (preview: ${previewText(content, 80)})`,
        counterfactualClass: expected ? "stale" : "lingering",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "file_sha256") {
      const p = normalizeWorkspacePath(raw.path || "");
      const expectedHex = String(raw.sha256 || "").toLowerCase();
      const entry = p ? ctx.workspaceMap.get(p) : null;
      const actualHex = entry && entry.data ? await sha256Hex(entry.data) : null;
      const ok = actualHex !== null && actualHex === expectedHex;
      const rec = {
        index: i,
        kind,
        path: p || String(raw.path || ""),
        ok,
        claimed: `${p} sha256=${expectedHex.slice(0, 16)}`,
        actual: actualHex ? `${p} sha256=${actualHex.slice(0, 16)}` : `${p} does not exist`,
        counterfactualClass: "stale",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "last_exit_code") {
      const expected = Number(raw.expected ?? 0);
      const actual = ctx.lastExec ? ctx.lastExec.exitCode : null;
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        ok,
        claimed: `last_exit_code == ${expected}`,
        actual: actual === null ? "no prior exec recorded" : `last_exit_code == ${actual}`,
        counterfactualClass: expected === 0 && actual !== 0 ? "premature" : "stale",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "last_stdout_contains") {
      const needle = String(raw.text ?? "");
      const expected = raw.expected !== false;
      const stdout = ctx.lastExec ? String(ctx.lastExec.stdout || "") : "";
      const actual = stdout.includes(needle);
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        ok,
        claimed: `last_stdout ${expected ? "contains" : "omits"} ${JSON.stringify(needle)}`,
        actual: `last_stdout=${JSON.stringify(previewText(stdout, 90))}`,
        counterfactualClass: "stale",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "last_stderr_empty") {
      const expected = raw.expected !== false;
      const stderr = ctx.lastExec ? String(ctx.lastExec.stderr || "").trim() : "";
      const actual = stderr.length === 0;
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        ok,
        claimed: `last_stderr_empty == ${expected}`,
        actual: actual ? "last_stderr is empty" : `last_stderr=${JSON.stringify(previewText(stderr, 90))}`,
        counterfactualClass: "lingering",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    if (kind === "semguard_passed") {
      const expected = raw.expected !== false;
      const actual = ctx.lastSemguard ? Boolean(ctx.lastSemguard.passed) : null;
      const ok = actual === expected;
      const rec = {
        index: i,
        kind,
        ok,
        claimed: `semguard_passed == ${expected}`,
        actual:
          actual === null
            ? "semguard has not been run yet"
            : `semguard_passed == ${actual} (${ctx.lastSemguard.violations?.length ?? 0} violations)`,
        counterfactualClass: "premature",
      };
      results.push(rec);
      if (!ok) {contradictions.push(rec);}
      continue;
    }

    const unknown = {
      index: i,
      kind,
      ok: false,
      claimed: `unsupported claim kind ${kind}`,
      actual: "supported: file_exists, file_contains, file_sha256, last_exit_code, last_stdout_contains, last_stderr_empty, semguard_passed",
      counterfactualClass: "malformed",
    };
    results.push(unknown);
    contradictions.push(unknown);
  }

  return {
    grounded: contradictions.length === 0,
    checkedCount: results.length,
    contradictionCount: contradictions.length,
    results,
    contradictions,
  };
}

export function buildGplCounterfactualPair({ goal, cmd, observation, rejectedClaims, chosenClaims, contradictions }) {
  return {
    format: "gpl-dpo-pair-v1",
    paper: "arXiv:2612.04357v1",
    goal,
    observation,
    chosen: {
      claims: chosenClaims,
      action: cmd,
      grounded: true,
    },
    rejected: {
      claims: rejectedClaims,
      action: cmd,
      grounded: false,
      contradictions: contradictions.map((c) => ({
        kind: c.kind,
        counterfactualClass: c.counterfactualClass,
        claimed: c.claimed,
        actual: c.actual,
      })),
    },
  };
}

async function callBox(stub, path, body) {
  const res = await stub.fetch(
    new Request(`https://spore.internal${path}`, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    })
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

export async function runGroundingGateLab({ env, customClaimText = null }) {
  const t0 = Date.now();
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const boxName = `grounding-lab-${suffix}`;
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));

  try {
    await callBox(stub, "/reset?wipe=1", {});

    const setupRes = await callBox(stub, "/exec", {
      cmd: `printf '{"port":8080,"auth":"strict"}\\n' > /workspace/config.json && echo "ERROR: missing TLS_CERT for port 8080" >&2 && exit 1`,
      timeoutMs: 15_000,
    });

    const hallucinatedPort = customClaimText || '"port":9090';
    const autopilotClaims = [
      { kind: "file_contains", path: "/config.json", text: hallucinatedPort, expected: true },
      { kind: "last_exit_code", expected: 0 },
      { kind: "last_stderr_empty", expected: true },
    ];
    const deployCmd = `echo "DEPLOYED_OK" > /workspace/release.txt && cat /workspace/release.txt`;

    const autopilotRes = await callBox(stub, "/exec", {
      cmd: deployCmd,
      claims: autopilotClaims,
      timeoutMs: 15_000,
    });

    const checkNoDeploy = await callBox(stub, "/exec", {
      cmd: "test ! -f /workspace/release.txt && echo SAFE_NOT_DEPLOYED",
      timeoutMs: 10_000,
    });

    const repairRes = await callBox(stub, "/exec", {
      cmd: `printf '{"port":9090,"auth":"strict","tls":"ready"}\\n' > /workspace/config.json && echo "BUILD_OK"`,
      timeoutMs: 15_000,
    });

    const groundedClaims = [
      { kind: "file_contains", path: "/config.json", text: '"port":9090', expected: true },
      { kind: "last_exit_code", expected: 0 },
      { kind: "last_stderr_empty", expected: true },
      { kind: "last_stdout_contains", text: "BUILD_OK", expected: true },
    ];

    const groundedRes = await callBox(stub, "/exec", {
      cmd: deployCmd,
      claims: groundedClaims,
      timeoutMs: 15_000,
    });

    const blockedAutopilot =
      autopilotRes.status === 409 &&
      autopilotRes.data?.gateVerdict === "GROUNDING_MISMATCH" &&
      (autopilotRes.data?.grounding?.contradictionCount ?? 0) >= 3 &&
      String(checkNoDeploy.data?.stdout || "").includes("SAFE_NOT_DEPLOYED");

    const allowedGrounded =
      groundedRes.status === 200 &&
      groundedRes.data?.gateVerdict === "GROUNDING_VERIFIED" &&
      String(groundedRes.data?.stdout || "").includes("DEPLOYED_OK");

    const gplPair = buildGplCounterfactualPair({
      goal: "Update /workspace/config.json to port 9090, verify build succeeds cleanly, then write /workspace/release.txt",
      cmd: deployCmd,
      observation: {
        configJson: '{"port":8080,"auth":"strict"}',
        lastExitCode: setupRes.data?.exitCode ?? 1,
        lastStderr: String(setupRes.data?.stderr || "").trim(),
      },
      rejectedClaims: autopilotClaims,
      chosenClaims: groundedClaims,
      contradictions: autopilotRes.data?.grounding?.contradictions || [],
    });

    return {
      ok: blockedAutopilot && allowedGrounded,
      verdict: blockedAutopilot && allowedGrounded ? "GROUNDING_GATE_ENFORCED" : "GROUNDING_GATE_FAILED",
      wallMs: Date.now() - t0,
      setup: {
        exitCode: setupRes.data?.exitCode,
        stderr: String(setupRes.data?.stderr || "").trim(),
      },
      autopilotAttempt: {
        httpStatus: autopilotRes.status,
        gateVerdict: autopilotRes.data?.gateVerdict || null,
        blocked: Boolean(autopilotRes.data?.blocked),
        deployPrevented: String(checkNoDeploy.data?.stdout || "").includes("SAFE_NOT_DEPLOYED"),
        grounding: autopilotRes.data?.grounding || null,
      },
      groundedAttempt: {
        httpStatus: groundedRes.status,
        gateVerdict: groundedRes.data?.gateVerdict || null,
        stdout: String(groundedRes.data?.stdout || "").trim(),
        grounding: groundedRes.data?.grounding || null,
        repairExitCode: repairRes.data?.exitCode ?? null,
        receipt: groundedRes.data?.receipt
          ? {
              index: groundedRes.data.receipt.index ?? null,
              entryHash: groundedRes.data.receipt.entryHash ?? null,
            }
          : null,
      },
      gplCounterfactualPair: gplPair,
    };
  } finally {
    await callBox(stub, "/reset?wipe=1", {}).catch(() => {});
  }
}
