import { test } from "node:test";
import assert from "node:assert/strict";
import { ANON_BOX_TTL_MS, BoxRegistryStore, isAnonymousRecord, nextAlarmTime } from "../src/box-registry.mjs";

const T0 = Date.parse("2026-12-11T00:00:00Z");

test("anon birth records first/last seen, expiry, bytes", () => {
  const store = new BoxRegistryStore(null);
  const res = store.ensureAnonymousBox({ name: "anon-proof-1", nowMs: T0 });
  assert.equal(res.ok, true);
  assert.equal(res.record.anon, true);
  assert.equal(res.record.firstSeenAt, T0);
  assert.equal(res.record.lastSeenAt, T0);
  assert.equal(res.record.expiresAt, T0 + ANON_BOX_TTL_MS);
  assert.equal(res.record.bytes, 0);
  assert.equal(isAnonymousRecord(res.record), true);
});

test("touch extends idle expiry and preserves first seen", () => {
  const store = new BoxRegistryStore(null);
  store.ensureAnonymousBox({ name: "anon-proof-2", nowMs: T0 });
  const touched = store.touchAnonymousBox("anon-proof-2", { nowMs: T0 + 3 * 86400000, bytes: 1234 });
  assert.equal(touched.touched, true);
  assert.equal(touched.record.firstSeenAt, T0);
  assert.equal(touched.record.lastSeenAt, T0 + 3 * 86400000);
  assert.equal(touched.record.expiresAt, T0 + 3 * 86400000 + ANON_BOX_TTL_MS);
  assert.equal(touched.record.bytes, 1234);
  const throttled = store.touchAnonymousBox("anon-proof-2", { nowMs: T0 + 3 * 86400000 + 60000 });
  assert.equal(throttled.touched, false);
});

test("expiry boundary and registered boxes never expire", async () => {
  const store = new BoxRegistryStore(null);
  store.ensureAnonymousBox({ name: "anon-proof-3", nowMs: T0 });
  assert.equal(store.listExpiredAnonymousBoxes(T0 + ANON_BOX_TTL_MS - 1).length, 0);
  assert.equal(store.listExpiredAnonymousBoxes(T0 + ANON_BOX_TTL_MS).length, 1);
  const identity = { authenticated: true, user: { sub: "u1", email: "a@example.com" } };
  const created = await store.createBox({ name: "keep-forever", identity });
  assert.equal(created.ok, true);
  assert.equal(created.record.expiresAt, null);
  assert.equal(created.record.anon, false);
  assert.equal(store.listExpiredAnonymousBoxes(T0 + 365 * 86400000).some((r) => r.name === "keep-forever"), false);
  assert.equal(store.touchAnonymousBox("keep-forever", { nowMs: T0 + 86400000 }).touched, false);
});

test("builtin boxes are never touched or expired", () => {
  const store = new BoxRegistryStore(null);
  assert.equal(store.touchAnonymousBox("muse-test", { nowMs: T0 }).touched, false);
  assert.equal(store.nextAnonymousExpiry(), null);
});

test("next expiry and alarm multiplex pick the earliest", () => {
  const store = new BoxRegistryStore(null);
  store.ensureAnonymousBox({ name: "anon-proof-4", nowMs: T0 });
  store.ensureAnonymousBox({ name: "anon-proof-5", nowMs: T0 + 86400000 });
  assert.equal(store.nextAnonymousExpiry(), T0 + ANON_BOX_TTL_MS);
  assert.equal(nextAlarmTime(T0 + 1000, T0 + 2000), T0 + 1000);
  assert.equal(nextAlarmTime(null, T0 + 2000), T0 + 2000);
  assert.equal(nextAlarmTime(null, null), null);
});

test("delete anonymous record only deletes anon rows", async () => {
  const store = new BoxRegistryStore(null);
  const anon = store.ensureAnonymousBox({ name: "anon-proof-6", nowMs: T0 }).record;
  const identity = { authenticated: true, user: { sub: "u1", email: "a@example.com" } };
  const registered = (await store.createBox({ name: "anon-proof-6", identity })).record;
  assert.equal(store.deleteAnonymousBoxRecord(registered.id), false);
  assert.equal(store.deleteAnonymousBoxRecord(anon.id), true);
  assert.equal(store.getById(anon.id), null);
});
