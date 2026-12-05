import test from "node:test";
import assert from "node:assert/strict";
import {
  MARIO_OPCODES,
  compileDslToBytecode,
  serializeVmState,
  deserializeVmState,
  stepMarioVm,
  buildMarioVmCSource,
  runMarioVmLab,
} from "../src/spores/mario-vm.mjs";

const POLICY = "set x 10; set y 3; add x y; yield; if tainted deny; allow;";

function run(dsl, envVars = {}, gasLimit = 64) {
  const compiled = compileDslToBytecode(dsl);
  assert.ok(compiled.ok);
  return stepMarioVm({ bytecode: compiled.bytecode, envVars, gasLimit });
}

function regOf(dsl, name, envVars = {}) {
  const compiled = compileDslToBytecode(dsl);
  const names = [];
  let at = 5;
  for (let i = 0; i < compiled.bytecode[4]; i++) {
    const len = compiled.bytecode[at++];
    names.push(String.fromCharCode(...compiled.bytecode.subarray(at, at + len)));
    at += len;
  }
  const result = stepMarioVm({ bytecode: compiled.bytecode, envVars });
  return result.regs[names.indexOf(name)];
}

test("compile emits MVM1 header and instruction count", () => {
  const compiled = compileDslToBytecode(POLICY);
  assert.ok(compiled.ok);
  assert.equal(String.fromCharCode(...compiled.bytecode.subarray(0, 4)), "MVM1");
  assert.equal(compiled.bcdumpHex.length, compiled.bytecode.length * 2);
  assert.ok(compiled.instructions > 6);
  assert.deepEqual(compiled.bytecode, compileDslToBytecode(POLICY).bytecode);
  assert.equal(new Set(Object.values(MARIO_OPCODES)).size, 14);
});

test("compile fails closed on syntax errors", () => {
  for (const bad of ["", "   ", "frobnicate x", "set x", "set 1 2", "add x", "if x maybe", "loop now", "set x 99999999999", "allow now", "set x y z", "if x", "set a-b 1", "yield 3"]) {
    const out = compileDslToBytecode(bad);
    assert.equal(out.ok, false, bad);
    assert.equal(typeof out.error, "string");
  }
  assert.equal(compileDslToBytecode(42).ok, false);
  const many = Array.from({ length: 17 }, (_, i) => `set v${i} 1`).join(";");
  assert.equal(compileDslToBytecode(many).ok, false);
  assert.equal(compileDslToBytecode(`set ${"a".repeat(32)} 1`).ok, false);
});

test("tainted decides DENY or ALLOW", () => {
  const denied = run(POLICY, { tainted: 1 });
  assert.equal(denied.status, "YIELDED");
  const deniedFinal = stepMarioVm({ state: deserializeVmState(denied.snapshotHex) });
  assert.equal(deniedFinal.status, "DENY");
  assert.equal(deniedFinal.verdict, "DENY");
  const allowed = run(POLICY, { tainted: 0 });
  assert.equal(stepMarioVm({ state: deserializeVmState(allowed.snapshotHex) }).verdict, "ALLOW");
});

test("arithmetic registers", () => {
  assert.equal(regOf("set x 10; set y 3; add x y; halt", "x"), 13);
  assert.equal(regOf("set x 10; set y 3; sub x y; halt", "x"), 7);
  assert.equal(regOf("set x 10; set y 3; mul x y; halt", "x"), 30);
  assert.equal(regOf("set x 2; set y 5; lt z x y; halt", "z"), 1);
  assert.equal(regOf("set x 2; set y 5; eq z x y; halt", "z"), 0);
  assert.equal(regOf("set x 2147483647; add x 1; halt", "x"), -2147483648);
  assert.equal(regOf("set x -4; mul x 3; halt", "x"), -12);
});

test("infinite loop hits OUT_OF_GAS at exact gasLimit", () => {
  for (const limit of [1, 2, 7, 64, 500]) {
    const out = run("set x 1; loop;", {}, limit);
    assert.equal(out.status, "OUT_OF_GAS");
    assert.equal(out.verdict, "DENY_GAS");
    assert.equal(out.gasLeft, 0);
    assert.equal(out.gasUsed, limit);
  }
  const exact = run("set x 1; halt", {}, 3);
  assert.equal(exact.status, "HALT");
  assert.equal(exact.gasUsed, 3);
  assert.equal(run("set x 1; halt", {}, 2).status, "OUT_OF_GAS");
});

test("gas is deterministic across runs", () => {
  assert.deepEqual(run(POLICY, { tainted: 0 }), run(POLICY, { tainted: 0 }));
});

test("serialize and deserialize round-trip mid-YIELD and resume identically", () => {
  const compiled = compileDslToBytecode("set x 10; set y 3; add x y; mul x y; yield; sub x y; allow");
  const direct = stepMarioVm({ bytecode: compiled.bytecode });
  assert.equal(direct.status, "YIELDED");
  const restored = deserializeVmState(direct.snapshotHex);
  assert.equal(serializeVmState(restored), direct.snapshotHex);
  assert.equal(restored.yielded, true);
  assert.ok(direct.snapshotHex.length / 2 < 256);
  const resumedA = stepMarioVm({ state: restored });
  const resumedB = stepMarioVm({ state: deserializeVmState(direct.snapshotHex) });
  assert.deepEqual(resumedA, resumedB);
  assert.equal(resumedA.verdict, "ALLOW");
  assert.deepEqual(resumedA.regs, [39 - 3, 3]);
  assert.equal(resumedA.gasUsed, direct.gasUsed + 5);
});

test("yielded state resumes once and terminal state is idempotent", () => {
  const compiled = compileDslToBytecode("yield; deny");
  const first = stepMarioVm({ bytecode: compiled.bytecode });
  const done = stepMarioVm({ state: deserializeVmState(first.snapshotHex) });
  assert.equal(done.verdict, "DENY");
  const again = stepMarioVm({ state: done.state });
  assert.equal(again.verdict, "DENY");
  assert.equal(again.gasLeft, done.gasLeft);
});

test("corrupt snapshots fail closed", () => {
  const compiled = compileDslToBytecode(POLICY);
  const snap = stepMarioVm({ bytecode: compiled.bytecode }).snapshotHex;
  assert.ok(deserializeVmState(snap));
  assert.equal(deserializeVmState(""), null);
  assert.equal(deserializeVmState("zz"), null);
  assert.equal(deserializeVmState(snap.slice(0, -2)), null);
  assert.equal(deserializeVmState(snap + "00"), null);
  assert.equal(deserializeVmState(null), null);
  for (let i = 0; i < snap.length; i += 2) {
    const flipped = snap.slice(0, i) + ((Number.parseInt(snap.slice(i, i + 2), 16) ^ 1).toString(16).padStart(2, "0")) + snap.slice(i + 2);
    assert.equal(deserializeVmState(flipped), null, `byte ${i / 2}`);
  }
  assert.throws(() => serializeVmState({ pc: 0, gasLeft: 1, stack: [], regs: [], yielded: false, verdict: null, bytecodeHex: "00" }));
  assert.throws(() => serializeVmState({ pc: 0, gasLeft: 1, stack: [], regs: [], yielded: false, verdict: "BOGUS", bytecodeHex: compiled.bcdumpHex }));
});

test("malformed bytecode and tampered state fail closed", () => {
  assert.equal(stepMarioVm({ bytecode: Uint8Array.from([1, 2, 3]) }).verdict, "DENY_FAULT");
  assert.equal(stepMarioVm({}).status, "ERROR");
  const compiled = compileDslToBytecode("set x 1; allow");
  assert.equal(stepMarioVm({ bytecode: compiled.bytecode }).verdict, "ALLOW");
  const underflow = Uint8Array.from([77, 86, 77, 49, 0, 2, 0, MARIO_OPCODES.ADD, MARIO_OPCODES.ALLOW]);
  assert.equal(stepMarioVm({ bytecode: underflow }).verdict, "DENY_FAULT");
  const compiledJump = compileDslToBytecode("loop");
  const bad = Uint8Array.from(compiledJump.bytecode);
  bad[bad.length - 2] = 0xff;
  assert.equal(stepMarioVm({ bytecode: bad }).verdict, "DENY_FAULT");
  const wrongMagic = Uint8Array.from(compiled.bytecode);
  wrongMagic[0] = 0;
  assert.equal(stepMarioVm({ bytecode: wrongMagic }).status, "ERROR");
});

test("C source contains every opcode and no comments", () => {
  const source = buildMarioVmCSource();
  for (const [name, value] of Object.entries(MARIO_OPCODES)) {
    assert.ok(source.includes(`OP_${name}`), name);
    assert.ok(value > 0);
  }
  assert.equal(/\/\*|\/\/(?!$)/.test(source.replace(/https?:/g, "")), false);
});

function mockEnv({ failTcc = false } = {}) {
  const files = new Map();
  const calls = [];
  const stubs = new Map();
  const env = {
    SPORE: {
      idFromName: (name) => name,
      get: (id) => {
        if (!stubs.has(id)) {
          stubs.set(id, {
            fetch: async (request) => {
              const url = new URL(request.url);
              if (url.pathname.startsWith("/files/")) {
                files.set(`${id}${url.pathname}`, await request.text());
                return new Response("ok");
              }
              if (url.pathname === "/exec") {
                const { cmd } = await request.json();
                calls.push(cmd);
                if (cmd.includes("tcc")) {
                  return Response.json({ exitCode: failTcc ? 1 : 0, stdout: "", stderr: failTcc ? "boom" : "" });
                }
                const [, hex, gas, regs, state] = cmd.split(" ");
                const bytecode = Uint8Array.from(hex.match(/../g), (b) => Number.parseInt(b, 16));
                const regValues = regs === "-" ? [] : regs.split(",").map(Number);
                const symbols = [];
                let at = 5;
                for (let i = 0; i < bytecode[4]; i++) {
                  const len = bytecode[at++];
                  symbols.push(String.fromCharCode(...bytecode.subarray(at, at + len)));
                  at += len;
                }
                const envVars = Object.fromEntries(symbols.map((s, i) => [s, regValues[i]]));
                let result;
                if (state) {
                  const nums = state.split(",").map(Number);
                  const n = nums[2];
                  const hexState = serializeVmState({
                    pc: nums[0],
                    gasLeft: nums[1],
                    regs: nums.slice(3, 3 + n),
                    stack: nums.slice(4 + n),
                    yielded: true,
                    verdict: null,
                    bytecodeHex: hex,
                  });
                  result = stepMarioVm({ state: deserializeVmState(hexState), gasLimit: Number(gas) });
                } else {
                  result = stepMarioVm({ bytecode, envVars, gasLimit: Number(gas) });
                }
                const status = result.status;
                const stateCsv = [result.pc, result.gasLeft, result.regs.length, ...result.regs, result.stack.length, ...result.stack].join(",");
                const stdout = `STATUS=${status} VERDICT=${result.verdict ?? "-"} PC=${result.pc} GAS=${result.gasLeft} USED=${result.gasUsed} REGS=${result.regs.join(",") || "-"} STACK=${result.stack.join(",") || "-"} STATE=${stateCsv}`;
                return Response.json({ exitCode: 0, stdout, stderr: "" });
              }
              return new Response("ok");
            },
          });
        }
        return stubs.get(id);
      },
    },
  };
  return { env, files, calls };
}

test("runMarioVmLab proves freeze-resume and gas exhaustion against a mocked DO", async () => {
  const { env, files, calls } = mockEnv();
  const out = await runMarioVmLab({ env, dsl: POLICY, gasLimit: 64 });
  assert.equal(out.ok, true);
  assert.equal(out.zeroDeps, true);
  assert.equal(out.zeroContainers, true);
  assert.equal(out.bcdumpBytes * 2, out.bcdumpHex.length);
  assert.equal(out.freezeResume.ok, true);
  assert.equal(out.freezeResume.match, true);
  assert.notEqual(out.freezeResume.boxes.freeze, out.freezeResume.boxes.resume);
  assert.ok(out.freezeResume.frozenSnapshotBytes < 256);
  assert.ok(deserializeVmState(out.freezeResume.frozenSnapshotHex));
  assert.equal(out.gasExhaustion.status, "OUT_OF_GAS");
  assert.equal(out.gasExhaustion.gasUsed, 64);
  assert.equal(typeof out.tccCompileMs, "number");
  assert.ok([...files.keys()].some((key) => key.endsWith("/files/mario_vm.c")));
  assert.ok(calls.some((cmd) => cmd.startsWith("/opt/bin/tcc -static")));
});

test("runMarioVmLab fails closed on bad DSL and tcc failure", async () => {
  const { env, calls } = mockEnv();
  const bad = await runMarioVmLab({ env, dsl: "bogus" });
  assert.equal(bad.ok, false);
  assert.equal(typeof bad.error, "string");
  assert.equal(calls.length, 0);
  const failing = mockEnv({ failTcc: true });
  const out = await runMarioVmLab({ env: failing.env, dsl: POLICY });
  assert.equal(out.ok, false);
  assert.equal(out.freezeResume.ok, false);
  assert.equal(out.gasExhaustion.ok, false);
});
