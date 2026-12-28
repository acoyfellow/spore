import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CrewPassportStore,
  PROTECTED_GIT_REFS,
  canAdministerCrew,
  evaluateCrewBoxOwnership,
  evaluateCrewGitPush,
} from "../src/crew-passports.mjs";
import { readReceivePackRefUpdates, pktLine } from "../src/git-smart-http.mjs";
import { canManageBox, canReadBox, isCowBranchRecord } from "../src/box-registry.mjs";

const ZERO_OID = "0".repeat(40);
const NEW_OID = "a".repeat(40);
const ENC = new TextEncoder();

const admin = {
  authenticated: true,
  authMode: "c0-session",
  user: { email: "jordan@customer0.dev", isAdmin: true },
};
const signedInStranger = {
  authenticated: true,
  authMode: "c0-session",
  user: { email: "stranger@example.com", isAdmin: false },
};
const crewIdentityClaimingAdmin = {
  authenticated: true,
  authMode: "crew-passport",
  user: { email: "jordan@customer0.dev", isAdmin: true },
};
const anonymous = { authenticated: false, authMode: "anonymous", user: null };

function receivePackBody(...refs) {
  const lines = refs.map((ref, i) =>
    pktLine(`${ZERO_OID} ${NEW_OID} ${ref}${i === 0 ? "\0report-status" : ""}\n`)
  );
  return ENC.encode(`${lines.join("")}0000`);
}

describe("Crew administration is admin-only", () => {
  it("rejects anonymous, signed-in non-admins, and crew passports even when they claim isAdmin", () => {
    assert.equal(canAdministerCrew(anonymous), false);
    assert.equal(canAdministerCrew(null), false);
    assert.equal(canAdministerCrew(signedInStranger), false);
    assert.equal(canAdministerCrew(crewIdentityClaimingAdmin), false);
    assert.equal(canAdministerCrew({ ...admin, user: { ...admin.user, isAdmin: "true" } }), false);
    assert.equal(canAdministerCrew({ ...admin, user: { ...admin.user, email: "" } }), false);
  });

  it("accepts a signed-in human admin session", () => {
    assert.equal(canAdministerCrew(admin), true);
  });
});

describe("Crew passports cannot exceed their delegator's box rights", () => {
  const agent = { handle: "my-ax", displayName: "[my-ax]" };

  it("denies mutating a box the delegating human cannot manage", () => {
    const res = evaluateCrewBoxOwnership({ agent, manageAllowed: false });
    assert.equal(res.allow, false);
    assert.equal(res.status, 403);
    assert.equal(res.code, "FORBIDDEN_DELEGATOR_NOT_OWNER");
  });

  it("allows when the delegator can manage the box, or it is an anonymous scratch box", () => {
    assert.equal(evaluateCrewBoxOwnership({ agent, manageAllowed: true }).allow, true);
    assert.equal(evaluateCrewBoxOwnership({ agent, isAnonScratch: true }).allow, true);
  });

  it("denies with 401 when there is no agent", () => {
    const res = evaluateCrewBoxOwnership({ agent: null, manageAllowed: true });
    assert.equal(res.allow, false);
    assert.equal(res.status, 401);
  });
});

describe("Crew git push is feature-branch only", () => {
  it("parses ref updates from a receive-pack body", () => {
    const refs = readReceivePackRefUpdates(receivePackBody("refs/heads/feat-x", "refs/heads/main"));
    assert.deepEqual(
      refs.map((r) => r.ref),
      ["refs/heads/feat-x", "refs/heads/main"]
    );
  });

  it("allows feature-branch pushes on a trunk (non-branch) repo while still blocking protected refs", () => {
    const featRes = evaluateCrewGitPush({
      refUpdates: readReceivePackRefUpdates(receivePackBody("refs/heads/feat-x")),
      isBranchBox: false,
      requireRefs: true,
    });
    assert.equal(featRes.allow, true);
    const mainRes = evaluateCrewGitPush({
      refUpdates: readReceivePackRefUpdates(receivePackBody("refs/heads/main")),
      isBranchBox: false,
      requireRefs: true,
    });
    assert.equal(mainRes.allow, false);
    assert.equal(mainRes.code, "FORBIDDEN_CREW_PUSH_TO_MAIN");
  });

  for (const protectedRef of PROTECTED_GIT_REFS) {
    it(`rejects updating ${protectedRef} even on a branch box`, () => {
      const res = evaluateCrewGitPush({
        refUpdates: readReceivePackRefUpdates(receivePackBody("refs/heads/feat-x", protectedRef)),
        isBranchBox: true,
        requireRefs: true,
      });
      assert.equal(res.allow, false);
      assert.equal(res.status, 403);
      assert.equal(res.code, "FORBIDDEN_CREW_PUSH_TO_MAIN");
    });
  }

  it("rejects a receive-pack POST with no parseable ref updates", () => {
    const res = evaluateCrewGitPush({ refUpdates: [], isBranchBox: true, requireRefs: true });
    assert.equal(res.allow, false);
    assert.equal(res.code, "CREW_PUSH_REFS_REQUIRED");
  });

  it("allows feature-branch refs on a branch box", () => {
    const res = evaluateCrewGitPush({
      refUpdates: readReceivePackRefUpdates(receivePackBody("refs/heads/feat-x", "refs/heads/rig/step-2")),
      isBranchBox: true,
      requireRefs: true,
    });
    assert.equal(res.allow, true);
  });

  it("treats only cow-branch records as branch boxes", () => {
    assert.equal(isCowBranchRecord({ name: "rig", labTags: [] }), false);
    assert.equal(isCowBranchRecord({ name: "rig--branch-step2", labTags: [] }), true);
    assert.equal(isCowBranchRecord({ name: "rig-step2", labTags: ["cow:branch", "parent:rig"] }), true);
    assert.equal(isCowBranchRecord(null), false);
  });
});

describe("Role tool ceilings for the rig crew", () => {
  it("reviewer and scout passports never receive exec, write or git_push", async () => {
    const store = new CrewPassportStore();
    const { publicKeyJwk } = await import("../src/crew-passports.mjs").then((m) => m.generateAgentEd25519KeyPair());
    const muse = await store.enrollAgent({
      handle: "muse",
      role: "reviewer",
      ownerEmail: "jordan@customer0.dev",
      publicKeyJwk,
      boxes: ["rig-*"],
      tools: ["read", "exec", "write", "git_push", "record_verdict"],
    });
    assert.equal(muse.ok, true);
    assert.deepEqual(muse.agent.scopes.tools, ["read", "record_verdict"]);
    for (const action of ["exec", "write", "git_push"]) {
      assert.equal(store.authorizeAction(muse.agent, { box: "rig-a--branch-1", action }).allow, false);
    }
    const scout = await store.enrollAgent({
      handle: "claude",
      role: "scout",
      ownerEmail: "jordan@customer0.dev",
      boxes: ["rig-*"],
      tools: ["read", "append_log", "exec"],
    });
    assert.equal(scout.ok, true);
    assert.equal(store.authorizeAction(scout.agent, { box: "rig-a", action: "exec" }).allow, false);
    assert.equal(store.authorizeAction(scout.agent, { box: "rig-a", action: "record_verdict" }).allow, false);
    assert.equal(store.authorizeAction(scout.agent, { box: "rig-a", action: "append_log" }).allow, true);
  });

  it("builder git_push is scoped by box pattern and requires the git_push scope", async () => {
    const store = new CrewPassportStore();
    const { publicKeyJwk } = await import("../src/crew-passports.mjs").then((m) => m.generateAgentEd25519KeyPair());
    const builder = await store.enrollAgent({
      handle: "my-ax",
      role: "builder",
      ownerEmail: "jordan@customer0.dev",
      publicKeyJwk,
      boxes: ["rig-*"],
      tools: ["read", "exec", "write", "git_read", "git_push"],
    });
    assert.equal(store.authorizeAction(builder.agent, { box: "rig-a--branch-1", action: "git_push" }).allow, true);
    assert.equal(store.authorizeAction(builder.agent, { box: "spore", action: "git_push" }).code, "FORBIDDEN_BOX_SCOPE");
    const noPush = await store.enrollAgent({
      handle: "builder-nopush",
      role: "builder",
      ownerEmail: "jordan@customer0.dev",
      publicKeyJwk,
      boxes: ["rig-*"],
      tools: ["read", "write"],
    });
    assert.equal(store.authorizeAction(noPush.agent, { box: "rig-a--branch-1", action: "git_push" }).code, "FORBIDDEN_AGENT_SCOPE");
  });
});

describe("Admin-delegated crew passport box access preserves isAdmin=false", () => {
  const privateBox = {
    name: "my-ax",
    visibility: "private",
    ownerSub: "sub_other",
    ownerEmail: "owner-alt@example.com",
    sharedWith: [],
  };

  it("allows reading/managing private boxes when delegatorIsAdmin is true while still denying crew admin", () => {
    const crewIdentity = {
      authenticated: true,
      authMode: "crew-passport",
      user: {
        sub: "agt_signet",
        email: "admin@example.com",
        isAdmin: false,
        delegatorIsAdmin: true,
        provider: "crew-passport",
      },
    };
    assert.equal(canAdministerCrew(crewIdentity), false);
    assert.equal(canReadBox(privateBox, crewIdentity).allow, true);
    assert.equal(canManageBox(privateBox, crewIdentity).allow, true);
  });

  it("still denies private boxes for non-admin crew passports on unowned boxes", () => {
    const nonAdminCrew = {
      authenticated: true,
      authMode: "crew-passport",
      user: {
        sub: "agt_other",
        email: "stranger@example.com",
        isAdmin: false,
        delegatorIsAdmin: false,
        provider: "crew-passport",
      },
    };
    assert.equal(canReadBox(privateBox, nonAdminCrew).code, "FORBIDDEN_PRIVATE_BOX");
    assert.equal(canManageBox(privateBox, nonAdminCrew).code, "FORBIDDEN_NOT_OWNER");
  });
});
