export const PREBUILT_MANIFEST = "preview-prebuilt.json";
export const PREBUILT_PREFIX = "preview-prebuilt/v1/sha256/";
const LIMITS = Object.freeze({ files: 128, bytes: 16 * 1024 * 1024 });
const SAFE_PATH = /^[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*$/;

export async function sha256Hex(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function readPrebuiltEntries(workspace, limits = LIMITS) {
  const raw = workspace.get(PREBUILT_MANIFEST);
  if (!raw) {return [];}
  let manifest;
  try {
    manifest = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
  } catch {
    throw new Error(`Cannot parse ${PREBUILT_MANIFEST}`);
  }
  const entries = Object.entries(manifest?.files || {}).map(([path, file]) => ({ path, sha256: String(file?.sha256 || ""), bytes: Number(file?.bytes) }));
  const isValid = entries.every(({ path, sha256, bytes }) =>
    SAFE_PATH.test(path) && !path.split("/").some((part) => part === "." || part === "..") && /^[0-9a-f]{64}$/.test(sha256) && Number.isSafeInteger(bytes) && bytes >= 0);
  if (!isValid) {throw new Error(`${PREBUILT_MANIFEST} has an invalid file entry`);}
  if (entries.length > limits.files || entries.reduce((sum, { bytes }) => sum + bytes, 0) > limits.bytes) {
    throw new Error(`${PREBUILT_MANIFEST} lists too many files or bytes`);
  }
  return entries.filter(({ path }) => !workspace.has(path));
}

export async function loadPrebuiltFiles(workspace, bucket) {
  const entries = readPrebuiltEntries(workspace);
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
