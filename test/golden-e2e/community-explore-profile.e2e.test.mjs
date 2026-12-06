import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import communitySpec from "../../specs/community-explore-profile.spec.mjs";
import { CommunityStore } from "../../src/community.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("E2E golden path: community-explore-profile seeded SQLite profiles, stars & forks verified against spec", () => {
  const { sql, writes } = createSeededDoSqlite();
  const store = new CommunityStore(sql);

  const snap = (hijacked = false, aliceStarred = false) => {
    const alice = store.getProfileByEmail("alice@example.com");
    const bob = store.getProfileByEmail("bob@example.com");
    const stats = store.getBoxSocialStats("demo-box");
    return {
      aliceHandle: alice ? alice.handle : null,
      bobHandle: bob ? bob.handle : null,
      hijacked,
      aliceStarred,
      starCount: stats.stars,
      forkCount: stats.forks,
    };
  };

  const trace = [{ action: "init", state: snap() }];

  store.upsertProfile({ email: "alice@example.com", handle: "alpha", displayName: "Alice" });
  trace.push({ action: "alice_claims_alpha", state: snap() });

  const hijackAttempt = store.upsertProfile({ email: "bob@example.com", handle: "alpha", displayName: "Bob" });
  assert.equal(hijackAttempt.ok, false);
  trace.push({ action: "bob_claims_alpha", state: snap(hijackAttempt.ok) });

  store.upsertProfile({ email: "alice@example.com", handle: "beta", displayName: "Alice" });
  trace.push({ action: "alice_moves_to_beta", state: snap() });

  const bobClaim = store.upsertProfile({ email: "bob@example.com", handle: "alpha", displayName: "Bob" });
  assert.equal(bobClaim.ok, true);
  trace.push({ action: "bob_claims_alpha", state: snap() });

  const s1 = store.toggleStar({ boxName: "demo-box", userEmail: "alice@example.com" });
  assert.equal(s1.starred, true);
  assert.equal(s1.starCount, 1);
  trace.push({ action: "alice_stars_box", state: snap(false, true) });

  const s2 = store.toggleStar({ boxName: "demo-box", userEmail: "alice@example.com" });
  assert.equal(s2.starred, false);
  assert.equal(s2.starCount, 0);
  trace.push({ action: "alice_unstars_box", state: snap(false, false) });

  store.recordFork({ sourceBox: "demo-box", targetBox: "demo-box-fork-1", actorHandle: "alpha" });
  trace.push({ action: "record_fork", state: snap(false, false) });

  assert.ok(writes.length >= 6);
  const check = verifyTraceAgainstSpec(communitySpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
