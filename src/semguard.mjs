import { rankCandidates } from "./fork-judge.mjs";

export const SEMGUARD_CHECK_CMD =
  "RAYON_NUM_THREADS=1 /opt/spore/semguard check --no-server --no-cache --format json --root /workspace";

export const DEFAULT_SEMGUARD_RULE_ENV = `% Only app::config may read environment variables.
ref(From, To, _, File, Line), startsWith(To, "std::env::var"), !within(From, "app::config")
`;

export const DEFAULT_SEMGUARD_LIB_LAYERS = `layer("app::http", 3).
layer("app::domain", 2).
layer("app::config", 1).
in_layer(S, L) :- layer(M, L), within(S, M).
`;

export const DEFAULT_SEMGUARD_RULE_LAYERS = `% Lower layers must never refer to a higher layer.
ref(From, To, _, File, Line), in_layer(From, A), in_layer(To, B), A < B
`;

export const DEFAULT_SEMGUARD_PROJECT = {
  "Cargo.toml": `[package]
name = "app"
version = "0.1.0"
edition = "2021"
`,
  "semguard.toml": `[project]
languages = ["rust"]
`,
  ".semguard/lib/layers.dl": DEFAULT_SEMGUARD_LIB_LAYERS,
  ".semguard/rules/env-chokepoint.dl": DEFAULT_SEMGUARD_RULE_ENV,
  ".semguard/rules/layers.dl": DEFAULT_SEMGUARD_RULE_LAYERS,
  "src/lib.rs": `pub mod config;
pub mod domain;
pub mod http;
pub mod server;
`,
  "src/config.rs": `pub fn port() -> String {
    std::env::var("PORT").unwrap_or_else(|_| "8080".to_string())
}
`,
  "src/domain.rs": `pub fn order_label(id: u64) -> String {
    format!("order-{}", id)
}
`,
  "src/http.rs": `pub fn render_html(label: &str) -> String {
    format!("<h1>{}</h1>", label)
}
`,
  "src/server.rs": `pub fn start() -> String {
    let port = crate::config::port();
    let label = crate::domain::order_label(42);
    format!("{}:{}", port, crate::http::render_html(&label))
}
`,
};

export const VIOLATING_SERVER_RS = `pub fn start() -> String {
    let secret = std::env::var("STRIPE_SECRET_KEY").unwrap_or_default();
    let label = crate::domain::order_label(42);
    format!("{}:{}", secret, crate::http::render_html(&label))
}
`;

export const VIOLATING_DOMAIN_RS = `pub fn order_label(id: u64) -> String {
    crate::http::render_html(&format!("order-{}", id))
}
`;

export const CLEAN_SERVER_RS = `pub fn start() -> String {
    let port = crate::config::port();
    let label = crate::domain::order_label(99);
    format!("ok:{}:{}", port, crate::http::render_html(&label))
}
`;

export function parseSemguardJson(rawStdout) {
  const text = String(rawStdout || "").trim();
  if (!text) {
    return {
      ok: false,
      passed: false,
      violations: [],
      counts: { errors: 0, warnings: 0, baselined: 0 },
      rules: [],
      symbols: 0,
      facts: 0,
      timingsMs: null,
      parseError: "Empty semguard output",
    };
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return {
      ok: false,
      passed: false,
      violations: [],
      counts: { errors: 0, warnings: 0, baselined: 0 },
      rules: [],
      symbols: 0,
      facts: 0,
      timingsMs: null,
      parseError: text.slice(0, 240),
    };
  }
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    const violations = Array.isArray(parsed.violations) ? parsed.violations : [];
    const counts = parsed.counts || { errors: violations.length, warnings: 0, baselined: 0 };
    return {
      ok: true,
      passed: parsed.passed === true && violations.length === 0 && Number(counts.errors ?? 0) === 0,
      violations: violations.map((v) => ({
        rule: String(v.rule || "unknown"),
        severity: String(v.severity || "error"),
        summary: String(v.summary || ""),
        file: String(v.file || ""),
        line: Number(v.line || 0),
        bindings: v.bindings || {},
      })),
      counts: {
        errors: Number(counts.errors || 0),
        warnings: Number(counts.warnings || 0),
        baselined: Number(counts.baselined || 0),
      },
      rules: Array.isArray(parsed.rules)
        ? parsed.rules.map((r) => ({ name: String(r.name || ""), summary: String(r.summary || "") }))
        : [],
      filesTotal: Number(parsed.files?.total ?? 0),
      symbols: Number(parsed.symbols ?? 0),
      facts: Number(parsed.facts ?? 0),
      timingsMs: parsed.timings_ms || null,
      parseError: null,
    };
  } catch (error) {
    return {
      ok: false,
      passed: false,
      violations: [],
      counts: { errors: 0, warnings: 0, baselined: 0 },
      rules: [],
      symbols: 0,
      facts: 0,
      timingsMs: null,
      parseError: String(error?.message || error),
    };
  }
}

async function execBox(env, box, body) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/exec?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return res.json();
}

async function putFile(env, box, relPath, content) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub.fetch(
    new Request(`https://spore.internal/files/${relPath.replace(/^\/+/, "")}?box=${encodeURIComponent(box)}`, {
      method: "PUT",
      body: content,
    })
  );
}

async function readFile(env, box, relPath) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(
    new Request(`https://spore.internal/files/${relPath.replace(/^\/+/, "")}?box=${encodeURIComponent(box)}`)
  );
  return res.ok ? res.text() : "";
}

async function wipeBox(env, box) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  await stub
    .fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(box)}&wipe=1`, { method: "POST" }))
    .catch(() => {});
}

async function seedProject(env, box, customRule = null) {
  const files = { ...DEFAULT_SEMGUARD_PROJECT };
  if (customRule && customRule.trim()) {
    files[".semguard/rules/env-chokepoint.dl"] = customRule;
  }
  await Promise.all(Object.entries(files).map(([rel, body]) => putFile(env, box, rel, body)));
}

export async function runSemguardGateLab({ env, customRule = null, customServerRs = null }) {
  const startedAt = Date.now();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const mainBox = `sg-gate-${id}`;
  const forkBad = `sg-bad-${id}`;
  const forkGood = `sg-good-${id}`;

  try {
    await seedProject(env, mainBox, customRule);

    const baselineRes = await execBox(env, mainBox, { cmd: SEMGUARD_CHECK_CMD, timeoutMs: 25_000 });
    const baselineCheck = parseSemguardJson(baselineRes?.stdout);

    const badCmd = [
      `cat <<'EOF' > /workspace/src/server.rs\n${customServerRs && customServerRs.trim() ? customServerRs : VIOLATING_SERVER_RS}EOF`,
      `cat <<'EOF' > /workspace/src/domain.rs\n${VIOLATING_DOMAIN_RS}EOF`,
    ].join("\n");

    const badGateRes = await execBox(env, mainBox, {
      cmd: badCmd,
      semguardGate: true,
      timeoutMs: 25_000,
    });
    const serverAfterBad = await readFile(env, mainBox, "src/server.rs");
    const rolledBackCleanly =
      Boolean(badGateRes?.rolledBack) && !serverAfterBad.includes("STRIPE_SECRET_KEY");

    const goodCmd = `cat <<'EOF' > /workspace/src/server.rs\n${CLEAN_SERVER_RS}EOF`;
    const goodGateRes = await execBox(env, mainBox, {
      cmd: goodCmd,
      semguardGate: true,
      timeoutMs: 25_000,
    });
    const serverAfterGood = await readFile(env, mainBox, "src/server.rs");
    const committedCleanly =
      !goodGateRes?.rolledBack &&
      Boolean(goodGateRes?.semguard?.passed) &&
      serverAfterGood.includes("ok:{}:{}");

    await Promise.all([seedProject(env, forkBad, customRule), seedProject(env, forkGood, customRule)]);
    const [badForkExec, goodForkExec] = await Promise.all([
      execBox(env, forkBad, { cmd: `${badCmd}\n${SEMGUARD_CHECK_CMD}`, timeoutMs: 25_000 }),
      execBox(env, forkGood, { cmd: `${goodCmd}\n${SEMGUARD_CHECK_CMD}`, timeoutMs: 25_000 }),
    ]);

    const badForkSg = parseSemguardJson(badForkExec?.stdout);
    const goodForkSg = parseSemguardJson(goodForkExec?.stdout);

    const ranked = rankCandidates([
      {
        id: "fork-violator",
        exitCode: 0,
        durationMs: badForkSg.timingsMs?.total ?? 0,
        kernel: badForkExec?.kernel,
        semguard: badForkSg,
      },
      {
        id: "fork-clean",
        exitCode: 0,
        durationMs: goodForkSg.timingsMs?.total ?? 0,
        kernel: goodForkExec?.kernel,
        semguard: goodForkSg,
      },
    ]);

    const winner = ranked.find((r) => !r.disqualified) || null;
    const ok =
      baselineCheck.passed &&
      rolledBackCleanly &&
      committedCleanly &&
      winner?.id === "fork-clean" &&
      Boolean(ranked.find((r) => r.id === "fork-violator")?.disqualified);

    return {
      ok,
      verdict: ok ? "DATALOG_GATE_ENFORCED" : "DATALOG_GATE_FAILED",
      wallMs: Date.now() - startedAt,
      baseline: baselineCheck,
      shadowGate: {
        violatingEdit: {
          gateVerdict: badGateRes?.gateVerdict || null,
          rolledBack: Boolean(badGateRes?.rolledBack),
          workspaceRestored: rolledBackCleanly,
          semguard: badGateRes?.semguard || null,
          kwtelSyscalls: Number(badGateRes?.kernel?.syscalls?.total ?? 0),
        },
        cleanEdit: {
          gateVerdict: goodGateRes?.gateVerdict || null,
          rolledBack: Boolean(goodGateRes?.rolledBack),
          workspaceCommitted: committedCleanly,
          semguard: goodGateRes?.semguard || null,
          kwtelSyscalls: Number(goodGateRes?.kernel?.syscalls?.total ?? 0),
          receipt: goodGateRes?.receipt
            ? {
                index: goodGateRes.receipt.index ?? null,
                entryHash: goodGateRes.receipt.entryHash || null,
                signature: goodGateRes.receipt.signature
                  ? String(goodGateRes.receipt.signature).slice(0, 32) + "…"
                  : null,
              }
            : null,
        },
      },
      tournament: {
        winner: winner?.id || null,
        candidates: ranked.map((r) => ({
          id: r.id,
          disqualified: r.disqualified,
          reasons: r.reasons,
          semguardViolations: r.metrics.semguardViolations,
          syscalls: r.metrics.syscalls,
          datalogMs: r.metrics.durationMs,
        })),
      },
    };
  } finally {
    await Promise.all([wipeBox(env, mainBox), wipeBox(env, forkBad), wipeBox(env, forkGood)]);
  }
}
