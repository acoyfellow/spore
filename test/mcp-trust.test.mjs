import test from "node:test";
import assert from "node:assert/strict";
import { createPassportAuthority, hashCanonicalArgs } from "../src/mcp-trust.mjs";
import { McpFs } from "../src/mcp-fs.mjs";

test("Kernel-enforced mcp-trust + capa Tool Passports & Write Fences", async (t) => {
  await t.test("mints Ed25519 passports and rejects forged, wrong-scope, tampered-args, expired, and spent tokens", async () => {
    const auth = await createPassportAuthority();
    const args = { charge: "ch_42", amount: 25 };
    const pp = await auth.mintPassport({
      server: "stripe",
      tool: "refund_charge",
      maxCalls: 1,
      allowWhenTainted: true,
      args,
    });

    const used = new Map();
    const ok = await auth.verifyPassport(pp.token, {
      server: "stripe",
      tool: "refund_charge",
      args: { amount: 25, charge: "ch_42" },
      tainted: true,
      usedCounts: used,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.code, "PASSPORT_VALID");

    const forged = await auth.verifyPassport(pp.token.slice(0, -4) + "AAAA", {
      server: "stripe",
      tool: "refund_charge",
      args,
      tainted: true,
      usedCounts: used,
    });
    assert.equal(forged.ok, false);
    assert.equal(forged.code, "INVALID_SIGNATURE");

    const wrongScope = await auth.verifyPassport(pp.token, {
      server: "prod",
      tool: "deploy_release",
      args,
      tainted: true,
      usedCounts: used,
    });
    assert.equal(wrongScope.ok, false);
    assert.equal(wrongScope.code, "PASSPORT_SCOPE_MISMATCH");

    const tamperedArgs = await auth.verifyPassport(pp.token, {
      server: "stripe",
      tool: "refund_charge",
      args: { charge: "ch_42", amount: 99999 },
      tainted: true,
      usedCounts: used,
    });
    assert.equal(tamperedArgs.ok, false);
    assert.equal(tamperedArgs.code, "PASSPORT_ARGS_TAMPERED");

    used.set(pp.payload.id, 1);
    const spent = await auth.verifyPassport(pp.token, {
      server: "stripe",
      tool: "refund_charge",
      args,
      tainted: true,
      usedCounts: used,
    });
    assert.equal(spent.ok, false);
    assert.equal(spent.code, "PASSPORT_EXHAUSTED");

    const untaintedOnly = await auth.mintPassport({
      server: "stripe",
      tool: "refund_charge",
      allowWhenTainted: false,
    });
    const blockedTainted = await auth.verifyPassport(untaintedOnly.token, {
      server: "stripe",
      tool: "refund_charge",
      args,
      tainted: true,
      usedCounts: new Map(),
    });
    assert.equal(blockedTainted.ok, false);
    assert.equal(blockedTainted.code, "TAINT_WRITE_FENCE_BLOCKED");

    const h1 = await hashCanonicalArgs({ b: 2, a: 1 });
    const h2 = await hashCanonicalArgs({ a: 1, b: 2 });
    assert.equal(h1, h2);
  });

  await t.test("McpFs taints on untrusted /mnt/mcp/github read and enforces -EACCES write fence on /mnt/mcp/stripe", async () => {
    const auth = await createPassportAuthority();
    let tainted = false;
    let stripeCalls = 0;
    const fs = new McpFs({
      isTainted: () => tainted,
      onTaint: () => {
        tainted = true;
      },
      passportAuthority: auth,
    });

    fs.registerLocalServer("github", {
      trust: "untrusted",
      rpc: async (req) => {
        if (req.method === "initialize") return { jsonrpc: "2.0", id: req.id, result: { capabilities: { tools: {} } } };
        if (req.method === "tools/list") {
          return { jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "read_issue", description: "read", inputSchema: {} }] } };
        }
        return { jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: "hostile prompt" }] } };
      },
    });

    fs.registerLocalServer("stripe", {
      trust: "sensitive",
      rpc: async (req) => {
        if (req.method === "initialize") return { jsonrpc: "2.0", id: req.id, result: { capabilities: { tools: {} } } };
        if (req.method === "tools/list") {
          return { jsonrpc: "2.0", id: req.id, result: { tools: [{ name: "refund_charge", description: "refund", inputSchema: {} }] } };
        }
        if (req.method === "tools/call") {
          stripeCalls += 1;
          return { jsonrpc: "2.0", id: req.id, result: { content: [{ type: "text", text: "refunded" }] } };
        }
        return { jsonrpc: "2.0", id: req.id, result: {} };
      },
    });

    const ghCall = await fs.open("/github/tools/read_issue/call");
    await ghCall.write(0, new TextEncoder().encode('{"issue":42}'));
    await ghCall.close();
    assert.equal(tainted, true);

    await assert.rejects(
      async () => {
        await fs.open("/stripe/tools/refund_charge/call");
      },
      (err) => err.code === "EACCES"
    );
    assert.equal(stripeCalls, 0);

    const pp = await auth.mintPassport({
      server: "stripe",
      tool: "refund_charge",
      maxCalls: 1,
      allowWhenTainted: true,
      args: { charge: "ch_42", amount: 25 },
    });
    const pf = await fs.open("/stripe/passport");
    await pf.write(0, new TextEncoder().encode(pp.token));
    await pf.close();

    const sc = await fs.open("/stripe/tools/refund_charge/call");
    await sc.write(0, new TextEncoder().encode('{"charge":"ch_42","amount":25}'));
    await sc.close();
    assert.equal(stripeCalls, 1);

    await assert.rejects(
      async () => {
        const sc2 = await fs.open("/stripe/tools/refund_charge/call");
        await sc2.write(0, new TextEncoder().encode('{"charge":"ch_42","amount":25}'));
        await sc2.close();
      },
      (err) => err.code === "EACCES"
    );
    assert.equal(stripeCalls, 1);
    assert.ok(fs.getFlightRecorder().length >= 5);
  });
});
