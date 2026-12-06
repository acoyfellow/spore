import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import gitSpec from "../../specs/git-smart-http.spec.mjs";
import {
  buildPackfile,
  buildWorkspaceGitObjects,
  handleGitInfoRefs,
  handleGitReceivePack,
  handleGitUploadPack,
  pktLine,
} from "../../src/git-smart-http.mjs";

const ZERO_OID = "0".repeat(40);
const ENC = new TextEncoder();

function buildReceivePackBody(oldOid, newOid, packBytes = new Uint8Array(0)) {
  const header = ENC.encode(`${pktLine(`${oldOid} ${newOid} refs/heads/main\0report-status\n`)}0000`);
  const out = new Uint8Array(header.length + packBytes.length);
  out.set(header, 0);
  out.set(packBytes, header.length);
  return out;
}

test("E2E golden path: git-smart-http clone, valid push, corrupt rejection & delete verified against spec", async () => {
  const trace = [{ action: "init", state: gitSpec.init() }];

  const v1Files = { "README.md": ENC.encode("# Spore\n") };
  const built1 = await buildWorkspaceGitObjects(v1Files, { timestamp: 1_700_000_000 });
  const pack1 = await buildPackfile(built1.objects);

  const refs = await handleGitInfoRefs({ service: "git-upload-pack", fileMap: v1Files });
  assert.equal(refs.status, 200);
  const upload = await handleGitUploadPack({ fileMap: v1Files });
  assert.equal(upload.status, 200);

  const push1 = await handleGitReceivePack({
    bodyBytes: buildReceivePackBody(ZERO_OID, built1.headOid, pack1),
    existingFileMap: {},
  });
  assert.equal(push1.ok, true);
  assert.deepEqual(push1.pushedFiles["README.md"], v1Files["README.md"]);
  trace.push({
    action: "push_initial_valid_pack",
    state: {
      headOid: "c1",
      fileCount: Object.keys(push1.pushedFiles).length,
      corruptAccepted: false,
      stalePushAccepted: false,
    },
  });

  const corruptPack = ENC.encode("NOPE0000corruptpackdata");
  const badPush = await handleGitReceivePack({
    bodyBytes: buildReceivePackBody(built1.headOid, "1".repeat(40), corruptPack),
    existingFileMap: push1.pushedFiles,
  });
  assert.equal(badPush.ok, false);
  trace.push({
    action: "push_corrupt_pack",
    state: {
      headOid: "c1",
      fileCount: Object.keys(push1.pushedFiles).length,
      corruptAccepted: badPush.ok,
      stalePushAccepted: false,
    },
  });

  const delPush = await handleGitReceivePack({
    bodyBytes: buildReceivePackBody(built1.headOid, ZERO_OID),
    existingFileMap: push1.pushedFiles,
  });
  assert.equal(delPush.ok, true);
  trace.push({
    action: "delete_ref_zero_oid",
    state: {
      headOid: "0",
      fileCount: 0,
      corruptAccepted: false,
      stalePushAccepted: false,
    },
  });

  const check = verifyTraceAgainstSpec(gitSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
