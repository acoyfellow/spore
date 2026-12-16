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

  it("seeds DAM, PIPE, AMNESIA, and the CRUCIBLE showcase app via buildLabSeedFiles", () => {
    const dam = buildLabSeedFiles("dam");
    const pipe = buildLabSeedFiles("pipe");
    const amnesia = buildLabSeedFiles("amnesia");
    const crucible = buildLabSeedFiles("crucible");
    assert.equal(Object.keys(dam).length, 8);
    assert.equal(Object.keys(pipe).length, 8);
    assert.equal(Object.keys(amnesia).length, 8);
    assert.equal(Object.keys(crucible).length, 4);
    assert.equal(JSON.parse(dam["crucible.json"]).source.id, "2612.16987v1");
    assert.equal(JSON.parse(pipe["crucible.json"]).source.id, "2612.17260v1");
    assert.equal(JSON.parse(amnesia["crucible.json"]).source.id, "2612.17046v1");
    assert.deepEqual(JSON.parse(crucible["crucible.json"]).spores, ["ghost", "dam", "pipe", "amnesia"]);
    assert.match(crucible["index.html"], /<main>/);
    assert.match(crucible["index.html"], /meta name="description"/);
  });

  it("handles DAM, PIPE, and AMNESIA live runner routes and fails closed without SPORE binding", async () => {
    for (const slug of ["dam", "pipe", "amnesia"]) {
      const noEnvRes = await handleCrucibleRequest(
        new Request(`https://spore.example/api/crucible/${slug}/run`, { method: "POST", body: "{}" }),
        {}
      );
      assert.equal(noEnvRes.status, 500);
      const noEnvBody = await noEnvRes.json();
      assert.equal(noEnvBody.ok, false);
    }

    const fakeSpore = {
      idFromName: (name) => name,
      get: (name) => ({
        fetch: async (req) => {
          const url = new URL(req.url);
          if (url.pathname === "/files") {
            return Response.json({ ok: true, files: [{ path: "/main.c" }, { path: "/crucible.json" }] });
          }
          const { cmd } = await req.json();
          if (cmd.includes("tcc")) {
            return Response.json({ exitCode: 0, stdout: "", stderr: "" });
          }
          if (name === "dam") {
            const isTreat = cmd.includes("radix-coalesced");
            return Response.json({
              exitCode: 0,
              stdout: JSON.stringify({
                policy: isTreat ? "radix-coalesced" : "individual-reads",
                backingRequests: isTreat ? 44 : 512,
                readByteAmplification: isTreat ? 0.72 : 1.0,
                outputHash: "abc123",
              }),
            });
          }
          if (name === "pipe") {
            const isTreat = cmd.includes("stage-local-async");
            return Response.json({
              exitCode: 0,
              stdout: JSON.stringify({
                policy: isTreat ? "stage-local-async" : "global-barrier",
                examplesPer1kTicks: isTreat ? 1777.78 : 941.18,
                heldOutAccuracyPct: 92.97,
              }),
            });
          }
          const isTreat = cmd.includes("dual-base-rank");
          return Response.json({
            exitCode: 0,
            stdout: JSON.stringify({
              policy: isTreat ? "dual-base-rank" : "random-reselect",
              medianInteractions: isTreat ? 424 : 1889,
              postMutations: 0,
              trials: 31,
              uniqueLeadersVerified: 31,
            }),
          });
        },
      }),
    };

    const damRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/dam/run", { method: "POST", body: "{}" }),
      { SPORE: fakeSpore }
    );
    const damJson = await damRes.json();
    assert.equal(damRes.status, 200);
    assert.equal(damJson.verdict, "pass");
    assert.equal(damJson.hashMatch, true);
    assert.ok(damJson.requestReductionX >= 4.0);

    const pipeRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/pipe/run", { method: "POST", body: "{}" }),
      { SPORE: fakeSpore }
    );
    const pipeJson = await pipeRes.json();
    assert.equal(pipeRes.status, 200);
    assert.equal(pipeJson.verdict, "pass");
    assert.ok(pipeJson.throughputSpeedupX >= 1.5);
    assert.equal(pipeJson.accuracyDeltaPct, 0);

    const amnesiaRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/amnesia/run", { method: "POST", body: "{}" }),
      { SPORE: fakeSpore }
    );
    const amnesiaJson = await amnesiaRes.json();
    assert.equal(amnesiaRes.status, 200);
    assert.equal(amnesiaJson.verdict, "pass");
    assert.ok(amnesiaJson.reductionPct >= 50);
    assert.equal(amnesiaJson.stableOk, true);
  });

  it("spins custom hypotheses, routes safety judges to kw_warden, forges runnable workspaces, and seeds JUDGE", async () => {
    const judgeFiles = buildLabSeedFiles("judge");
    assert.ok(judgeFiles);
    assert.equal(Object.keys(judgeFiles).length, 8);
    assert.equal(JSON.parse(judgeFiles["crucible.json"]).source.id, "2612.19660v1");

    const customSpinRes = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/spin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Sound Cone Early Abort",
          hypothesis: "Checking the affected dependency cone prevents false-green sibling aborts.",
          control: "fast-proxy-abort",
          treatment: "sound-cone-abort",
        }),
      }),
      {}
    );
    assert.equal(customSpinRes.status, 200);
    const spun = await customSpinRes.json();
    assert.equal(spun.manifest.source.kind, "custom");
    assert.equal(spun.manifest.experiment.control, "fast-proxy-abort");
    assert.equal(spun.manifest.experiment.treatment, "sound-cone-abort");

    const noSporeForge = await handleCrucibleRequest(
      new Request("https://spore.example/api/crucible/forge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "judge" }),
      }),
      {}
    );
    assert.equal(noSporeForge.status, 500);
  });
});
