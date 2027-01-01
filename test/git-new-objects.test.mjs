import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { promisify } from "node:util";
import { fetchGitEnginePackStream, proxyGitEngineSmartHttp } from "../src/git-engine.mjs";
import { readFetchRequest } from "../src/git-fetch-negotiation.mjs";
import { createNewObjectsPack } from "../src/git-new-objects.mjs";

const pkt = (text) => `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;
const A = "a".repeat(40);
const B = "b".repeat(40);

test("only a plain fetch that names known commits can be trimmed", async () => {
  const read = (...lines) => readFetchRequest(new Request("https://x/", { method: "POST", body: `${pkt("command=fetch")}0001${lines.map((line) => pkt(`${line}\n`)).join("")}0000` }));
  const plain = await read("thin-pack", "ofs-delta", `want ${A}`, `have ${B}`);
  assert.deepEqual([plain.canTrim, plain.wants, plain.haves], [true, [A], [B]]);
  assert.equal((await read(`want ${A}`, `have ${B}`, "done")).canTrim, true);
  assert.equal((await read(`want ${A}`, "done")).canTrim, false);
  for (const line of [`shallow ${B}`, "deepen 1", "deepen-since 1", "filter blob:none", "want-ref refs/heads/main", "wait-for-done", "sideband-all"]) {
    assert.equal((await read(`want ${A}`, `have ${B}`, line)).canTrim, false, line);
  }
});

async function createRepo(t, { status = {} } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), "spore-new-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = async (...args) => (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "protocol.version=2", ...args], { cwd: folder })).stdout.trim();
  const source = path.join(folder, "source");
  const write = (name, content) => {
    mkdirSync(path.dirname(path.join(source, name)), { recursive: true });
    writeFileSync(path.join(source, name), content);
  };
  const commit = async (message) => {
    await git("-C", "source", "add", "-A");
    await git("-C", "source", "commit", "-qm", message);
  };
  await git("init", "-q", "-b", "main", "source");
  write("big.bin", randomBytes(400_000));
  write("src/deep/a.txt", "one\n");
  await commit("one");
  const uploadPack = (args, input, version) => {
    const child = spawn("git", ["upload-pack", "--stateless-rpc", ...args, source], { env: { ...process.env, GIT_PROTOCOL: version }, stdio: ["pipe", "pipe", "ignore"] });
    child.stdin.end(input);
    return new Response(Readable.toWeb(child.stdout));
  };
  const env = { GIT_ENGINE: { async fetch(request) {
    if (request.url.endsWith("/status")) {return Response.json({ ok: true, exists: true, packBytes: 400_000, ...status });}
    if (request.method === "GET") {return uploadPack(["--http-backend-info-refs"], "", "version=2");}
    const body = Buffer.from(await request.arrayBuffer()).toString("latin1");
    if (!body.includes("command=")) {return uploadPack([], body.replace(/^0032(want [0-9a-f]{40})\n/, (_line, want) => pkt(`${want} side-band-64k\n`)), "");}
    const isOpen = body.includes("command=fetch") && !body.includes(pkt("done\n"));
    return uploadPack([], isOpen ? `${body.replace(/0032have [0-9a-f]{40}\n/g, "").slice(0, -4)}${pkt("done\n")}0000` : body, "version=2");
  } } };
  const sizes = [];
  const answerRequest = async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const headers = { ...request.headers };
    const body = request.method === "POST" ? { body: Readable.toWeb(request), duplex: "half" } : {};
    const { response: answer } = await proxyGitEngineSmartHttp({ env, boxName: "r", action: url.pathname.slice("/r.git/".length), request: new Request(url, { method: request.method, headers, ...body }), url, isWrite: false });
    const bytes = Buffer.from(await answer.arrayBuffer());
    if (bytes.includes("packfile\n")) {sizes.push(bytes.length);}
    response.writeHead(answer.status, { "content-type": request.method === "GET" ? "application/x-git-upload-pack-advertisement" : "application/x-git-upload-pack-result" });
    response.end(request.method === "GET" ? Buffer.concat([Buffer.from(`${pkt("# service=git-upload-pack\n")}0000`), bytes]) : bytes);
  };
  const server = http.createServer((request, response) => {
    answerRequest(request, response).catch((error) => response.destroy(error));
  });
  await new Promise((resolve) => {server.listen(0, "127.0.0.1", resolve);});
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/r.git`;
  await git("clone", "-q", url, "copy");
  const pull = async () => {
    sizes.length = 0;
    await git("-C", "copy", "fetch", "-q", "--tags", "origin");
    await git("-C", "copy", "fsck", "--full", "--strict", "--no-dangling");
    assert.equal(await git("-C", "copy", "rev-parse", "origin/main"), await git("-C", "source", "rev-parse", "main"));
    return Math.max(...sizes);
  };
  return { git, write, commit, pull, env, url };
}

test("real git pulls only what it is missing, through merges, tags and reverts", { timeout: 60000 }, async (t) => {
  const { git, write, commit, pull } = await createRepo(t);
  write("src/deep/a.txt", "two\n");
  await commit("two");
  assert.ok(await pull() < 2000);
  await git("-C", "source", "switch", "-qc", "side", "HEAD~1");
  write("src/side.txt", "side\n");
  await commit("side");
  await git("-C", "source", "switch", "-q", "main");
  rmSync(path.join(await git("-C", "source", "rev-parse", "--show-toplevel"), "src/deep"), { recursive: true });
  write("src/deep/a.txt", "one\n");
  await commit("revert");
  await git("-C", "source", "merge", "-q", "--no-ff", "-m", "merge", "side");
  await git("-C", "source", "tag", "-am", "first", "v1");
  await git("-C", "source", "tag", "-am", "second", "v2", "v1");
  assert.ok(await pull() < 4000);
  assert.equal(await git("-C", "copy", "rev-parse", "v2"), await git("-C", "source", "rev-parse", "v2"));
  await git("-C", "source", "tag", "-am", "old", "v0", "HEAD~2");
  assert.ok(await pull() < 2000);
});

test("real git still gets the whole pack when trimming is not safe", { timeout: 60000 }, async (t) => {
  const { git, write, commit, pull } = await createRepo(t);
  for (let index = 0; index < 20; index += 1) {await git("-C", "copy", "commit", "-q", "--allow-empty", "-m", `local ${index}`);}
  write("new.txt", "new\n");
  await commit("new");
  await git("-C", "copy", "update-ref", "-d", "refs/remotes/origin/main");
  assert.ok(await pull() > 400_000);
  const large = await createRepo(t, { status: { packBytes: 100 * 1024 * 1024 } });
  large.write("new.txt", "new\n");
  await large.commit("new");
  assert.ok(await large.pull() > 400_000);
  const unknown = await createRepo(t, { status: { exists: false } });
  unknown.write("new.txt", "new\n");
  await unknown.commit("new");
  assert.ok(await unknown.pull() > 400_000);
});

test("two fetches at once both succeed, with one of them trimmed", { timeout: 60000 }, async (t) => {
  const { git, write, commit, env } = await createRepo(t);
  write("new.txt", "new\n");
  await commit("new");
  const [have, want] = [await git("-C", "copy", "rev-parse", "HEAD"), await git("-C", "source", "rev-parse", "HEAD")];
  const fetchOnce = async (engine = env) => {
    const url = new URL("https://x/r.git/git-upload-pack");
    const request = new Request(url, { method: "POST", headers: { "git-protocol": "version=2" }, body: `${pkt("command=fetch")}0001${pkt(`want ${want}\n`)}${pkt(`have ${have}\n`)}0000` });
    const { response } = await proxyGitEngineSmartHttp({ env: engine, boxName: "r", action: "git-upload-pack", request, url, isWrite: false });
    return (await response.arrayBuffer()).byteLength;
  };
  const sizes = (await Promise.all([fetchOnce(), fetchOnce()])).sort((a, b) => a - b);
  assert.ok(sizes[0] < 2000 && sizes[1] > 400_000, String(sizes));
  assert.ok(await fetchOnce() < 2000);
  const stuck = { GIT_ENGINE: { fetch: () => new Promise(() => {}) } };
  fetchOnce(stuck).catch(() => {});
  await new Promise((resolve) => {setTimeout(resolve, 50);});
  assert.ok(await fetchOnce() > 400_000);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 31_000);
  assert.ok(await fetchOnce() < 2000);
  const pack = await fetchGitEnginePackStream(env, "r", [want, have]);
  const request = { wants: [want], haves: [have] };
  assert.ok(await createNewObjectsPack(pack, request));
  assert.equal(await createNewObjectsPack(pack, request, 10), null);
  assert.equal(await createNewObjectsPack(pack, { ...request, haves: [B] }), null);
  await assert.rejects(createNewObjectsPack(pack, { ...request, wants: [B] }), /missing/);
});
