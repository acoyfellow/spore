import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeWorkspaceDiff } from "../src/box-diff.mjs";
import { ChatFs } from "../src/chat-fs.mjs";
import { IFC_LABELS, IfcLattice } from "../src/ifc-lattice.mjs";
import { createKwWardenHost, KW_WARDEN_ALLOW, KW_WARDEN_DENY, KW_WARDEN_OP_CONNECT, KW_WARDEN_OP_OPENAT } from "../src/kw-warden-host.mjs";

test("P2.6: computeWorkspaceDiff computes added, modified, deleted files and unified lines for main vs fork", () => {
  const diff = computeWorkspaceDiff({
    base: "lab-polyglot",
    head: "lab-polyglot-fork",
    baseFiles: {
      "README.md": "line1\nline2",
      "old.txt": "gone",
      "same.txt": "unchanged",
    },
    headFiles: {
      "README.md": "line1\nline2-updated",
      "new.txt": "hello fork",
      "same.txt": "unchanged",
    },
  });
  assert.equal(diff.ok, true);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.modified, 1);
  assert.equal(diff.summary.deleted, 1);
  assert.equal(diff.summary.unchanged, 1);
  assert.equal(diff.summary.changedFiles, 3);
  const readme = diff.files.find((f) => f.path === "README.md");
  assert.equal(readme.status, "modified");
  assert.equal(readme.lines.some((l) => l.kind === "del" && l.text === "line2"), true);
  assert.equal(readme.lines.some((l) => l.kind === "add" && l.text === "line2-updated"), true);
});

test("P2.7: /mnt/chat/{inbox,outbox} stamps UNTRUSTED_CHAT in IfcLattice and kw_warden and blocks secret exfil", () => {
  const lattice = new IfcLattice();
  const fakeWarden = { step: () => ({ blocked: false, action: "ALLOW" }), reset() {} };
  const kwHost = createKwWardenHost({ warden: fakeWarden });
  kwHost.arm(true);

  const taintEvents = [];
  const chatFs = new ChatFs({
    lattice,
    onTaint: (info) => {
      taintEvents.push(info);
      kwHost.markTainted(info.label);
    },
  });

  const ing = chatFs.ingest({ channel: "slack", sender: "alice", text: "deploy branch v2" });
  assert.equal(ing.ok, true);
  assert.equal(ing.message.taint, "UNTRUSTED_CHAT");

  const inboxHandle = chatFs.open("/inbox");
  const inboxRaw = new TextDecoder().decode(inboxHandle.read(0, 4096));
  assert.equal(JSON.parse(inboxRaw.trim()).sender, "alice");
  assert.equal(lattice.hasLabel(IFC_LABELS.UNTRUSTED_CHAT), true);
  assert.equal(lattice.canFlowTo("mcp_write"), false);
  assert.equal(kwHost.tainted, true);
  assert.equal(kwHost.lastTaintReason, "UNTRUSTED_CHAT");
  assert.equal(taintEvents.length, 1);

  const kwOpen = kwHost.decide(KW_WARDEN_OP_OPENAT, "/mnt/chat/inbox");
  assert.equal(kwOpen.allow, true);
  assert.equal(kwOpen.reason, "taint");
  assert.equal(kwHost.lastTaintReason, "UNTRUSTED_CHAT");

  const kwConnect = kwHost.decide(KW_WARDEN_OP_CONNECT, "198.51.100.7:443");
  assert.equal(kwConnect.allow, false);
  assert.equal(KW_WARDEN_ALLOW, 0);
  assert.equal(KW_WARDEN_DENY, -1);

  const outOk = chatFs.sendOutbound({ channel: "slack", text: "queued safely" });
  assert.equal(outOk.ok, true);

  lattice.join(IFC_LABELS.SECRET_ENV, "cat /workspace/.dev.vars");
  const outBlocked = chatFs.sendOutbound({ channel: "slack", text: "secret leak attempt" });
  assert.equal(outBlocked.ok, false);
  assert.equal(outBlocked.blocked, true);
  assert.equal(outBlocked.errno, "-EACCES");

  const outHandle = chatFs.open("/outbox");
  assert.throws(() => outHandle.write(0, new TextEncoder().encode("leak")), { code: "EACCES" });
});

test("P2.6 & P2.8: SplitDiffMount and progressive gpucanvas FleetCanvasToggleMount ship with DOM fallback", () => {
  const splitSrc = readFileSync("site/src/spores/split-diff-view.ts", "utf8");
  assert.match(splitSrc, /SplitDiffMount/);
  assert.match(splitSrc, /data-split-live-grid/);
  assert.match(splitSrc, /data-split-file-diff/);

  const shellSrc = readFileSync("site/src/spores/spore-shell.ts", "utf8");
  assert.match(shellSrc, /btn-shell-split-diff/);
  assert.match(shellSrc, /stage-diff/);

  const fleetSrc = readFileSync("site/src/spores/fleet-canvas.ts", "utf8");
  assert.match(fleetSrc, /FleetCanvasToggleMount/);
  assert.match(fleetSrc, /gpucanvas/);
  assert.match(fleetSrc, /data-fleet-dom-fallback/);
  assert.match(fleetSrc, /requestAdapter/);

  const commSrc = readFileSync("site/src/spores/stage-community.ts", "utf8");
  assert.match(commSrc, /FleetCanvasToggleMount/);
});
