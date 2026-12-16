import { sha256Hex } from "./core/primitives.mjs";

const SHA_HEX_RE = /^[a-f0-9]{7,64}$/i;

export function normalizeGitSha(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  return SHA_HEX_RE.test(clean) ? clean : "";
}

function normalizeEntries(entries) {
  const list = [];
  if (entries instanceof Map) {
    for (const [k, v] of entries.entries()) {
      list.push([String(k || "").replace(/^\/+/, ""), v]);
    }
  } else if (Array.isArray(entries)) {
    for (const item of entries) {
      if (Array.isArray(item) && item.length >= 2) {
        list.push([String(item[0] || "").replace(/^\/+/, ""), item[1]]);
      } else if (item && typeof item.path === "string") {
        list.push([item.path.replace(/^\/+/, ""), item.content ?? ""]);
      }
    }
  } else if (entries && typeof entries === "object") {
    for (const [k, v] of Object.entries(entries)) {
      list.push([String(k || "").replace(/^\/+/, ""), v]);
    }
  }
  return list
    .filter(([p]) => Boolean(p))
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

export async function computeSiteBuildImprint(entries) {
  const sorted = normalizeEntries(entries);
  const parts = [];
  for (const [relPath, rawVal] of sorted) {
    const bytes =
      rawVal instanceof Uint8Array
        ? rawVal
        : typeof rawVal === "string"
          ? rawVal
          : String(rawVal ?? "");
    const digest = await sha256Hex(bytes);
    parts.push(`${relPath}:${digest}`);
  }
  const sourceImprintSha = await sha256Hex(parts.join("\n"));
  return {
    sourceImprintSha,
    fileCount: sorted.length,
  };
}

export function verifyBuildImprintSeal({
  expectedSourceImprintSha = "",
  distImprintManifest = null,
  ssrImprintSha = "",
  actualSsrSha256 = "",
  actualDistIndexSha256 = "",
} = {}) {
  const expected = normalizeGitSha(expectedSourceImprintSha);
  if (!expected) {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: "Missing or invalid expectedSourceImprintSha.",
    };
  }
  if (!distImprintManifest || typeof distImprintManifest !== "object") {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: "Missing site/dist/imprint.json build seal. Run npm run site:build before deploying.",
    };
  }
  const distSourceSha = normalizeGitSha(distImprintManifest.sourceImprintSha);
  if (!distSourceSha || distSourceSha !== expected) {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: `Stale site/dist build artifact: source Imprint is ${expected.slice(0, 12)}, dist seal is ${distSourceSha.slice(0, 12) || "missing"}. Run npm run site:build.`,
      expectedSourceImprintSha: expected,
      distSourceImprintSha: distSourceSha,
    };
  }
  const ssrBoundSha = normalizeGitSha(ssrImprintSha);
  if (ssrImprintSha && ssrBoundSha !== expected) {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: `Stale vendor/build-imprint.mjs: expected ${expected.slice(0, 12)}, got ${ssrBoundSha.slice(0, 12) || "missing"}.`,
      expectedSourceImprintSha: expected,
      ssrImprintSha: ssrBoundSha,
    };
  }
  const manifestSsrDigest = normalizeGitSha(distImprintManifest.ssrSha256);
  const actualSsrDigest = normalizeGitSha(actualSsrSha256);
  if (actualSsrSha256 && manifestSsrDigest && actualSsrDigest !== manifestSsrDigest) {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: `vendor/site-ssr.mjs digest mismatch (${actualSsrDigest.slice(0, 12)} !== ${manifestSsrDigest.slice(0, 12)}). Rebuild site before deploying.`,
      expectedSsrSha256: manifestSsrDigest,
      actualSsrSha256: actualSsrDigest,
    };
  }
  const manifestIndexDigest = normalizeGitSha(distImprintManifest.distIndexSha256);
  const actualIndexDigest = normalizeGitSha(actualDistIndexSha256);
  if (actualDistIndexSha256 && manifestIndexDigest && actualIndexDigest !== manifestIndexDigest) {
    return {
      ok: false,
      status: 409,
      code: "STALE_BUILD_ARTIFACT",
      error: `site/dist/index.html digest mismatch (${actualIndexDigest.slice(0, 12)} !== ${manifestIndexDigest.slice(0, 12)}). Rebuild site before deploying.`,
      expectedDistIndexSha256: manifestIndexDigest,
      actualDistIndexSha256: actualIndexDigest,
    };
  }
  return {
    ok: true,
    status: 200,
    sourceImprintSha: expected,
    ssrSha256: manifestSsrDigest || actualSsrDigest || "",
    distIndexSha256: manifestIndexDigest || actualIndexDigest || "",
  };
}

export async function verifyMonotonicDeployCas({
  liveGitSha = "",
  candidateGitSha = "",
  liveReleaseId = null,
  expectedLiveReleaseId = null,
  isAncestor = null,
} = {}) {
  const hasExpectedRelease =
    expectedLiveReleaseId !== null &&
    expectedLiveReleaseId !== undefined &&
    String(expectedLiveReleaseId).trim() !== "";
  if (hasExpectedRelease) {
    const actualRel = liveReleaseId === null || liveReleaseId === undefined ? "" : String(liveReleaseId).trim();
    const expectedRel = String(expectedLiveReleaseId).trim();
    if (actualRel !== expectedRel) {
      return {
        ok: false,
        status: 409,
        code: "STALE_LIVE_PARENT",
        error: `Live release moved concurrently (expected ${expectedRel}, live is ${actualRel || "none"}). Rebase and re-verify before promoting.`,
        expectedLiveReleaseId: expectedRel,
        liveReleaseId: actualRel || null,
      };
    }
  }

  const liveSha = normalizeGitSha(liveGitSha);
  const candSha = normalizeGitSha(candidateGitSha);
  if (!liveSha) {
    return {
      ok: true,
      status: 200,
      liveGitSha: "",
      candidateGitSha: candSha,
      reason: "no_live_git_sha_stamped",
    };
  }
  if (!candSha) {
    return {
      ok: false,
      status: 409,
      code: "STALE_LIVE_PARENT",
      error: `Cannot prove ancestry over live gitSha ${liveSha.slice(0, 12)}: candidateGitSha is missing.`,
      liveGitSha: liveSha,
      candidateGitSha: "",
    };
  }
  if (liveSha === candSha) {
    return {
      ok: true,
      status: 200,
      liveGitSha: liveSha,
      candidateGitSha: candSha,
      sameCommit: true,
    };
  }
  if (typeof isAncestor !== "function") {
    return {
      ok: false,
      status: 409,
      code: "STALE_LIVE_PARENT",
      error: `Live gitSha ${liveSha.slice(0, 12)} differs from candidate ${candSha.slice(0, 12)} and no ancestry verifier was provided.`,
      liveGitSha: liveSha,
      candidateGitSha: candSha,
    };
  }
  const ancestorOk = Boolean(await isAncestor(liveSha, candSha));
  if (!ancestorOk) {
    return {
      ok: false,
      status: 409,
      code: "STALE_LIVE_PARENT",
      error: `Refusing clobber deploy: live commit ${liveSha.slice(0, 12)} is NOT an ancestor of candidate ${candSha.slice(0, 12)}. Pull/rebase onto live first.`,
      liveGitSha: liveSha,
      candidateGitSha: candSha,
    };
  }
  return {
    ok: true,
    status: 200,
    liveGitSha: liveSha,
    candidateGitSha: candSha,
    ancestorVerified: true,
  };
}
