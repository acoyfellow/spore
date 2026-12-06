import assert from "node:assert/strict";
import test from "node:test";
import { verifyTraceAgainstSpec } from "../../scripts/model-check.mjs";
import rbacSpec from "../../specs/box-rbac-registry.spec.mjs";
import { BoxRegistryStore, canManageBox, canReadBox } from "../../src/box-registry.mjs";
import { createSeededDoSqlite } from "../helpers/do-sqlite.mjs";

test("E2E golden path: box-rbac-registry seeded SQLite writes verified against formal spec", async () => {
  const { sql, writes } = createSeededDoSqlite();
  const store = new BoxRegistryStore(sql);

  const alice = { authenticated: true, role: "user", user: { sub: "sub-alice", email: "alice@example.com" } };
  const bob = { authenticated: true, role: "user", user: { sub: "sub-bob", email: "bob@example.com" } };
  const mallory = { authenticated: true, role: "user", user: { sub: "sub-mallory", email: "mallory@example.com" } };

  const snapshot = (record) => ({
    exists: Boolean(record),
    owner: "alice",
    visibility: record ? record.visibility : "private",
    invitedBob: Boolean(record && record.sharedWith.includes("bob@example.com")),
    outsiderCanRead: Boolean(record && canReadBox(record, mallory).allow),
    outsiderCanManage: Boolean(record && canManageBox(record, mallory).allow),
  });

  const trace = [{ action: "init", state: snapshot(null) }];

  const createdRes = await store.createBox({
    name: "golden-box",
    image: "dev",
    visibility: "private",
    identity: alice,
  });
  assert.equal(createdRes.ok, true);
  const created = createdRes.record;
  assert.equal(canReadBox(created, alice).allow, true);
  assert.equal(canReadBox(created, mallory).allow, false);
  assert.equal(canManageBox(created, mallory).allow, false);
  trace.push({ action: "create_box_default_private", state: snapshot(created) });

  const sharedRes = store.updateBox(created, { sharedWith: ["bob@example.com"] }, alice);
  assert.equal(sharedRes.ok, true);
  const shared = sharedRes.record;
  assert.equal(canReadBox(shared, bob).allow, true);
  assert.equal(canReadBox(shared, mallory).allow, false);
  assert.equal(canManageBox(shared, bob).allow, false);
  trace.push({ action: "owner_invite_bob", state: snapshot(shared) });

  const publishedRes = store.updateBox(shared, { visibility: "public" }, alice);
  assert.equal(publishedRes.ok, true);
  const published = publishedRes.record;
  assert.equal(canReadBox(published, mallory).allow, true);
  assert.equal(canManageBox(published, mallory).allow, false);
  trace.push({ action: "owner_publish", state: snapshot(published) });

  const privatizedRes = store.updateBox(published, { visibility: "private" }, alice);
  assert.equal(privatizedRes.ok, true);
  const privatized = privatizedRes.record;
  assert.equal(canReadBox(privatized, mallory).allow, false);
  trace.push({ action: "owner_make_private", state: snapshot(privatized) });

  const delRes = store.deleteBox(privatized, alice);
  assert.equal(delRes.ok, true);
  assert.equal(store.getById(created.id), null);
  trace.push({ action: "owner_delete_box", state: snapshot(null) });

  assert.ok(writes.length >= 4);
  const check = verifyTraceAgainstSpec(rbacSpec, trace);
  assert.equal(check.ok, true, JSON.stringify(check));
});
