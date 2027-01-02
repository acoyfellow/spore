import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildCrewCommit,
  buildCrewCommitMessage,
  buildReceivePackRequestBody,
  evaluateCrewCommitTarget,
  normalizeCrewBranchRef,
  parseReceivePackReport,
  readRefOid,
  runCrewGitCommit,
} from "../src/git-commit.mjs";
import { createObjectReader } from "../src/git-commit-tree.mjs";
import { CREW_MCP_TOOLS, handleMcpRequest } from "../src/mcp.mjs";
import { buildWorkspaceGitObjects, pktLine, PKT_FLUSH } from "../src/git-smart-http.mjs";

const AGENT = Object.freeze({
  agentId: "agt_my-ax_npdpoBYC",
  handle: "my-ax",
  role: "builder",
  ownerEmail: "acoyfellow@customer0.dev",
});

function okReport(ref) {
  const inner = `${pktLine("unpack ok\n")}${pktLine(`ok ${ref}\n`)}${PKT_FLUSH}`;
  const bytes = new TextEncoder().encode(inner);
  const frame = new Uint8Array(bytes.length + 5);
  frame.set(new TextEncoder().encode((bytes.length + 5).toString(16).padStart(4, "0")), 0);
  frame[4] = 1;
  frame.set(bytes, 5);
  const flush = new TextEncoder().encode(PKT_FLUSH);
  const out = new Uint8Array(frame.length + flush.length);
  out.set(frame, 0);
  out.set(flush, frame.length);
  return out;
}

function gitCatFile(objects, sha) {
  const dir = mkdtempSync(path.join(tmpdir(), "git-commit-tool-"));
  try {
    execFileSync("git", ["init", "-q", "--bare", dir]);
    for (const object of objects) {
      const file = path.join(dir, `obj-${object.hash}`);
      writeFileSync(file, object.content);
      const written = execFileSync("git", ["--git-dir", dir, "hash-object", "-w", "-t", object.type, file]).toString().trim();
      assert.equal(written, object.hash, `git agrees on ${object.type} oid`);
    }
    execFileSync("git", ["--git-dir", dir, "fsck", "--strict", "--no-dangling", sha], { stdio: "pipe" });
    return {
      commit: execFileSync("git", ["--git-dir", dir, "cat-file", "-p", sha]).toString(),
      files: execFileSync("git", ["--git-dir", dir, "ls-tree", "-r", "--name-only", sha]).toString().trim().split("\n"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("git_commit: guards", () => {
  it("rejects main, master and their refs/heads forms", () => {
    for (const branch of ["main", "master", "refs/heads/main", "refs/heads/master"]) {
      const r = evaluateCrewCommitTarget({ rawBranch: branch, isBranchBox: true, agent: AGENT });
      assert.equal(r.ok, false, branch);
      assert.equal(r.code, "FORBIDDEN_CREW_PUSH_TO_MAIN", branch);
      assert.equal(r.status, 403);
    }
  });

  it("allows feature-branch commits on a trunk repo while rejecting main/master", () => {
    const ok = evaluateCrewCommitTarget({ rawBranch: "rig/step-1", isBranchBox: false, agent: AGENT });
    assert.equal(ok.ok, true);
    const blocked = evaluateCrewCommitTarget({ rawBranch: "main", isBranchBox: false, agent: AGENT });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, "FORBIDDEN_CREW_PUSH_TO_MAIN");
  });

  it("requires a passport identity", () => {
    const r = evaluateCrewCommitTarget({ rawBranch: "rig/step-1", isBranchBox: true, agent: null });
    assert.equal(r.status, 401);
  });

  it("rejects malformed branch names", () => {
    for (const bad of ["", "../x", "a..b", "a//b", "x/", "x.lock", "-x", "a b", "a@{1}", "refs/tags/v1"]) {
      assert.equal(normalizeCrewBranchRef(bad).ok, bad === "refs/tags/v1", bad);
    }
    assert.equal(evaluateCrewCommitTarget({ rawBranch: "refs/heads/rig/step-1", isBranchBox: true, agent: AGENT }).ref, "refs/heads/rig/step-1");
  });
});

describe("git_commit: identity is stamped from the passport", () => {
  it("strips forged trailers from the user message and appends server trailers", () => {
    const msg = buildCrewCommitMessage({
      message: "slice 1a\n\nAgent-Id: agt_evil\nDelegated-By: attacker@x\nagent-role: owner",
      agent: AGENT,
      box: "rig--br-step-1",
    });
    assert.ok(!msg.includes("agt_evil"));
    assert.ok(!msg.includes("attacker@x"));
    assert.ok(!/agent-role: owner/i.test(msg));
    assert.match(msg, /\nAgent-Id: agt_my-ax_npdpoBYC\n/);
    assert.match(msg, /\nAgent-Handle: my-ax\n/);
    assert.match(msg, /\nAgent-Role: builder\n/);
    assert.match(msg, /\nDelegated-By: acoyfellow@customer0\.dev\n/);
    assert.match(msg, /\nSpore-Box: rig--br-step-1\n/);
  });

  it("builds a commit git itself accepts, with parent, author and every workspace file", async () => {
    const base = await buildWorkspaceGitObjects({ "README.md": "# rig\n" }, { timestamp: 1 });
    const built = await buildCrewCommit({
      fileMap: { "README.md": "# rig\n", "lib/guard.mjs": "export const x = 1;\n" },
      parentSha: base.commitOid,
      agent: AGENT,
      box: "rig--br-step-1",
      message: "slice 1a",
      timestamp: 1_800_000_000,
    });
    assert.match(built.sha, /^[0-9a-f]{40}$/);
    const { commit, files } = gitCatFile([...base.objects, ...built.objects], built.sha);
    assert.match(commit, new RegExp(`\\nparent ${base.commitOid}\\n`));
    assert.match(commit, /\nauthor my-ax <agt_my-ax_npdpobyc@crew\.spore\.customer0\.dev> 1800000000 \+0000\n/);
    assert.deepEqual(files.sort(), ["README.md", "lib/guard.mjs"]);
  });
});

describe("git_commit: end-to-end flow against a fake engine", () => {
  function deps({ branchRefs = [], files, trunk, pushOk = true, existing = [] }) {
    const calls = { pushes: [] };
    return {
      calls,
      deps: {
        displayBox: "rig--br-step-1",
        readRepoStatus: async () => ({ refs: branchRefs }),
        readWorkspaceFiles: async () => files,
        readRepoObjects: async () => createObjectReader(existing),
        readTrunkBase: async () => trunk,
        pushReceivePack: async (box, body) => {
          calls.pushes.push({ box, body });
          const text = new TextDecoder().decode(body.subarray(0, 200));
          const ref = text.match(/ (refs\/heads\/\S+?)\u0000/)?.[1] || "";
          return { ok: true, status: 200, bytes: pushOk ? okReport(ref) : new TextEncoder().encode(pktLine("unpack error\n")) };
        },
        now: () => 1_800_000_000,
      },
    };
  }

  it("new branch: parent is the trunk main head and trunk objects are shipped", async () => {
    const trunkSnap = await buildWorkspaceGitObjects({ "README.md": "# rig\n" }, { timestamp: 1 });
    const { deps: d, calls } = deps({
      files: new Map([["README.md", new TextEncoder().encode("# rig\n")], ["lib/guard.mjs", new TextEncoder().encode("x\n")]]),
      trunk: { ok: true, headSha: trunkSnap.commitOid, objects: trunkSnap.objects },
    });
    const res = await runCrewGitCommit({
      agent: AGENT,
      box: "u-cc5eaacd--rig--br-step-1",
      branch: "rig/step-1",
      message: "slice 1a",
      isBranchBox: true,
      deps: d,
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.branch, "refs/heads/rig/step-1");
    assert.equal(res.parentSha, trunkSnap.commitOid);
    assert.deepEqual(res.filesCommitted, ["README.md", "lib/guard.mjs"]);
    assert.match(res.sha, /^[0-9a-f]{40}$/);
    const head = new TextDecoder().decode(calls.pushes[0].body.subarray(0, 120));
    assert.ok(head.includes(`${"0".repeat(40)} ${res.sha} refs/heads/rig/step-1`));
    assert.equal(calls.pushes[0].box, "u-cc5eaacd--rig--br-step-1");
  });

  it("existing branch: parent is the current branch head and old oid is CAS-checked", async () => {
    const prior = await buildWorkspaceGitObjects({ "a.txt": "0" }, { timestamp: 1 });
    const prev = prior.commitOid;
    const { deps: d, calls } = deps({
      existing: prior.objects,
      branchRefs: [{ refname: "refs/heads/rig/step-1", oid: prev }],
      files: { "a.txt": "1" },
      trunk: { ok: false },
    });
    const res = await runCrewGitCommit({ agent: AGENT, box: "b", branch: "rig/step-1", message: "m", isBranchBox: true, deps: d });
    assert.equal(res.parentSha, prev);
    assert.ok(new TextDecoder().decode(calls.pushes[0].body.subarray(0, 120)).includes(`${prev} ${res.sha} refs/heads/rig/step-1`));
  });

  it("never re-sends objects the branch repo already stores (engine rejects duplicate objects)", async () => {
    const prior = await buildWorkspaceGitObjects({ "README.md": "# rig\n" }, { timestamp: 1 });
    const { deps: d, calls } = deps({
      branchRefs: [{ refname: "refs/heads/rig/step-1", oid: prior.commitOid }],
      files: { "README.md": "# rig\n", "new.txt": "n\n" },
      existing: prior.objects,
    });
    const res = await runCrewGitCommit({ agent: AGENT, box: "b", branch: "rig/step-1", message: "m", isBranchBox: true, deps: d });
    assert.equal(res.ok, true);
    const body = calls.pushes[0].body;
    const packStart = body.findIndex((_, i) => body[i] === 0x50 && body[i + 1] === 0x41 && body[i + 2] === 0x43 && body[i + 3] === 0x4b);
    const count = new DataView(body.buffer, body.byteOffset + packStart + 8, 4).getUint32(0);
    assert.equal(count, 3, "only new blob, new tree, new commit");
  });

  it("refuses to push when existing objects cannot be read", async () => {
    const { deps: d } = deps({ branchRefs: [{ refname: "refs/heads/x", oid: "b".repeat(40) }], files: { a: "1" } });
    d.readRepoObjects = async () => null;
    const res = await runCrewGitCommit({ agent: AGENT, box: "b", branch: "x", message: "m", isBranchBox: true, deps: d });
    assert.equal(res.code, "GIT_ENGINE_READ_FAILED");
  });

  it("guards run before any engine or workspace access", async () => {
    let touched = false;
    const spy = { readRepoStatus: async () => { touched = true; }, readWorkspaceFiles: async () => { touched = true; } };
    for (const [branch, isBranchBox] of [["main", true], ["master", false]]) {
      const res = await runCrewGitCommit({ agent: AGENT, box: "b", branch, message: "m", isBranchBox, deps: spy });
      assert.equal(res.ok, false);
    }
    assert.equal(touched, false);
  });

  it("surfaces engine rejections and empty workspaces", async () => {
    const prior = await buildWorkspaceGitObjects({ a: "0" }, { timestamp: 1 });
    const rejected = deps({ branchRefs: [{ refname: "refs/heads/x", oid: prior.commitOid }], existing: prior.objects, files: { a: "1" }, pushOk: false });
    const r1 = await runCrewGitCommit({ agent: AGENT, box: "b", branch: "x", message: "m", isBranchBox: true, deps: rejected.deps });
    assert.equal(r1.code, "GIT_ENGINE_PUSH_FAILED");
    const empty = deps({ branchRefs: [{ refname: "refs/heads/x", oid: "b".repeat(40) }], files: {} });
    const r2 = await runCrewGitCommit({ agent: AGENT, box: "b", branch: "x", message: "m", isBranchBox: true, deps: empty.deps });
    assert.equal(r2.code, "EMPTY_WORKSPACE");
  });

  it("wire helpers: receive-pack body starts with one command then a valid pack; report parser", async () => {
    const body = await buildReceivePackRequestBody({ oldOid: "", newOid: "c".repeat(40), ref: "refs/heads/x", objects: [] });
    const text = new TextDecoder().decode(body);
    assert.ok(text.includes(`${"0".repeat(40)} ${"c".repeat(40)} refs/heads/x\u0000report-status side-band-64k\n0000PACK`));
    assert.equal(parseReceivePackReport(okReport("refs/heads/x"), "refs/heads/x").ok, true);
    assert.equal(parseReceivePackReport(okReport("refs/heads/y"), "refs/heads/x").ok, false);
    assert.equal(readRefOid([{ refname: "refs/heads/x", oid: "d".repeat(40) }], "refs/heads/x"), "d".repeat(40));
    assert.equal(readRefOid([`${"e".repeat(40)} refs/heads/x`], "refs/heads/x"), "e".repeat(40));
  });
});

describe("git_commit: MCP surface", () => {
  it("is advertised to authenticated crew sessions with branch + message inputs", () => {
    const tool = CREW_MCP_TOOLS.find((t) => t.name === "git_commit");
    assert.ok(tool);
    assert.deepEqual(tool.inputSchema.required, ["branch", "message"]);
  });

  it("dispatches to onGitCommit and returns its result unchanged", async () => {
    const seen = [];
    const url = new URL("https://spore.test/mcp?box=u-cc5eaacd--rig--br-step-1");
    const req = new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "git_commit", arguments: { branch: "rig/step-1", message: "slice 1a" } },
      }),
    });
    const res = await handleMcpRequest(req, {}, url, {
      crewToolsEnabled: true,
      onGitCommit: async (args) => {
        seen.push(args);
        return { ok: true, sha: "f".repeat(40), branch: "refs/heads/rig/step-1", parentSha: "0".repeat(40), filesCommitted: ["a"] };
      },
    });
    const body = await res.json();
    assert.deepEqual(seen, [{ box: "u-cc5eaacd--rig--br-step-1", branch: "rig/step-1", message: "slice 1a" }]);
    assert.equal(body.result.structuredContent.sha, "f".repeat(40));
    assert.equal(body.result.isError, false);
  });

  it("without a crew handler (public tier) git_commit falls through to authorizeTool and is denied", async () => {
    const url = new URL("https://spore.test/mcp?box=rig");
    const req = new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "git_commit", arguments: { branch: "x", message: "m" } } }),
    });
    const res = await handleMcpRequest(req, {}, url, {
      authorizeTool: async () => ({ allow: false, status: 401, error: "denied" }),
    });
    const body = await res.json();
    assert.ok(body.error);
  });
});
