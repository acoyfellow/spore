import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildZswapSeedFiles } from "../src/spores/crucible-spores.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import {
  ZSWAP_ADMISSION_RATIO,
  ZSWAP_CORPORA,
  ZSWAP_PAGE_BYTES,
  ZSWAP_POLICIES,
  ZSWAP_PROBE_BYTES,
  ZswapIntegrityTrap,
  buildSwapEntry,
  injectBitFlip,
  lzCompress,
  lzDecompress,
  makeCorpusPage,
  makeGitPackPage,
  makeTsSourcePage,
  mmuHashPage,
  reloadSwapEntry,
  runBitFlipFaultInjection,
  runSwapPolicy,
  runZswapExperiment,
  verifySwappedPage,
} from "../src/zswap-lab.mjs";

let cachedExperiment = null;

function experiment() {
  if (!cachedExperiment) {
    cachedExperiment = runZswapExperiment({ pagesPerCorpus: 4, faultPositions: 128 });
  }
  return cachedExperiment;
}

describe("ZSWAP lab — adaptive zswap admission over 64 KiB swapped pages", () => {
  it("measures a compressible TS corpus above the 3.5x admission ratio and a high-entropy pack corpus below it", () => {
    const ts = makeTsSourcePage();
    const pack = makeGitPackPage();
    assert.equal(ts.length, ZSWAP_PAGE_BYTES);
    assert.equal(pack.length, ZSWAP_PAGE_BYTES);
    assert.equal(ZSWAP_PAGE_BYTES, 65536);
    assert.equal(ZSWAP_ADMISSION_RATIO, 3.5);
    assert.equal(ZSWAP_PROBE_BYTES, 16384);

    const tsRatio = ts.length / lzCompress(ts).length;
    const packRatio = pack.length / lzCompress(pack).length;
    assert.ok(tsRatio > ZSWAP_ADMISSION_RATIO, "ts-source ratio " + tsRatio);
    assert.ok(tsRatio > 6.0 && tsRatio < 7.5, "ts-source ratio near 6.6x, got " + tsRatio);
    assert.ok(packRatio < ZSWAP_ADMISSION_RATIO, "git-pack ratio " + packRatio);
    assert.ok(packRatio >= 1.1 && packRatio <= 1.8, "git-pack ratio in 1.1-1.8x, got " + packRatio);

    const tsProbe = ZSWAP_PROBE_BYTES / lzCompress(ts.subarray(0, ZSWAP_PROBE_BYTES)).length;
    const packProbe = ZSWAP_PROBE_BYTES / lzCompress(pack.subarray(0, ZSWAP_PROBE_BYTES)).length;
    assert.ok(tsProbe > ZSWAP_ADMISSION_RATIO, "ts probe ratio " + tsProbe);
    assert.ok(packProbe < ZSWAP_ADMISSION_RATIO, "pack probe ratio " + packProbe);
  });

  it("adaptive-zswap beats always-zswap on high-entropy pages", () => {
    const result = experiment();
    const pack = result.corpora["git-pack"].policies;
    assert.equal(result.corpora["git-pack"].policies["always-zswap"].admittedPages, 4);
    assert.equal(pack["adaptive-zswap"].abortedPages, 4);
    assert.equal(pack["adaptive-zswap"].admittedPages, 0);
    assert.ok(
      pack["adaptive-zswap"].totalMs < pack["always-zswap"].totalMs,
      "adaptive " + pack["adaptive-zswap"].totalMs + "ms vs always " + pack["always-zswap"].totalMs + "ms"
    );
    assert.ok(pack["always-zswap"].totalMs > pack["direct-spill"].totalMs, "always-zswap must lose to direct spill on packs");
    assert.ok(result.crossover.highEntropyAdaptiveVsAlwaysX > 1.0);
    assert.equal(result.checks.adaptiveBeatsAlwaysOnHighEntropy, true);
    assert.equal(result.checks.alwaysZswapLosesOnHighEntropy, true);
  });

  it("adaptive-zswap beats direct-spill writes on compressible pages", () => {
    const result = experiment();
    const ts = result.corpora["ts-source"].policies;
    assert.equal(ts["adaptive-zswap"].admittedPages, 4);
    assert.equal(ts["adaptive-zswap"].abortedPages, 0);
    assert.ok(
      ts["adaptive-zswap"].bytesWritten < ts["direct-spill"].bytesWritten,
      "adaptive wrote " + ts["adaptive-zswap"].bytesWritten + " vs direct " + ts["direct-spill"].bytesWritten
    );
    assert.ok(
      ts["adaptive-zswap"].bytesWritten * 5 < ts["direct-spill"].bytesWritten,
      "adaptive should write at least 5x fewer bytes on compressible pages"
    );
    assert.ok(ts["adaptive-zswap"].totalMs < ts["direct-spill"].totalMs);
    assert.ok(ts["always-zswap"].totalMs < ts["direct-spill"].totalMs);
    assert.ok(result.crossover.compressibleAdaptiveVsDirectX > 1.5);
    assert.equal(result.checks.adaptiveBeatsDirectOnCompressible, true);
    assert.equal(result.checks.alwaysZswapWinsOnCompressible, true);
  });

  it("runs all three swap policies over both corpora and reports a passing verdict", () => {
    const result = experiment();
    assert.equal(result.verdict, "pass");
    assert.equal(result.schema, "zswap-lab.v1");
    assert.deepEqual([...ZSWAP_POLICIES], ["direct-spill", "always-zswap", "adaptive-zswap"]);
    assert.deepEqual([...ZSWAP_CORPORA], ["ts-source", "git-pack"]);
    for (const corpus of ZSWAP_CORPORA) {
      const entry = result.corpora[corpus];
      assert.equal(entry.pageBytes, ZSWAP_PAGE_BYTES);
      assert.equal(entry.pageHashes.length, entry.pages);
      for (const policy of ZSWAP_POLICIES) {
        const stats = entry.policies[policy];
        assert.equal(stats.pages, 4);
        assert.equal(stats.roundTripFailures, 0);
        assert.equal(stats.roundTripVerified, 4);
        assert.ok(stats.totalMs > 0);
        assert.ok(stats.bytesWritten > 0);
      }
    }
    assert.equal(Object.values(result.checks).every(Boolean), true);
  });

  it("round-trips every page with an identical 64-bit MMU page hash", () => {
    for (const corpus of ZSWAP_CORPORA) {
      const page = makeCorpusPage(corpus, 0);
      for (const policy of ZSWAP_POLICIES) {
        const entry = buildSwapEntry(page, policy);
        const reloaded = reloadSwapEntry(entry);
        assert.equal(reloaded.verified, true);
        assert.equal(mmuHashPage(reloaded.page), entry.pageHash);
        assert.equal(entry.pageHash.length, 16);
        assert.deepEqual(reloaded.page, page);
      }
    }
  });

  it("traps fail-closed on 100% of single-bit flips across a 64 KiB page", () => {
    const page = makeTsSourcePage();
    const entry = buildSwapEntry(page, "adaptive-zswap");
    const faults = runBitFlipFaultInjection({ page, entry, positions: 128 });
    assert.ok(faults.tested >= 64, "tested " + faults.tested);
    assert.ok(faults.distinctPositions >= 64, "distinct " + faults.distinctPositions);
    assert.equal(faults.caught, faults.tested);
    assert.equal(faults.blobTested, 32);
    assert.equal(faults.blobCaught, faults.blobTested);
    assert.equal(faults.totalCaught, faults.totalTested);
    assert.equal(faults.allCaught, true);
    assert.deepEqual(faults.failures, []);

    const seen = new Set();
    let checked = 0;
    for (let i = 0; i < 64; i += 1) {
      const byteIdx = (i * 1021 + (i % 13) * 7) % ZSWAP_PAGE_BYTES;
      const bitIdx = i % 8;
      seen.add(byteIdx + ":" + bitIdx);
      const corrupted = injectBitFlip(page, byteIdx, bitIdx);
      assert.equal(mmuHashPage(corrupted) === entry.pageHash, false);
      let trapped = null;
      try {
        verifySwappedPage(corrupted, entry.pageHash);
      } catch (err) {
        trapped = err;
      }
      assert.ok(trapped instanceof ZswapIntegrityTrap, "bit flip " + byteIdx + ":" + bitIdx + " must trap");
      assert.equal(trapped.failClosed, true);
      assert.equal(trapped.code, "EZSWAPINTEGRITY");
      assert.equal(trapped.reason, "page-hash-mismatch");
      checked += 1;
    }
    assert.equal(checked, 64);
    assert.equal(seen.size, 64);
  });

  it("traps fail-closed when a single bit flips in the stored compressed blob", () => {
    const page = makeTsSourcePage();
    const entry = buildSwapEntry(page, "always-zswap");
    assert.equal(entry.kind, "compressed");
    assert.ok(entry.storedBytes < ZSWAP_PAGE_BYTES);
    for (let i = 0; i < 64; i += 1) {
      const byteIdx = (i * 211 + (i % 7) * 13) % entry.storedBytes;
      const bitIdx = i % 8;
      const corrupted = injectBitFlip(entry.stored, byteIdx, bitIdx);
      assert.throws(
        () => reloadSwapEntry({ ...entry, stored: corrupted }),
        (err) => err instanceof ZswapIntegrityTrap && err.failClosed === true && err.code === "EZSWAPINTEGRITY"
      );
    }
  });

  it("rejects out-of-range bit flip coordinates and non-byte input", () => {
    const page = new Uint8Array(16);
    assert.throws(() => injectBitFlip(page, -1, 0), /byteIdx out of range/);
    assert.throws(() => injectBitFlip(page, 16, 0), /byteIdx out of range/);
    assert.throws(() => injectBitFlip(page, 0, 8), /bitIdx out of range/);
    assert.throws(() => injectBitFlip(page, 0, -1), /bitIdx out of range/);
    assert.throws(() => injectBitFlip(page, 1.5, 0), /byteIdx out of range/);
    assert.throws(() => mmuHashPage("not-bytes"), /expected bytes/);
    assert.equal(injectBitFlip(page, 3, 7).length, 16);
    assert.equal(injectBitFlip(page, 3, 7)[3], 128);
    assert.equal(page[3], 0);
  });

  it("lzCompress and lzDecompress round-trip both corpora and reject corrupted streams", () => {
    for (const corpus of ZSWAP_CORPORA) {
      const page = makeCorpusPage(corpus, 1);
      const compressed = lzCompress(page);
      assert.deepEqual(lzDecompress(compressed, page.length), page);
      const truncated = compressed.subarray(0, Math.floor(compressed.length / 2));
      assert.throws(() => lzDecompress(truncated, page.length), ZswapIntegrityTrap);
      const wrongSize = new Uint8Array(page.length + 8);
      wrongSize.set(compressed);
      assert.throws(() => lzDecompress(wrongSize, page.length), ZswapIntegrityTrap);
    }
    assert.equal(lzCompress(new Uint8Array(0)).length, 0);
  });

  it("runSwapPolicy reports cost components that sum to totalMs", () => {
    const pages = [makeTsSourcePage(0x7a11), makeGitPackPage(0x9ac4)];
    for (const policy of ZSWAP_POLICIES) {
      const stats = runSwapPolicy(policy, pages);
      const sum = stats.compressMs + stats.decompressMs + stats.spillMs + stats.reloadMs;
      assert.ok(Math.abs(sum - stats.totalMs) < 1e-9, policy + " cost components must sum to totalMs");
      assert.equal(stats.probes, policy === "adaptive-zswap" ? 2 : 0);
      assert.equal(stats.admittedPages + stats.abortedPages, 2);
      assert.equal(stats.roundTripFailures, 0);
    }
  });
});

describe("ZSWAP seed pack — C99 workspace + manifest", () => {
  it("buildZswapSeedFiles returns 8 valid C99 + manifest files", () => {
    const files = buildZswapSeedFiles();
    assert.deepEqual(Object.keys(files).sort(), [
      "README.md",
      "TRIAGE.md",
      "crucible.json",
      "index.html",
      "main.c",
      "run.sh",
      "zswap.c",
      "zswap.h",
    ]);
    assert.equal(Object.keys(files).length, 8);

    const manifest = JSON.parse(files["crucible.json"]);
    assert.equal(manifest.schema, "crucible.v1");
    assert.equal(manifest.slug, "zswap");
    assert.equal(manifest.pageBytes, 65536);
    assert.equal(manifest.probeBytes, 16384);
    assert.equal(manifest.admissionRatio, 3.5);
    assert.equal(manifest.controlPolicy, "direct-spill");
    assert.equal(manifest.treatmentPolicy, "adaptive-zswap");
    assert.equal(manifest.runCommand, "sh /workspace/run.sh");
    assert.equal(manifest.hostVerifier, "src/zswap-lab.mjs");
    assert.equal(manifest.source.kind, "design");

    assert.match(files["zswap.h"], /#ifndef SPORE_ZSWAP_H/);
    assert.match(files["zswap.h"], /#define ZSWAP_PAGE_BYTES 65536/);
    assert.match(files["zswap.h"], /#define ZSWAP_PROBE_BYTES 16384/);
    assert.match(files["zswap.h"], /#define ZSWAP_ADMIT_MILLI 3500/);
    assert.match(files["zswap.h"], /uint64_t zswap_hash64\(const uint8_t \*bytes, int len\);/);
    assert.match(files["zswap.h"], /int zswap_lz_compress\(/);
    assert.match(files["zswap.h"], /int zswap_lz_decompress\(/);
    assert.match(files["zswap.h"], /void zswap_run_faults\(/);

    assert.match(files["zswap.c"], /#include "zswap\.h"/);
    assert.match(files["zswap.c"], /uint64_t zswap_hash64\(const uint8_t \*bytes, int len\)/);
    assert.match(files["zswap.c"], /1469598103934665603ULL/);
    assert.match(files["zswap.c"], /0xbf58476d1ce4e5b9ULL/);
    assert.match(files["zswap.c"], /zswap_run_faults/);
    assert.match(files["zswap.c"], /zswap_make_ts_page/);
    assert.match(files["zswap.c"], /zswap_make_pack_page/);
    assert.match(files["zswap.c"], /corrupt\[byte_idx\] = \(uint8_t\)\(corrupt\[byte_idx\] \^ \(1 << bit_idx\)\)/);

    assert.match(files["main.c"], /#include "zswap\.h"/);
    assert.match(files["main.c"], /int main\(int argc, char \*\*argv\)/);
    assert.match(files["main.c"], /ZSWAP_CORPUS_TS/);
    assert.match(files["main.c"], /ZSWAP_CORPUS_PACK/);
    assert.match(files["main.c"], /adaptive-zswap/);
    assert.match(files["main.c"], /allCaught/);
    assert.match(files["main.c"], /verdict/);

    assert.match(files["run.sh"], /\/opt\/bin\/tcc -static \/workspace\/main\.c \/workspace\/zswap\.c/);
    assert.match(files["run.sh"], /\/tmp\/zswap_bin 4 31249/);

    assert.match(files["index.html"], /<main>/);
    assert.match(files["index.html"], /meta name="description"/);
    assert.match(files["index.html"], /ZSWAP/);
    assert.match(files["README.md"], /ZSWAP/);
    assert.match(files["TRIAGE.md"], /adaptive zswap admission/);

    for (const [name, body] of Object.entries(files)) {
      assert.equal(typeof body, "string", name + " must be a string");
      assert.ok(body.length > 0, name + " must not be empty");
    }
  });

  it("buildLabSeedFiles('zswap') mirrors buildZswapSeedFiles()", () => {
    const viaLab = buildLabSeedFiles("zswap");
    const direct = buildZswapSeedFiles();
    assert.deepEqual(Object.keys(viaLab).sort(), Object.keys(direct).sort());
    assert.equal(viaLab["crucible.json"], direct["crucible.json"]);
    assert.equal(viaLab["zswap.c"], direct["zswap.c"]);
  });
});
