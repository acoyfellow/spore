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
      if (url.pathname === "/snapshot/take") {out = { generation: ++generation };}
      if (url.pathname === "/exec") {
        const bad = body.cmd.includes("exit 7");
        out = { exitCode: bad ? 7 : 0, stdout: bad ? "" : "ok", stderr: bad ? "poison" : "" };
      }
      return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
    },
  };
  return { calls, env: { SPORE: { idFromName: (n) => n, get: () => stub } } };
}

const SAMPLE = {
  title: 'Evil "page"\n',
  host: "example.com",
  status: "200",
  words: 10,
  links: 2,
  bitboardHex: "0x0F",
  previewLines: [String.raw`say "hi"\n`, "line two"],
};

function stringLiterals(c) {
  return [...c.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]);
}

test("buildBrowserFbC is structurally valid C with taint banner", () => {
  const c = buildBrowserFbC(SAMPLE);
  assert.match(c, /^#include "spore_fb\.h"/);
  assert.match(c, /int main\(void\) \{\n {2}if \(sfb_init\(\) < 0\) return 1;/);
  assert.equal((c.match(/sfb_present\(\);/g) || []).length, 1);
  assert.ok(c.indexOf("sfb_init") < c.indexOf("sfb_present"));
  assert.match(c, /sfb_text\(\d+, \d+, "UNTRUSTED_WEB TAINTED 200", 0xFFFFFF\);/);
  assert.equal(c.split("{").length, c.split("}").length);
  assert.ok(!new RegExp(`${String.fromCharCode(47, 47)}|${String.fromCharCode(47)}\\*`).test(c));
  for (const lit of stringLiterals(c)) assert.ok(!lit.includes("\\"));
});

test("buildBrowserFbC escapes quotes and newlines in title and preview", () => {
  const c = buildBrowserFbC(SAMPLE);
  const lits = stringLiterals(c);
  assert.ok(lits.includes("Evil 'page'"));
  assert.ok(lits.some((l) => /^say 'hi'/.test(l)));
  assert.equal(c.split("\n").filter((l) => /sfb_text\(18, 16,/.test(l)).length, 1);
  assert.ok(lits.every((l) => !/["%]/.test(l)));
});

test("buildBrowserFbC is adversarially bounded and defaults safely", () => {
  const hostile = buildBrowserFbC({
    title: "",
    host: '"); system("rm -rf /"); //',
    status: "%n%n",
    words: "NaN",
    links: undefined,
    bitboardHex: "0x1",
    previewLines: Array.from({ length: 30 }, (_, i) => `l${i}`),
  });
  assert.ok(stringLiterals(hostile).includes("UNTITLED"));
  assert.equal((hostile.match(/sfb_text\(24, \d+, "l\d+"/g) || []).length, 8);
  assert.match(hostile, /"WORDS 0 {2}LINKS 0"/);
  assert.ok(!/system\("/.test(hostile));
  assert.ok(!/"[^"\n]*"\);\s*system/.test(hostile));
  const none = buildBrowserFbC({ previewLines: "nope" });
  assert.equal((none.match(/sfb_text\(24, 1[1-9]\d,/g) || []).length, 0);
});

test("blit posts customSource to display/evolve and echoes the C artifact", async () => {
  const bodies = [];
  const stub = {
    async fetch(req) {
      bodies.push({ path: new URL(req.url).pathname, box: new URL(req.url).searchParams.get("box"), body: await req.json() });
      return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
    },
  };
  const env = { SPORE: { idFromName: (n) => n, get: () => stub } };
  const r = await blitBrowserPageToFb0({ env, box: "b", title: "t", host: "h", status: "ok", words: 1, links: 1, bitboardHex: "0x1", textPreview: "a\n\nb\r\nc" });
  assert.equal(r.zeroContainers, true);
  assert.equal(r.box, "b");
  assert.equal(r.ok, true);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].path, "/display/evolve");
  assert.equal(bodies[0].box, "b");
  assert.equal(bodies[0].body.appId, "custom");
  assert.match(bodies[0].body.customSource, /sfb_text\(24, 112, "a"/);
  assert.match(bodies[0].body.customSource, /sfb_text\(24, 144, "c"/);
});

test("blit propagates DO failure and survives non-JSON responses", async () => {
  const failing = { SPORE: { idFromName: (n) => n, get: () => ({ fetch: async () => new Response(JSON.stringify({ ok: false, error: "no fb0" }), { status: 500 }) }) } };
  const r = await blitBrowserPageToFb0({ env: failing, box: "x", title: "t", host: "h", status: "s", words: 0, links: 0, bitboardHex: "0x0" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "no fb0");
  assert.equal(r.zeroContainers, true);
  const garbage = { SPORE: { idFromName: (n) => n, get: () => ({ fetch: async () => new Response("<html>", { status: 502 }) }) } };
  const g = await blitBrowserPageToFb0({ env: garbage, box: "y", title: "t", host: "h", status: "s", words: 0, links: 0, bitboardHex: "0x0" });
  assert.equal(g.box, "y");
  assert.equal(g.ok, undefined);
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
  assert.equal(calls.filter((c) => c === "/snapshot/restore").length, 1);
  assert.equal(replay.zeroContainers, true);
});

test("queues replay on an empty or fully replayed DLQ fails closed", async () => {
  const { env, calls } = mockEnv();
  const empty = await runQueuesLab({ env, action: "replay", box: "never-ran" });
  assert.equal(empty.ok, false);
  assert.equal(empty.replayed, false);
  assert.equal(empty.error, "dlq empty");
  assert.equal(calls.length, 0);
  await runQueuesLab({ env, action: "demo", box: "q2" });
  assert.equal((await runQueuesLab({ env, action: "replay", box: "q2" })).replayed, true);
  const again = await runQueuesLab({ env, action: "replay", box: "q2" });
  assert.equal(again.ok, false);
  assert.equal(again.error, "dlq empty");
});

test("queues demo isolates poison and keeps good jobs done; DLQ is per box", async () => {
  const { env } = mockEnv();
  const a = await runQueuesLab({ env, action: "demo", box: "qa" });
  assert.deepEqual(a.queue.map((j) => j.status), ["done", "dead-lettered", "done"]);
  assert.equal(a.queue[1].exitCode, 7);
  assert.equal(a.dlq[0].replayed, false);
  assert.equal(a.wokenBox, "qa");
  const other = await runQueuesLab({ env, action: "replay", box: "qb" });
  assert.equal(other.error, "dlq empty");
});

test("queues replay reports failure when the patch still fails", async () => {
  const stub = {
    async fetch(req) {
      const url = new URL(req.url);
      let out = {};
      if (url.pathname === "/snapshot/take") out = { generation: 4 };
      if (url.pathname === "/exec") out = { exitCode: 7, stdout: "", stderr: "poison" };
      return new Response(JSON.stringify(out));
    },
  };
  const env = { SPORE: { idFromName: (n) => n, get: () => stub } };
  const demo = await runQueuesLab({ env, action: "demo", box: "qc" });
  assert.equal(demo.dlq.length, 3);
  const replay = await runQueuesLab({ env, action: "replay", box: "qc" });
  assert.equal(replay.ok, false);
  assert.equal(replay.replayed, false);
  assert.equal(replay.restoredGeneration, 0);
});
