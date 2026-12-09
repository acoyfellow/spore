import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  IFC_LABELS,
  IFC_LABEL_ORDER,
  IFC_SINKS,
  IFC_SINK_RULES,
  IfcLattice,
  ifcBitName,
  ifcLabelNames,
  ifcMaskHex,
  ifcSinkMatrix,
  ifcTokenFingerprint,
  isIfcLabelBit,
} from "../src/ifc-lattice.mjs";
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
  assert.throws(() => new IfcLattice().join(32, "x"), /unknown IFC label/);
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

const EXPECTED_BLOCKS = {
  net_egress: ["SECRET_ENV"],
  email_out: ["SECRET_ENV"],
  chat_out: ["SECRET_ENV"],
  mcp_write: ["UNTRUSTED_WEB", "UNTRUSTED_MAIL", "UNTRUSTED_CHAT"],
  workspace_write: [],
};

test("every label against every sink matches the rule table", () => {
  assert.deepEqual([...IFC_SINKS].sort(), Object.keys(EXPECTED_BLOCKS).sort());
  for (const { name, bit } of IFC_LABEL_ORDER) {
    const lattice = new IfcLattice();
    lattice.join(bit, name);
    for (const sink of IFC_SINKS) {
      const blocked = EXPECTED_BLOCKS[sink].includes(name);
      assert.equal(lattice.canFlowTo(sink), !blocked, `${name} -> ${sink}`);
      assert.deepEqual(lattice.blockedBy(sink), blocked ? [name] : []);
      assert.equal(lattice.explainFlow(sink).allowed, !blocked);
      assert.equal(lattice.flowMatrix()[sink].allowed, !blocked);
    }
  }
  assert.deepEqual(IFC_SINK_RULES.workspace_write, []);
});

test("join over all label pairs is commutative, idempotent and monotonic", () => {
  const bits = IFC_LABEL_ORDER.map((entry) => entry.bit);
  for (const a of bits) {
    for (const b of bits) {
      const ab = new IfcLattice();
      ab.join(a);
      ab.join(b);
      const ba = new IfcLattice();
      ba.join(b);
      ba.join(a);
      assert.equal(ab.labelMask(), ba.labelMask());
      assert.equal(ab.labelMask(), a | b);
      const before = ab.labelMask();
      ab.join(a);
      assert.equal(ab.labelMask(), before);
      assert.equal(ab.joins.at(-1).already, true);
      assert.equal(ab.hasLabel(a), true);
    }
  }
});

test("join rejects every unknown bit and CLEAN with a coded error", () => {
  for (const bad of [0, 3, 32, -1, "x", undefined, NaN]) {
    const lattice = new IfcLattice();
    assert.throws(() => lattice.join(bad), { code: "IFC_UNKNOWN_LABEL" });
    assert.equal(lattice.labelMask(), 0);
    assert.equal(isIfcLabelBit(bad), false);
  }
  for (const entry of IFC_LABEL_ORDER) {
    assert.equal(isIfcLabelBit(entry.bit), true);
  }
});

test("unknown sink fails closed", () => {
  const lattice = new IfcLattice();
  assert.throws(() => lattice.canFlowTo("file_write"), { code: "IFC_UNKNOWN_SINK" });
  assert.throws(() => lattice.explainFlow("stdout"), { code: "IFC_UNKNOWN_SINK" });
  assert.throws(() => lattice.blockedBy(undefined), { code: "IFC_UNKNOWN_SINK" });
});

test("constructor seeds an initial label and records it", () => {
  const lattice = new IfcLattice({ label: IFC_LABELS.SECRET_ENV, actor: 7, clock: 10 });
  assert.equal(lattice.actor, "7");
  assert.equal(lattice.size, 1);
  assert.equal(lattice.joins[0].reason, "initial-label");
  assert.equal(lattice.joins[0].seq, 11);
  assert.equal(new IfcLattice({ clock: "bad" }).clock, 0);
  assert.equal(new IfcLattice().size, 0);
});

test("join log is bounded at 64 and keeps the newest entries", () => {
  const lattice = new IfcLattice();
  for (let i = 0; i < 70; i += 1) {
    lattice.join(IFC_LABELS.UNTRUSTED_WEB, `r${i}`);
  }
  assert.equal(lattice.size, 64);
  assert.equal(lattice.joins[0].reason, "r6");
  assert.equal(lattice.joins.at(-1).reason, "r69");
  assert.equal(lattice.joins.at(-1).seq, 70);
});

test("declassify rejects missing tokens, unknown bits and leaves the mask intact", () => {
  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.SECRET_ENV, "env");
  for (const token of [undefined, null, "", "  \t"]) {
    assert.throws(() => lattice.declassify(IFC_LABELS.SECRET_ENV, token), { code: "IFC_DECLASSIFY_DENIED" });
  }
  assert.throws(() => lattice.declassify(99, "tok"), { code: "IFC_UNKNOWN_LABEL" });
  assert.equal(lattice.labelMask(), IFC_LABELS.SECRET_ENV);
  assert.equal(lattice.canFlowTo("net_egress"), false);
  const denied = lattice.snapshot().audit;
  assert.equal(denied.length, 4);
  for (const entry of denied) {
    assert.equal(entry.action, "declassify_denied");
    assert.equal(entry.tokenFingerprint, null);
    assert.equal(entry.name, "SECRET_ENV");
  }
});

test("valid declassify clears only its bit and audits a fingerprint, never the token", () => {
  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.SECRET_ENV, "env");
  lattice.join(IFC_LABELS.UNTRUSTED_WEB, "web");
  const mask = lattice.declassify(IFC_LABELS.SECRET_ENV, "  human-ok  ");
  assert.equal(mask, IFC_LABELS.UNTRUSTED_WEB);
  assert.equal(lattice.canFlowTo("net_egress"), true);
  assert.equal(lattice.canFlowTo("mcp_write"), false);
  const [entry] = lattice.snapshot().audit;
  assert.equal(entry.action, "declassify");
  assert.equal(entry.maskBefore, 5);
  assert.equal(entry.mask, 1);
  assert.equal(entry.tokenFingerprint, ifcTokenFingerprint("human-ok"));
  assert.ok(!JSON.stringify(lattice.snapshot()).match(/human-ok/));
  assert.deepEqual(lattice.explainFlow("net_egress").declassified, ["SECRET_ENV"]);
  assert.equal(lattice.declassify(IFC_LABELS.SECRET_ENV, "again"), IFC_LABELS.UNTRUSTED_WEB);
});

test("audit log is bounded at 128 entries", () => {
  const lattice = new IfcLattice();
  for (let i = 0; i < 130; i += 1) {
    lattice.declassify(IFC_LABELS.UNTRUSTED_MAIL, `t${i}`);
  }
  assert.equal(lattice.audit.length, 128);
  assert.equal(lattice.audit[0].tokenFingerprint, ifcTokenFingerprint("t2"));
  for (let i = 0; i < 130; i += 1) {
    assert.throws(() => lattice.declassify(IFC_LABELS.UNTRUSTED_MAIL, ""), /approval token/);
  }
  assert.equal(lattice.audit.length, 128);
  assert.equal(lattice.audit.at(-1).action, "declassify_denied");
});

test("helpers: names, hex, matrix and fingerprint are deterministic", () => {
  assert.deepEqual(ifcLabelNames(0), ["CLEAN"]);
  assert.deepEqual(ifcLabelNames(32), ["CLEAN"]);
  assert.deepEqual(ifcLabelNames("junk"), ["CLEAN"]);
  assert.deepEqual(ifcLabelNames(31), IFC_LABEL_ORDER.map((entry) => entry.name));
  assert.equal(ifcBitName(4), "SECRET_ENV");
  assert.equal(ifcBitName(0), "CLEAN");
  assert.equal(ifcMaskHex(5), "0x00000005");
  assert.equal(ifcMaskHex(undefined), "0x00000000");
  assert.equal(ifcSinkMatrix(4).net_egress.allowed, false);
  assert.equal(ifcSinkMatrix(0).net_egress.allowed, true);
  assert.equal(ifcTokenFingerprint("abc"), ifcTokenFingerprint("abc"));
  assert.notEqual(ifcTokenFingerprint("abc"), ifcTokenFingerprint("abd"));
  assert.match(ifcTokenFingerprint(""), /^fnv1a:[0-9a-f]{8}:0$/);
  assert.match(ifcTokenFingerprint(null), /:0$/);
});

test("snapshot monotonic flag detects a tampered join history", () => {
  const lattice = new IfcLattice();
  lattice.join(IFC_LABELS.SECRET_ENV);
  lattice.join(IFC_LABELS.UNTRUSTED_WEB);
  assert.equal(lattice.snapshot().monotonic, true);
  lattice.joins[1].mask = 1;
  assert.equal(lattice.snapshot().monotonic, false);
  assert.equal(lattice.snapshot().v, 1);
});
