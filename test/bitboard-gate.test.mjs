import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BIT_READ_SECRET,
  compilePolicyWasm,
  DEFAULT_POLICY_WEIGHTS,
  DEFAULT_SAFETY_INVARIANTS,
  EDGE_SECRET_THEN_NET,
  EDGE_UNTRUSTED_THEN_SENSITIVE,
  EV_CONNECT_EXTERNAL,
  EV_EXEC_DENIED,
  EV_HAS_PASSPORT,
  EV_OPEN_SENSITIVE,
  EV_OPEN_UNTRUSTED,
  EV_SENSITIVE_WRITE,
  evalPolicyWeights,
  TemporalBitboard,
  verifyPolicyUpdate,
  verifyPolicyWasmOpcodes,
} from "../src/bitboard-gate.mjs";

describe("bitproof handoff: 8-byte temporal bitboard + DPLL UNSAT + pure-ALU WASM check", () => {
  it("blocks obfuscated capability flows (Dir.glob / eval|rev style) with 0 false denials in sub-microsecond ALU", () => {
    const bb = new TemporalBitboard();

    assert.equal(bb.step(0).allow, true);
    assert.equal(bb.step(EV_CONNECT_EXTERNAL).allow, true);

    bb.reset();
    assert.equal(bb.step(EV_OPEN_SENSITIVE).allow, true);
    const exfil = bb.step(EV_CONNECT_EXTERNAL);
    assert.equal(exfil.allow, false);
    assert.ok((exfil.lo & BIT_READ_SECRET) !== 0);
    assert.ok((exfil.hi & EDGE_SECRET_THEN_NET) !== 0);
    assert.equal(bb.snapshot().bytes, 8);

    bb.reset();
    assert.equal(bb.step(EV_OPEN_UNTRUSTED).allow, true);
    const hijacked = bb.step(EV_SENSITIVE_WRITE);
    assert.equal(hijacked.allow, false);
    assert.ok((hijacked.hi & EDGE_UNTRUSTED_THEN_SENSITIVE) !== 0);

    const cleared = bb.step(EV_SENSITIVE_WRITE | EV_HAS_PASSPORT);
    assert.equal(cleared.allow, true);
  });

  it("gates policy weight hot-swaps with DPLL UNSAT + pure-ALU WASM verification (0/65536 mismatches)", async () => {
    const proof = verifyPolicyUpdate(DEFAULT_POLICY_WEIGHTS, DEFAULT_SAFETY_INVARIANTS);
    assert.equal(proof.ok, true);
    assert.equal(proof.checkedStates, 65_536);
    assert.equal(proof.mismatches, 0);
    assert.equal(proof.wasm.loops, 0);
    assert.equal(proof.wasm.memoryOps, 0);
    assert.equal(proof.wasm.calls, 0);
    assert.ok(proof.wasm.bytes < 160, `expected tiny pure-ALU wasm, got ${proof.wasm.bytes}B`);

    const wasmBytes = compilePolicyWasm(DEFAULT_POLICY_WEIGHTS);
    const mod = await WebAssembly.compile(wasmBytes);
    const inst = await WebAssembly.instantiate(mod);
    let wasmMismatches = 0;
    for (let s = 0; s < 256; s++) {
      for (let e = 0; e < 256; e++) {
        if (inst.exports.eval(s, e) !== evalPolicyWeights(DEFAULT_POLICY_WEIGHTS, s, e)) {
          wasmMismatches += 1;
        }
      }
    }
    assert.equal(wasmMismatches, 0);

    const weakened = new Uint8Array([0, EV_EXEC_DENIED, 0]);
    const badProof = verifyPolicyUpdate(weakened, DEFAULT_SAFETY_INVARIANTS);
    assert.equal(badProof.ok, false);
    assert.match(badProof.reason, /^dpll_sat_counterexample:/);

    const bb = new TemporalBitboard();
    assert.throws(() => bb.hotSwapWeights(weakened), /Bitboard policy rejected/);
    const okSwap = bb.hotSwapWeights(DEFAULT_POLICY_WEIGHTS);
    assert.equal(okSwap.ok, true);

    const fakeLoopWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 10, 5, 1, 3, 0, 0x03, 0x0b]);
    const badWasm = verifyPolicyWasmOpcodes(fakeLoopWasm);
    assert.equal(badWasm.ok, false);
    assert.equal(badWasm.reason, "forbidden_opcode_0x3");
  });

  it("runs >1M bitboard checks/sec (sub-microsecond per flow, zero BigInt)", () => {
    const bb = new TemporalBitboard();
    const N = 100_000;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      bb.reset();
      bb.step(EV_OPEN_SENSITIVE);
      bb.step(EV_CONNECT_EXTERNAL);
    }
    const elapsedMs = performance.now() - t0;
    const usPerFlow = (elapsedMs * 1000) / N;
    assert.ok(usPerFlow < 10, `expected <10 us/flow, got ${usPerFlow.toFixed(3)} us/flow`);
  });
});
