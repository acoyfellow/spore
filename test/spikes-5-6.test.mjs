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
