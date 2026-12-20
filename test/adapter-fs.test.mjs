import assert from "node:assert/strict";
import test from "node:test";
import { AdapterFs, parseCartridge } from "../src/adapter-fs.mjs";

function makePte1(swaps) {
  const buf = new Uint8Array(8 + swaps.length * 8);
  const dv = new DataView(buf.buffer);
  buf.set([80, 84, 69, 49], 0);
  dv.setUint32(4, swaps.length, true);
  swaps.forEach(([s, p], i) => {
    dv.setUint32(8 + i * 8, s, true);
    dv.setUint32(12 + i * 8, p, true);
  });
  return buf;
}

function makeQrp1(layerId, dim, alpha = 1.0) {
  const buf = new Uint8Array(16 + dim);
  const dv = new DataView(buf.buffer);
  buf.set([81, 82, 80, 49], 0);
  dv.setUint16(4, layerId, true);
  dv.setUint16(6, dim, true);
  dv.setFloat32(8, alpha, true);
  dv.setFloat32(12, 0.01, true);
  return buf;
}

test("parseCartridge validates PTE1 and QRP1 formats and rejects malformed input", () => {
  const pte = parseCartridge(makePte1([[0, 35], [1, 4]]));
  assert.equal(pte.format, "PTE1");
  assert.equal(pte.swapCount, 2);
  assert.equal(pte.fitsInQrV40, true);

  const qrp = parseCartridge(makeQrp1(2, 32, 1.0));
  assert.equal(qrp.format, "QRP1");
  assert.equal(qrp.layerId, 2);
  assert.equal(qrp.dim, 32);
  assert.equal(qrp.fitsInQrV40, true);

  assert.throws(() => parseCartridge(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /unknown_cartridge_magic/);
});

test("AdapterFs hot-swaps PTE1 and QRP1 cartridges via /mnt/adapter/load and reverts with 0.0 diff", async () => {
  const fs = new AdapterFs();
  const names = new Set((await fs.readdir("/")).map((e) => e.name));
  assert.ok(names.has("load"));
  assert.ok(names.has("revert"));
  assert.ok(names.has("status"));
  assert.ok(names.has("list"));

  const h1 = await fs.open("/load");
  await h1.write(0, makePte1([[0, 35], [1, 4], [2, 11], [3, 32]]));
  await h1.close();

  const st1 = JSON.parse(new TextDecoder().decode((await fs.open("/status")).read(0, 4096)));
  assert.equal(st1.active.format, "PTE1");
  assert.equal(st1.active.weightBytesModified, 0);
  assert.equal(st1.swapCount, 1);

  const h2 = await fs.open("/load");
  await h2.write(0, makeQrp1(2, 32));
  await h2.close();

  const st2 = JSON.parse(new TextDecoder().decode((await fs.open("/status")).read(0, 4096)));
  assert.equal(st2.active.format, "QRP1");
  assert.equal(st2.loadedCount, 2);

  const hr = await fs.open("/revert");
  await hr.write(0, new TextEncoder().encode("1\n"));
  await hr.close();

  const st3 = JSON.parse(new TextDecoder().decode((await fs.open("/status")).read(0, 4096)));
  assert.equal(st3.active, null);
  assert.equal(st3.weightBytesModified, 0);

  await assert.rejects(() => fs.getattr("/../etc/passwd"), /path traversal blocked/);
});
