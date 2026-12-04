import test from "node:test";
import assert from "node:assert/strict";
import { buildBrowserFbC, blitBrowserPageToFb0 } from "../src/spores/browser-fb.mjs";
import { runQueuesLab } from "../src/spores/queues.mjs";

function mockEnv() {
  const calls = [];
  let generation = 0;
  const stub = {
    async fetch(req) {
      const url = new URL(req.url);
      const body = req.method === "POST" ? await req.json() : {};
      calls.push(url.pathname);
      let out = {};
      if (url.pathname === "/snapshot/take") out = { generation: ++generation };
      if (url.pathname === "/exec") {
        const bad = body.cmd.includes("exit 7");
        out = { exitCode: bad ? 7 : 0, stdout: bad ? "" : "ok", stderr: bad ? "poison" : "" };
      }
      return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
    },
  };
  return { calls, env: { SPORE: { idFromName: (n) => n, get: () => stub } } };
}

test("buildBrowserFbC is clean C with taint banner", () => {
  const c = buildBrowserFbC({
    title: 'Evil "page"\n',
    host: "example.com",
    status: "200",
    words: 10,
    links: 2,
    bitboardHex: "0x0F",
    previewLines: ['say "hi"\\n', "line two"],
  });
  assert.ok(c.startsWith('#include "spore_fb.h"'));
  assert.ok(c.includes("UNTRUSTED_WEB TAINTED"));
  assert.ok(c.includes("sfb_present"));
  for (const m of c.matchAll(/"([^"\n]*)"/g)) assert.ok(!m[1].includes("\\"));
  assert.ok(!c.includes(String.fromCharCode(47, 47)));
});

test("blit posts customSource to display/evolve", async () => {
  const { env, calls } = mockEnv();
  const r = await blitBrowserPageToFb0({ env, box: "b", title: "t", host: "h", status: "ok", words: 1, links: 1, bitboardHex: "0x1", textPreview: "a\nb" });
  assert.equal(r.zeroContainers, true);
  assert.ok(calls.includes("/display/evolve"));
});

test("queues demo routes poison to DLQ then replays", async () => {
  const { env, calls } = mockEnv();
  const demo = await runQueuesLab({ env, action: "demo", box: "q1" });
  assert.equal(demo.ok, true);
  assert.equal(demo.queue.length, 3);
  assert.equal(demo.dlq.length, 1);
  assert.equal(demo.dlq[0].id, "job-2");
  assert.equal(demo.dlq[0].snapshotGeneration, 1);
  assert.equal(demo.dlq[0].error, "poison");
  const replay = await runQueuesLab({ env, action: "replay", box: "q1" });
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.restoredGeneration, 1);
  assert.ok(calls.includes("/snapshot/restore"));
  assert.equal(replay.zeroContainers, true);
});
