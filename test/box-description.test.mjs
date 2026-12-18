import assert from "node:assert/strict";
import test from "node:test";
import { BoxRegistryStore, serializeBoxForCaller, serializePublicBox } from "../src/box-registry.mjs";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";

test("BoxRegistryStore persists, normalizes, and guards repo descriptions across create and update", async () => {
  const { sql } = createSeededDoSqlite();
  const store = new BoxRegistryStore(sql);
  const owner = {
    authenticated: true,
    user: { sub: "u-owner", email: "owner@example.com", isAdmin: false },
  };
  const outsider = {
    authenticated: true,
    user: { sub: "u-other", email: "other@example.com", isAdmin: false },
  };

  const created = await store.createBox({
    name: "precision-atlas",
    visibility: "public",
    description: "  Inspect   30,720 sparse MoE matrices\nacross quantization budgets.  ",
    identity: owner,
  });
  assert.equal(created.ok, true);
  assert.equal(created.record.description, "Inspect 30,720 sparse MoE matrices across quantization budgets.");

  const forbidden = store.updateBox(created.record, { description: "hijacked" }, outsider);
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.status, 403);

  const longDesc = "x".repeat(400);
  const updated = store.updateBox(created.record, { description: longDesc }, owner);
  assert.equal(updated.ok, true);
  assert.equal(updated.record.description.length, 280);

  const reloaded = store.getById(created.record.id);
  assert.equal(reloaded.description.length, 280);
  assert.equal(serializePublicBox(reloaded).description, reloaded.description);
  assert.equal(serializeBoxForCaller(reloaded, owner).description, reloaded.description);
});
