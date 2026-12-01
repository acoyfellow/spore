import test from "node:test";
import assert from "node:assert/strict";
import { BinLazyFs } from "../src/bin-lazy-fs.mjs";
import { SPORES, getSporeProfile } from "../src/spores.mjs";

test("BinLazyFs lists binaries with zero fetches and caches on first exec open", async () => {
  let calls = 0;
  const fs = new BinLazyFs({
    entries: [
      { name: "micropython", size: 450_000 },
      { name: "tcc", size: 400_000 },
    ],
    fetchBinary: async (name) => {
      calls += 1;
      return new TextEncoder().encode(`ELF:${name}`);
    },
  });

  const list = fs.readdir("/");
  assert.deepEqual(list, [
    { name: "micropython", type: "file" },
    { name: "tcc", type: "file" },
  ]);
  assert.equal(calls, 0);
  assert.equal(fs.getattr("/tcc").mode, 0o755);

  const fh1 = await fs.open("/tcc");
  assert.equal(new TextDecoder().decode(await fh1.read(0, 64)), "ELF:tcc");
  assert.equal(calls, 1);

  const fh2 = await fs.open("/tcc");
  assert.equal(new TextDecoder().decode(await fh2.read(0, 64)), "ELF:tcc");
  assert.equal(calls, 1);
  assert.equal(fs.stats().cacheHits, 1);
});

test("SPORES registry defines ready baseline spores and fallback profile", () => {
  assert.ok(SPORES.length >= 10);
  assert.equal(SPORES.filter((s) => s.ready).length, 3);
  assert.equal(getSporeProfile("git-9p").id, "git-9p");
  assert.equal(getSporeProfile("missing").id, "unix-js");
});
