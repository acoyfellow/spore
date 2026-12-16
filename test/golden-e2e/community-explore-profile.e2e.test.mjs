import { profilePath, profileQuery } from "../../shared/canonical-route.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProfileNavigation } from "../helpers/profile-browser.mjs";
import { exploreSpec, verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import communitySpec from "../../specs/community-explore-profile.spec.mjs";
import { CommunityStore } from "../../src/community.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("profile repository links preserve owner on click, refresh and Back in Chrome", async (t) => {
  const broken = exploreSpec(communitySpec, { ...communitySpec.validConfig, preserveRepoOwner: false });
  assert.equal(broken.violatedInvariant, "ProfileLinkMatchesRepoOwner");
  const dist = mkdtempSync(join(tmpdir(), "spore-profile-"));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  execFileSync("npm", ["--prefix", "site", "run", "build", "--", "--outDir", dist], { stdio: "pipe" });
  const origin = ["http:", "", "127.0.0.1:8790"].join("/");
  for (const fixture of [
    { handle: "acoyfellow", owner: "acoyfellow", name: "rig", mobile: false },
    { handle: "acoyfellow", owner: "acoyfellow", name: "rig", mobile: true },
    { handle: "alice", owner: "team", name: "sample", mobile: false },
  ]) {
    const { handle, owner, name } = fixture;
    const readme = "Workspace for " + owner + "/" + name;
    const prepare = async (page) => {
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) {return route.abort();}
        const path = url.pathname;
        if (path.startsWith("/assets/")) {return route.fulfill({ path: join(dist, path) });}
        if (path === "/" + handle || path === "/" + owner + "/" + name) {
          return route.fulfill({ path: join(dist, "index.html") });
        }
        if (path === "/api/profiles/" + handle) {
          return route.fulfill({ json: {
            ok: true, found: true, profile: { handle, displayName: "Profile " + handle },
            boxes: [{ name, ownerHandle: owner, visibility: "public", image: "dev" }],
          } });
        }
        if (url.searchParams.get("box") === name) {
          if (path === "/api/files") {
            return route.fulfill({ json: { ok: true, files: [{ path: "/README.md", kind: "file", size: readme.length }] } });
          }
          if (path === "/api/files/README.md") {return route.fulfill({ body: readme });}
        }
        return route.fulfill({ json: { ok: true, authenticated: false, boxes: [] } });
      });
    };
    await checkProfileNavigation({ ...fixture, origin, readme, prepare });
  }
});

test("E2E golden path: community-explore-profile seeded SQLite profiles, stars & forks verified against spec", () => {
  const { sql, writes } = createSeededDoSqlite();
  const store = new CommunityStore(sql);

  const snap = (hijacked = false, aliceStarred = false) => {
    const alice = store.getProfileByEmail("alice@example.com");
    const bob = store.getProfileByEmail("bob@example.com");
    const stats = store.getBoxSocialStats("demo-box");
    return {
      tab: profileQuery("").tab,
      url: profilePath("team", profileQuery("")),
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
