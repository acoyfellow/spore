import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AiPlan9Fs, BoundedR2PageStore, PAGE_STORE_TOTAL_BYTES } from "../src/ai-vfs.mjs";
import {
  CRUCIBLE_LEDGER,
  CRUCIBLE_SCHEMA,
  handleCrucibleRequest,
  parseArxivAtomXml,
  scoreSporePressure,
  synthesizeCrucibleBlueprint,
} from "../src/crucible.mjs";
import { buildGhostSeedFiles } from "../src/spores/ghost-seed-files.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";

describe("Bounded 4 KiB R2 Range-Read Pager (/mnt/ai/pages)", () => {
  it("serves bounded 4 KiB reads over a 256 MiB virtual store without materializing it", async () => {
    const r2Calls = [];
    const fakeBucket = {
      async get(key, opts) {
        r2Calls.push({ key, opts });
        const len = opts?.range?.length || 4096;
        const buf = new Uint8Array(len);
        buf.fill(0x5a);
        return { arrayBuffer: async () => buf.buffer };
      },
    };
    const fs = new AiPlan9Fs({ env: { SPORE_BINS: fakeBucket } });
    const stat = await fs.getattr("/pages/ghost.bin");
    assert.equal(stat.type, "file");
    assert.equal(stat.size, PAGE_STORE_TOTAL_BYTES);
    assert.equal(stat.size, 256 * 1024 * 1024);

    const dir = fs.readdir("/pages").map((e) => e.name);
    assert.deepEqual(dir, ["ghost.bin", "stats", "reset"]);

    const handle = await fs.open("/pages/ghost.bin");
    const page100 = await handle.read(100 * 4096, 4096);
    assert.equal(page100.byteLength, 4096);
    assert.equal(page100[0], 0x5a);
    assert.equal(r2Calls.length, 1);
    assert.deepEqual(r2Calls[0].opts.range, { offset: 409_600, length: 4096 });
    assert.throws(() => handle.write(0, new Uint8Array([1])), /EACCES|read-only/);

    const statsBefore = JSON.parse(fs.readTextForPath("/pages/stats"));
    assert.equal(statsBefore.logicalReads, 1);
    assert.equal(statsBefore.physicalR2Reads, 1);
    assert.equal(statsBefore.bytesTransferred, 4096);
    assert.equal(statsBefore.uniquePagesTouched, 1);
    assert.equal(statsBefore.boundedNoMaterialize, true);

    const resetHandle = await fs.open("/pages/reset");
    resetHandle.write(0, new TextEncoder().encode("reset"));
    const statsAfter = JSON.parse(fs.readTextForPath("/pages/stats"));
    assert.equal(statsAfter.logicalReads, 0);
    assert.equal(statsAfter.bytesTransferred, 0);
  });

  it("negative-caches missing R2 keys so 10 range reads make only 1 R2 lookup", async () => {
    let calls = 0;
    const missingBucket = {
      async get() {
        calls += 1;
        return null;
      },
    };
    const store = new BoundedR2PageStore({ bucket: missingBucket });
    for (let i = 0; i < 10; i += 1) {
      const page = await store.readRange(4096 * i, 4096);
      assert.equal(page.byteLength, 4096);
    }
    assert.equal(calls, 1);
    assert.equal(store.stats().syntheticPageReads, 10);
  });

  it("produces deterministic synthetic pages when R2 key is absent", async () => {
    const store = new BoundedR2PageStore({ bucket: null });
    const a = await store.readRange(4096 * 7, 4096);
    const b = await store.readRange(4096 * 7, 4096);
    const c = await store.readRange(4096 * 8, 4096);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
    assert.equal(store.stats().syntheticPageReads, 3);
    assert.equal(store.stats().uniquePagesTouched, 2);
  });
});

describe("Spore Crucible engine & GHOST (#1 arXiv:2612.16915v1)", () => {
  it("parses arXiv Atom XML and scores 6-axis Spore Pressure Matrix", () => {
    const xml =
      '<feed><entry><id>http://arxiv.org/abs/2612.16915v1</id><title>NOAH: Rethinking Thrashing in CXL Tiered Memory</title><summary>Tiered memory paging and ghost admission cut thrashing.</summary><published>2026-12-10T18:00:00Z</published><category term="cs.OS"/></entry></feed>';
    const parsed = parseArxivAtomXml(xml);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, "2612.16915v1");
    assert.equal(parsed[0].source, "arxiv");

    const scored = scoreSporePressure(parsed[0]);
    assert.ok(scored.pressure.M >= 4);
    assert.ok(scored.pressure.I >= 3);
    assert.ok(scored.totalPressure >= 10);
    assert.equal(scored.primaryAxis === "M" || scored.primaryAxis === "I", true);

    const bp = synthesizeCrucibleBlueprint(parsed[0]);
    assert.equal(bp.ok, true);
    assert.equal(bp.manifest.schema, CRUCIBLE_SCHEMA);
    assert.equal(bp.manifest.slug, "ghost");
    assert.equal(bp.existingSporeUrl, "/acoyfellow/ghost");
  });

  it("serves ledger and fails closed on malformed spin source", async () => {
    const ledgerRes = await handleCrucibleRequest(new Request("https://spore.example/api/crucible/ledger"), {});
    assert.equal(ledgerRes.status, 200);
    const ledger = await ledgerRes.json();
    assert.equal(ledger.ok, true);
    assert.equal(ledger.entries.length, CRUCIBLE_LEDGER.length);
    assert.equal(ledger.entries[0].slug, "ghost");

    const badSpin = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/spin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "not a valid paper id!!!" }),
      }),
      {}
    );
    assert.equal(badSpin.status, 400);
  });

  it("seeds all 8 editable GHOST workspace files via buildLabSeedFiles('ghost')", () => {
    const files = buildLabSeedFiles("ghost");
    assert.ok(files);
    const direct = buildGhostSeedFiles();
    assert.deepEqual(Object.keys(files).sort(), Object.keys(direct).sort());
    assert.equal(Object.keys(files).length, 8);
    const manifest = JSON.parse(files["crucible.json"]);
    assert.equal(manifest.schema, "crucible.v1");
    assert.equal(manifest.source.id, "2612.16915v1");
    assert.equal(manifest.runtime.backingStoreMiB, 256);
    assert.match(files["main.c"], /\/mnt\/ai\/pages\/ghost\.bin/);
    assert.match(files["pager.c"], /ghost_contains/);
    assert.match(files["run.sh"], /\/opt\/bin\/tcc/);
  });
});
