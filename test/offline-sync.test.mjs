import test from "node:test";
import assert from "node:assert/strict";
import { OfflineWorkspaceStore } from "../site/src/offline-opfs.ts";

test("echo redirect, cat, wc and sync payload", async () => {
  const store = new OfflineWorkspaceStore();
  await store.runLocalCommand("echo hello world > a.txt");
  assert.equal((await store.runLocalCommand("cat a.txt")).output, "hello world\n");
  assert.equal((await store.runLocalCommand("wc a.txt")).output, "1 2 12 a.txt");
  assert.deepEqual(await store.buildSyncPayload(), {
    files: [{ path: "a.txt", content: "hello world\n" }],
  });
});

test("rm, ls, unknown commands", async () => {
  const store = new OfflineWorkspaceStore();
  await store.writeFile("b.txt", "x");
  assert.equal((await store.runLocalCommand("ls")).output, "b.txt");
  assert.equal((await store.runLocalCommand("rm b.txt")).code, 0);
  assert.equal((await store.runLocalCommand("rm b.txt")).code, 1);
  assert.equal((await store.runLocalCommand("pwd")).output, "/opfs");
  assert.equal((await store.runLocalCommand("nope")).code, 127);
});
