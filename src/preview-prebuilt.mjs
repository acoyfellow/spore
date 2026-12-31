export const PREBUILT_MANIFEST = "preview-prebuilt.json";
export const PREBUILT_PREFIX = "preview-prebuilt/v1/sha256/";
const LIMITS = Object.freeze({ files: 128, bytes: 16 * 1024 * 1024 });
const BUILD_LIMITS = Object.freeze({ files: 16, bytes: 48 * 1024 * 1024 });
const SEED_LIMITS = Object.freeze({ files: 64, fileBytes: 16 * 1024 * 1024, keyLength: 1024 });
const MAX_SECRETS = 16;
const MAX_INPUTS = 1000;
const SHA256 = /^[0-9a-f]{64}$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const SAFE_PATH = /^[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*$/;

export async function sha256Hex(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readManifest(workspace) {
  const raw = workspace.get(PREBUILT_MANIFEST);
  if (!raw) {return null;}
  try {
    return JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
  } catch {
    throw new Error(`Cannot parse ${PREBUILT_MANIFEST}`);
  }
}

export function readScratchSecrets(workspace) {
  const names = readManifest(workspace)?.scratchSecrets ?? [];
  if (!Array.isArray(names) || names.length > MAX_SECRETS || !names.every((name) => typeof name === "string" && IDENTIFIER.test(name))) {
    throw new Error(`${PREBUILT_MANIFEST} has an invalid scratchSecrets list`);
  }
  return names;
}

export function readBucketSeeds(workspace, limits = SEED_LIMITS) {
  const buckets = Object.entries(readManifest(workspace)?.buckets || {});
  const entries = buckets.flatMap(([, files]) => Object.entries(files || {}));
  const isValid = entries.length <= limits.files && entries.every(([key, file]) =>
    key && key.length <= limits.keyLength && SHA256.test(String(file?.sha256)) && Number.isSafeInteger(file.bytes) && file.bytes >= 0 && file.bytes <= limits.fileBytes);
  if (!isValid) {throw new Error(`${PREBUILT_MANIFEST} has an invalid bucket file`);}
  return new Map(buckets.map(([binding, files]) => [binding, Object.entries(files || {}).map(([key, { sha256, bytes }]) => [key, { sha256, size: bytes }])]));
}

export async function readSeedFile(bucket, sha256, range) {
  if (!SHA256.test(String(sha256))) {throw new TypeError("Invalid preview file hash");}
  const object = await bucket?.get(`${PREBUILT_PREFIX}${sha256}`, range ? { range } : undefined);
  if (!object) {throw new Error("The pinned preview file is not stored");}
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (!range && (await sha256Hex(bytes)) !== sha256) {throw new Error("The pinned preview file does not match its sha256");}
  return { bytes, range: object.range };
}

export async function hashSources(files) {
  const paths = [...files.keys()].sort((a, b) => (a < b ? -1 : Number(a > b)));
  const lines = await Promise.all(paths.map(async (path) => {
    const value = files.get(path);
    return `${await sha256Hex(typeof value === "string" ? new TextEncoder().encode(value) : value)}  ${path}\n`;
  }));
  return { sources: lines.join(""), sourcesSha256: await sha256Hex(new TextEncoder().encode(lines.join(""))) };
}

export function readSiteSourcesHash(workspace) {
  return String(readManifest(workspace)?.siteSourcesSha256 || "");
}

export async function findStaleTestFiles(workspace) {
  const entries = Object.entries(readManifest(workspace)?.testFiles || {}).filter(([path]) => !workspace.has(path));
  const checked = await Promise.all(entries.map(async ([path, file]) => {
    const inputs = file?.inputs;
    if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > MAX_INPUTS) {throw new Error(`${PREBUILT_MANIFEST} must list the inputs of ${path}`);}
    const isCurrent = inputs.every((input) => workspace.has(input)) && (await hashSources(new Map(inputs.map((input) => [input, workspace.get(input)])))).sourcesSha256 === file.inputsSha256;
    return isCurrent ? [] : [path];
  }));
  return checked.flat();
}

export function readPrebuiltEntries(workspace, limits = LIMITS, { tests = false, tools = null } = {}) {
  const manifest = readManifest(workspace);
  const entries = Object.entries(tools ? manifest?.buildFiles || {} : { ...manifest?.files, ...(tests ? manifest?.testFiles : {}) }).map(([path, file]) => ({ path, sha256: String(file?.sha256 || ""), bytes: Number(file?.bytes) }));
  const isValid = entries.every(({ path, sha256, bytes }) =>
    SAFE_PATH.test(path) && !path.split("/").some((part) => part === "." || part === "..") && SHA256.test(sha256) && Number.isSafeInteger(bytes) && bytes >= 0);
  if (!isValid) {throw new Error(`${PREBUILT_MANIFEST} has an invalid file entry`);}
  if (entries.length > limits.files || entries.reduce((sum, { bytes }) => sum + bytes, 0) > limits.bytes) {
    throw new Error(`${PREBUILT_MANIFEST} lists too many files or bytes`);
  }
  if (!tools) {return entries.filter(({ path }) => !workspace.has(path));}
  const missing = tools.find((tool) => !entries.some(({ path }) => path === tool));
  if (missing) {throw new Error(`${PREBUILT_MANIFEST} does not pin the build tool ${missing}`);}
  return entries.filter(({ path }) => tools.includes(path));
}

export async function loadPrebuiltFiles(workspace, bucket, options) {
  const entries = readPrebuiltEntries(workspace, options?.tools ? BUILD_LIMITS : LIMITS, options);
  const missing = (path, reason) => new Error(`No such module "${path}": prebuilt file ${reason}`);
  const files = await Promise.all(entries.map(async ({ path, sha256, bytes }) => {
    const object = await bucket?.get(`${PREBUILT_PREFIX}${sha256}`);
    if (!object) {throw missing(path, "is not stored");}
    if (object.size !== bytes) {
      await object.body?.cancel();
      throw missing(path, "has the wrong size");
    }
    const content = new Uint8Array(await object.arrayBuffer());
    if ((await sha256Hex(content)) !== sha256) {throw missing(path, "does not match its sha256");}
    return [path, content];
  }));
  return new Map(files);
}
