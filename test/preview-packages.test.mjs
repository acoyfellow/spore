import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { serveBoxLivePreview } from "../src/box-preview.mjs";
import { buildPreviewModuleGraph } from "../src/preview-modules.mjs";
import { PACKAGE_LIMITS, resolvePackageExport, unpackPackageTarball } from "../src/preview-packages.mjs";

const REGISTRY = "https://registry.npmjs.org";

function tarEntry(name, text, type = "0") {
  const body = Buffer.from(text);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100);
  header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write(type, 156);
  header.write("ustar\0", 257);
  return Buffer.concat([header, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}

function pack(files) {
  const entries = Object.entries(files).map(([name, text]) => tarEntry(`package/${name}`, text));
  return new Uint8Array(gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)])));
}

function registry(packages) {
  const lock = {};
  const tarballs = new Map();
  for (const [root, files] of Object.entries(packages)) {
    const bytes = pack(files);
    const url = `${REGISTRY}/${root}/-/p-1.0.0.tgz`;
    tarballs.set(url, bytes);
    lock[root] = { version: "1.0.0", resolved: url, integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` };
  }
  const calls = [];
  const fetchPackage = async (url, init) => {
    calls.push({ url, init });
    return tarballs.has(url) ? new Response(tarballs.get(url)) : new Response("no", { status: 404 });
  };
  return { lock, calls, fetchPackage };
}

function workspaceOf(files, lock) {
  const all = { ...files, "package-lock.json": JSON.stringify({ lockfileVersion: 3, packages: lock }) };
  return new Map(Object.entries(all).map(([path, text]) => [path, new TextEncoder().encode(text)]));
}

const ESM = (exports, extra = {}) => JSON.stringify({ type: "module", exports, ...extra });

test("npm imports resolve through the lockfile, honor nested versions and load only reachable files", async () => {
  const reg = registry({
    "node_modules/alpha": {
      "package.json": ESM({ ".": { types: "./a.d.ts", node: "./node.js", import: "./dist/a.js" }, "./sub/*": "./dist/sub/*.js" }),
      "dist/a.js": 'export { b } from "beta"; export { u } from "./util.js";',
      "dist/util.js": "export const u = 1;",
      "dist/sub/x.js": "export const x = 2;",
      "dist/unused.js": "export const broken = ;",
    },
    "node_modules/alpha/node_modules/beta": { "package.json": ESM("./b.js"), "b.js": 'export const b = "nested";' },
    "node_modules/beta": { "package.json": ESM("./b.js"), "b.js": 'export const b = "top";' },
  });
  const workspace = workspaceOf({
    "src/index.ts": 'import { b, u } from "alpha"; import { x } from "alpha/sub/x"; import { b as top } from "beta"; export default { b, u, x, top };',
  }, reg.lock);
  const before = [...workspace.keys()];
  const graph = await buildPreviewModuleGraph(workspace, "src/index.ts", { fetchPackage: reg.fetchPackage });
  assert.deepEqual(Object.keys(graph.modules).sort(), [
    "node_modules/alpha/dist/a.js",
    "node_modules/alpha/dist/sub/x.js",
    "node_modules/alpha/dist/util.js",
    "node_modules/alpha/node_modules/beta/b.js",
    "node_modules/beta/b.js",
    "src/index.js",
  ]);
  assert.match(graph.modules["src/index.js"].js, /"\.\.\/node_modules\/alpha\/dist\/a\.js"/);
  assert.match(graph.modules["node_modules/alpha/dist/a.js"], /"\.\.\/node_modules\/beta\/b\.js"/);
  assert.equal(reg.calls.length, 3);
  assert.deepEqual([...workspace.keys()], before);
});

test("packages are refused when the hash, host, format or lock entry is wrong", async () => {
  const reg = registry({
    "node_modules/good": { "package.json": ESM("./g.js"), "g.js": "export default 1;" },
    "node_modules/old": { "package.json": "{}", "index.js": "module.exports = 1;" },
  });
  const run = (lock, name = "good") => buildPreviewModuleGraph(
    workspaceOf({ "index.js": `import x from "${name}"; export default x;` }, lock), "index.js", { fetchPackage: reg.fetchPackage });
  const good = reg.lock["node_modules/good"];
  const swap = (patch) => ({ "node_modules/good": { ...good, ...patch } });
  await assert.rejects(run(swap({ integrity: `sha512-${"A".repeat(86)}==` })), /No such module "good".*does not match the lockfile integrity/);
  const fetched = reg.calls.length;
  await assert.rejects(run(swap({ integrity: "sha1-abc" })), /no sha512 integrity/);
  for (const resolved of ["http://registry.npmjs.org/a.tgz", "https://evil.test/a.tgz", "https://registry.npmjs.org@evil.test/a.tgz", "https://registry.npmjs.org:8443/a.tgz"]) {
    await assert.rejects(run(swap({ resolved })), /only registry\.npmjs\.org tarballs and github\.com packages pinned to a full commit are allowed/);
  }
  await assert.rejects(run({}), /not in package-lock\.json/);
  assert.equal(reg.calls.length, fetched);
  await assert.rejects(run(reg.lock, "old"), /CommonJS packages are not supported/);
  assert.ok(reg.calls.every(({ init }) => init.redirect === "manual" && init.signal));
});

test("package archives stay inside their folder and size limits", async () => {
  const raw = gzipSync(Buffer.concat([
    tarEntry("package/../../escape.js", "bad"),
    tarEntry("package/link.js", "", "2"),
    tarEntry("pax", "24 path=package/long.js\n", "x"),
    tarEntry("package/short.js", "ok"),
    tarEntry("package/readme.md", "skip"),
    Buffer.alloc(1024),
  ]));
  const unpacked = await unpackPackageTarball(new Uint8Array(raw));
  assert.equal([...unpacked.files.keys()].some((path) => path.includes("..") || path === "link.js" || path.endsWith(".md")), false);
  assert.deepEqual([...unpacked.files.keys()], ["long.js"]);
  const big = pack({ "a.js": "x".repeat(5000) });
  await assert.rejects(unpackPackageTarball(big, { ...PACKAGE_LIMITS, keptBytes: 1000 }), /too large/);
  await assert.rejects(unpackPackageTarball(big, { ...PACKAGE_LIMITS, scannedBytes: 2000 }), /too large/);
});

test("package exports follow condition order, patterns and blocked paths", () => {
  const manifest = { exports: { ".": [{ require: "./c.cjs" }, { workerd: "./w.js", default: "./d.js" }], "./f/*": "./f/*.js", "./f/private/*": null } };
  assert.equal(resolvePackageExport(manifest, "."), "./w.js");
  assert.equal(resolvePackageExport(manifest, "./f/a"), "./f/a.js");
  assert.equal(resolvePackageExport(manifest, "./f/private/a"), "");
  assert.equal(resolvePackageExport(manifest, "./other"), "");
  assert.equal(resolvePackageExport({ module: "m.js", main: "c.js" }, "."), "m.js");
});

test("wrangler rules choose module types", async () => {
  const workspace = workspaceOf({
    "src/index.js": 'import page from "./app.page.js"; import png from "./a.png"; export default { page, png };',
    "src/app.page.js": "document.title = <not a module>",
    "src/a.png": "png",
  }, {});
  const rules = [{ type: "Text", globs: ["**/*.page.js"] }, { type: "Data", globs: ["**/*.png"] }];
  const { modules } = await buildPreviewModuleGraph(workspace, "src/index.js", { rules });
  assert.equal(modules["src/app.page.js"].text, "document.title = <not a module>");
  assert.equal(modules["src/a.png"].data.byteLength, 3);
});

test("an unavailable package falls back to the README and states the reason", async () => {
  const loader = { get: (_id, load) => ({ getEntrypoint: () => ({ fetch: async () => {await load();return new Response("ran");} }) }) };
  const fileMap = { "wrangler.jsonc": '{ "main": "src/app.tsx" }', "src/app.tsx": 'import x from "left"; export default x;', "README.md": "# Docs" };
  const response = await serveBoxLivePreview({ env: { LOADER: loader }, boxName: "npm", fileMap, subpath: "/" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-spore-preview-fallback"), "worker-module-unresolved");
  assert.match(response.headers.get("x-spore-preview-reason"), /"left".*not in package-lock\.json/);
});
