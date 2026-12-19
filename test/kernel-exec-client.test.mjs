import assert from "node:assert/strict";
import test from "node:test";
import { applyKernelExecFilesOut, execViaKernelWorker } from "../src/kernel-exec-client.mjs";

test("execViaKernelWorker falls back cleanly when KERNEL_EXEC binding is absent", async () => {
  const res = await execViaKernelWorker({}, { cmd: "uname -s" });
  assert.equal(res.supported, false);
  assert.equal(res.reason, "no_kernel_exec_binding");
});

test("execViaKernelWorker forwards cmd, files, and warmBins over KERNEL_EXEC service binding", async () => {
  let seen = null;
  const env = {
    KERNEL_EXEC: {
      async fetch(req) {
        seen = await req.json();
        return Response.json({
          ok: true,
          bootMs: 42,
          exitCode: 0,
          stdout: "Linux wasm32\n",
          stderr: "",
          filesOut: { "out.txt": "done" },
        });
      },
    },
  };
  const res = await execViaKernelWorker(env, {
    cmd: "uname -s -m",
    files: { "a.txt": "hi" },
    warmBins: ["qjs", "jq"],
  });
  assert.equal(res.supported, true);
  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);
  assert.equal(res.stdout, "Linux wasm32\n");
  assert.deepEqual(seen, { cmd: "uname -s -m", files: { "a.txt": "hi" }, warmBins: ["qjs", "jq"] });
});

test("execViaKernelWorker propagates 403 SundogWarden blocks fail-closed", async () => {
  const env = {
    KERNEL_EXEC: {
      async fetch() {
        return Response.json({ ok: false, blocked: true, errno: "EPERM" }, { status: 403 });
      },
    },
  };
  const res = await execViaKernelWorker(env, { cmd: "cat /.dev.vars" });
  assert.equal(res.supported, true);
  assert.equal(res.ok, false);
  assert.equal(res.blocked, true);
  assert.equal(res.exitCode, 126);
});

test("applyKernelExecFilesOut writes safe workspace files and rejects path traversal", () => {
  const written = new Map();
  const fakeFs = {
    writeFile(p, bytes) {
      written.set(p, new TextDecoder().decode(bytes));
    },
  };
  const count = applyKernelExecFilesOut(fakeFs, {
    "ok.txt": "hello",
    "../escape.txt": "nope",
  });
  assert.equal(count, 1);
  assert.equal(written.get("/ok.txt"), "hello");
  assert.equal(written.has("/../escape.txt"), false);
});
