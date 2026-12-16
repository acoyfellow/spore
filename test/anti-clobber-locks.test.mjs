import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  computeBranchMergePlan,
  computeThreeWayBranchMerge,
  computeWorkspaceTreeHash,
  runBranchCheckGate,
  TrunkMergeQueue,
} from "../src/branch-merge.mjs";
import {
  computeSiteBuildImprint,
  verifyBuildImprintSeal,
  verifyMonotonicDeployCas,
} from "../src/deploy-cas.mjs";
import { evaluatePreviewClaims, PREVIEW_CLAIM_KINDS } from "../src/preview-claims.mjs";
import { RailReleaseStore, runRailReleasePipeline } from "../src/rail-gate.mjs";
import { executeSelfDeploy, SELF_DEPLOY_VENDOR_ASSETS, SELF_DEPLOY_VENDOR_PREFIX } from "../src/self-deploy.mjs";
import { runCasPreflight } from "../scripts/cas-deploy.mjs";
import { sealBuildImprint } from "../scripts/seal-build-imprint.mjs";

function makeVendorBucket() {
  const store = new Map();
  for (const asset of SELF_DEPLOY_VENDOR_ASSETS) {
    store.set(`${SELF_DEPLOY_VENDOR_PREFIX}${asset.key}`, new Uint8Array([0x00, 0x61, 0x73, 0x6d]));
  }
  return {
    head: async (key) => (store.has(key) ? { size: store.get(key).byteLength } : null),
    get: async (key) => (store.has(key) ? { arrayBuffer: async () => store.get(key).buffer } : null),
  };
}

test("Lock 1 (CAS Monotonic Deploy): rejects non-ancestor live commit and concurrent release drift fail-closed", async () => {
  const clobber = await verifyMonotonicDeployCas({
    liveGitSha: "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
    candidateGitSha: "bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222",
    isAncestor: () => false,
  });
  assert.equal(clobber.ok, false);
  assert.equal(clobber.status, 409);
  assert.equal(clobber.code, "STALE_LIVE_PARENT");

  const missingVerifier = await verifyMonotonicDeployCas({
    liveGitSha: "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
    candidateGitSha: "bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222",
  });
  assert.equal(missingVerifier.ok, false);
  assert.equal(missingVerifier.code, "STALE_LIVE_PARENT");

  const movedRelease = await verifyMonotonicDeployCas({
    liveReleaseId: "rel-2",
    expectedLiveReleaseId: "rel-1",
  });
  assert.equal(movedRelease.ok, false);
  assert.equal(movedRelease.code, "STALE_LIVE_PARENT");

  const descendant = await verifyMonotonicDeployCas({
    liveGitSha: "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111",
    candidateGitSha: "cccc3333cccc3333cccc3333cccc3333cccc3333",
    liveReleaseId: "rel-2",
    expectedLiveReleaseId: "rel-2",
    isAncestor: (a, b) => a.startsWith("aaaa") && b.startsWith("cccc"),
  });
  assert.equal(descendant.ok, true);
  assert.equal(descendant.ancestorVerified, true);
});

test("Lock 1 + 2 in executeSelfDeploy and RailReleasePipeline: blocks stale live parent and stale build artifact before upload/promote", async () => {
  const validFiles = {
    "src/index.mjs": 'import { Effect } from "effect"; export default { fetch() { return new Response(String(Boolean(Effect))); } };',
  };
  let uploadCalled = false;
  const mockFetch = async (url) => {
    if (String(url).includes("/health")) {
      return new Response(
        JSON.stringify({ ok: true, versionId: "ver-live-2", gitSha: "1111111111111111111111111111111111111111" }),
        {
          status: 200,
          headers: {
            "x-spore-version": "ver-live-2",
            "x-spore-git-sha": "1111111111111111111111111111111111111111",
          },
        },
      );
    }
    uploadCalled = true;
    return Response.json({ success: true, result: { id: "ver-new" } });
  };

  const staleParentRes = await executeSelfDeploy({
    files: validFiles,
    bucket: makeVendorBucket(),
    apiToken: "tok",
    accountId: "acc",
    liveHealthUrl: "https://spore.customer0.dev/health",
    candidateGitSha: "2222222222222222222222222222222222222222",
    isAncestor: () => false,
    fetchImpl: mockFetch,
  });
  assert.equal(staleParentRes.ok, false);
  assert.equal(staleParentRes.status, 409);
  assert.equal(staleParentRes.code, "STALE_LIVE_PARENT");
  assert.equal(uploadCalled, false);

  const staleBuildRes = await executeSelfDeploy({
    files: validFiles,
    bucket: makeVendorBucket(),
    apiToken: "tok",
    accountId: "acc",
    expectedSourceImprintSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    buildImprintManifest: { sourceImprintSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
    fetchImpl: mockFetch,
  });
  assert.equal(staleBuildRes.ok, false);
  assert.equal(staleBuildRes.status, 409);
  assert.equal(staleBuildRes.code, "STALE_BUILD_ARTIFACT");
  assert.equal(uploadCalled, false);

  const store = new RailReleaseStore();
  const baseHtml = { "index.html": "<!doctype html><html><head><title>v1</title></head><body>ok</body></html>" };
  const first = await runRailReleasePipeline({
    env: {},
    boxName: "cas-box",
    commitOid: "oid-1",
    fileMap: baseHtml,
    store,
    origin: "https://spore.customer0.dev",
  });
  assert.equal(first.ok, true);

  const staleRailCas = await runRailReleasePipeline({
    env: {},
    boxName: "cas-box",
    commitOid: "oid-2",
    fileMap: baseHtml,
    store,
    origin: "https://spore.customer0.dev",
    expectedLiveReleaseId: first.release.id + 99,
  });
  assert.equal(staleRailCas.ok, false);
  assert.equal(staleRailCas.code, "STALE_LIVE_PARENT");
  assert.equal(store.getLiveRelease("cas-box").id, first.release.id);

  const staleRailImprint = await runRailReleasePipeline({
    env: {},
    boxName: "cas-box",
    commitOid: "oid-3",
    fileMap: baseHtml,
    store,
    origin: "https://spore.customer0.dev",
    expectedLiveReleaseId: first.release.id,
    expectedSourceImprintSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    buildImprintManifest: { sourceImprintSha: "cccccccccccccccccccccccccccccccccccccccc" },
  });
  assert.equal(staleRailImprint.ok, false);
  assert.equal(staleRailImprint.code, "STALE_BUILD_ARTIFACT");
  assert.equal(store.getLiveRelease("cas-box").id, first.release.id);
});

test("Lock 2 (Imprint-Sealed Build Artifacts): detects mutated site source or SSR bundle drift in real filesystem preflight", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "spore-imprint-seal-"));
  try {
    fs.mkdirSync(path.join(tmpDir, "site", "src"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "site", "public"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "site", "dist"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "vendor"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "site", "src", "app.css"), ".sh-editor-pane { height: 100%; }\n");
    fs.writeFileSync(path.join(tmpDir, "site", "dist", "index.html"), "<!doctype html><html></html>\n");
    fs.writeFileSync(path.join(tmpDir, "vendor", "site-ssr.mjs"), "export const ssr = 1;\n");

    const sealed = await sealBuildImprint(tmpDir);
    const computed = await computeSiteBuildImprint({ "site/src/app.css": ".sh-editor-pane { height: 100%; }\n" });
    assert.equal(sealed.sourceImprintSha, computed.sourceImprintSha);

    const passCheck = await runCasPreflight({
      repoRoot: tmpDir,
      allowDirty: true,
      fetchHealth: async () => ({ ok: true, status: 200, versionId: "v1", gitSha: "", imprintSha: "" }),
    });
    assert.equal(passCheck.ok, true);

    fs.writeFileSync(path.join(tmpDir, "site", "src", "app.css"), ".sh-editor-pane { height: auto; }\n");
    const staleAfterCssEdit = await runCasPreflight({
      repoRoot: tmpDir,
      allowDirty: true,
      fetchHealth: async () => ({ ok: true, status: 200, versionId: "v1", gitSha: "", imprintSha: "" }),
    });
    assert.equal(staleAfterCssEdit.ok, false);
    assert.equal(staleAfterCssEdit.status, 409);
    assert.equal(staleAfterCssEdit.code, "STALE_BUILD_ARTIFACT");

    const tamperSsr = verifyBuildImprintSeal({
      expectedSourceImprintSha: sealed.sourceImprintSha,
      distImprintManifest: sealed,
      ssrImprintSha: sealed.sourceImprintSha,
      actualSsrSha256: "deadbeef".repeat(8),
    });
    assert.equal(tamperSsr.ok, false);
    assert.equal(tamperSsr.code, "STALE_BUILD_ARTIFACT");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Lock 3 (Single-Writer Trunk CAS Merge Queue): rejects stale base, catches true conflicts, preserves disjoint parallel edits, and serializes writers", async () => {
  const forkBase = {
    "site/src/app.css": ".sh-editor-pane { flex: 1; }\n",
    "src/crucible.mjs": "export const version = 1;\n",
  };
  const trunkAfterTabA = {
    "site/src/app.css": ".sh-editor-pane { flex: 1; height: 100%; overflow: hidden; }\n",
    "src/crucible.mjs": "export const version = 1;\n",
  };
  const branchTabB = {
    "site/src/app.css": ".sh-editor-pane { flex: 1; }\n",
    "src/crucible.mjs": "export const version = 2;\n",
  };

  const missingBase = await computeBranchMergePlan({
    baseFiles: trunkAfterTabA,
    headFiles: branchTabB,
    expectedBaseHash: "",
    requireExpectedBaseHash: true,
  });
  assert.equal(missingBase.ok, false);
  assert.equal(missingBase.status, 409);
  assert.equal(missingBase.code, "MISSING_BASE_HASH");

  const forkHash = await computeWorkspaceTreeHash(forkBase);
  const stalePlan = await computeBranchMergePlan({
    baseFiles: trunkAfterTabA,
    headFiles: branchTabB,
    expectedBaseHash: forkHash,
    requireExpectedBaseHash: true,
  });
  assert.equal(stalePlan.ok, false);
  assert.equal(stalePlan.status, 409);
  assert.equal(stalePlan.staleBase, true);

  const rebased = await computeThreeWayBranchMerge({
    baseBox: "main",
    branchBox: "feat/crucible",
    forkBaseFiles: forkBase,
    currentBaseFiles: trunkAfterTabA,
    branchFiles: branchTabB,
  });
  assert.equal(rebased.ok, true);
  assert.equal(rebased.rebased, true);
  assert.equal(rebased.mergedFiles.get("site/src/app.css"), trunkAfterTabA["site/src/app.css"]);
  assert.equal(rebased.mergedFiles.get("src/crucible.mjs"), branchTabB["src/crucible.mjs"]);

  const checkMerged = await runBranchCheckGate({
    branchBox: "feat/crucible",
    baseBox: "main",
    fileMap: rebased.mergedFiles,
  });
  assert.equal(checkMerged.passed, true);

  const conflictingBranch = {
    "site/src/app.css": ".sh-editor-pane { display: block; }\n",
    "src/crucible.mjs": "export const version = 1;\n",
  };
  const conflict = await computeThreeWayBranchMerge({
    forkBaseFiles: forkBase,
    currentBaseFiles: trunkAfterTabA,
    branchFiles: conflictingBranch,
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, "TRUE_MERGE_CONFLICT");
  assert.deepEqual(conflict.conflicts.map((c) => c.path), ["site/src/app.css"]);

  const queue = new TrunkMergeQueue();
  const order = [];
  const p1 = queue.enqueue("main", async () => {
    order.push("start-1");
    await new Promise((r) => { setTimeout(r, 25); });
    order.push("end-1");
    return { ok: true };
  });
  const p2 = queue.enqueue("main", async () => {
    order.push("start-2");
    order.push("end-2");
    return { ok: false };
  });
  await Promise.all([p1, p2]);
  assert.deepEqual(order, ["start-1", "end-1", "start-2", "end-2"]);
  assert.deepEqual(queue.getStats("main"), { completed: 1, rejected: 1 });
});

test("Lock 4 (Out-of-Realm Preview Claims Scroll Gate): fails closed on clipped 0px scroll and passes real scrollable code viewer", async () => {
  assert.equal(PREVIEW_CLAIM_KINDS.includes("scrollable_container"), true);

  const baseSnap = {
    box: "r36s",
    navigation: { pathname: "/acoyfellow/r36s/blob/main/index.html", search: "", hash: "", title: "index.html", historyDepth: 1, modals: [], focusedTag: "" },
    animation: { activeAnimations: 0, pendingTransitions: 0, inFlightFetches: 0, settled: true },
    diagnostics: { consoleErrors: 0, duplicateFetches: 0 },
    text: "",
    html: "",
    ramClean: true,
    ramFrozen: false,
  };

  const clippedVerdict = await evaluatePreviewClaims(
    [{ kind: "scrollable_container", selector: ".sp-code-scroll", axis: "y", minScrollDeltaPx: 50 }],
    {
      ...baseSnap,
      layout: {
        horizontalOverflowPx: 0,
        scrollChecks: {
          ".sp-code-scroll": {
            found: true,
            clientHeight: 2576,
            scrollHeight: 2576,
            maxScrollY: 0,
            overflowY: "auto",
            wheelMovedY: 0,
          },
        },
      },
    },
  );
  assert.equal(clippedVerdict.ok, false);
  assert.equal(clippedVerdict.gateState, "building");
  assert.equal(clippedVerdict.contradictions.length, 1);

  const wheelStuckVerdict = await evaluatePreviewClaims(
    [{ kind: "scrollable_container", selector: ".sp-code-scroll", axis: "y", minScrollDeltaPx: 50 }],
    {
      ...baseSnap,
      layout: {
        horizontalOverflowPx: 0,
        scrollChecks: {
          ".sp-code-scroll": {
            found: true,
            clientHeight: 665,
            scrollHeight: 2564,
            maxScrollY: 1899,
            overflowY: "auto",
            wheelMovedY: 0,
          },
        },
      },
    },
  );
  assert.equal(wheelStuckVerdict.ok, false);

  const healthyVerdict = await evaluatePreviewClaims(
    [{ kind: "scrollable_container", selector: ".sp-code-scroll", axis: "y", minScrollDeltaPx: 50 }],
    {
      ...baseSnap,
      layout: {
        horizontalOverflowPx: 0,
        scrollChecks: {
          ".sp-code-scroll": {
            found: true,
            clientHeight: 665,
            scrollHeight: 2564,
            maxScrollY: 1899,
            overflowY: "auto",
            wheelMovedY: 700,
          },
        },
      },
    },
  );
  assert.equal(healthyVerdict.ok, true);
  assert.equal(healthyVerdict.gateState, "ready_for_human");
});
