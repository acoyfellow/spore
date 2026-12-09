const origin = String(process.argv[2] || ["https:", "", "spore.customer0.dev"].join("/")).replace(/\/+$/, "");

async function reqJson(path, init = {}) {
  const res = await fetch(`${origin}${path}`, init);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { status: res.status, ok: res.ok, data };
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`FAIL: ${msg}`);
  }
}

await reqJson("/api/lab/libcf-gains", { method: "POST" });
const gains = await reqJson("/api/lab/libcf-gains", { method: "POST" });
assert(gains.ok && gains.data?.ok, `/api/lab/libcf-gains failed: ${JSON.stringify(gains.data)}`);
assert(gains.data.memfsVectorSearch?.parity === true, "memfs SIMD128 parity failed");
assert(gains.data.imprintTreeHash?.parity === true, "imprint tree-hash parity failed");
assert(gains.data.hibernatePageDelta?.parity === true, "hibernate page-delta parity failed");
assert(gains.data.coprocessor?.statusOk === true, "/mnt/libcf/status failed inside Linux DO");
assert(gains.data.coprocessor?.digestOk === true, "/mnt/libcf/digest failed inside Linux DO");
assert(gains.data.coprocessor?.searchOk === true, "/mnt/libcf/search failed inside Linux DO");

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
const tWarm0 = performance.now();
const warmGo = await reqJson("/api/lab/polyglot/ping", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ lang: "go" }),
});
const warmGoRttMs = Math.round(performance.now() - tWarm0);
assert(warmGo.ok && warmGo.data?.ok, "warm go ping failed");

console.log(
  JSON.stringify(
    {
      ok: true,
      origin,
      libcfGains: {
        memfsVectorSearch: gains.data.memfsVectorSearch,
        imprintTreeHash: gains.data.imprintTreeHash,
        hibernatePageDelta: gains.data.hibernatePageDelta,
        coprocessor: gains.data.coprocessor,
      },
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
        rttMs: warmGoRttMs,
      },
    },
    null,
    2
  )
);
