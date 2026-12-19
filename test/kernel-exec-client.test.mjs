import test from "node:test";
import assert from "node:assert/strict";
import { execViaKernelWorker } from "../src/kernel-exec-client.mjs";

test("execViaKernelWorker delegates cmd + workspace files to KERNEL_EXEC service binding", async () => {
  let received = null;
  const env = {
    KERNEL_EXEC: {
      async fetch(req) {
        received = await req.json();
        return Response.json({ ok: true, bootMs: 4, exitCode: 0, stdout: "42\n", stderr: "" });
      },
    },
  };
  const r = await execViaKernelWorker(env, { cmd: "qjs -e 'print(42)'", files: { "a.txt": "hi" } });
  assert.equal(r.supported, true);
  assert.equal(r.ok, true);
  assert.equal(r.stdout, "42\n");
  assert.equal(received.cmd, "qjs -e 'print(42)'");
  assert.equal(received.files["a.txt"], "hi");
});

test("execViaKernelWorker returns supported:false when binding is absent", async () => {
  const r = await execViaKernelWorker({}, { cmd: "uname -s" });
  assert.equal(r.supported, false);
});
