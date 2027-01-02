import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runCrewGitCommit } from "../src/git-commit.mjs";
import { indexPack, PACK_READER_LIMITS, readCommitTree } from "../src/git-pack-reader.mjs";
import { unpackPackfile } from "../src/git-smart-http.mjs";

const AGENT = { agentId: "agt_1", handle: "bot", role: "builder", ownerEmail: "o@example.test" };
const REF = "refs/heads/work";
const SUBMODULE = "1234567890".repeat(4);

function createRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commit-keeps-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (args, input) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, input, maxBuffer: 1e8, stdio: ["pipe", "pipe", "pipe"] });
  git(["init", "-q", "-b", "work"]);
  for (const folder of ["src", "media", ".spore"]) {fs.mkdirSync(path.join(dir, folder));}
  const write = (name, text, mode) => fs.writeFileSync(path.join(dir, name), text, { mode });
  write("src/a.js", "one");
  write("src/old.js", "old");
  write("run.sh", "echo hi", 0o755);
  write("media/big.bin", Buffer.alloc(PACK_READER_LIMITS.fileBytes + 1, 7));
  write(".spore/config.json", "{}");
  fs.symlinkSync("src/a.js", path.join(dir, "link"));
  git(["add", "-A"]);
  git(["update-index", "--add", "--cacheinfo", `160000,${SUBMODULE},module`]);
  git(["commit", "-qm", "first"]);
  const head = git(["rev-parse", "HEAD"]).toString().trim();
  const pack = new Uint8Array(git(["pack-objects", "--stdout", "--revs", "--all", "-q"], ""));
  return { git, head, pack, list: (rev) => git(["ls-tree", "-r", rev]).toString().trim().split("\n") };
}

async function readWorkspace({ pack, head }) {
  const index = await indexPack(pack);
  const { files } = await readCommitTree(index, head);
  const entries = await Promise.all(Array.from(files, async ([name, oid]) => [name, (await index.read(oid)).content]));
  return new Map(entries);
}

const commit = (repo, files, deps) => runCrewGitCommit({
  agent: AGENT, box: "b", branch: "work", message: "change", isBranchBox: true,
  deps: {
    readRepoStatus: async () => ({ exists: true, headOid: repo.head, refs: [{ refname: REF, oid: repo.head }] }),
    readWorkspaceFiles: async () => files,
    readRepoObjects: async () => indexPack(repo.pack),
    pushReceivePack: async (_, body) => {
      const report = repo.git(["receive-pack", "--stateless-rpc", ".git"], body);
      return { ok: true, status: 200, bytes: new Uint8Array(report) };
    },
    ...deps,
  },
});

test("a commit keeps files the workspace can't hold, file modes, and real deletions", async (t) => {
  const repo = createRepo(t);
  repo.git(["config", "receive.denyCurrentBranch", "ignore"]);
  const before = repo.list("HEAD");
  const files = await readWorkspace(repo);
  assert.deepEqual(new Set(files.keys()), new Set(["run.sh", "src/a.js", "src/old.js"]));
  files.set("src/a.js", new TextEncoder().encode("two"));
  files.set("run.sh", new TextEncoder().encode("echo bye"));
  files.delete("src/old.js");
  const result = await commit(repo, files);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.filesKept.toSorted(), [".spore/config.json", "link", "media/big.bin", "module"]);
  assert.deepEqual(result.filesRemoved, ["src/old.js"]);
  const after = repo.list(result.sha);
  const untouched = (line) => !/\t(src\/|run\.sh)/.test(line);
  assert.deepEqual(after.filter(untouched), before.filter(untouched));
  assert.deepEqual(after.filter((line) => !untouched(line)).map((line) => line.replace(/ blob \w+/, "")), ["100755\trun.sh", "100644\tsrc/a.js"]);
  repo.git(["fsck", "--strict"]);
});

test("a new branch keeps the same files from its trunk", async (t) => {
  const repo = createRepo(t);
  const objects = [...(await unpackPackfile(repo.pack)).values()];
  const result = await commit(repo, await readWorkspace(repo), {
    readRepoStatus: async () => ({ exists: false }),
    readTrunkBase: async () => ({ ok: true, headSha: repo.head, objects }),
    readRepoObjects: async () => assert.fail("an empty repo has nothing to read"),
    pushReceivePack: async () => ({ ok: true, bytes: new TextEncoder().encode(`000eunpack ok\n0018ok ${REF}\n0000`) }),
  });
  assert.equal(result.filesKept?.length, 4, JSON.stringify(result));
  assert.deepEqual(result.filesRemoved, []);
  assert.equal(result.treeSha, repo.git(["rev-parse", "HEAD^{tree}"]).toString().trim());
});

test("nothing is pushed when files could be lost", async (t) => {
  const repo = createRepo(t);
  const pushReceivePack = async () => assert.fail("must not push");
  const partial = await commit(repo, new Map([["src/a.js", "one"]]), {
    pushReceivePack,
    readWorkspaceFiles: async (_, problems) => {
      problems.push({ kind: "file" });
      return new Map([["src/a.js", "one"]]);
    },
  });
  assert.equal(partial.code, "WORKSPACE_READ_FAILED");
  for (const name of ["media", "link/inside.js"]) {
    const clash = await commit(repo, new Map([[name, "x"]]), { pushReceivePack });
    assert.equal(clash.code, "PARENT_COMPARE_FAILED");
    assert.match(clash.error, /can't be kept/);
  }
});
