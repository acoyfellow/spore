import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  CommunityStore,
  DEFAULT_SPORE_PROFILE,
  SHOWCASE_PUBLIC_BOXES,
  deriveDefaultHandle,
  resolveLegacySporeRedirect,
  sanitizeHandle,
} from "../src/community.mjs";

const SLASH = String.fromCharCode(47);
const ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;

function doSqlStorage() {
  const db = new DatabaseSync(":memory:");
  return {
    db,
    exec(query, ...bindings) {
      const statement = db.prepare(query);
      if (statement.columns().length === 0) {
        statement.run(...bindings);
        return [][Symbol.iterator]();
      }
      return statement.iterate(...bindings);
    },
  };
}

function newStore() {
  const sql = doSqlStorage();
  let tick = 0;
  const store = new CommunityStore(sql, {
    now: () => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString(),
  });
  return { store, sql };
}

const BOXES = [
  {
    id: "a--alpha",
    doName: "a--alpha",
    name: "alpha",
    ownerEmail: "alice@example.com",
    image: "dev",
    visibility: "public",
    labTags: ["wasm", "linux"],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
  {
    id: "b--beta",
    doName: "b--beta",
    name: "beta",
    ownerEmail: "bob@example.com",
    image: "data",
    visibility: "public",
    labTags: ["sqlite"],
    createdAt: "2025-12-30T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "c--gamma",
    doName: "c--gamma",
    name: "gamma",
    ownerEmail: "carol@example.com",
    image: "blank",
    visibility: "public",
    labTags: [],
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
  },
];

function seededFeedStore() {
  const { store } = newStore();
  store.upsertProfile({ email: "alice@example.com", handle: "alice", displayName: "Alice" });
  store.upsertProfile({ email: "bob@example.com", handle: "bob" });
  store.toggleStar({ boxName: "do:a--alpha", userEmail: "alice@example.com" });
  store.toggleStar({ boxName: "do:a--alpha", userEmail: "bob@example.com" });
  store.toggleStar({ boxName: "do:c--gamma", userEmail: "bob@example.com" });
  store.recordFork({ sourceBox: "do:b--beta", targetBox: "bob-copy", actorHandle: "alice" });
  store.recordFork({ sourceBox: "do:b--beta", targetBox: "bob-copy2", actorHandle: "alice" });
  store.recordFork({ sourceBox: "do:c--gamma", targetBox: "bob-gamma", actorHandle: "bob" });
  return store;
}

test("sanitizeHandle normalizes to the handle pattern", () => {
  assert.equal(sanitizeHandle("Alice.Smith"), "alice-smith");
  assert.equal(sanitizeHandle("  Hello World  "), "hello-world");
  assert.equal(sanitizeHandle("Alice"), "alice");
  assert.equal(sanitizeHandle("--lead"), "lead");
  assert.equal(sanitizeHandle("trail--"), "trail");
  assert.equal(sanitizeHandle("a---b"), "a-b");
  assert.equal(sanitizeHandle("1abc"), "1abc");
  assert.equal(sanitizeHandle("x".repeat(50)), "x".repeat(32));
  assert.equal(sanitizeHandle("ab".repeat(20)), "ab".repeat(16));
});

test("sanitizeHandle rejects short, empty, and non-alphanumeric starts", () => {
  assert.equal(sanitizeHandle("a"), null);
  assert.equal(sanitizeHandle(""), null);
  assert.equal(sanitizeHandle("   "), null);
  assert.equal(sanitizeHandle("!!!"), null);
  assert.equal(sanitizeHandle("__"), null);
  assert.equal(sanitizeHandle(null), null);
  assert.equal(sanitizeHandle(undefined), null);
  assert.equal(sanitizeHandle("ok!"), "ok");
});

test("deriveDefaultHandle builds a handle from the email local part", () => {
  assert.equal(deriveDefaultHandle("alice.smith@example.com"), "alice-smith");
  assert.equal(deriveDefaultHandle("Bob_Jones@Example.COM"), "bob-jones");
  assert.equal(deriveDefaultHandle("  jordan@spore.customer0.dev  "), "jordan");
  assert.equal(deriveDefaultHandle("a@example.com"), "a-example-com");
  assert.equal(deriveDefaultHandle(""), null);
  assert.equal(deriveDefaultHandle(null), null);
});

test("constructor accepts a ctx-like storage handle and rejects junk", () => {
  const sql = doSqlStorage();
  const store = new CommunityStore({ storage: { sql } });
  assert.equal(store.getProfileByEmail("nobody@example.com"), null);
  assert.throws(() => new CommunityStore(null), TypeError);
  assert.throws(() => new CommunityStore({ exec: 1 }), TypeError);
});

test("upsertProfile creates, reads back, and updates a profile", () => {
  const { store } = newStore();
  const created = store.upsertProfile({
    email: "Alice@Example.com",
    handle: "Alice",
    displayName: "Alice A.",
    bio: "builds boxes",
    website: `${ORIGIN}/alice`,
    cellUrl: `${ORIGIN}/cell/alice`,
  });
  assert.equal(created.ok, true);
  assert.equal(created.profile.handle, "alice");
  assert.equal(created.profile.email, "alice@example.com");
  assert.equal(created.profile.displayName, "Alice A.");
  assert.equal(created.profile.bio, "builds boxes");
  assert.equal(created.profile.website, `${ORIGIN}/alice`);
  assert.equal(created.profile.cellUrl, `${ORIGIN}/cell/alice`);
  assert.ok(created.profile.updatedAt);

  assert.deepEqual(store.getProfileByHandle("alice"), created.profile);
  assert.deepEqual(store.getProfileByEmail("ALICE@example.com"), created.profile);
  assert.equal(store.getProfileByHandle("a"), null);
  assert.equal(store.getProfileByEmail("nope"), null);

  const updated = store.upsertProfile({
    email: "alice@example.com",
    handle: "alice",
    displayName: "Alice B.",
    bio: "ships boxes",
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.profile.displayName, "Alice B.");
  assert.equal(updated.profile.bio, "ships boxes");
  assert.equal(updated.profile.website, "");
  assert.notEqual(updated.profile.updatedAt, created.profile.updatedAt);
  assert.equal(store.getProfileByHandle("alice").email, "alice@example.com");
});

test("upsertProfile defaults the display name to the handle", () => {
  const { store } = newStore();
  const result = store.upsertProfile({ email: "bob@example.com", handle: "bob" });
  assert.equal(result.profile.displayName, "bob");
});

test("upsertProfile rejects a handle owned by another email", () => {
  const { store } = newStore();
  store.upsertProfile({ email: "alice@example.com", handle: "alice" });
  const taken = store.upsertProfile({ email: "bob@example.com", handle: "alice" });
  assert.equal(taken.ok, false);
  assert.equal(taken.status, 409);
  assert.equal(taken.code, "HANDLE_TAKEN");
  assert.equal(store.getProfileByHandle("alice").email, "alice@example.com");
  assert.equal(store.getProfileByEmail("bob@example.com"), null);
});

test("upsertProfile rejects invalid handles and emails", () => {
  const { store } = newStore();
  const badHandle = store.upsertProfile({ email: "alice@example.com", handle: "!" });
  assert.equal(badHandle.ok, false);
  assert.equal(badHandle.code, "INVALID_HANDLE");
  const badEmail = store.upsertProfile({ email: "not-an-email", handle: "alice" });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.code, "INVALID_EMAIL");
  const missing = store.upsertProfile({});
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "INVALID_EMAIL");
});

test("a profile can move to a free handle and frees the old one", () => {
  const { store } = newStore();
  store.upsertProfile({ email: "alice@example.com", handle: "alice" });
  const moved = store.upsertProfile({ email: "alice@example.com", handle: "alice-smith" });
  assert.equal(moved.ok, true);
  assert.equal(moved.profile.handle, "alice-smith");
  assert.equal(store.getProfileByHandle("alice"), null);
  const claimed = store.upsertProfile({ email: "bob@example.com", handle: "alice" });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.profile.handle, "alice");
});

test("toggleStar flips on and off and reports the star count", () => {
  const { store } = newStore();
  const on = store.toggleStar({ boxName: "Alpha", userEmail: "alice@example.com" });
  assert.deepEqual(on, { ok: true, starred: true, starCount: 1 });
  const second = store.toggleStar({ boxName: "alpha", userEmail: "bob@example.com" });
  assert.deepEqual(second, { ok: true, starred: true, starCount: 2 });
  const off = store.toggleStar({ boxName: "alpha", userEmail: "alice@example.com" });
  assert.deepEqual(off, { ok: true, starred: false, starCount: 1 });
  const repeat = store.toggleStar({ boxName: "alpha", userEmail: "alice@example.com" });
  assert.deepEqual(repeat, { ok: true, starred: true, starCount: 2 });
  assert.deepEqual(store.getBoxSocialStats("alpha"), { stars: 2, forks: 0 });
  assert.deepEqual(store.getBoxSocialStats("missing"), { stars: 0, forks: 0 });
});

test("toggleStar requires a box name and a signed-in email", () => {
  const { store } = newStore();
  const noBox = store.toggleStar({ userEmail: "alice@example.com" });
  assert.equal(noBox.ok, false);
  assert.equal(noBox.code, "INVALID_BOX");
  const noUser = store.toggleStar({ boxName: "alpha" });
  assert.equal(noUser.ok, false);
  assert.equal(noUser.code, "AUTH_REQUIRED");
  assert.deepEqual(store.getBoxSocialStats("alpha"), { stars: 0, forks: 0 });
});

test("recordFork tracks every fork of a source box", () => {
  const { store } = newStore();
  const first = store.recordFork({ sourceBox: "Alpha", targetBox: "My Copy", actorHandle: "Alice" });
  assert.equal(first.ok, true);
  assert.equal(first.fork.sourceBox, "alpha");
  assert.equal(first.fork.targetBox, "my copy");
  assert.equal(first.fork.actorHandle, "alice");
  assert.equal(first.forkCount, 1);
  const second = store.recordFork({ sourceBox: "alpha", targetBox: "my-copy-2", actorHandle: "bob" });
  assert.equal(second.forkCount, 2);
  assert.deepEqual(store.getBoxSocialStats("alpha"), { stars: 0, forks: 2 });
  const invalid = store.recordFork({ sourceBox: "alpha" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "INVALID_BOX");
  assert.deepEqual(store.getBoxSocialStats("alpha"), { stars: 0, forks: 2 });
});

test("buildFeed enriches public boxes with social stats and URLs", () => {
  const store = seededFeedStore();
  const feed = store.buildFeed({ publicBoxes: BOXES, viewerEmail: "Alice@Example.com", origin: `${ORIGIN}/` });
  assert.equal(feed.ok, true);
  assert.equal(feed.total, 3);
  const byName = new Map(feed.items.map((item) => [item.name, item]));

  const alpha = byName.get("alpha");
  assert.equal(alpha.stars, 2);
  assert.equal(alpha.forks, 0);
  assert.equal(alpha.starredByViewer, true);
  assert.equal(alpha.ownerHandle, "alice");
  assert.equal(alpha.gitCloneUrl, `${ORIGIN}/alice/alpha.git`);
  assert.equal(alpha.profileUrl, "/alice");
  assert.equal(alpha.image, "dev");

  const beta = byName.get("beta");
  assert.equal(beta.stars, 0);
  assert.equal(beta.forks, 2);
  assert.equal(beta.starredByViewer, false);
  assert.equal(beta.ownerHandle, "bob");
  assert.equal(beta.gitCloneUrl, `${ORIGIN}/bob/beta.git`);

  const gamma = byName.get("gamma");
  assert.equal(gamma.ownerHandle, "");
  assert.equal(gamma.profileUrl, "");
  assert.equal(gamma.stars, 1);
  assert.equal(gamma.forks, 1);
});

test("buildFeed sorts by trending, newest, and forked", () => {
  const store = seededFeedStore();
  const trending = store.buildFeed({ publicBoxes: BOXES, sort: "trending", origin: ORIGIN });
  assert.deepEqual(trending.items.map((item) => item.name), ["alpha", "gamma", "beta"]);
  const newest = store.buildFeed({ publicBoxes: BOXES, sort: "newest", origin: ORIGIN });
  assert.deepEqual(newest.items.map((item) => item.name), ["gamma", "alpha", "beta"]);
  const forked = store.buildFeed({ publicBoxes: BOXES, sort: "forked", origin: ORIGIN });
  assert.deepEqual(forked.items.map((item) => item.name), ["beta", "gamma", "alpha"]);
  const fallback = store.buildFeed({ publicBoxes: BOXES, sort: "bogus", origin: ORIGIN });
  assert.deepEqual(fallback.items.map((item) => item.name), ["alpha", "gamma", "beta"]);
});

test("buildFeed filters by name, handle, image, and tags", () => {
  const store = seededFeedStore();
  const names = (query) =>
    store.buildFeed({ publicBoxes: BOXES, query, origin: ORIGIN }).items.map((item) => item.name);
  assert.deepEqual(names("bet"), ["beta"]);
  assert.deepEqual(names("alice"), ["alpha"]);
  assert.deepEqual(names("data"), ["beta"]);
  assert.deepEqual(names("wasm"), ["alpha"]);
  assert.deepEqual(names("  SQLITE  "), ["beta"]);
  assert.deepEqual(names("nothing-here"), []);
  assert.deepEqual(names(""), ["alpha", "gamma", "beta"]);
  const filtered = store.buildFeed({ publicBoxes: BOXES, query: "wasm", origin: ORIGIN });
  assert.equal(filtered.total, 1);
});

test("buildFeed tolerates junk input and missing origin", () => {
  const store = seededFeedStore();
  const empty = store.buildFeed({});
  assert.deepEqual(empty, { ok: true, items: [], total: 0 });
  const junk = store.buildFeed({ publicBoxes: [null, 42, {}, { name: "" }, BOXES[0]] });
  assert.equal(junk.total, 1);
  assert.equal(junk.items[0].gitCloneUrl, "/alice/alpha.git");
  const notArray = store.buildFeed({ publicBoxes: "nope" });
  assert.equal(notArray.total, 0);
});

test("getProfileByHandle resolves the built-in spore profile until one is stored", () => {
  const { store } = newStore();
  const profile = store.getProfileByHandle("spore");
  assert.deepEqual(profile, { ...DEFAULT_SPORE_PROFILE });
  assert.equal(profile.handle, "spore");
  assert.equal(profile.email, "spore@customer0.dev");
  assert.equal(profile.displayName, "Spore Core");
  assert.equal(profile.website, ORIGIN);
  assert.equal(profile.cellUrl, ORIGIN);
  assert.equal(store.getProfileByHandle("Spore").handle, "spore");
  assert.equal(store.getProfileByEmail("spore@customer0.dev"), null);

  const stored = store.upsertProfile({
    email: "spore@customer0.dev",
    handle: "spore",
    displayName: "Spore Core Team",
  });
  assert.equal(stored.ok, true);
  assert.equal(store.getProfileByHandle("spore").displayName, "Spore Core Team");

  const taken = store.upsertProfile({ email: "mallory@example.com", handle: "spore" });
  assert.equal(taken.ok, false);
  assert.equal(taken.code, "HANDLE_TAKEN");
  assert.equal(store.getProfileByHandle("spore").email, "spore@customer0.dev");
});

test("buildFeed shows the spore showcase when the public box list is empty", () => {
  const { store } = newStore();
  assert.equal(SHOWCASE_PUBLIC_BOXES.length, 22);
  const feed = store.buildFeed({ publicBoxes: [], origin: ORIGIN });
  assert.equal(feed.ok, true);
  assert.equal(feed.total, SHOWCASE_PUBLIC_BOXES.length);
  const byName = new Map(feed.items.map((item) => [item.name, item]));
  for (const box of SHOWCASE_PUBLIC_BOXES) {
    const item = byName.get(box.name);
    assert.ok(item, `showcase box ${box.name} is missing`);
    const expectedHandle = "acoyfellow";
    const expectedEmail = "acoyfellow@customer0.dev";
    assert.equal(item.ownerEmail, expectedEmail);
    assert.equal(item.ownerHandle, expectedHandle);
    assert.equal(item.profileUrl, `/${expectedHandle}`);
    assert.equal(item.gitCloneUrl, `${ORIGIN}/${expectedHandle}/${box.name}.git`);
    assert.equal(item.image, box.image);
    assert.deepEqual(item.tags, box.tags);
    assert.equal(item.description, box.description);
    assert.equal(item.stars, 0);
    assert.equal(item.forks, 0);
    assert.equal(item.starredByViewer, false);
  }

  store.toggleStar({ boxName: "catalog:acoyfellow/lab-memfs", userEmail: "alice@example.com" });
  store.recordFork({ sourceBox: "catalog:acoyfellow/lab-aigw", targetBox: "alice-aigw", actorHandle: "alice" });
  const live = store.buildFeed({ publicBoxes: [], viewerEmail: "alice@example.com", origin: ORIGIN });
  const memfs = live.items.find((item) => item.name === "lab-memfs");
  assert.equal(memfs.stars, 1);
  assert.equal(memfs.starredByViewer, true);
  assert.equal(live.items.find((item) => item.name === "lab-aigw").forks, 1);

  const hidden = store.buildFeed({ publicBoxes: [], includeShowcase: false, origin: ORIGIN });
  assert.deepEqual(hidden, { ok: true, items: [], total: 0 });

  const merged = store.buildFeed({ publicBoxes: BOXES, includeShowcase: true, origin: ORIGIN });
  assert.equal(merged.total, BOXES.length + SHOWCASE_PUBLIC_BOXES.length);

  const deduped = store.buildFeed({
    publicBoxes: [{ name: "lab-memfs", ownerHandle:"acoyfellow", ownerEmail: "acoyfellow@customer0.dev" }],
    includeShowcase: true,
    origin: ORIGIN,
  });
  assert.equal(deduped.total, SHOWCASE_PUBLIC_BOXES.length);
  assert.equal(deduped.items.filter((item) => item.name === "lab-memfs").length, 1);
});

test("buildFeed reads stars and forks for boxes added after seeding", () => {
  const store = seededFeedStore();
  const before = store.buildFeed({ publicBoxes: BOXES, origin: ORIGIN });
  assert.equal(before.items.find((item) => item.name === "gamma").stars, 1);
  store.toggleStar({ boxName: "do:c--gamma", userEmail: "alice@example.com" });
  const after = store.buildFeed({ publicBoxes: BOXES, viewerEmail: "alice@example.com", origin: ORIGIN });
  const gamma = after.items.find((item) => item.name === "gamma");
  assert.equal(gamma.stars, 2);
  assert.equal(gamma.starredByViewer, true);
});

test("legacy /spore and /spore/:slug routes resolve to real /acoyfellow repos", () => {
  const cases = [
    ["/spore", `${ORIGIN}/acoyfellow`],
    ["/spore/", `${ORIGIN}/acoyfellow`],
    ["/spore/heisen", `${ORIGIN}/acoyfellow/heisen`],
    ["/spore/aigw", `${ORIGIN}/acoyfellow/lab-aigw`],
    ["/spore/savetree", `${ORIGIN}/acoyfellow/lab-savetree-root`],
    ["/spore/tui", `${ORIGIN}/acoyfellow/lab-tui-live`],
    ["/spore/memfs.git", `${ORIGIN}/acoyfellow/lab-memfs.git`],
    ["/acoyfellow/spore", null],
  ];
  for (const [path, expected] of cases) {
    assert.equal(resolveLegacySporeRedirect(new URL(`${ORIGIN}${path}`)), expected, `${path}`);
  }
});
