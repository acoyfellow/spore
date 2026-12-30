import test from "node:test";
import assert from "node:assert/strict";
import { applyBoardClaim, applyBoardPost, BOARD_STATUS_MAX_BYTES, buildBoardStatus } from "../src/board.mjs";
import { accountHandler } from "../src/mcp-account.mjs";

function createMemStore() {
  const files = new Map();
  return {
    files,
    readFile(p) {
      const k = p.startsWith("/") ? p : `/${p}`;
      return files.get(k) || null;
    },
    putFile(p, bytes) {
      const k = p.startsWith("/") ? p : `/${p}`;
      files.set(k, bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes)));
    },
    listFiles() {
      return [...files.keys()].map((path) => ({ path, kind: "file" }));
    },
  };
}

test("applyBoardClaim enforces CAS exclusivity and applyBoardPost writes checkpoint and done artifacts", () => {
  const store = createMemStore();
  const c1 = applyBoardClaim(store, { taskId: "task-1", sessionId: "sess-a", branch: "main" });
  assert.equal(c1.ok, true);
  assert.equal(c1.claim.status, "claimed");

  const c2 = applyBoardClaim(store, { taskId: "task-1", sessionId: "sess-b", branch: "main" });
  assert.equal(c2.ok, false);
  assert.equal(c2.conflict.sessionId, "sess-a");

  const pConflict = applyBoardPost(store, { taskId: "task-1", sessionId: "sess-b", status: "done", summary: "hijack" });
  assert.equal(pConflict.ok, false);

  const cp = applyBoardPost(store, { taskId: "task-1", sessionId: "sess-a", status: "checkpoint", summary: "halfway there" });
  assert.equal(cp.ok, true);
  assert.ok(store.readFile("/board/checkpoints/task-1/1.json"));

  const done = applyBoardPost(store, {
    taskId: "task-1",
    sessionId: "sess-a",
    status: "done",
    summary: "all tests green",
    commitSha: "abc1234",
    receiptSha256: "deadbeef01",
  });
  assert.equal(done.ok, true);
  const doneMd = new TextDecoder().decode(store.readFile("/board/done/task-1.md"));
  assert.match(doneMd, /all tests green/);
  assert.match(doneMd, /deadbeef01/);
});

test("buildBoardStatus caps output at <= 2048 bytes while keeping accurate counts", () => {
  const store = createMemStore();
  for (let i = 0; i < 60; i++) {
    const id = `task-${String(i).padStart(2, "0")}`;
    applyBoardClaim(store, { taskId: id, sessionId: `sess-${i}` });
    applyBoardPost(store, { taskId: id, sessionId: `sess-${i}`, status: i % 2 === 0 ? "done" : "blocked", summary: "finished step " + i });
  }
  const status = buildBoardStatus(store, "swarm-test");
  assert.equal(status.ok, true);
  assert.equal(status.counts.total, 60);
  assert.equal(status.counts.done, 30);
  assert.equal(status.counts.blocked, 30);
  assert.equal(status.truncated, true);
  assert.ok(JSON.stringify(status).length <= BOARD_STATUS_MAX_BYTES);
});

test("accountHandler validates and dispatches board_claim, board_post, and board_status", async () => {
  const calls = [];
  const handler = accountHandler({
    identity: { authenticated: true, authMode: "session", user: { email: "j@cloudflare.com" } },
    origin: "https://spore.customer0.dev",
    profile: async () => ({ email: "j@cloudflare.com", handle: "acoyfellow" }),
    board: async (_owner, _handle, box, action, payload) => {
      calls.push({ box, action, payload });
      return { ok: true, box, action };
    },
  });

  const bad = await handler("board_claim", { box: "swarm-1", taskId: "../bad", sessionId: "s1" });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "INVALID_ARGUMENTS");

  const r1 = await handler("board_claim", { box: "swarm-1", taskId: "t1", sessionId: "s1" });
  assert.equal(r1.ok, true);
  const r2 = await handler("board_post", { box: "swarm-1", taskId: "t1", sessionId: "s1", status: "done", summary: "shipped" });
  assert.equal(r2.ok, true);
  const r3 = await handler("board_status", { box: "swarm-1" });
  assert.equal(r3.ok, true);
  assert.equal(calls.length, 3);
});
