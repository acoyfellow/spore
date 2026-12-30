import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeWorkspaceBundle,
  encodeWorkspaceBundle,
  planWorkspaceBundles,
  readWorkspaceFiles,
  WORKSPACE_BUNDLE_CONTENT_TYPE,
  WORKSPACE_BUNDLE_ROUTE,
} from "../src/workspace-bundle.mjs";

function createStub(files, { bundle = "ok", denied = new Set() } = {}) {
  const calls = { bundle: 0, single: 0 };
  const statusFor = (path) => (denied.has(path) ? 403 : files.has(path) ? 200 : 404);
  return {
    calls,
    async fetch(request) {
      const url = new URL(request.url);
      assert.equal(url.searchParams.get("box"), "demo");
      if (url.pathname === WORKSPACE_BUNDLE_ROUTE) {
        calls.bundle += 1;
        if (bundle === "missing") {return new Response("Not found", { status: 404 });}
        if (bundle === "wrong-type") {return Response.json({ ok: true });}
        const { paths } = await request.json();
        const bytes = encodeWorkspaceBundle(paths.map((path) => ({ path, status: statusFor(path), bytes: files.get(path) })));
        return new Response(bundle === "truncated" ? bytes.slice(0, -1) : bytes, {
          headers: { "content-type": WORKSPACE_BUNDLE_CONTENT_TYPE },
        });
      }
      calls.single += 1;
      const path = decodeURIComponent(url.pathname.slice("/files".length));
      const status = statusFor(path);
      return new Response(status === 200 ? files.get(path) : null, { status });
    },
  };
}

function seedFiles(count) {
  const files = new Map();
  for (let i = 0; i < count; i += 1) {files.set(`/src/mod-${i}.mjs`, new TextEncoder().encode(`export default ${i};`));}
  files.set("/a b#?%/é.bin", new Uint8Array([0, 255, 10, 128]));
  files.set("/last.bin", new Uint8Array([9]));
  return files;
}

const listing = (files) => [...files].map(([path, bytes]) => ({ path, size: bytes.byteLength }));

const asPlain = (files) => [...files].map(([path, bytes]) => [path.replace(/^\/+/, ""), [...bytes]]);

test("workspace bundle round-trips binary, empty, unicode and denied entries", () => {
  const decoded = decodeWorkspaceBundle(encodeWorkspaceBundle([
    { path: "/é.bin", status: 200, bytes: new Uint8Array([0, 255, 1]) },
    { path: "/secret", status: 403, bytes: new Uint8Array([7, 7]) },
    { path: "/empty", status: 200, bytes: new Uint8Array(0) },
  ]));
  assert.deepEqual(decoded.map((entry) => [entry.path, entry.status, [...entry.bytes]]), [
    ["/é.bin", 200, [0, 255, 1]],
    ["/secret", 403, []],
    ["/empty", 200, []],
  ]);
});

test("decodeWorkspaceBundle rejects every truncation and trailing bytes", () => {
  const bundle = encodeWorkspaceBundle([{ path: "/a", status: 200, bytes: new Uint8Array([1, 2, 3]) }]);
  for (let end = 0; end < bundle.byteLength; end += 1) {
    assert.throws(() => decodeWorkspaceBundle(bundle.slice(0, end)));
  }
  assert.throws(() => decodeWorkspaceBundle(new Uint8Array([...bundle, 0])), /trailing/);
});

test("planWorkspaceBundles honors path and byte limits without losing order", () => {
  const files = [3, 3, 3, 20, 1, 1, 1].map((size, i) => ({ path: `/${i}`, size }));
  const batches = planWorkspaceBundles(files, { maxPaths: 2, maxBytes: 6 });
  assert.deepEqual(batches, [["/0", "/1"], ["/2"], ["/3"], ["/4", "/5"], ["/6"]]);
  assert.deepEqual(planWorkspaceBundles([]), []);
});

test("readWorkspaceFiles reads a 302-file workspace in one Durable Object call", async () => {
  const files = seedFiles(300);
  const stub = createStub(files);
  const out = await readWorkspaceFiles({ stub, box: "demo", files: listing(files), strict: true });
  assert.deepEqual(asPlain(out), asPlain(files));
  assert.deepEqual(stub.calls, { bundle: 1, single: 0 });
});

test("readWorkspaceFiles returns identical files when the bundle route is missing or corrupt", async () => {
  const files = seedFiles(5);
  for (const bundle of ["missing", "wrong-type", "truncated"]) {
    const stub = createStub(files, { bundle });
    const out = await readWorkspaceFiles({ stub, box: "demo", files: listing(files), strict: true });
    assert.deepEqual(asPlain(out), asPlain(files));
    assert.equal(stub.calls.single, files.size);
  }
});

test("readWorkspaceFiles omits denied files and fails closed in strict mode", async () => {
  const files = seedFiles(2);
  const denied = new Set(["/src/mod-1.mjs"]);
  for (const bundle of ["ok", "missing"]) {
    const read = (strict) =>
      readWorkspaceFiles({ stub: createStub(files, { bundle, denied }), box: "demo", files: listing(files), strict });
    const out = await read(false);
    assert.equal(out.has("src/mod-1.mjs"), false);
    assert.equal(out.size, files.size - 1);
    await assert.rejects(read(true), /Workspace read failed for \/src\/mod-1\.mjs \(403\)/);
  }
});
