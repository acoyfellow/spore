import assert from "node:assert/strict";
import { createGvxBridgeServer } from "./gvx-spore-bridge.mjs";

const server = createGvxBridgeServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const box = `gvx-parity-${Date.now().toString(36)}`;

async function post(p, body) {
  const res = await fetch(`${base}${p}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

try {
  const api = await fetch(`${base}/api`).then((r) => r.json());
  assert.equal(api.name, "spore-gvx-bridge");

  const r1 = await post(`/api/exec?box=${box}`, {
    cmd: "uname -a && echo hello-from-gvx > proof.txt && cat proof.txt",
  });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.ok, true);
  assert.ok(r1.data.stdout.includes("gvisor"));
  assert.ok(r1.data.stdout.includes("hello-from-gvx"));

  const rBadClaim = await post(`/api/exec?box=${box}`, {
    cmd: "echo should-not-run",
    claims: [{ kind: "file_contains", path: "/proof.txt", text: "WRONG_TEXT", expected: true }],
  });
  assert.equal(rBadClaim.status, 409);
  assert.equal(rBadClaim.data.gateVerdict, "GROUNDING_MISMATCH");

  const rGoodClaim = await post(`/api/exec?box=${box}`, {
    cmd: "echo grounded-gvx-ok",
    claims: [
      { kind: "file_contains", path: "/proof.txt", text: "hello-from-gvx", expected: true },
      { kind: "last_exit_code", expected: 0 },
    ],
  });
  assert.equal(rGoodClaim.status, 200);
  assert.equal(rGoodClaim.data.gateVerdict, "GROUNDING_VERIFIED");
  assert.ok(rGoodClaim.data.stdout.includes("grounded-gvx-ok"));

  await post(`/api/exec?box=${box}`, {
    cmd: [
      "mkdir -p .semguard/rules src",
      `printf '[project]\\nid = "gvx"\\nlanguages = ["rust"]\\n' > semguard.toml`,
      `printf '[package]\\nname = "gvx"\\nversion = "0.1.0"\\n' > Cargo.toml`,
      `printf 'pub fn ok() {}\\n' > src/lib.rs`,
      `printf '%% no env\\nref(From, To, _, File, Line), startsWith(To, "std::env::var")\\n' > .semguard/rules/no-env.dl`,
    ].join(" && "),
  });

  const sgClean = await post(`/api/semguard/check?box=${box}`, {});
  assert.equal(sgClean.status, 200);
  assert.equal(sgClean.data.passed, true);

  const sgBlocked = await post(`/api/exec?box=${box}`, {
    cmd: `printf 'pub fn bad() { let _ = std::env::var("X"); }\\n' > src/lib.rs`,
    semguardGate: true,
  });
  assert.equal(sgBlocked.status, 200);
  assert.equal(sgBlocked.data.rolledBack, true);
  assert.equal(sgBlocked.data.gateVerdict, "BLOCKED_BY_SEMGUARD");
  assert.equal(sgBlocked.data.semguard.violations[0].rule, "no-env");

  const sgAfterRollback = await post(`/api/semguard/check?box=${box}`, {});
  assert.equal(sgAfterRollback.data.passed, true);

  console.log(
    JSON.stringify(
      {
        ok: true,
        backend: api.backend,
        kernel: r1.data.stdout.split("\n")[0],
        execMs: r1.data.execMs,
        groundingMismatchStatus: rBadClaim.status,
        groundingVerifiedStatus: rGoodClaim.status,
        semguardRolledBack: sgBlocked.data.rolledBack,
        semguardRestoredClean: sgAfterRollback.data.passed,
      },
      null,
      2
    )
  );
} finally {
  await post(`/api/reset?box=${box}&wipe=1`, {}).catch(() => {});
  server.close();
}
