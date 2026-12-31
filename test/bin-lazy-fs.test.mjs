import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BinLazyFs,
  createGlibcLazyFs,
  createSporeBinsFs,
  DEFAULT_BIN_NAMES,
  loadManifestEntries,
  createManifestLoader,
} from "../src/bin-lazy-fs.mjs";

describe("BinLazyFs", () => {
  it("coalesces concurrent boot/status reads and reuses only fresh R2 manifests for the same bucket", async () => {
    let count = 0;
    let time = 0;
    const bucket = {};
    const load = async () => ({ source: "r2", entries: [{ name: String(++count) }] });
    const loader = () => createManifestLoader(bucket, load, () => time);
    const first = loader();
    const [a, b] = await Promise.all([first(), first()]);
    assert.equal(a, b);
    assert.equal(await loader()(), a);
    assert.equal(count, 1);
    assert.notEqual(await createManifestLoader({}, load, () => time)(), a);
    time = 60_000;
    assert.notEqual(await loader()(), a);
    assert.equal(count, 3);
  });

  it("does not retain fallback manifests after a transient failure", async () => {
    let count = 0;
    const read = createManifestLoader({}, async () => ({ source: ++count > 1 ? "r2" : "default", entries: [] }));
    assert.equal((await read()).source, "default");
    assert.equal((await read()).source, "r2");
  });
  it("lists and stats binaries without fetching bytes until open", async () => {
    const calls = [];
    const fs = new BinLazyFs({
      entries: [
        { name: "micropython", size: 650_000 },
        { name: "tcc", size: 420_000 },
      ],
      fetchBinary: async (name) => {
        calls.push(name);
        return new Uint8Array([0x7f, 0x45, 0x4c, 0x46]);
      },
    });

    const list = fs.readdir("/");
    assert.deepEqual(list.map((e) => e.name), ["micropython", "tcc"]);
    assert.equal(fs.getattr("/micropython").size, 650_000);
    assert.equal(calls.length, 0);

    const h1 = await fs.open("/micropython");
    assert.deepEqual([...h1.read(0, 4)], [0x7f, 0x45, 0x4c, 0x46]);
    assert.equal(calls.length, 1);
    assert.equal(fs.stats().fetched, 1);

    const h2 = await fs.open("/micropython");
    assert.deepEqual([...h2.read(0, 4)], [0x7f, 0x45, 0x4c, 0x46]);
    assert.equal(calls.length, 1);
    assert.equal(fs.stats().cacheHits, 1);
  });

  it("deduplicates concurrent fetches for the same binary", async () => {
    let calls = 0;
    const fs = new BinLazyFs({
      entries: [{ name: "rg", size: 4 }],
      fetchBinary: async () => {
        calls += 1;
        await new Promise((r) => { setTimeout(r, 15); });
        return new Uint8Array([1, 2, 3, 4]);
      },
    });
    const [a, b] = await Promise.all([fs.open("/rg"), fs.open("/rg")]);
    assert.equal(calls, 1);
    assert.deepEqual([...a.read(0, 4)], [1, 2, 3, 4]);
    assert.deepEqual([...b.read(0, 4)], [1, 2, 3, 4]);
  });

  it("reads from R2 first and falls back to release HTTP", async () => {
    const r2Map = new Map([["mlr", new Uint8Array([9, 8, 7])]]);
    const bucket = {
      get: async (key) => {
        const hit = r2Map.get(key);
        if (!hit) {return null;}
        return { arrayBuffer: async () => hit.buffer };
      },
    };
    const httpCalls = [];
    const fetchImpl = async (url) => {
      httpCalls.push(url);
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([4, 5, 6]).buffer };
    };
    const fs = createSporeBinsFs({
      bucket,
      releaseBaseUrl: "https://example.test/bins",
      entries: [
        { name: "mlr", size: 3 },
        { name: "opa", size: 3 },
      ],
      fetchImpl,
    });

    const hMlr = await fs.open("/mlr");
    assert.deepEqual([...hMlr.read(0, 3)], [9, 8, 7]);
    assert.equal(httpCalls.length, 0);

    const hOpa = await fs.open("/opa");
    assert.deepEqual([...hOpa.read(0, 3)], [4, 5, 6]);
    assert.deepEqual(httpCalls, ["https://example.test/bins/opa"]);
  });

  it("loads manifest entries from R2 when available", async () => {
    const bucket = {
      get: async (key) => {
        if (key !== "manifest.json") {return null;}
        return {
          json: async () => ({ entries: [{ name: "cadical", size: 700_000, mode: 0o755 }] }),
        };
      },
    };
    const loaded = await loadManifestEntries({ bucket });
    assert.equal(loaded.source, "r2");
    assert.equal(loaded.entries.length, 1);
    assert.equal(loaded.entries[0].name, "cadical");
  });

  it("exposes Blood CLI tools in DEFAULT_BIN_NAMES and mounts glibc aarch64 libs lazily", async () => {
    const binSet = new Set(DEFAULT_BIN_NAMES);
    for (const tool of ["bgrep", "bfd", "bdu", "bjq", "bawk"]) {
      assert.equal(binSet.has(tool), true);
    }

    const r2Map = new Map([
      ["ld-linux-aarch64.so.1", new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02])],
      ["libc.so.6", new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x09])],
      ["libm.so.6", new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x0d])],
    ]);
    const bucket = {
      get: async (key) => {
        const hit = r2Map.get(key);
        if (!hit) {return null;}
        return { arrayBuffer: async () => hit.buffer };
      },
    };
    const glibc = createGlibcLazyFs({ bucket, releaseBaseUrl: null });
    assert.equal(glibc.getattr("/").type, "dir");
    assert.equal(glibc.getattr("/aarch64-linux-gnu").type, "dir");
    assert.deepEqual(
      glibc.readdir("/").map((e) => e.name),
      ["aarch64-linux-gnu", "ld-linux-aarch64.so.1", "libc.so.6", "libm.so.6"]
    );
    assert.deepEqual(
      glibc.readdir("/aarch64-linux-gnu").map((e) => e.name),
      ["libc.so.6", "libm.so.6"]
    );

    const ld = await glibc.open("/ld-linux-aarch64.so.1");
    assert.deepEqual([...ld.read(0, 5)], [0x7f, 0x45, 0x4c, 0x46, 0x02]);
    const libc = await glibc.open("/aarch64-linux-gnu/libc.so.6");
    assert.deepEqual([...libc.read(0, 5)], [0x7f, 0x45, 0x4c, 0x46, 0x09]);
    const libm = await glibc.open("/aarch64-linux-gnu/libm.so.6");
    assert.deepEqual([...libm.read(0, 5)], [0x7f, 0x45, 0x4c, 0x46, 0x0d]);
  });
});

it("BinLazyFs includes nano and rejects tampered binary bytes on sha256 mismatch", async () => {
  const realBytes = new TextEncoder().encode("real-nano-binary");
  const digest = await crypto.subtle.digest("SHA-256", realBytes);
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const badFs = new BinLazyFs({
    entries: [{ name: "nano", key: "nano", size: realBytes.length, mode: 0o755, sha256 }],
    fetchBinary: async () => new TextEncoder().encode("tampered-binary!!"),
  });
  await assert.rejects(() => badFs.open("/nano"), /SHA-256 mismatch/);
  assert.equal(badFs.stats().fetchedBins.length, 0);

  const okFs = new BinLazyFs({
    entries: [{ name: "nano", key: "nano", size: realBytes.length, mode: 0o755, sha256 }],
    fetchBinary: async () => realBytes,
  });
  const handle = await okFs.open("/nano");
  assert.equal(handle.getattr().size, realBytes.length);
});
