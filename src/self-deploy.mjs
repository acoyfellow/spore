import { verifyBuildImprintSeal, verifyMonotonicDeployCas } from "./deploy-cas.mjs";
import { DEFAULT_RAIL_CONFIG, evaluateRailChecks } from "./rail-gate.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = `https:${SLASH}${SLASH}`;
const CF_API_BASE = `${HTTPS}api.cloudflare.com/client/v4`;
const COMPATIBILITY_DATE = "2026-11-01";

export const SELF_DEPLOY_VENDOR_PREFIX = "self-deploy/v1/";

export const SELF_DEPLOY_VENDOR_ASSETS = Object.freeze([
  { modulePath: "vendor/effect.mjs", key: "vendor/effect.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/effect-http-api.mjs", key: "vendor/effect-http-api.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/site-ssr.mjs", key: "vendor/site-ssr.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/build-imprint.mjs", key: "vendor/build-imprint.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/web.mjs", key: "vendor/web.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/amber/amber.mjs", key: "vendor/amber/amber.mjs", mime: "application/javascript+module" },
  { modulePath: "vendor/unkernel.wasm", key: "vendor/unkernel.wasm", mime: "application/wasm" },
  { modulePath: "vendor/amber/dq.wasm", key: "vendor/amber/dq.wasm", mime: "application/wasm" },
  { modulePath: "vendor/bin/jq.bin", key: "vendor/bin/jq.bin", mime: "application/octet-stream" },
  { modulePath: "vendor/bin/qjs.bin", key: "vendor/bin/qjs.bin", mime: "application/octet-stream" },
  { modulePath: "vendor/bin/sqlite3.bin", key: "vendor/bin/sqlite3.bin", mime: "application/octet-stream" },
  { modulePath: "src/warden/warden_gen1.bin", key: "src/warden/warden_gen1.bin", mime: "application/octet-stream" },
  { modulePath: "src/fonts/ObelMono-VF.woff2", key: "src/fonts/ObelMono-VF.woff2", mime: "application/octet-stream" },
  { modulePath: "src/assets/icon-192.png", key: "src/assets/icon-192.png", mime: "application/octet-stream" },
  { modulePath: "src/assets/icon-512.png", key: "src/assets/icon-512.png", mime: "application/octet-stream" },
  { modulePath: "src/assets/og.png", key: "src/assets/og.png", mime: "application/octet-stream" },
]);

export const SELF_DEPLOY_KEEP_BINDINGS = Object.freeze([
  "assets",
  "durable_object_namespace",
  "r2_bucket",
  "analytics_engine",
  "ai",
  "worker_loader",
  "browser",
  "service",
  "version_metadata",
  "secret_text",
  "plain_text",
  "artifacts",
]);

const GUARD_ALLOWLIST_PATHS = new Set([
  "src/self-deploy.mjs",
  "src/rail-gate.mjs",
  "src/rail-triad.mjs",
  "src/branch-swarm.mjs",
  "src/cross-cell.mjs",
]);

export function relativeModulePath(fromModulePath, toModulePath) {
  const fromParts = String(fromModulePath || "").replace(/^\/+/, "").split(SLASH);
  fromParts.pop();
  const toParts = String(toModulePath || "").replace(/^\/+/, "").split(SLASH);
  let common = 0;
  while (common < fromParts.length && common < toParts.length && fromParts[common] === toParts[common]) {
    common += 1;
  }
  const ups = fromParts.length - common;
  const prefix = ups === 0 ? `.${SLASH}` : `..${SLASH}`.repeat(ups);
  return `${prefix}${toParts.slice(common).join(SLASH)}`;
}

export function rewriteModuleForSelfDeploy(modulePath, sourceText) {
  const text = String(sourceText ?? "");
  const effectRel = relativeModulePath(modulePath, "vendor/effect.mjs");
  const httpApiRel = relativeModulePath(modulePath, "vendor/effect-http-api.mjs");
  const withJsonRe = new RegExp(
    String.raw`(\bfrom\s+["'])([^"']+\.json)(["'])\s+with\s*\{\s*type\s*:\s*["']json["']\s*\}`,
    "g"
  );
  const effectRe = new RegExp(String.raw`(\bfrom\s+["'])effect(["'])`, "g");
  const effectHttpApiRe = new RegExp(String.raw`(\bfrom\s+["'])effect${SLASH}http-api(["'])`, "g");
  return text
    .replace(effectHttpApiRe, `$1${httpApiRel}$2`)
    .replace(effectRe, `$1${effectRel}$2`)
    .replace(withJsonRe, "$1$2.mjs$3");
}

export function normalizeSelfDeployFiles(entries) {
  const map = new Map();
  if (entries instanceof Map) {
    for (const [k, v] of entries.entries()) {
      const clean = String(k || "").replace(/^\/+/, "");
      if (clean) {map.set(clean, String(v ?? ""));}
    }
    return map;
  }
  if (Array.isArray(entries)) {
    for (const item of entries) {
      if (!item || typeof item.path !== "string") {continue;}
      const clean = item.path.replace(/^\/+/, "");
      if (clean) {map.set(clean, String(item.content ?? ""));}
    }
    return map;
  }
  if (entries && typeof entries === "object") {
    for (const [k, v] of Object.entries(entries)) {
      const clean = String(k || "").replace(/^\/+/, "");
      if (clean) {map.set(clean, String(v ?? ""));}
    }
  }
  return map;
}

export async function validateSelfDeployWorkspace(rawFiles) {
  const files = normalizeSelfDeployFiles(rawFiles);
  const errors = [];
  const mainSrc = files.get("src/index.mjs");
  if (!mainSrc || mainSrc.trim().length < 32) {
    errors.push("Missing or empty src/index.mjs in workspace.");
  }
  let mjsCount = 0;
  let jsonCount = 0;
  const checkMap = new Map();
  for (const [path, content] of files.entries()) {
    if (path === "shared/canonical-route.mjs" || (path.startsWith("src/") && path.endsWith(".mjs"))) {
      mjsCount += 1;
      if (!GUARD_ALLOWLIST_PATHS.has(path)) {
        checkMap.set(path, content);
      }
    } else if (path.startsWith("shared/") && path.endsWith(".json")) {
      jsonCount += 1;
      try {
        JSON.parse(content);
      } catch (err) {
        errors.push(`Invalid JSON in ${path}: ${String(err?.message || err)}`);
      }
    }
  }
  if (mjsCount < 1) {
    errors.push("No src/*.mjs modules found in workspace.");
  }
  const railCheck = await evaluateRailChecks({
    fileMap: checkMap,
    railConfig: { ...DEFAULT_RAIL_CONFIG, requireZeroContainers: true, checks: [] },
  });
  if (!railCheck.ok) {
    const failed = railCheck.checks.find((c) => !c.ok);
    errors.push(failed?.detail || "ADR-001 zero-containers rail check failed.");
  }
  return {
    ok: errors.length === 0,
    errors,
    mjsCount,
    jsonCount,
    files,
  };
}

export async function loadSelfDeployVendorParts(bucket, prefix = SELF_DEPLOY_VENDOR_PREFIX) {
  if (!bucket || typeof bucket.get !== "function") {
    return { ok: false, missing: SELF_DEPLOY_VENDOR_ASSETS.map((a) => a.key), parts: [] };
  }
  const missing = [];
  const parts = [];
  for (const asset of SELF_DEPLOY_VENDOR_ASSETS) {
    const r2Key = `${prefix}${asset.key}`;
    const obj = await bucket.get(r2Key);
    if (!obj) {
      missing.push(r2Key);
      continue;
    }
    const bytes = new Uint8Array(await obj.arrayBuffer());
    parts.push({
      modulePath: asset.modulePath,
      mime: asset.mime,
      bytes,
    });
  }
  return {
    ok: missing.length === 0,
    missing,
    parts,
  };
}

export async function inspectSelfDeployReadiness({ bucket, env = {}, filesCount = 0 } = {}) {
  const missing = [];
  let cachedCount = 0;
  let cachedBytes = 0;
  if (bucket && typeof bucket.head === "function") {
    for (const asset of SELF_DEPLOY_VENDOR_ASSETS) {
      const r2Key = `${SELF_DEPLOY_VENDOR_PREFIX}${asset.key}`;
      const head = await bucket.head(r2Key).catch(() => null);
      if (head) {
        cachedCount += 1;
        cachedBytes += Number(head.size || 0);
      } else {
        missing.push(r2Key);
      }
    }
  } else {
    missing.push(...SELF_DEPLOY_VENDOR_ASSETS.map((a) => `${SELF_DEPLOY_VENDOR_PREFIX}${a.key}`));
  }
  const hasToken = Boolean(String(env?.CF_SELF_DEPLOY_TOKEN || "").trim());
  const accountId = String(env?.CF_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b").trim();
  const scriptName = String(env?.CF_SELF_DEPLOY_SCRIPT || "spore").trim();
  return {
    ready: hasToken && missing.length === 0 && filesCount > 0,
    hasToken,
    accountId,
    scriptName,
    currentVersionId: String(env?.CF_VERSION_METADATA?.id || "dev"),
    vendorAssetsTotal: SELF_DEPLOY_VENDOR_ASSETS.length,
    vendorAssetsCached: cachedCount,
    vendorCachedBytes: cachedBytes,
    missingVendorKeys: missing,
    workspaceFilesCount: filesCount,
  };
}

export function buildSelfDeployFormData({
  files,
  vendorParts,
  compatibilityDate = COMPATIBILITY_DATE,
  message = "Self-deploy from acoyfellow/spore Durable Object",
  tag = "self-deploy",
} = {}) {
  const form = new FormData();
  const metadata = {
    main_module: "src/index.mjs",
    compatibility_date: compatibilityDate,
    keep_bindings: [...SELF_DEPLOY_KEEP_BINDINGS],
    keep_assets: true,
    annotations: {
      "workers/message": String(message || "").slice(0, 200),
      "workers/tag": String(tag || "self-deploy").slice(0, 64),
    },
  };
  form.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" }),
    "metadata.json"
  );

  let moduleCount = 0;
  let totalBytes = 0;
  const encoder = new TextEncoder();

  for (const [path, content] of files.entries()) {
    if (path === "shared/canonical-route.mjs" || (path.startsWith("src/") && path.endsWith(".mjs"))) {
      const rewritten = rewriteModuleForSelfDeploy(path, content);
      const bytes = encoder.encode(rewritten);
      form.append(path, new Blob([bytes], { type: "application/javascript+module" }), path);
      moduleCount += 1;
      totalBytes += bytes.byteLength;
    } else if (path.startsWith("shared/") && path.endsWith(".json")) {
      const jsModulePath = `${path}.mjs`;
      const wrapped = `export default ${JSON.stringify(JSON.parse(content))};\n`;
      const bytes = encoder.encode(wrapped);
      form.append(
        jsModulePath,
        new Blob([bytes], { type: "application/javascript+module" }),
        jsModulePath
      );
      moduleCount += 1;
      totalBytes += bytes.byteLength;
    }
  }

  for (const part of vendorParts || []) {
    form.append(part.modulePath, new Blob([part.bytes], { type: part.mime }), part.modulePath);
    moduleCount += 1;
    totalBytes += part.bytes.byteLength;
  }

  return { form, metadata, moduleCount, totalBytes };
}

export async function executeSelfDeploy({
  files,
  bucket,
  apiToken,
  accountId,
  scriptName = "spore",
  workersSubdomain = "customer0",
  message = "Self-deploy from acoyfellow/spore Durable Object",
  tag = "self-deploy",
  promote = true,
  smokeTimeoutMs = 10000,
  smokeRetries = 4,
  smokeRetryDelayMs = 1200,
  expectedLiveGitSha = "",
  expectedLiveReleaseId = "",
  liveHealthUrl = "",
  candidateGitSha = "",
  isAncestor = null,
  expectedSourceImprintSha = "",
  buildImprintManifest = null,
  fetchImpl = fetch,
} = {}) {
  const t0 = Date.now();
  if (!apiToken || !String(apiToken).trim()) {
    return {
      ok: false,
      stage: "auth",
      error: "CF_SELF_DEPLOY_TOKEN is not configured on this Worker.",
    };
  }
  if (!accountId || !String(accountId).trim()) {
    return {
      ok: false,
      stage: "config",
      error: "CF_ACCOUNT_ID is required for self-deploy.",
    };
  }

  let liveGitSha = String(expectedLiveGitSha || "").trim();
  let liveReleaseId = "";
  if (liveHealthUrl) {
    try {
      const liveRes = await fetchImpl(liveHealthUrl, { method: "GET" });
      const liveBody = await liveRes.json().catch(() => null);
      if (liveRes.ok && liveBody) {
        liveGitSha = String(liveRes.headers.get("x-spore-git-sha") || liveBody.gitSha || liveGitSha).trim();
        liveReleaseId = String(liveRes.headers.get("x-spore-version") || liveBody.versionId || "").trim();
      }
    } catch (err) {
      return {
        ok: false,
        stage: "cas_preflight",
        status: 503,
        code: "LIVE_HEALTH_UNREACHABLE",
        error: `Could not fetch live /health for CAS deploy check: ${String(err?.message || err)}`,
      };
    }
  }
  if (liveGitSha || expectedLiveReleaseId) {
    const cas = await verifyMonotonicDeployCas({
      liveGitSha,
      candidateGitSha,
      liveReleaseId,
      expectedLiveReleaseId,
      isAncestor,
    });
    if (!cas.ok) {
      return {
        ok: false,
        stage: "cas_preflight",
        status: cas.status,
        code: cas.code,
        error: cas.error,
        cas,
      };
    }
  }
  if (expectedSourceImprintSha || buildImprintManifest) {
    const seal = verifyBuildImprintSeal({
      expectedSourceImprintSha,
      distImprintManifest: buildImprintManifest,
    });
    if (!seal.ok) {
      return {
        ok: false,
        stage: "build_imprint",
        status: seal.status,
        code: seal.code,
        error: seal.error,
        seal,
      };
    }
  }

  const validation = await validateSelfDeployWorkspace(files);
  if (!validation.ok) {
    return {
      ok: false,
      stage: "validate",
      errors: validation.errors,
      error: validation.errors.join("; "),
    };
  }

  const vendor = await loadSelfDeployVendorParts(bucket);
  if (!vendor.ok) {
    return {
      ok: false,
      stage: "vendor",
      missingVendorKeys: vendor.missing,
      error: `Missing ${vendor.missing.length} self-deploy vendor asset(s) in R2 SPORE_BINS.`,
    };
  }

  const { form, moduleCount, totalBytes } = buildSelfDeployFormData({
    files: validation.files,
    vendorParts: vendor.parts,
    message,
    tag,
  });

  const versionsUrl = `${CF_API_BASE}/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/versions`;
  const uploadRes = await fetchImpl(versionsUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${String(apiToken).trim()}`,
    },
    body: form,
  });
  const uploadJson = await uploadRes.json().catch(() => null);
  if (!uploadRes.ok || !uploadJson?.success || !uploadJson?.result?.id) {
    return {
      ok: false,
      stage: "upload_version",
      status: uploadRes.status,
      errors: uploadJson?.errors || [],
      error:
        uploadJson?.errors?.[0]?.message ||
        `Cloudflare Workers Versions API returned HTTP ${uploadRes.status}`,
      moduleCount,
      totalBytes,
      elapsedMs: Date.now() - t0,
    };
  }

  const versionId = String(uploadJson.result.id);
  const versionPrefix = versionId.slice(0, 8);
  const previewUrl = `${HTTPS}${versionPrefix}-${scriptName}.${workersSubdomain}.workers.dev/health`;

  let smokeCheck = { ok: false, status: 0, url: previewUrl, attempts: 0, skipped: false };
  const maxAttempts = Math.max(1, Number(smokeRetries || 1));
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => { controller.abort(); }, smokeTimeoutMs);
      const probeRes = await fetchImpl(previewUrl, {
        method: "GET",
        signal: controller.signal,
        headers: { "user-agent": "spore-self-deploy/1.0" },
      }).finally(() => { clearTimeout(timer); });
      const probeBody = await probeRes.json().catch(() => null);
      smokeCheck = {
        ok: probeRes.ok && Boolean(probeBody?.ok),
        status: probeRes.status,
        url: previewUrl,
        versionId: probeBody?.versionId || null,
        attempts: attempt,
        skipped: false,
      };
      if (smokeCheck.ok) {
        break;
      }
      if (probeRes.status >= 500 && probeRes.status !== 502 && probeRes.status !== 503 && probeRes.status !== 504) {
        break;
      }
    } catch (err) {
      smokeCheck = {
        ok: false,
        status: 0,
        url: previewUrl,
        error: String(err?.message || err),
        attempts: attempt,
        skipped: false,
      };
    }
    if (attempt < maxAttempts && smokeRetryDelayMs > 0) {
      await new Promise((resolve) => { setTimeout(resolve, smokeRetryDelayMs); });
    }
  }

  if (!smokeCheck.ok) {
    return {
      ok: false,
      stage: "smoke_check",
      versionId,
      previewUrl,
      smokeCheck,
      promoted: false,
      moduleCount,
      totalBytes,
      elapsedMs: Date.now() - t0,
      error: `Preview version ${versionId} failed live /health smoke check (HTTP ${smokeCheck.status}); production was NOT modified.`,
    };
  }

  if (!promote) {
    return {
      ok: true,
      stage: "preview_ready",
      versionId,
      previewUrl,
      smokeCheck,
      promoted: false,
      moduleCount,
      totalBytes,
      elapsedMs: Date.now() - t0,
    };
  }

  const deployUrl = `${CF_API_BASE}/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}/deployments`;
  const deployRes = await fetchImpl(deployUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${String(apiToken).trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      strategy: "percentage",
      versions: [{ version_id: versionId, percentage: 100 }],
      annotations: {
        "workers/message": String(message || "").slice(0, 200),
      },
    }),
  });
  const deployJson = await deployRes.json().catch(() => null);
  if (!deployRes.ok || !deployJson?.success) {
    return {
      ok: false,
      stage: "promote",
      versionId,
      previewUrl,
      smokeCheck,
      promoted: false,
      status: deployRes.status,
      errors: deployJson?.errors || [],
      error:
        deployJson?.errors?.[0]?.message ||
        `Gradual Deployments API returned HTTP ${deployRes.status}`,
      moduleCount,
      totalBytes,
      elapsedMs: Date.now() - t0,
    };
  }

  return {
    ok: true,
    stage: "promoted",
    versionId,
    deploymentId: deployJson?.result?.id || null,
    previewUrl,
    smokeCheck,
    promoted: true,
    moduleCount,
    totalBytes,
    elapsedMs: Date.now() - t0,
  };
}
