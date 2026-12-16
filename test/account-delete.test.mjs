import test from "node:test";
import assert from "node:assert/strict";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";
import { RegistryServices } from "../src/box-registry.mjs";
import { isSessionRevokedByWatermark, ownerScopeHash } from "../src/auth.mjs";
import {
  buildAccountDeletionManifest,
  buildDeleteConfirmationPhrase,
  createAccountDeleteChallenge,
  getAccountRevocationWatermark,
  isInteractiveAccountDeleteAllowed,
  purgeAccountInRegistry,
  purgeExternalBoxData,
  purgeUserR2Artifacts,
  transferAndCleanAccountInRegistry,
  verifyAccountDeleteChallenge,
  verifyDeleteConfirmation,
} from "../src/account-delete.mjs";

function makeRegistryServices() {
  const { sql } = createSeededDoSqlite();
  return new RegistryServices({ storage: { sql } });
}

function makeMockR2(initialKeys = []) {
  const map = new Map();
  for (const key of initialKeys) {
    map.set(key, new Uint8Array([1, 2, 3]));
  }
  return {
    map,
    async list({ prefix = "", limit = 500 } = {}) {
      const objects = [];
      for (const key of map.keys()) {
        if (key.startsWith(prefix)) {
          objects.push({ key });
          if (objects.length >= limit) {break;}
        }
      }
      return { objects, truncated: false };
    },
    async delete(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        map.delete(String(k));
      }
    },
  };
}

test("account delete auth gate blocks anonymous, crew passports, and git tokens", () => {
  assert.equal(isInteractiveAccountDeleteAllowed({ authenticated: false, authMode: "anonymous", user: null }).allow, false);
  const crewGate = isInteractiveAccountDeleteAllowed({
    authenticated: true,
    authMode: "crew-passport",
    user: { email: "alice@example.com", provider: "crew-passport" },
  });
  assert.equal(crewGate.allow, false);
  assert.equal(crewGate.code, "CREW_CANNOT_DELETE_ACCOUNT");

  const gitGate = isInteractiveAccountDeleteAllowed({
    authenticated: true,
    authMode: "git-token",
    user: { email: "alice@example.com", provider: "git-token" },
  });
  assert.equal(gitGate.allow, false);
  assert.equal(gitGate.code, "INTERACTIVE_SESSION_REQUIRED");

  const okGate = isInteractiveAccountDeleteAllowed({
    authenticated: true,
    authMode: "session",
    user: { email: "alice@example.com", provider: "cloudflare-oauth" },
  });
  assert.equal(okGate.allow, true);
});

test("account delete confirmation phrase and signed challenge reject mismatches and expiry", async () => {
  assert.equal(buildDeleteConfirmationPhrase("Alice"), "DELETE ALL alice");
  assert.equal(
    verifyDeleteConfirmation({ handle: "alice", email: "alice@example.com", confirmPhrase: "DELETE alice" }).ok,
    false
  );
  assert.equal(
    verifyDeleteConfirmation({
      handle: "alice",
      email: "alice@example.com",
      confirmPhrase: "DELETE ALL alice",
      confirmEmail: "bob@example.com",
    }).ok,
    false
  );
  assert.equal(
    verifyDeleteConfirmation({
      handle: "alice",
      email: "alice@example.com",
      confirmPhrase: "DELETE ALL alice",
      confirmEmail: "alice@example.com",
    }).ok,
    true
  );

  const now = 1_800_000_000_000;
  const ch = await createAccountDeleteChallenge({
    email: "alice@example.com",
    handle: "alice",
    secret: "test-secret-key",
    nowMs: now,
    ttlMs: 60_000,
  });
  assert.equal(ch.ok, true);

  const valid = await verifyAccountDeleteChallenge({
    token: ch.token,
    email: "alice@example.com",
    handle: "alice",
    secret: "test-secret-key",
    nowMs: now + 10_000,
  });
  assert.equal(valid.ok, true);

  const wrongUser = await verifyAccountDeleteChallenge({
    token: ch.token,
    email: "bob@example.com",
    handle: "alice",
    secret: "test-secret-key",
    nowMs: now + 10_000,
  });
  assert.equal(wrongUser.ok, false);

  const expired = await verifyAccountDeleteChallenge({
    token: ch.token,
    email: "alice@example.com",
    handle: "alice",
    secret: "test-secret-key",
    nowMs: now + 120_000,
  });
  assert.equal(expired.ok, false);
});

test("purgeAccountInRegistry cascades across all tables, scrubs shared_with, revokes sessions, and verifies 0 remaining", async () => {
  const services = makeRegistryServices();
  const aliceId = { authenticated: true, user: { sub: "sub-alice", email: "alice@example.com" } };
  const bobId = { authenticated: true, user: { sub: "sub-bob", email: "bob@example.com" } };

  services.communityStore.upsertProfile({
    email: "alice@example.com",
    handle: "alice",
    displayName: "Alice",
    avatarUrl: "/api/avatars/u-alice-1.png",
  });
  services.communityStore.upsertProfile({ email: "bob@example.com", handle: "bob", displayName: "Bob" });

  const aliceBox = await services.boxRegistry.createBox({ name: "app", identity: aliceId, visibility: "public" });
  const aliceBranch = await services.boxRegistry.createBox({ name: "app--feat-1", identity: aliceId, visibility: "private" });
  const bobBox = await services.boxRegistry.createBox({ name: "bob-repo", identity: bobId, visibility: "private" });
  services.boxRegistry.updateBox(bobBox.record, { sharedWith: ["alice@example.com", "carol@example.com"] }, bobId);

  services.communityStore.toggleStar({ boxName: "bob-repo", userEmail: "alice@example.com" });
  services.communityStore.toggleStar({ boxName: "app", userEmail: "bob@example.com" });
  services.communityStore.recordFork({ sourceBox: "bob-repo", targetBox: "app", actorHandle: "alice" });
  services.cellRegistry.saveCell("alice@example.com", {
    accountId: "acc-1",
    workerName: "alice-cell",
    cellUrl: "https://alice.workers.dev",
    bindings: ["durable_objects"],
  });
  services.pushSubscriptions.subscribe({
    box: "app",
    ownerEmail: "alice@example.com",
    endpoint: "https://push.example.com/sub/1",
  });
  const enrolled = await services.crewPassports.enrollAgent({
    handle: "alice-bot",
    role: "builder",
    ownerEmail: "alice@example.com",
    publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    boxes: ["app", "app--*"],
  });
  assert.equal(enrolled.ok, true);
  services.crewPassports.issueBoxGrant({
    agentId: enrolled.agent.agentId,
    box: "app",
    tools: ["read", "exec"],
    ownerEmail: "alice@example.com",
  });

  const manifest = buildAccountDeletionManifest({ services, email: "alice@example.com" });
  assert.equal(manifest.handle, "alice");
  assert.equal(manifest.counts.boxes, 2);
  assert.equal(manifest.counts.branches, 1);
  assert.equal(manifest.counts.repos, 1);
  assert.equal(manifest.counts.sharedWithRefs, 1);
  assert.equal(manifest.counts.cells, 1);
  assert.equal(manifest.counts.pushSubscriptions, 1);
  assert.equal(manifest.counts.crewAgents, 1);
  assert.equal(manifest.counts.crewGrants, 1);

  const deleteTime = 1_800_000_050_000;
  const purged = purgeAccountInRegistry({ services, email: "alice@example.com", nowMs: deleteTime, reason: "user_self_delete" });
  assert.equal(purged.ok, true);
  assert.equal(purged.registryVerification.verifiedClean, true);
  for (const [k, v] of Object.entries(purged.registryVerification.remaining)) {
    assert.equal(v, 0, `expected zero remaining for ${k}`);
  }
  assert.equal(purged.deletedBoxes.length, 2);
  assert.equal(purged.deletedBoxes.some((b) => b.doName === aliceBox.record.doName), true);
  assert.equal(purged.deletedBoxes.some((b) => b.doName === aliceBranch.record.doName), true);

  const bobAfter = services.boxRegistry.getById(bobBox.record.id);
  assert.deepEqual(bobAfter.sharedWith, ["carol@example.com"]);
  assert.equal(services.communityStore.getProfileByHandle("bob")?.handle, "bob");

  const authCheck = await services.crewPassports.authenticateBearerToken(enrolled.token);
  assert.equal(authCheck.ok, false);

  const watermark = getAccountRevocationWatermark(services.sql, "alice@example.com");
  assert.equal(watermark, deleteTime);
  assert.equal(
    isSessionRevokedByWatermark(
      { authenticated: true, authMode: "session", sessionIatMs: deleteTime - 5_000, user: { email: "alice@example.com" } },
      watermark
    ),
    true
  );
  assert.equal(
    isSessionRevokedByWatermark(
      { authenticated: true, authMode: "session", sessionIatMs: deleteTime + 5_000, user: { email: "alice@example.com" } },
      watermark
    ),
    false
  );
});

test("purgeExternalBoxData and purgeUserR2Artifacts wipe DO storage, GIT_ENGINE repo, and all R2 keys", async () => {
  const scope = await ownerScopeHash("alice@example.com");
  const r2 = makeMockR2([
    "boxes/u-123--app/file.txt",
    "branch-swarm/u-123--app/snap.json",
    "og/app.png",
    "boards/alice/app.json",
    `avatars/${scope}-abc.png`,
    "boxes/other-user/keep.txt",
  ]);
  const purgedDos = [];
  const deletedGitRepos = [];
  const env = {
    SPORE_BINS: r2,
    SPORE: {
      idFromName(name) {
        return name;
      },
      get(id) {
        return {
          async fetch(req) {
            const u = new URL(req.url);
            purgedDos.push({ id, path: u.pathname, purge: u.searchParams.get("purge") });
            return Response.json({ ok: true, purged: true, verifiedClean: true });
          },
        };
      },
    },
    GIT_ENGINE: {
      async fetch(req) {
        const u = new URL(req.url);
        deletedGitRepos.push({ method: req.method, path: u.pathname });
        return Response.json({ ok: true, deleted: true, verifiedClean: true, existed: true });
      },
    },
  };

  const boxPurge = await purgeExternalBoxData({
    env,
    boxName: "app",
    doName: "u-123--app",
    ownerHandle: "alice",
  });
  assert.equal(boxPurge.ok, true);
  assert.equal(boxPurge.doPurged, true);
  assert.equal(boxPurge.gitVerifiedClean, true);
  assert.equal(boxPurge.r2Remaining, 0);
  assert.equal(purgedDos.length, 1);
  assert.equal(purgedDos[0].purge, "1");
  assert.equal(deletedGitRepos.every((r) => r.method === "DELETE"), true);

  const userR2 = await purgeUserR2Artifacts({
    env,
    email: "alice@example.com",
    handle: "alice",
    avatarUrl: `/api/avatars/${scope}-abc.png`,
  });
  assert.equal(userR2.ok, true);
  assert.equal(userR2.remainingCount, 0);
  assert.deepEqual([...r2.map.keys()], ["boxes/other-user/keep.txt"]);
});

test("transferAndCleanAccountInRegistry transfers kept boxes & crew passports and wipes probes + duplicate profile", async () => {
  const services = makeRegistryServices();
  const realId = { authenticated: true, user: { sub: "real-sub", email: "jordan@example.com" } };
  const dupId = { authenticated: true, user: { sub: "jordan-dup", email: "jordan-dup@example.com" } };

  services.communityStore.upsertProfile({ email: "jordan@example.com", handle: "jordan", displayName: "Jordan" });
  services.communityStore.upsertProfile({ email: "jordan-dup@example.com", handle: "jordan-2", displayName: "jordan" });

  await services.boxRegistry.createBox({ name: "mcp", identity: realId, visibility: "private" });
  const rigBox = await services.boxRegistry.createBox({ name: "rig", identity: dupId, visibility: "public" });
  const stepBox = await services.boxRegistry.createBox({ name: "rig--br-step-1", identity: dupId, visibility: "private" });
  const probeBox = await services.boxRegistry.createBox({ name: "rig--br-gc-probe-1", identity: dupId, visibility: "private" });

  const myAx = await services.crewPassports.enrollAgent({
    handle: "my-ax",
    role: "builder",
    ownerEmail: "jordan-dup@example.com",
    publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    boxes: ["rig--*"],
  });
  const probeAgent = await services.crewPassports.enrollAgent({
    handle: "gc-probe",
    role: "builder",
    ownerEmail: "jordan-dup@example.com",
    publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB" },
    boxes: ["rig--br-gc-probe-1"],
  });

  const res = transferAndCleanAccountInRegistry({
    services,
    sourceEmail: "jordan-dup@example.com",
    targetEmail: "jordan@example.com",
    keepBoxNames: ["rig", "rig--br-step-1"],
    deleteBoxNames: ["rig--br-gc-probe-1"],
    keepAgentHandles: ["my-ax"],
    deleteAgentHandles: ["gc-probe"],
    deleteSourceProfile: true,
  });

  assert.equal(res.ok, true);
  assert.equal(res.registryVerification.verifiedClean, true);
  assert.equal(res.transferredBoxes.length, 2);
  assert.equal(res.deletedBoxes.length, 1);
  assert.equal(res.deletedBoxes[0].doName, probeBox.record.doName);
  assert.equal(res.transferredAgents.length, 1);
  assert.equal(res.deletedAgents.length, 1);

  assert.equal(services.communityStore.getProfileByHandle("jordan-2"), null);
  assert.equal(services.boxRegistry.getById(rigBox.record.id)?.ownerEmail, "jordan@example.com");
  assert.equal(services.boxRegistry.getById(stepBox.record.id)?.ownerEmail, "jordan@example.com");
  assert.equal(services.boxRegistry.getById(probeBox.record.id), null);

  const liveAgentAuth = await services.crewPassports.authenticateBearerToken(myAx.token);
  assert.equal(liveAgentAuth.ok, true);
  assert.equal(liveAgentAuth.agent.ownerEmail, "jordan@example.com");

  const deadProbeAuth = await services.crewPassports.authenticateBearerToken(probeAgent.token);
  assert.equal(deadProbeAuth.ok, false);
});

test('Scoped cleanup never targets an unqualified repo or a prefix neighbor',async()=>{
  const doName='u-123--app';
  const retained=['boxes/app/index','boxes/u-456--app/index','og/u-123--apple.png','branch-swarm/app/snap.json'];
  const bucket=makeMockR2([...retained,`boxes/${doName}/index`,`branch-swarm/${doName}/snap.json`]);
  const targets=[];
  const env={SPORE_BINS:bucket,GIT_ENGINE:{fetch(request){
    targets.push(new URL(request.url).pathname);
    return Response.json({ok:true,deleted:true,verifiedClean:true});
  }}};
  assert.equal((await purgeExternalBoxData({env,scoped:true,boxName:'app'})).ok,false);
  const result=await purgeExternalBoxData({env,scoped:true,boxName:'app',doName});
  assert.equal(result.ok,true);
  assert.deepEqual(targets,[`/repo/${doName}`]);
  assert.deepEqual([...bucket.map.keys()],retained);
});
