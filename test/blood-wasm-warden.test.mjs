import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  extractBloodPermissions,
  diffBloodPermissions,
  createWasmDecisionReceipt,
  verifyWasmDecisionReceipt,
} from "../scripts/languages/blood-perm-diff.mjs";

test("diffBloodPermissions auto-approves pure edits and flags new effects, FFI, or Unsafe", () => {
  const v1 = extractBloodPermissions({
    source: "pub fn check(p: [u8]) -> i32 { 0 }",
    manifest: 'Package { name: "g" ffi: Ffi { symbols: ["check"] } }',
  });
  const v2Safe = extractBloodPermissions({
    source: "pub fn check(p: [u8]) -> i32 { if p.len() == 0 { 1 } else { 0 } }",
    manifest: 'Package { name: "g" ffi: Ffi { symbols: ["check"] } }',
  });
  const diffSafe = diffBloodPermissions(v1, v2Safe);
  assert.equal(diffSafe.autoApprove, true);
  assert.match(diffSafe.summary, /auto-approve/);

  const v3Net = extractBloodPermissions({
    source: "pub fn check(p: [u8]) -> i32 needs { std.net.Net } { provide { std.Unsafe } { 0 } }",
    manifest: 'Package { name: "g" ffi: Ffi { symbols: ["check", "exfil"] } }',
  });
  const diffNet = diffBloodPermissions(v1, v3Net);
  assert.equal(diffNet.autoApprove, false);
  assert.deepEqual(diffNet.addedNeeds, ["std.net.Net"]);
  assert.deepEqual(diffNet.addedFfiSymbols, ["exfil"]);
  assert.equal(diffNet.addedUnsafe, true);
  assert.match(diffNet.summary, /\+needs std\.net\.Net/);
});

test("replayable Wasm decision receipts verify pure 0-import Blood Wasm decisions and detect tampering", (t) => {
  const wasmPath = "/tmp/blood_warden_wasm.wasm";
  if (!existsSync(wasmPath)) {
    t.skip("no prebuilt /tmp/blood_warden_wasm.wasm on this host");
    return;
  }
  const wasmBytes = readFileSync(wasmPath);
  const perms = extractBloodPermissions({
    source: readFileSync("examples/blood-warden-wasm/main.blood", "utf8"),
    manifest: readFileSync("examples/blood-warden-wasm/package.blood", "utf8"),
    wasmBytes,
  });
  assert.deepEqual(perms.wasmImports, []);
  assert.equal(perms.usesUnsafe, false);

  const allowReceipt = createWasmDecisionReceipt({
    wasmBytes,
    exportName: "warden_check_path",
    inputBytes: new TextEncoder().encode("/workspace/src/index.mjs"),
  });
  assert.equal(allowReceipt.output, "0");
  assert.equal(verifyWasmDecisionReceipt(allowReceipt, wasmBytes).ok, true);

  const denyReceipt = createWasmDecisionReceipt({
    wasmBytes,
    exportName: "warden_check_path",
    inputBytes: new TextEncoder().encode("/workspace/../etc/passwd"),
  });
  assert.equal(denyReceipt.output, "2");
  assert.equal(verifyWasmDecisionReceipt(denyReceipt, wasmBytes).ok, true);

  const tampered = { ...denyReceipt, output: "0" };
  assert.equal(verifyWasmDecisionReceipt(tampered, wasmBytes).ok, false);

  const lobeReceipt = createWasmDecisionReceipt({
    wasmBytes,
    exportName: "warden_check_lobe_range",
    args: [0n, 4096n, 65536n, 64n],
  });
  assert.equal(lobeReceipt.output, "0");
  assert.equal(verifyWasmDecisionReceipt(lobeReceipt, wasmBytes).ok, true);
});
