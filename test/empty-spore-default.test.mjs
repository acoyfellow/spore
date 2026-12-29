import test from "node:test";
import assert from "node:assert/strict";
import { accountHandler } from "../src/mcp-account.mjs";
import { detectPreviewEntrypoint, serveBoxLivePreview } from "../src/box-preview.mjs";
import { buildRuntimeStarterFiles } from "../src/spores/runtime-seed-files.mjs";

test("create_spore MCP defaults empty=true unless explicitly false", async () => {
  const calls = [];
  const handler = accountHandler({
    identity: { authenticated: true, authMode: "access", user: { email: "j@example.com", isAdmin: true } },
    origin: "https://spore.customer0.dev",
    profile: async () => ({ email: "j@example.com", handle: "acoyfellow" }),
    create: async (_owner, args) => {
      calls.push(args);
      return { ok: true, box: { name: args.name, ownerHandle: "acoyfellow", visibility: args.visibility, description: args.description } };
    },
    list: async () => ({ ok: true, boxes: [] }),
  });
  await handler("create_spore", { name: "fresh-repo" });
  assert.equal(calls[0].empty, true);
  await handler("create_spore", { name: "seeded-repo", empty: false });
  assert.equal(calls[1].empty, false);
});

test("untouched blank scaffold renders empty spore notice instead of fake index.html app", async () => {
  const blankFiles = buildRuntimeStarterFiles({ name: "spec-forge", runtime: "linux-do", image: "blank" });
  assert.deepEqual(detectPreviewEntrypoint(blankFiles), { mode: "directory", entryPath: null });
  const res = await serveBoxLivePreview({
    env: {},
    boxName: "spec-forge",
    owner: "acoyfellow",
    fileMap: blankFiles,
    request: new Request("https://spore.customer0.dev/apps/acoyfellow/spec-forge/"),
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /empty spore/i);
  assert.match(html, /spec-forge has no app yet/);
});
