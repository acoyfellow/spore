import test from "node:test";
import assert from "node:assert/strict";
import { GitLazyFs, parseImprintManifest, parseGitHubRepoSpec } from "../src/git-lazy-fs.mjs";

test("GitLazyFs lists 2,500 files with zero blob fetches and fetches only opened oid", async () => {
  const entries = [];
  for (let i = 0; i < 2500; i++) {
    const dir = i < 2000 ? "src/generated" : "src/core";
    entries.push({
      path: `${dir}/mod-${i}.ts`,
      oid: `oid-${i}`,
      bytes: 20_000,
    });
  }
  entries.push({ path: "README.md", oid: "oid-readme", bytes: 42 });
  entries.push({ path: "README-copy.md", oid: "oid-readme", bytes: 42 });

  let fetchCalls = 0;
  const fs = new GitLazyFs({
    repo: "cloudflare/mcp",
    commit: "b8602d6d5ce5",
    entries: parseImprintManifest({ files: entries }),
    fetchBlob: async (oid) => {
      fetchCalls += 1;
      if (oid === "oid-readme") return new TextEncoder().encode("# lazy mounted via 9p\n");
      return new TextEncoder().encode(`content:${oid}`);
    },
  });

  const rootEntries = fs.readdir("/");
  assert.ok(rootEntries.some((e) => e.name === "src" && e.type === "dir"));
  assert.ok(rootEntries.some((e) => e.name === "README.md" && e.type === "file"));
  const coreEntries = fs.readdir("/src/core");
  assert.equal(coreEntries.length, 500);
  assert.equal(fetchCalls, 0);
  assert.equal(fs.stats().blobsFetched, 0);
  assert.equal(fs.stats().totalFiles, 2502);

  const fh = await fs.open("/README.md", { read: true, write: false, truncate: false, append: false });
  const text = new TextDecoder().decode(await fh.read(0, 1024));
  assert.equal(text, "# lazy mounted via 9p\n");
  assert.equal(fetchCalls, 1);

  const fhCopy = await fs.open("/README-copy.md", { read: true, write: false, truncate: false, append: false });
  assert.equal(new TextDecoder().decode(await fhCopy.read(0, 1024)), "# lazy mounted via 9p\n");
  assert.equal(fetchCalls, 1);
  assert.equal(fs.stats().cacheHits, 1);
  assert.ok(fs.stats().avoidedPct > 99.99);
});

test("GitLazyFs copy-on-write edits, creates, and deletes stay isolated in overlay diff", async () => {
  const fs = new GitLazyFs({
    repo: "acoyfellow/imprint",
    commit: "abc1234",
    entries: [
      { path: "src/index.ts", oid: "oid-idx", bytes: 18 },
      { path: "old.txt", oid: "oid-old", bytes: 3 },
    ],
    fetchBlob: async (oid) => new TextEncoder().encode(oid === "oid-idx" ? "export const x=1;\n" : "old"),
  });

  const fh = await fs.open("/src/index.ts", { read: true, write: true, truncate: false, append: false });
  const patch = new TextEncoder().encode("export const x=2;\n");
  await fh.write(0, patch);

  const created = fs.create("/src/new.ts", 0o644);
  await created.write(0, new TextEncoder().encode("export const y=3;\n"));

  fs.remove("/old.txt", false);

  const diff = fs.diff();
  assert.equal(diff.dirtyCount, 3);
  assert.equal(diff.modified.length, 1);
  assert.equal(diff.modified[0].path, "/src/index.ts");
  assert.match(diff.modified[0].preview, /x=2/);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0].path, "/src/new.ts");
  assert.deepEqual(diff.deleted, ["/old.txt"]);
  assert.throws(() => fs.getattr("/old.txt"), { code: "ENOENT" });
});

test("parseGitHubRepoSpec validates owner/name and URLs", () => {
  assert.deepEqual(parseGitHubRepoSpec("cloudflare/mcp"), {
    owner: "cloudflare",
    repo: "mcp",
    slug: "cloudflare/mcp",
  });
  assert.deepEqual(parseGitHubRepoSpec("https://github.com/acoyfellow/imprint.git"), {
    owner: "acoyfellow",
    repo: "imprint",
    slug: "acoyfellow/imprint",
  });
  assert.throws(() => parseGitHubRepoSpec("bad"), /owner\/name/);
});
