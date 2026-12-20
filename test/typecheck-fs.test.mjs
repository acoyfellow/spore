import assert from "node:assert/strict";
import test from "node:test";
import { TypecheckFs } from "../src/typecheck-fs.mjs";

function makeMockTsrsEnv() {
  return {
    TSRS: {
      async fetch(req) {
        const body = await req.json();
        const files = body?.files || {};
        const diagnostics = [];
        for (const [file, src] of Object.entries(files)) {
          if (String(src).includes("number = \"")) {
            diagnostics.push({ file, line: 1, code: "TS2322", message: "Type 'string' is not assignable to type 'number'." });
          }
        }
        return new Response(JSON.stringify({ ok: diagnostics.length === 0, exitCode: diagnostics.length ? 1 : 0, diagnostics }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  };
}

test("TypecheckFs /mnt/typecheck checks inline TS via env.TSRS service binding with zero main-Worker Wasm", async () => {
  const fs = new TypecheckFs({
    env: makeMockTsrsEnv(),
    listWorkspaceFiles: () => ({ "ok.ts": "export const n: number = 7;\n" }),
  });
  const names = new Set((await fs.readdir("/")).map((e) => e.name));
  assert.ok(names.has("check"));
  assert.ok(names.has("run"));
  assert.ok(names.has("diagnostics.json"));
  assert.ok(names.has("summary"));

  const hBad = await fs.open("/check");
  hBad.write(0, new TextEncoder().encode("const x: number = \"oops\";\n"));
  await hBad.close();

  const diag = JSON.parse(new TextDecoder().decode((await fs.open("/diagnostics.json")).read(0, 8192)));
  assert.equal(diag.ok, false);
  assert.equal(diag.diagnostics.length, 1);
  assert.equal(diag.engine, "tsrs-service-binding");

  const hRun = await fs.open("/run");
  hRun.write(0, new TextEncoder().encode("workspace\n"));
  await hRun.close();

  const st = JSON.parse(new TextDecoder().decode((await fs.open("/status")).read(0, 4096)));
  assert.equal(st.wasmInMainWorkerBytes, 0);
  assert.equal(st.lastOk, true);
  assert.equal(st.runCount, 2);

  await assert.rejects(() => fs.getattr("/../etc/passwd"), /path traversal blocked/);
});
