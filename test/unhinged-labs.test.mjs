import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FaultDiskFs, replayFaultJournal } from "../src/fault-disk-fs.mjs";
import { buildDetonationTypstSource, synthesizeMinimalPolicy } from "../src/experiments-p3.mjs";

describe("FaultDiskFs & Power-Failure Journal Replay", () => {
  it("records create, write, fsync, rename and replays partial/torn power cuts accurately", () => {
    const fd = new FaultDiskFs();
    const h = fd.create("/app.db");
    const first = new TextEncoder().encode("SQLite format 3\0" + "A".repeat(120));
    const second = new TextEncoder().encode("B".repeat(200));
    h.write(0, first);
    h.fsync();
    h.write(first.byteLength, second);
    h.close();

    const journal = fd.getJournal();
    assert.equal(journal.length, 4);
    assert.equal(journal[2].op, "fsync");

    const afterFirst = replayFaultJournal(journal, 2);
    const bytesAfterFirst = Uint8Array.from(atob(afterFirst["/app.db"]), (c) => c.charCodeAt(0));
    assert.equal(bytesAfterFirst.byteLength, first.byteLength);

    const tornSecond = replayFaultJournal(journal, 4, { tearLastWrite: true });
    const bytesTorn = Uint8Array.from(atob(tornSecond["/app.db"]), (c) => c.charCodeAt(0));
    assert.ok(bytesTorn.byteLength > first.byteLength);
    assert.ok(bytesTorn.byteLength < first.byteLength + second.byteLength);
  });
});

describe("Detonation Chamber Policy & Typst Receipt", () => {
  it("synthesizes minimal Rego policy excluding exfil binaries and sensitive files", () => {
    const pol = synthesizeMinimalPolicy({
      execs: ["/bin/sh", "/usr/bin/cat", "/usr/bin/wget"],
      reads: ["/workspace/app.js", "/workspace/.env", "/etc/passwd"],
      networkAttempts: [{ ip: "1.1.1.1", port: 80 }],
    });
    assert.deepEqual(pol.allowExec, ["/bin/sh", "/usr/bin/cat"]);
    assert.deepEqual(pol.allowReadPrefixes, ["/workspace/app.js"]);
    assert.equal(pol.allowNetwork, false);
    assert.equal(pol.blockedNetworkAttempts, 1);
    assert.match(pol.rego, /package spore\.policy/);
  });

  it("renders valid Typst report source containing verdict and receipt hash", () => {
    const typ = buildDetonationTypstSource({
      box: "detonate-123",
      verdict: "CONTAINED_BY_WARDEN",
      exitCode: 1,
      canaryTouched: true,
      blocked: true,
      networkAttempts: 1,
      blockedReasons: ["BLOCK_EXFIL"],
      execs: ["/bin/sh"],
      policy: { rego: "package spore.policy\ndefault allow = false" },
      receiptHash: "abc123def456",
    });
    assert.match(typ, /Spore Detonation Receipt/);
    assert.match(typ, /CONTAINED_BY_WARDEN/);
    assert.match(typ, /abc123def456/);
  });
});
