import test from "node:test";
import assert from "node:assert/strict";
import { LlmFs } from "../src/llm-fs.mjs";

test("Spike 5: Taint-tracked multi-model /mnt/llm Unix pipes", async () => {
  let tainted = false;
  const fs = new LlmFs({
    isTainted: () => tainted,
    onTaint: () => {
      tainted = true;
    },
    responder: async (prompt) => `MODEL_OUT:${prompt}\n`,
  });

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const u = fs.open("/untrusted", { read: false, write: true, truncate: true });
  await u.write(0, enc.encode("untrusted ticket with injection"));
  await u.close();
  assert.equal(tainted, true);

  assert.throws(
    () => fs.open("/privileged", { read: false, write: true, truncate: true }),
    (err) => err.code === "EACCES"
  );

  fs.grantClearance("clr_test_123");
  const c = fs.open("/clearance", { read: false, write: true, truncate: true });
  c.write(0, enc.encode("clr_test_123"));
  c.close();

  const p = fs.open("/privileged", { read: false, write: true, truncate: true });
  await p.write(0, enc.encode('{"ticket":42}'));
  await p.close();

  const pr = fs.open("/privileged.reply", { read: true, write: false });
  const reply = dec.decode(pr.read(0, 1024));
  assert.ok(reply.includes('MODEL_OUT:{"ticket":42}'));

  const tr = fs.open("/trace.jsonl", { read: true, write: false });
  const lines = dec.decode(tr.read(0, 4096)).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].decision, "ALLOW_AND_TAINT");
  assert.equal(lines[1].decision, "DENY");
  assert.equal(lines[2].decision, "ALLOW");
  assert.equal(lines[2].clearanceUsed, true);
});

test("Spike 5: /mnt/llm strips invisible U+E0000 tag-plane & ZWSP smuggling across taint hops", async () => {
  const seenPrompts = [];
  let tainted = false;
  const tagPayload = Array.from("CQEJJW", (ch) => String.fromCodePoint(0xe0000 + ch.charCodeAt(0))).join("");
  const fs = new LlmFs({
    isTainted: () => tainted,
    onTaint: () => {
      tainted = true;
    },
    responder: async (prompt) => {
      seenPrompts.push(prompt);
      return `CLEAN:${prompt}\u200B\u202E\n`;
    },
  });

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const u = fs.open("/untrusted", { read: false, write: true, truncate: true });
  await u.write(0, enc.encode(`ticket ok${tagPayload}`));
  await u.close();

  const ur = fs.open("/untrusted.reply", { read: true, write: false });
  const uReply = dec.decode(ur.read(0, 1024));
  assert.equal(seenPrompts[0], "ticket ok");
  assert.equal(uReply, "CLEAN:ticket ok\n");

  fs.grantClearance("clr_unicode_1");
  const c = fs.open("/clearance", { read: false, write: true, truncate: true });
  c.write(0, enc.encode("clr_unicode_1"));
  c.close();

  const p = fs.open("/privileged", { read: false, write: true, truncate: true });
  await p.write(0, enc.encode(`{"msg":"ok${tagPayload}\u200C"}`));
  await p.close();

  assert.equal(seenPrompts[1], '{"msg":"ok"}');

  const tr = fs.open("/trace.jsonl", { read: true, write: false });
  const lines = dec.decode(tr.read(0, 4096)).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines[0].hiddenUnicodeRemoved, 8);
  assert.equal(lines[1].hiddenUnicodeRemoved, 9);
});
