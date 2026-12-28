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
  readReceivePackRefUpdates,
} from "../../src/git-smart-http.mjs";
import { evaluateCrewGitPush } from "../../src/crew-passports.mjs";
import { exploreSpec } from "../../scripts/model-check.mjs";

const ZERO_OID = "0".repeat(40);
const ENC = new TextEncoder();

function buildReceivePackBody(oldOid, newOid, packBytes = new Uint8Array(0), ref = "refs/heads/main") {
  const header = ENC.encode(`${pktLine(`${oldOid} ${newOid} ${ref}\0report-status\n`)}0000`);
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
      crewMovedMain: false,
      crewFeatureRefs: 0,
    },
  });

  const crewMainBody = buildReceivePackBody(built1.headOid, "2".repeat(40));
  const crewMain = evaluateCrewGitPush({
    refUpdates: readReceivePackRefUpdates(crewMainBody),
    isBranchBox: true,
    requireRefs: true,
  });
  assert.equal(crewMain.allow, false);
  assert.equal(crewMain.code, "FORBIDDEN_CREW_PUSH_TO_MAIN");
  trace.push({
    action: "crew_push_main",
    state: {
      headOid: "c1",
      fileCount: Object.keys(push1.pushedFiles).length,
      corruptAccepted: false,
      stalePushAccepted: false,
      crewMovedMain: crewMain.allow,
      crewFeatureRefs: 0,
    },
  });

  const crewFeatureBody = buildReceivePackBody(ZERO_OID, "3".repeat(40), new Uint8Array(0), "refs/heads/rig/step-1");
  const crewFeature = evaluateCrewGitPush({
    refUpdates: readReceivePackRefUpdates(crewFeatureBody),
    isBranchBox: true,
    requireRefs: true,
  });
  assert.equal(crewFeature.allow, true);
  const crewTrunkFeature = evaluateCrewGitPush({
    refUpdates: readReceivePackRefUpdates(crewFeatureBody),
    isBranchBox: false,
    requireRefs: true,
  });
  assert.equal(crewTrunkFeature.allow, true);
  const crewTrunkMain = evaluateCrewGitPush({
    refUpdates: readReceivePackRefUpdates(crewMainBody),
    isBranchBox: false,
    requireRefs: true,
  });
  assert.equal(crewTrunkMain.allow, false);
  assert.equal(crewTrunkMain.code, "FORBIDDEN_CREW_PUSH_TO_MAIN");
  trace.push({
    action: "crew_push_feature_ref",
    state: {
      headOid: "c1",
      fileCount: Object.keys(push1.pushedFiles).length,
      corruptAccepted: false,
      stalePushAccepted: false,
      crewMovedMain: false,
      crewFeatureRefs: 1,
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
      crewMovedMain: false,
      crewFeatureRefs: 1,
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
      crewMovedMain: false,
      crewFeatureRefs: 1,
    },
  });

  const check = verifyTraceAgainstSpec(gitSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});

test("git-smart-http spec catches a config that lets crew passports move main", () => {
  const res = exploreSpec(gitSpec, gitSpec.crewBrokenConfig);
  assert.equal(res.ok, false);
  assert.equal(res.violatedInvariant, "CrewNeverMovesMain");
});
