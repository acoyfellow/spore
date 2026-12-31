import { contentTypeFor, readWranglerConfig } from "./box-preview.mjs";
import { findChangedSettings } from "./deploy-settings.mjs";
import { ASSETS_FOLDER, WORKER_FOLDER } from "./preview-build.mjs";
import { sha256Hex } from "./preview-prebuilt.mjs";
import { RELEASE_RECEIPT_SCHEMA } from "./preview-release.mjs";

const SLASH = String.fromCharCode(47);
const CF_API_BASE = `https:${SLASH}${SLASH}api.cloudflare.com/client/v4`;
const MODULE_MIME = Object.freeze({ ESModule: "application/javascript+module", CompiledWasm: "application/wasm", Data: "application/octet-stream", Text: "text/plain" });
const ASSET_SETTINGS = new Set(["directory", "binding"]);
const ASSET_OPTIONS = new Set(["html_handling", "not_found_handling", "run_worker_first"]);
export const SELF_DEPLOY_BOX = "spore";

const BINDING_TYPES = Object.freeze({
  ai: ["ai"],
  analytics_engine_datasets: ["analytics_engine"],
  artifacts: ["artifacts"],
  browser: ["browser"],
  durable_objects: ["durable_object_namespace"],
  queues: ["queue"],
  r2_buckets: ["r2_bucket"],
  services: ["service"],
  vars: ["plain_text", "json"],
  vectorize: ["vectorize"],
  version_metadata: ["version_metadata"],
  worker_loaders: ["worker_loader"],
  workflows: ["workflow"],
});
const KEEP_BINDINGS = [...Object.values(BINDING_TYPES).flat(), "secret_text", "secret_key"];
const OTHER_SETTINGS = new Set(["$schema", "name", "main", "minify", "compatibility_date", "compatibility_flags", "workers_dev", "preview_urls", "routes", "assets", "migrations", "rules"]);

class StageError extends Error {
  constructor(stage, message, details = {}) {
    super(message);
    this.stage = stage;
    this.details = details;
  }
}

function bindingNames(value) {
  if (Array.isArray(value)) {return value.flatMap(bindingNames);}
  if (!value || typeof value !== "object") {return [];}
  return [...(typeof value.binding === "string" ? [value.binding] : []), ...Object.values(value).flatMap(bindingNames)];
}

export async function findConfigProblem(config, env, liveSettings) {
  const unknown = [
    ...Object.keys(config || {}).filter((key) => !OTHER_SETTINGS.has(key) && !BINDING_TYPES[key]),
    ...Object.keys(config?.assets || {}).filter((key) => !ASSET_SETTINGS.has(key) && !ASSET_OPTIONS.has(key)).map((key) => `assets.${key}`),
  ];
  if (unknown.length > 0) {return `Self-deploy cannot apply these wrangler settings: ${unknown.join(", ")}. Deploy with wrangler`;}
  const changedSettings = await findChangedSettings(config, liveSettings);
  if (!changedSettings) {return "The live Worker does not record which wrangler settings it was deployed with. Deploy with wrangler once";}
  if (changedSettings.length > 0) {return `These wrangler settings changed since the live deploy, and self-deploy cannot apply them: ${changedSettings.join(", ")}. Deploy with wrangler`;}
  const objects = (config?.durable_objects?.bindings || []).map(({ name }) => name);
  const missing = [...new Set([...bindingNames(config), ...objects])].filter((name) => env?.[name] === undefined);
  const changed = Object.entries(config?.vars || {}).filter(([name, value]) => JSON.stringify(env?.[name]) !== JSON.stringify(value)).map(([name]) => name);
  const names = [...missing, ...changed];
  return names.length > 0 ? `The live Worker does not have these bindings or values: ${names.join(", ")}. Deploy with wrangler first` : "";
}

export async function findReleaseProblem({ release, identity, box, worker, commit, headCommit, verify }) {
  const { receipt } = release || {};
  if (!receipt) {return "Send the release receipt from scripts/run-release-in-spore.mjs";}
  if (!(await verify(release))) {return "The release receipt was not signed by this Spore";}
  if (receipt.schema !== RELEASE_RECEIPT_SCHEMA || receipt.box !== box) {return `This is not a release receipt for ${box}`;}
  if (receipt.ok !== true) {return `The release is blocked: ${(receipt.blockers || []).join("; ")}`;}
  if (receipt.worker !== worker) {return "The release receipt is from another Spore version. Run the release checks again";}
  if (receipt.repoSha256 !== identity.repoSha256) {return "The release receipt is for other code. Run the release checks again";}
  if (!headCommit || commit !== headCommit) {return `Commit ${commit} is not the head of this repository (${headCommit || "unknown"})`;}
  return "";
}

export function describeSelfDeploy({ env = {}, filesCount = 0, changedSettings = null } = {}) {
  const hasToken = Boolean(String(env.CF_SELF_DEPLOY_TOKEN || "").trim());
  return { ready: hasToken && filesCount > 0 && changedSettings?.length === 0, hasToken, changedSettings, requiresRelease: true, scriptName: String(env.CF_SELF_DEPLOY_SCRIPT || "spore"), currentVersionId: String(env.CF_VERSION_METADATA?.id || "dev"), workspaceFilesCount: filesCount };
}

export async function readSelfDeployStatus({ env, filesCount, wranglerConfig, liveSettings }) {
  const config = wranglerConfig ? readWranglerConfig(new Map([["wrangler.jsonc", new TextEncoder().encode(wranglerConfig)]])) : null;
  return describeSelfDeploy({ env, filesCount, changedSettings: config ? await findChangedSettings(config, liveSettings) : null });
}

function toBase64(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 32768) {binary += String.fromCharCode(...bytes.subarray(index, index + 32768));}
  return btoa(binary);
}

function createApi({ apiToken, accountId, scriptName, fetchImpl }) {
  const account = `${CF_API_BASE}/accounts/${encodeURIComponent(accountId)}/workers`;
  const script = `${account}/scripts/${encodeURIComponent(scriptName)}`;
  const call = async (stage, url, { json, token = apiToken, headers: extra = {}, ...init } = {}) => {
    const headers = { ...extra, authorization: `Bearer ${token}`, ...(json ? { "content-type": "application/json" } : {}) };
    const response = await fetchImpl(url, { ...init, headers, redirect: "manual", ...(json ? { body: JSON.stringify(json) } : {}) });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) {throw new StageError(stage, body?.errors?.[0]?.message || `Cloudflare returned HTTP ${response.status}`, { status: response.status });}
    return body.result || {};
  };
  return {
    readDeployment: async (stage) => (await call(stage, `${script}/deployments`)).deployments?.[0] || null,
    deploy: (stage, versions, message) => call(stage, `${script}/deployments`, { method: "POST", json: { strategy: "percentage", versions, annotations: { "workers/message": message } } }),
    startAssets: (manifest) => call("upload_assets", `${script}/assets-upload-session`, { method: "POST", json: { manifest } }),
    uploadAssets: (token, body) => call("upload_assets", `${account}/assets/upload?base64=true`, { method: "POST", token, body }),
    uploadVersion: (upload) => call("upload_version", `${script}/versions`, { method: "POST", ...upload }),
  };
}

async function uploadAssets(api, built) {
  const manifest = {};
  const byHash = new Map();
  for (const { path, type } of built.index) {
    if (type !== "Asset") {continue;}
    const { bytes } = built.files.get(path);
    const hash = (await sha256Hex(new TextEncoder().encode(`${await sha256Hex(bytes)} ${path.split(".").pop()}`))).slice(0, 32);
    manifest[path.slice(ASSETS_FOLDER.length)] = { hash, size: bytes.byteLength };
    byHash.set(hash, { bytes, type: contentTypeFor(path) });
  }
  const { jwt, buckets = [] } = await api.startAssets(manifest);
  let completion = buckets.length === 0 ? jwt : "";
  for (const hashes of buckets) {
    const form = new FormData();
    for (const hash of hashes) {
      const file = byHash.get(hash);
      if (!file) {throw new StageError("upload_assets", "Cloudflare asked for an asset that is not in this build");}
      form.append(hash, new Blob([toBase64(file.bytes)], { type: file.type }), hash);
    }
    completion = (await api.uploadAssets(jwt, form)).jwt || completion;
  }
  if (!completion) {throw new StageError("upload_assets", "Cloudflare did not confirm the asset upload");}
  return completion;
}

const streamParts = (parts) => {
  const queue = parts.values();
  return new ReadableStream({
    pull(controller) {
      const { done, value } = queue.next();
      if (done) {controller.close();} else {controller.enqueue(value);}
    },
  }, { highWaterMark: 0 });
};

export function createMultipartUpload(files) {
  const boundary = `spore-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const quote = (name) => name.replace(/["\r\n]/g, encodeURIComponent);
  const parts = files.flatMap(({ name, filename = name, type, bytes }) => [
    encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"; filename="${quote(filename)}"\r\nContent-Type: ${type}\r\n\r\n`),
    bytes,
    encoder.encode("\r\n"),
  ]);
  parts.push(encoder.encode(`--${boundary}--\r\n`));
  const headers = { "content-type": `multipart/form-data; boundary=${boundary}` };
  const stream = streamParts(parts);
  const { FixedLengthStream } = globalThis;
  if (!FixedLengthStream) {return { headers, body: stream, duplex: "half" };}
  const { readable, writable } = new FixedLengthStream(parts.reduce((sum, { byteLength }) => sum + byteLength, 0));
  stream.pipeTo(writable).catch(() => {});
  return { headers, body: readable };
}

export function createVersionUpload({ built, config, assetsToken, message, tag }) {
  const { directory, binding, ...assetConfig } = config.assets || {};
  const metadata = {
    main_module: built.summary.main.slice(WORKER_FOLDER.length + 1),
    compatibility_date: config.compatibility_date,
    compatibility_flags: config.compatibility_flags || [],
    keep_bindings: KEEP_BINDINGS,
    ...(directory ? { assets: { jwt: assetsToken, config: Object.fromEntries(Object.entries(assetConfig).filter(([key]) => ASSET_OPTIONS.has(key))) } } : {}),
    ...(directory && binding ? { bindings: [{ type: "assets", name: binding }] } : {}),
    annotations: { "workers/message": message, "workers/tag": tag },
  };
  const modules = built.index.filter(({ type }) => type !== "Asset").map(({ path, type }) => ({ name: path.slice(WORKER_FOLDER.length + 1), type: MODULE_MIME[type], bytes: built.files.get(path).bytes }));
  return createMultipartUpload([{ name: "metadata", filename: "metadata.json", type: "application/json", bytes: new TextEncoder().encode(JSON.stringify(metadata)) }, ...modules]);
}

const isOnly = (deployment, versionId) => deployment?.versions?.length === 1 && deployment.versions[0].version_id === versionId;

async function checkVersion({ healthUrl, scriptName, versionId, commit, attempts, delayMs, fetchImpl }) {
  let seen = "no answer";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(healthUrl, { headers: { "cloudflare-workers-version-overrides": `${scriptName}="${versionId}"`, "cache-control": "no-cache" }, signal: AbortSignal.timeout(10000) });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.ok === true && body.versionId === versionId && body.gitSha === commit) {return { ok: true, attempts: attempt };}
      seen = `HTTP ${response.status} from version ${body?.versionId || "unknown"} at commit ${body?.gitSha || "unknown"}`;
    } catch (error) {
      seen = String(error?.message || error);
    }
    if (attempt < attempts) {await new Promise((resolve) => {setTimeout(resolve, delayMs);});}
  }
  return { ok: false, attempts, seen };
}

export async function executeSelfDeploy({ built, config, liveVersionId, healthUrl, apiToken, accountId, scriptName = "spore", message = "", tag = "self-deploy", promote = true, attempts = 10, delayMs = 3000, fetchImpl = fetch }) {
  const token = String(apiToken || "").trim();
  if (!token || !accountId) {return { ok: false, stage: "auth", promoted: false, error: "CF_SELF_DEPLOY_TOKEN and CF_ACCOUNT_ID must be set on this Worker" };}
  const { commit, outputSha256 } = built.summary;
  const note = (message || `Self-deploy ${commit}`).slice(0, 100);
  const api = createApi({ apiToken: token, accountId, scriptName, fetchImpl });
  const result = { commit, outputSha256, previousVersionId: liveVersionId };
  const live = { version_id: liveVersionId, percentage: 100 };
  let staged = null;
  try {
    if (!isOnly(await api.readDeployment("live_version"), liveVersionId)) {throw new StageError("live_version", `Version ${liveVersionId} is not the only live version. Run the release checks again`, { status: 409 });}
    const assetsToken = config.assets?.directory ? await uploadAssets(api, built) : "";
    result.versionId = String((await api.uploadVersion(createVersionUpload({ built, config, assetsToken, message: note, tag: tag.slice(0, 25) }))).id || "");
    if (!result.versionId) {throw new StageError("upload_version", "Cloudflare returned no version ID");}
    if (!promote) {return { ok: true, stage: "uploaded", promoted: false, ...result };}
    if (!isOnly(await api.readDeployment("live_version"), liveVersionId)) {throw new StageError("live_version", "Another deploy went live during this one. Nothing was changed", { status: 409 });}
    staged = await api.deploy("stage", [live, { version_id: result.versionId, percentage: 0 }], note);
    const health = await checkVersion({ healthUrl, scriptName, versionId: result.versionId, commit, attempts, delayMs, fetchImpl });
    if (!health.ok) {throw new StageError("health_check", `The new version did not pass its health check: ${health.seen}`);}
    if ((await api.readDeployment("promote"))?.id !== staged.id) {
      staged = null;
      throw new StageError("promote", "Another deploy replaced this one while it was being checked", { status: 409 });
    }
    const deployment = await api.deploy("promote", [{ version_id: result.versionId, percentage: 100 }], note);
    return { ok: true, stage: "promoted", promoted: true, ...result, deploymentId: deployment.id || null, healthAttempts: health.attempts };
  } catch (error) {
    const failure = { ok: false, stage: error?.stage || "network", promoted: false, ...result, ...error?.details, error: String(error?.message || error) };
    if (!staged) {return failure;}
    try {
      if ((await api.readDeployment("restore"))?.id !== staged.id) {return { ...failure, restored: false, restoreError: "The live deployment changed, so it was left alone" };}
      await api.deploy("restore", [live], `Undo ${note}`.slice(0, 100));
      return { ...failure, restored: true };
    } catch (restoreError) {
      return { ...failure, restored: false, restoreError: String(restoreError?.message || restoreError) };
    }
  }
}
