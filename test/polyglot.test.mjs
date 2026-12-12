import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BIN_NAMES } from "../src/bin-lazy-fs.mjs";
import { BLOOD_SUITE_BENCHMARKS, BLOOD_TOOL_IDS, POLYGLOT_FIELD_NOTE, POLYGLOT_LANGUAGES, POLYGLOT_PIPE_CMD, runBloodSuiteBenchmark } from "../src/polyglot.mjs";

describe("Polyglot Runtimes & R2 Registry", () => {
  it("registers lua, janet, hello-rs, hello-go, micropython, tcc, atomvm, and all 5 Blood binaries in DEFAULT_BIN_NAMES", () => {
    for (const bin of ["micropython", "lua", "janet", "hello-rs", "hello-go", "tcc", "atomvm", "bgrep", "bfd", "bdu", "bjq", "bawk"]) {
      assert.ok(DEFAULT_BIN_NAMES.includes(bin), `expected ${bin} in DEFAULT_BIN_NAMES`);
    }
  });

  it("defines all 11 polyglot languages (including blood) with commands and field notes", () => {
    const ids = POLYGLOT_LANGUAGES.map((l) => l.id);
    assert.deepEqual(ids, ["sh", "lua", "rust", "micropython", "qjs", "janet", "sqlite3", "go", "c", "beam", "blood"]);
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/micropython"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/lua"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("qjs"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/hello-rs"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("/opt/spore/hello-go"));
    assert.ok(POLYGLOT_PIPE_CMD.includes("sqlite3"));
    assert.equal(POLYGLOT_FIELD_NOTE.length, 3);
  });

  it("defines head-to-head Blood CLI benchmark workloads for all 5 Blood tools", () => {
    assert.deepEqual(BLOOD_TOOL_IDS, ["bgrep", "bfd", "bdu", "bjq", "bawk"]);
    assert.equal(BLOOD_SUITE_BENCHMARKS.length, 17);
    for (const tool of BLOOD_TOOL_IDS) {
      const toolBenchmarks = BLOOD_SUITE_BENCHMARKS.filter((b) => b.tool === tool);
      assert.ok(toolBenchmarks.length >= 2, `expected at least 2 workloads for ${tool}`);
      for (const b of toolBenchmarks) {
        assert.ok(b.bloodCmd.includes(`/opt/spore/${tool}`), `expected ${b.id} to invoke /opt/spore/${tool}`);
        assert.ok(b.baseCmd.length > 0, `expected ${b.id} to define a baseline command`);
      }
    }
  });

  it("executes runBloodSuiteBenchmark across tools and enforces parity, error handling, and speedup math", async () => {
    const mockEnv = (outputFn) => ({
      SPORE: {
        idFromName: (name) => name,
        get: () => ({
          fetch: async (req) => {
            const url = new URL(req.url);
            if (url.pathname === "/bins/warm") {
              return Response.json({ ok: true });
            }
            const body = await req.json();
            return Response.json(outputFn(String(body.cmd || "")));
          },
        }),
      },
    });

    const badTool = await runBloodSuiteBenchmark({ env: mockEnv(() => ({ exitCode: 0, stdout: "" })), tool: "bogus" });
    assert.equal(badTool.ok, false);
    assert.equal(badTool.tool, "bogus");
    assert.equal(badTool.results.length, 0);

    const setupFail = await runBloodSuiteBenchmark({
      env: mockEnv(() => ({ exitCode: 2, stdout: "", stderr: "setup failed" })),
      box: "test-blood-setup-fail",
      tool: "bawk",
    });
    assert.equal(setupFail.ok, false);
    assert.equal(setupFail.results.length, 0);

    const parityPass = await runBloodSuiteBenchmark({
      env: mockEnv((cmd) => ({
        ok: true,
        exitCode: 0,
        execMs: cmd.startsWith("/opt/spore/bawk") ? 12 : 48,
        stdout: "42\n",
        stderr: "",
        kernel: { syscalls: { total: 120 } },
      })),
      box: "test-blood-pass",
      tool: "bawk",
    });
    assert.equal(parityPass.ok, true);
    assert.equal(parityPass.tool, "bawk");
    assert.equal(parityPass.count, 4);
    assert.equal(parityPass.passed, 4);
    assert.equal(parityPass.results.length, 4);
    assert.equal(parityPass.results[0].tool, "bawk");
    assert.equal(parityPass.results[0].baselineTool, "awk");
    assert.equal(parityPass.results[0].bloodOk, true);
    assert.equal(parityPass.results[0].baseOk, true);
    assert.equal(parityPass.results[0].parityOk, true);
    assert.equal(parityPass.results[0].bloodMs, 12);
    assert.equal(parityPass.results[0].baseMs, 48);
    assert.equal(parityPass.results[0].speedup, 4);
    assert.equal(parityPass.results[0].bloodSyscalls, 120);
    assert.equal(parityPass.results[0].baseSyscalls, 120);

    const parityFail = await runBloodSuiteBenchmark({
      env: mockEnv((cmd) => ({
        ok: true,
        exitCode: 0,
        execMs: 10,
        stdout: cmd.startsWith("/opt/spore/bawk") ? "42\n" : "99\n",
        stderr: "",
        kernel: { syscalls: { total: 100 } },
      })),
      box: "test-blood-fail",
      tool: "bawk",
    });
    assert.equal(parityFail.ok, false);
    assert.equal(parityFail.count, 4);
    assert.equal(parityFail.passed, 0);
    assert.equal(parityFail.results[0].parityOk, false);
    assert.equal(parityFail.results[0].bloodOut, "42");
    assert.equal(parityFail.results[0].baseOut, "99");
  });
});
