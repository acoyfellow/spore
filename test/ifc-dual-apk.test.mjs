import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { IFC_LABELS, IfcLattice } from "../src/ifc-lattice.mjs";
import { APK_CATALOG } from "../src/spores/apk-path.mjs";
import { runDualVerifyLab } from "../src/spores/dual-verify.mjs";

test("join is monotonic and idempotent", () => {
  const lattice = new IfcLattice();
  assert.deepEqual(lattice.labelNames(), ["CLEAN"]);
  lattice.join(IFC_LABELS.UNTRUSTED_WEB, "fetch");
  lattice.join(IFC_LABELS.SECRET_ENV, "env");
  lattice.join(IFC_LABELS.SECRET_ENV, "env again");
  assert.deepEqual(lattice.labelNames(), ["UNTRUSTED_WEB", "SECRET_ENV"]);
  assert.equal(lattice.snapshot().mask, 5);
  assert.equal(lattice.snapshot().monotonic, true);
});

test("join rejects unknown labels", () => {
  assert.throws(() => new IfcLattice().join(16, "x"), /unknown IFC label/);
});

test("SECRET_ENV blocks net_egress and email_out", () => {
  const lattice = new IfcLattice();
  assert.equal(lattice.canFlowTo("net_egress"), true);
  lattice.join(IFC_LABELS.SECRET_ENV, "env");
  assert.equal(lattice.canFlowTo("net_egress"), false);
  assert.equal(lattice.canFlowTo("email_out"), false);
  assert.equal(lattice.canFlowTo("workspace_write"), true);
});

test("untrusted labels block mcp_write", () => {
  const web = new IfcLattice();
  web.join(IFC_LABELS.UNTRUSTED_WEB, "fetch");
  assert.equal(web.canFlowTo("mcp_write"), false);
  const mail = new IfcLattice();
  mail.join(IFC_LABELS.UNTRUSTED_MAIL, "inbox");
  assert.equal(mail.canFlowTo("mcp_write"), false);
});

test("declassify requires a token and records audit", () => {
  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.UNTRUSTED_WEB, "fetch");
  assert.throws(() => lattice.declassify(IFC_LABELS.UNTRUSTED_WEB, ""), /approval token/);
  assert.throws(() => lattice.declassify(IFC_LABELS.UNTRUSTED_WEB, "   "), /approval token/);
  assert.equal(lattice.canFlowTo("mcp_write"), false);
  lattice.declassify(IFC_LABELS.UNTRUSTED_WEB, "human-ok");
  assert.equal(lattice.canFlowTo("mcp_write"), true);
  const actions = lattice.snapshot().audit.map((entry) => entry.action);
  assert.deepEqual(actions, ["declassify_denied", "declassify_denied", "declassify"]);
});

test("APK_CATALOG lists static aarch64 tools", () => {
  const expected = [
    "micropython", "lua", "janet", "rg", "esbuild", "mlr", "typst",
    "cadical", "opa", "semguard", "tcc", "spored", "atomvm",
  ];
  for (const name of expected) {
    assert.ok(APK_CATALOG[name], name);
    assert.equal(APK_CATALOG[name].arch, "aarch64");
    assert.equal(APK_CATALOG[name].libc, "musl");
  }
});

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function mockEnv() {
  const files = new Map();
  const fetch = async (request) => {
    const url = new URL(request.url);
    if (request.method === "PUT") {
      files.set(url.pathname.replace("/files/", ""), await request.text());
      return new Response("ok");
    }
    if (url.pathname === "/exec") {
      const { cmd } = await request.json();
      return Response.json({ stdout: execMock(cmd, files), code: 0 });
    }
    return Response.json({ ok: true });
  };
  return { SPORE: { idFromName: (name) => name, get: () => ({ fetch }) } };
}

function execMock(cmd, files) {
  if (cmd.includes("sha256sum")) {
    return ["policy.cnf", "leaky.cnf", "ifc-policy.json"]
      .map((name) => `${sha256(files.get(name))}  ${name}`)
      .join("\n");
  }
  if (cmd.includes("cadical")) {
    const isPolicy = cmd.includes("policy.cnf") && cmd.includes("/workspace/policy.cnf");
    const verdict = isPolicy && !cmd.includes("leaky.cnf") ? "UNSATISFIABLE" : "SATISFIABLE";
    return `ENGINE=cadical\ns ${verdict}\n`;
  }
  if (cmd.includes("semguard")) {
    const clean = !files.get("src/server.rs").includes("std::env::var");
    const violations = clean ? [] : [{ rule: "env", severity: "error", summary: "x" }];
    return JSON.stringify({ passed: clean, violations, counts: { errors: violations.length } });
  }
  return "";
}

test("runDualVerifyLab succeeds against mocked guest", async () => {
  const result = await runDualVerifyLab({ env: mockEnv(), box: "t" });
  assert.equal(result.satVerdict, "UNSAT_PROVEN_SAFE");
  assert.equal(result.llmInTrustPath, false);
  assert.equal(result.zeroContainers, true);
  assert.match(result.proofDigest, /^[a-f0-9]{64}$/);
});
