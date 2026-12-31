import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COMMIT = "a".repeat(40);
const fill = (size, seed) => Uint8Array.from({ length: size }, (_value, index) => (index * 31 + seed) & 255);
const FILES = {
  "assets/index.html": ["Asset", 5000, 1],
  "assets/a/b.js": ["Asset", 90000, 2],
  "worker/entry.mjs": ["ESModule", 700, 3],
  "worker/empty.mjs": ["ESModule", 0, 4],
  "worker/lib/big.wasm": ["CompiledWasm", 3000000, 5],
  'worker/odd "name".bin': ["Data", 70000, 6],
};
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

const WORKER = `
import { executeSelfDeploy } from "./src/self-deploy.mjs";
const fill = ${fill.toString()};
const FILES = ${JSON.stringify(FILES)};
export default { async fetch() {
  const built = {
    summary: { commit: "${COMMIT}", main: "worker/entry.mjs", outputSha256: "f" },
    index: Object.entries(FILES).map(([path, [type]]) => ({ path, type })),
    files: new Map(Object.entries(FILES).map(([path, [type, size, seed]]) => [path, { type, bytes: fill(size, seed) }])),
  };
  const config = { compatibility_date: "2026-11-01", assets: { directory: "site/dist", binding: "ASSETS" } };
  const renderer = { built: { ...built, index: built.index.filter(({ type }) => type === "ESModule") }, config: { name: "page", compatibility_date: "2026-03-01", version_metadata: { binding: "VERSION" } }, render: (request) => fetch(new Request("http://spore.test/render", request)) };
  return Response.json(await executeSelfDeploy({ built, config, renderer, liveVersionId: "v1", healthUrl: "http://spore.test/health", apiToken: "secret", accountId: "acc", attempts: 1, delayMs: 0 }));
} };
`;

const listen = (server) => new Promise((resolve) => {server.listen(0, "127.0.0.1", () => resolve(server.address().port));});

function createCloudflare() {
  const state = { deployments: [{ id: "d0", versions: [{ version_id: "v1", percentage: 100 }] }], pageDeployments: [{ id: "p0", versions: [{ version_id: "r1", percentage: 100 }] }], calls: [], modules: {}, redirect: "" };
  const answer = async (request) => {
    const chunks = [];
    for await (const chunk of request) {chunks.push(chunk);}
    const body = Buffer.concat(chunks);
    const name = new URL(request.url, "http://fake").pathname.split("/").pop();
    state.calls.push(`${request.method} ${name}`);
    if (name === "render") {
      state.render = [request.headers["cloudflare-workers-version-overrides"], JSON.parse(body).pathname];
      return { ok: true, html: "<p>", failures: 0 };
    }
    const isPage = request.url.includes("/scripts/page/");
    const deployments = isPage ? state.pageDeployments : state.deployments;
    if (name === "health") {return { ok: true, versionId: "v2", gitSha: COMMIT };}
    const wrap = (result) => ({ success: true, result });
    if (name === "deployments" && request.method === "GET") {return wrap({ deployments });}
    if (name === "deployments") {
      deployments.unshift({ id: `d${deployments.length}`, versions: JSON.parse(body).versions });
      return wrap(deployments[0]);
    }
    if (name === "assets-upload-session") {return wrap({ jwt: "upload", buckets: [Object.values(JSON.parse(body).manifest).map(({ hash }) => hash)] });}
    const form = await new Response(body, { headers: { "content-type": request.headers["content-type"] } }).formData();
    if (name === "upload") {
      state.assets = await Promise.all([...form.values()].map(async (file) => sha(Buffer.from(await file.text(), "base64"))));
      return wrap({ jwt: "done" });
    }
    if (isPage) {
      state.pageParts = [...form.keys()];
      return wrap({ id: "r2" });
    }
    state.length = [Number(request.headers["content-length"]), body.byteLength];
    for (const [part, file] of form) {
      if (part === "metadata") {state.metadata = JSON.parse(await file.text());} else {state.modules[part] = [file.name, file.type, sha(Buffer.from(await file.arrayBuffer()))];}
    }
    return wrap({ id: "v2" });
  };
  const respond = async (request, response) => {
    const isRedirect = state.redirect && request.url.endsWith(state.redirect);
    const body = await answer(request);
    response.writeHead(isRedirect ? 302 : 200, { "content-type": "application/json", "x-spore-version": "r2", ...(isRedirect ? { location: "http://elsewhere.test/stolen" } : {}) });
    response.end(JSON.stringify(body));
  };
  state.server = http.createServer((request, response) => {
    respond(request, response).catch((error) => response.destroy(error));
  });
  return state;
}

async function callWorker(port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      return await (await fetch(`http://127.0.0.1:${port}/`)).json();
    } catch (error) {
      if (error?.cause?.code !== "ECONNREFUSED") {throw error;}
      await new Promise((resolve) => {setTimeout(resolve, 100);});
    }
  }
  throw new Error("workerd did not start");
}

test("a self-deploy works in the real Workers runtime and never follows a redirect", { timeout: 60000 }, async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "spore-self-deploy-"));
  const cloudflare = createCloudflare();
  const apiPort = await listen(cloudflare.server);
  const spare = http.createServer();
  const port = await listen(spare);
  await new Promise((resolve) => {spare.close(resolve);});
  await esbuild.build({ stdin: { contents: WORKER, resolveDir: REPO, loader: "js" }, bundle: true, format: "esm", platform: "browser", conditions: ["workerd", "worker", "browser"], external: ["cloudflare:*", "node:*"], loader: { ".bin": "binary", ".wasm": "binary" }, logLevel: "error", outfile: path.join(folder, "worker.mjs") });
  fs.writeFileSync(path.join(folder, "config.capnp"), `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = (modules = [(name = "worker.mjs", esModule = embed "worker.mjs")], compatibilityDate = "2025-09-01", compatibilityFlags = ["nodejs_compat"], globalOutbound = "cloudflare")),
    (name = "cloudflare", external = (address = "127.0.0.1:${apiPort}", http = ())),
  ],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")],
);
`);
  const workerd = spawn(createRequire(import.meta.url)("workerd").default, ["serve", "config.capnp"], { cwd: folder, stdio: "ignore" });
  t.after(() => {
    workerd.kill("SIGKILL");
    cloudflare.server.closeAllConnections();
    cloudflare.server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const result = await callWorker(port);
  assert.deepEqual([result.error, result.ok, result.stage, result.versionId], [undefined, true, "promoted", "v2"]);
  assert.deepEqual([result.renderer.versionId, cloudflare.render, cloudflare.pageParts, cloudflare.pageDeployments[0].versions], ["r2", ['page="r2"', "/docs"], ["metadata", "entry.mjs", "empty.mjs"], [{ version_id: "r2", percentage: 100 }]]);
  const expected = (path) => sha(fill(...FILES[path].slice(1)));
  assert.deepEqual(cloudflare.modules, {
    "entry.mjs": ["entry.mjs", "application/javascript+module", expected("worker/entry.mjs")],
    "empty.mjs": ["empty.mjs", "application/javascript+module", expected("worker/empty.mjs")],
    "lib/big.wasm": ["lib/big.wasm", "application/wasm", expected("worker/lib/big.wasm")],
    'odd "name".bin': ['odd "name".bin', "application/octet-stream", expected('worker/odd "name".bin')],
  });
  assert.deepEqual(cloudflare.assets.sort((a, b) => a.localeCompare(b)), [expected("assets/index.html"), expected("assets/a/b.js")].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual([cloudflare.metadata.main_module, cloudflare.length[0]], ["entry.mjs", cloudflare.length[1]]);

  for (const [redirect, stage] of [["/deployments", "live_version"], ["/versions", "upload_version"]]) {
    cloudflare.deployments.splice(0, Infinity, { id: "d0", versions: [{ version_id: "v1", percentage: 100 }] });
    Object.assign(cloudflare, { redirect, calls: [] });
    const refused = await callWorker(port);
    assert.deepEqual([refused.ok, refused.stage, refused.status, cloudflare.deployments.length], [false, stage, 302, 1]);
    assert.ok(!cloudflare.calls.includes("GET stolen") && !cloudflare.calls.includes("POST stolen"));
  }
});
