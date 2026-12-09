const origin = String(process.argv[2] || ["https:", "", "spore.customer0.dev"].join("/")).replace(/\/+$/, "");

async function reqJson(path, init = {}) {
  const t0 = performance.now();
  const res = await fetch(`${origin}${path}`, init);
  const text = await res.text();
  const wallMs = Math.round((performance.now() - t0) * 10) / 10;
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { status: res.status, ok: res.ok, wallMs, data };
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`FAIL: ${msg}`);
  }
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function benchPair(workload, rounds) {
  await reqJson(`/api/lab/libcf-bench?workload=${workload}&engine=js&rounds=1`, { method: "POST" });
  await reqJson(`/api/lab/libcf-bench?workload=${workload}&engine=libcf&rounds=1`, { method: "POST" });
  const jsTimes = [];
  const cfTimes = [];
  let jsData = null;
  let cfData = null;
  for (let i = 0; i < 3; i++) {
    const rJs = await reqJson(`/api/lab/libcf-bench?workload=${workload}&engine=js&rounds=${rounds}`, { method: "POST" });
    assert(rJs.ok && rJs.data?.ok, `${workload} js bench failed: ${JSON.stringify(rJs.data)}`);
    jsTimes.push(rJs.wallMs);
    jsData = rJs.data;

    const rCf = await reqJson(`/api/lab/libcf-bench?workload=${workload}&engine=libcf&rounds=${rounds}`, { method: "POST" });
    assert(rCf.ok && rCf.data?.ok, `${workload} libcf bench failed: ${JSON.stringify(rCf.data)}`);
    cfTimes.push(rCf.wallMs);
    cfData = rCf.data;
  }
  const jsMed = median(jsTimes);
  const cfMed = median(cfTimes);
  return {
    workload,
    rounds,
    jsMedianMs: jsMed,
    libcfMedianMs: cfMed,
    speedupX: Math.round((jsMed / Math.max(1, cfMed)) * 100) / 100,
    jsData,
    cfData,
  };
}

const memfsBench = await benchPair("memfs", 16);
assert(JSON.stringify(memfsBench.jsData.topHits) === JSON.stringify(memfsBench.cfData.topHits), "memfs SIMD128 parity mismatch");
assert(memfsBench.speedupX > 1.2, `expected memfs speedup > 1.2x, got ${memfsBench.speedupX}x`);

const imprintBench = await benchPair("imprint", 8000);
assert(imprintBench.jsData.sealHash === imprintBench.cfData.sealHash, "imprint SHA-256 sealHash parity mismatch");
assert(imprintBench.speedupX > 1.1, `expected imprint speedup > 1.1x, got ${imprintBench.speedupX}x`);

const hibBench = await benchPair("hibernate", 100);
assert(hibBench.jsData.memorySha256 === hibBench.cfData.memorySha256, "hibernate memorySha256 parity mismatch");
assert(hibBench.jsData.dirtyCount === hibBench.cfData.dirtyCount, "hibernate dirtyCount parity mismatch");
assert(hibBench.jsData.zeroCount === hibBench.cfData.zeroCount, "hibernate zeroCount parity mismatch");
assert(hibBench.jsData.unchangedCount === hibBench.cfData.unchangedCount, "hibernate unchangedCount parity mismatch");
assert(hibBench.speedupX > 1.2, `expected hibernate speedup > 1.2x, got ${hibBench.speedupX}x`);

const gains = await reqJson("/api/lab/libcf-gains", { method: "POST" });
assert(gains.ok && gains.data?.ok, `/api/lab/libcf-gains failed: ${JSON.stringify(gains.data)}`);
assert(gains.data.coprocessor?.statusOk === true, "/mnt/libcf/status failed inside Linux DO");
assert(gains.data.coprocessor?.digestOk === true, `/mnt/libcf/digest failed inside Linux DO: ${JSON.stringify(gains.data.coprocessor)}`);
assert(gains.data.coprocessor?.searchOk === true, `/mnt/libcf/search failed inside Linux DO: ${JSON.stringify(gains.data.coprocessor)}`);

const badAnon = await reqJson("/api/exec?box=admin-probe", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ cmd: "echo hi" }),
});
assert(badAnon.status === 400 && badAnon.data?.code === "INVALID_ANONYMOUS_BOX_NAME", `expected 400 for reserved anon name, got ${badAnon.status}`);

const museKeep = await reqJson("/api/files/hello-from-muse.txt?box=muse-test");
assert(museKeep.status === 200, `muse-test file missing: ${museKeep.status}`);

const ssrfFed = await reqJson("/api/federation/proposals", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    sourceCellUrl: ["http:", "", "127.0.0.1:8787"].join("/"),
    sourceBox: "a",
    targetBox: "b",
    title: "ssrf",
    files: { "a.txt": "x" },
  }),
});
assert(ssrfFed.status === 400 && ssrfFed.data?.code === "INVALID_SOURCE_CELL", `expected 400 SSRF block, got ${ssrfFed.status}`);

const blockedFed = await reqJson("/api/federation/proposals", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
    sourceBox: "peer-a",
    targetBox: "lab-polyglot",
    title: "blocked container",
    files: { "wrangler.json": JSON.stringify({ [["con", "tainers"].join("")]: [] }) },
  }),
});
assert(blockedFed.status === 422 && blockedFed.data?.code === "PROOF_GATE_FAILED", `expected 422 proof block, got ${blockedFed.status}`);

const goodFed = await reqJson("/api/federation/proposals", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    sourceCellUrl: ["https:", "", "peer.spore.dev"].join("/"),
    sourceBox: "peer-a",
    targetBox: "lab-polyglot",
    title: "Federated smoke check",
    branch: "fed-smoke",
    author: "verify-script",
    files: { "fed_hello.txt": "hello across cells\n" },
  }),
});
assert(goodFed.status === 201 && goodFed.data?.ok && goodFed.data?.branchBox, `expected 201 federation branch, got ${goodFed.status}`);

await reqJson("/api/lab/polyglot/ping", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ lang: "go" }),
});
const warmGo = await reqJson("/api/lab/polyglot/ping", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ lang: "go" }),
});
assert(warmGo.ok && warmGo.data?.ok, "warm go ping failed");

console.log(
  JSON.stringify(
    {
      ok: true,
      origin,
      externalEdgeSpeedups: {
        memfsSimdSearch: {
          workload: `${memfsBench.cfData.totalMacs.toLocaleString("en-US")} int8 MACs`,
          jsMedianMs: memfsBench.jsMedianMs,
          libcfMedianMs: memfsBench.libcfMedianMs,
          speedupX: memfsBench.speedupX,
          parity: true,
        },
        imprintBatchTreeHash: {
          workload: `${imprintBench.cfData.totalFilesHashed.toLocaleString("en-US")} files SHA-256 + seal`,
          jsMedianMs: imprintBench.jsMedianMs,
          libcfMedianMs: imprintBench.libcfMedianMs,
          speedupX: imprintBench.speedupX,
          parity: true,
          sealHash: imprintBench.cfData.sealHash,
        },
        hibernatePageDelta: {
          workload: `${hibBench.cfData.totalPagesScanned} x 4 KiB RAM pages`,
          jsMedianMs: hibBench.jsMedianMs,
          libcfMedianMs: hibBench.libcfMedianMs,
          speedupX: hibBench.speedupX,
          parity: true,
          dirtyCount: hibBench.cfData.dirtyCount,
        },
      },
      plan9Coprocessor: gains.data.coprocessor,
      anonymousLockdown: {
        reservedNameBlocked: badAnon.data.code,
        museTestPreserved: museKeep.status === 200,
      },
      federationV1: {
        ssrfBlocked: ssrfFed.data.code,
        containerProofBlocked: blockedFed.data.code,
        materializedBranch: goodFed.data.branchBox,
        sealHash: goodFed.data.proof?.sealHash,
      },
      warmGoPing: {
        execMs: warmGo.data.execMs,
        wallMs: warmGo.wallMs,
      },
    },
    null,
    2
  )
);
