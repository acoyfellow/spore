import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { proxyGitEngineSmartHttp } from "../src/git-engine.mjs";
import { acknowledgeFetch, readFetchRequest } from "../src/git-fetch-negotiation.mjs";

const ORIGIN = "https://spore.customer0.dev";
const pkt = (text) => `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;
const READY = `${pkt("acknowledgments\n")}${pkt("ready\n")}0001`;
const OPEN = `${pkt("command=fetch")}0001${pkt("want aaaa\n")}${pkt("have bbbb\n")}0000`;
const CLOSED = `${pkt("command=fetch")}0001${pkt("want aaaa\n")}${pkt("done\n")}0000`;
const post = (body, headers = {}) => new Request(`${ORIGIN}/r.git/git-upload-pack`, { method: "POST", body, headers: { "git-protocol": "version=2", ...headers } });
const chunked = (...parts) => new Response(Readable.toWeb(Readable.from(parts.map((part) => Buffer.from(part)))), { headers: { "content-length": "1" } });

test("a fetch request is open until the client says done", async () => {
  assert.equal((await readFetchRequest(post(OPEN))).isOpen, true);
  assert.equal((await readFetchRequest(post(CLOSED))).isOpen, false);
  assert.equal((await readFetchRequest(post(OPEN.replace("0001", `0001${pkt("wait-for-done")}`)))).isOpen, false);
  for (const body of [`${pkt("command=ls-refs")}00010000`, "zzzz", "00ffshort", "-001"]) {assert.equal((await readFetchRequest(post(body))).isOpen, false, body);}
});

test("a compressed fetch request is read but forwarded unchanged, within limits", async () => {
  const body = gzipSync(OPEN);
  const read = (limits) => readFetchRequest(post(body, { "content-encoding": "gzip" }), limits);
  const request = await read();
  assert.equal(request.isOpen, true);
  assert.deepEqual(Buffer.from(request.body), body);
  await assert.rejects(read({ bodyBytes: 10, inflatedBytes: 1000 }), RangeError);
  await assert.rejects(read({ bodyBytes: 1000, inflatedBytes: 10 }), RangeError);
});

test("only a pack sent without acknowledgments gets them", async () => {
  const pack = `${pkt("packfile\n")}${pkt("\u0001PACK")}0000`;
  const fixed = await acknowledgeFetch(chunked(pack.slice(0, 2), pack.slice(2, 9), pack.slice(9)), { isOpen: true });
  assert.equal(fixed.headers.get("content-length"), null);
  assert.equal(await fixed.text(), READY + pack);
  for (const reply of [`${READY}${pack}`, pkt("ERR no such ref\n"), "00"]) {assert.equal(await (await acknowledgeFetch(chunked(reply), { isOpen: true })).text(), reply);}
  assert.equal(await (await acknowledgeFetch(chunked(pack), { isOpen: false })).text(), pack);
  const failed = new Response(pack, { status: 500 });
  assert.equal(await acknowledgeFetch(failed, { isOpen: true }), failed);
});

test("the proxy refuses an oversized or corrupt fetch request", async () => {
  const seen = [];
  const env = { GIT_ENGINE: { async fetch(request) {
    seen.push(await request.text());
    return new Response(pkt("packfile\n"));
  } } };
  const send = async (request) => (await proxyGitEngineSmartHttp({ env, boxName: "r", action: "git-upload-pack", request, url: new URL(request.url), isWrite: false })).response;
  assert.equal((await send(post(new Uint8Array(8 * 1024 * 1024 + 1)))).status, 413);
  assert.equal((await send(post("not gzip", { "content-encoding": "gzip" }))).status, 400);
  assert.deepEqual(seen, []);
  assert.equal(await (await send(post(OPEN))).text(), READY + pkt("packfile\n"));
  assert.deepEqual(seen, [OPEN]);
});

function uploadPack(folder, args, input) {
  const child = spawn("git", ["upload-pack", "--stateless-rpc", ...args, folder], { env: { ...process.env, GIT_PROTOCOL: "version=2" }, stdio: ["pipe", "pipe", "inherit"] });
  child.stdin.end(input);
  return new Response(Readable.toWeb(child.stdout), { headers: { "content-type": "application/x-git-upload-pack-result" } });
}

test("real git fetches new commits from an engine that skips negotiation", { timeout: 30000 }, async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "spore-fetch-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = async (...args) => (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "-c", "protocol.version=2", ...args], { cwd: folder })).stdout.trim();
  const commit = async (name) => {
    writeFileSync(path.join(folder, "source", name), name);
    await git("-C", "source", "add", ".");
    await git("-C", "source", "commit", "-qm", name);
  };
  await git("init", "-q", "-b", "main", "source");
  await commit("one");
  const source = path.join(folder, "source");
  const requests = [];
  const env = { GIT_ENGINE: { async fetch(request) {
    if (request.method === "GET") {return uploadPack(source, ["--http-backend-info-refs"], "");}
    const raw = Buffer.from(await request.arrayBuffer());
    const body = (request.headers.get("content-encoding") === "gzip" ? gunzipSync(raw) : raw).toString("latin1");
    requests.push(body);
    return uploadPack(source, [], body.includes("command=fetch") && !body.includes(pkt("done\n")) ? `${body.replace(/0032have [0-9a-f]{40}\n/g, "").slice(0, -4)}${pkt("done\n")}0000` : body);
  } } };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const body = request.method === "POST" ? { body: Readable.toWeb(request), duplex: "half" } : {};
    proxyGitEngineSmartHttp({ env, boxName: "r", action: url.pathname.slice("/r.git/".length), request: new Request(url, { method: request.method, headers: request.headers, ...body }), url, isWrite: false }).then(({ response: answer }) => {
      response.writeHead(answer.status, { "content-type": request.method === "GET" ? "application/x-git-upload-pack-advertisement" : "application/x-git-upload-pack-result" });
      if (request.method === "GET") {response.write(`${pkt("# service=git-upload-pack\n")}0000`);}
      Readable.fromWeb(answer.body).pipe(response);
    }).catch((error) => response.destroy(error));
  });
  await new Promise((resolve) => {server.listen(0, "127.0.0.1", resolve);});
  t.after(() => server.close());
  await git("clone", "-q", `http://127.0.0.1:${server.address().port}/r.git`, "copy");
  for (let index = 0; index < 30; index += 1) {await commit(`new-${index}`);}
  await git("-C", "copy", "pull", "-q", "--ff-only");
  assert.equal(await git("-C", "copy", "rev-parse", "HEAD"), await git("-C", "source", "rev-parse", "HEAD"));
  assert.ok(requests.some((body) => body.includes("have ") && !body.includes(pkt("done\n"))));
});
