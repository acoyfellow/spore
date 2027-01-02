import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { explainSyncProblem } from "../../src/preview-sync-notice.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = 5000;
const FOLDERS = 250;

function listen(server) {
  return new Promise((resolve) => {server.listen(0, "127.0.0.1", () => resolve(server.address().port));});
}

async function getFreePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((resolve) => {server.close(resolve);});
  return port;
}

function createRepo(folder) {
  mkdirSync(folder);
  const git = (args, input) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], { cwd: folder, input, stdio: ["pipe", "pipe", "ignore"], maxBuffer: 1e8 });
  const write = (name, content) => {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    writeFileSync(path.join(folder, name), content);
  };
  const commit = () => {
    git(["add", "-A"]);
    git(["commit", "-qm", "change"]);
  };
  git(["init", "-q", "-b", "main"]);
  const head = () => git(["rev-parse", "HEAD"]).toString().trim();
  const blobs = () => git(["ls-tree", "-r", "HEAD"]).toString().trim().split("\n").map((line) => {
    const [details, name] = line.split("\t");
    return [name, details.split(" ")[2]];
  });
  return { folder, write, commit, head, blobs };
}

function createEngine(repo) {
  return http.createServer((request, response) => {
    if (request.url.endsWith("/status")) {
      response.end(JSON.stringify({ ok: true, exists: true, headOid: repo.head(), refs: [] }));
      return;
    }
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString().replace(/^0032(want [0-9a-f]{40})\n/, "0040$1 side-band-64k\n");
      const child = spawn("git", ["upload-pack", "--stateless-rpc", repo.folder], { stdio: ["pipe", "pipe", "ignore"] });
      child.stdin.end(body);
      child.stdout.pipe(response);
    });
  });
}

const capnpConfig = ({ port, enginePort, diskDir }) => `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = .mainWorker),
    (name = "engine", external = (address = "127.0.0.1:${enginePort}", http = ())),
    (name = "do-disk", disk = (path = ${JSON.stringify(diskDir)}, writable = true))
  ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "main") ]
);
const mainWorker :Workerd.Worker = (
  modules = [ (name = "harness.mjs", esModule = embed "harness.mjs") ],
  compatibilityDate = "2025-09-01",
  compatibilityFlags = ["nodejs_compat"],
  bindings = [ (name = "GIT_ENGINE", service = "engine"), (name = "SPORE", durableObjectNamespace = "WorkspaceBox") ],
  durableObjectNamespaces = [ (className = "WorkspaceBox", uniqueKey = "workspace-sync-box", enableSql = true) ],
  durableObjectStorage = (localDisk = "do-disk")
);
`;

async function startWorkerd(t, folder, enginePort) {
  const port = await getFreePort();
  const diskDir = path.join(folder, "do");
  mkdirSync(diskDir);
  await esbuild.build({ entryPoints: [path.join(HERE, "workspace-sync-harness.mjs")], outfile: path.join(folder, "harness.mjs"), bundle: true, format: "esm", platform: "browser", conditions: ["workerd", "worker", "browser"], external: ["cloudflare:*", "node:*"], logLevel: "error", define: { "import.meta.url": JSON.stringify("file:///bundle.mjs") } });
  writeFileSync(path.join(folder, "config.capnp"), capnpConfig({ port, enginePort, diskDir }));
  const child = spawn(createRequire(import.meta.url)("workerd").default, ["serve", "config.capnp", "--experimental"], { cwd: folder, stdio: ["ignore", "ignore", "pipe"] });
  t.after(() => child.kill("SIGKILL"));
  let logs = "";
  child.stderr.on("data", (chunk) => {logs += chunk;});
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const response = await fetch(`${url}/up`).catch(() => null);
    if (response?.status === 404) {return async (name) => (await fetch(`${url}/${name}`)).json();}
    await sleep(50);
  }
  throw new Error(`workerd did not start: ${logs}`);
}

test("a 5,000-file repo syncs into a workspace in the real Workers runtime, and one more file is refused clearly", { timeout: 120_000 }, async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "spore-large-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const repo = createRepo(path.join(folder, "repo"));
  for (let index = 0; index < FILES; index += 1) {repo.write(`packages/part-${index % FOLDERS}/src/file-${index}.js`, `export const value = "${randomBytes(1700).toString("hex")}";\n`);}
  repo.commit();
  const engine = createEngine(repo);
  const enginePort = await listen(engine);
  t.after(() => engine.close());
  const get = await startWorkerd(t, folder, enginePort);

  const first = await get("sync");
  assert.deepEqual([first.error, first.written], [undefined, FILES]);
  assert.deepEqual(new Map(await get("read")), new Map(repo.blobs()));

  repo.write("packages/part-0/src/file-0.js", "export const value = 1;\n");
  repo.commit();
  const second = await get("sync");
  assert.deepEqual([second.written, second.unchanged], [1, FILES - 1]);
  assert.deepEqual(new Map(await get("read")), new Map(repo.blobs()));
  t.diagnostic(`first sync ${first.elapsedMs} ms, one-file sync ${second.elapsedMs} ms`);

  repo.write("one-more.js", "export {};\n");
  repo.commit();
  const third = await get("sync");
  assert.match(third.error, /more than 5,000 files/);
  assert.match(explainSyncProblem(third.state).reason, /more than 5,000 files/);
  assert.equal((await get("read")).length, FILES);
});
