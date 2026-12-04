const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HEX_DIGITS = "0123456789abcdef";
const ZERO_OID = "0".repeat(40);
const OBJECT_TYPE_CODES = { commit: 1, tree: 2, blob: 3, tag: 4 };
const DEFAULT_MESSAGE = "Spore workspace snapshot";
const DEFAULT_AUTHOR = "Spore";
const DEFAULT_EMAIL = "spore@spore.local";
const CAPABILITIES = "report-status side-band-64k ofs-delta agent=spore-git/1.0 symref=HEAD:refs/heads/main";

export const PKT_FLUSH = "0000";

export function pktLine(data) {
  if (typeof data === "string") {
    const byteLength = encoder.encode(data).length;
    return hex4(byteLength + 4) + data;
  }
  const bytes = toBytes(data);
  const out = new Uint8Array(bytes.length + 4);
  out.set(encoder.encode(hex4(bytes.length + 4)), 0);
  out.set(bytes, 4);
  return out;
}

export function bytesToHex(bytes) {
  const source = toBytes(bytes);
  let out = "";
  for (let i = 0; i < source.length; i++) {
    out += HEX_DIGITS[source[i] >>> 4] + HEX_DIGITS[source[i] & 0x0f];
  }
  return out;
}

export function hexToBytes(hex) {
  const text = String(hex || "");
  if (text.length % 2 !== 0) throw new Error("hex string must have an even length");
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    const high = HEX_DIGITS.indexOf(text[i * 2].toLowerCase());
    const low = HEX_DIGITS.indexOf(text[i * 2 + 1].toLowerCase());
    if (high < 0 || low < 0) throw new Error(`invalid hex character at offset ${i * 2}`);
    out[i] = (high << 4) | low;
  }
  return out;
}

export async function sha1Bytes(data) {
  const digest = await crypto.subtle.digest("SHA-1", toBytes(data));
  return new Uint8Array(digest);
}

export async function zlibDeflate(bytes) {
  return streamThrough(toBytes(bytes), new CompressionStream("deflate"));
}

export async function zlibInflate(bytes) {
  return streamThrough(toBytes(bytes), new DecompressionStream("deflate"));
}

export async function hashGitObject(type, contentBytes) {
  const name = String(type);
  const content = toBytes(contentBytes);
  const header = encoder.encode(`${name} ${content.length}\u0000`);
  const hashBytes = await sha1Bytes(concatBytes([header, content]));
  return { type: name, content, hash: bytesToHex(hashBytes), hashBytes };
}

export async function buildWorkspaceGitObjects(fileMap, opts = {}) {
  const entries = normalizeFileMap(fileMap);
  const root = createTreeNode();
  for (const entry of entries) {
    insertFile(root, entry.path, entry.content, entry.mode);
  }
  const objects = [];
  const treeOid = await buildTreeObject(root, objects);
  const commit = await buildCommitObject(treeOid, opts);
  objects.push(commit);
  return { headOid: commit.hash, treeOid, commitOid: commit.hash, objects };
}

export async function buildPackfile(objects) {
  const list = Array.isArray(objects) ? objects : [];
  const parts = [encoder.encode("PACK"), uint32(2), uint32(list.length)];
  for (const object of list) {
    const typeCode = OBJECT_TYPE_CODES[object.type];
    if (!typeCode) throw new Error(`unsupported git object type: ${object.type}`);
    const content = toBytes(object.content);
    parts.push(encodeObjectHeader(typeCode, content.length));
    parts.push(await zlibDeflate(content));
  }
  const body = concatBytes(parts);
  const trailer = await sha1Bytes(body);
  return concatBytes([body, trailer]);
}

export async function handleGitInfoRefs(options = {}) {
  const service = String(options.service || "git-upload-pack");
  const entries = normalizeFileMap(options.fileMap);
  let headOid = ZERO_OID;
  if (entries.length > 0) {
    const snapshot = await buildWorkspaceGitObjects(options.fileMap, options);
    headOid = snapshot.headOid;
  }
  const payload =
    pktLine(`# service=${service}\n`) +
    PKT_FLUSH +
    pktLine(`${headOid} refs/heads/main\u0000${CAPABILITIES}\n`) +
    PKT_FLUSH;
  return new Response(payload, {
    status: 200,
    headers: {
      "content-type": `application/x-${service}-advertisement`,
      "cache-control": "no-store",
    },
  });
}

function encodeSideBandPack(pack) {
  const parts = [];
  const maxChunk = 65500;
  for (let offset = 0; offset < pack.length; offset += maxChunk) {
    const slice = pack.subarray(offset, Math.min(pack.length, offset + maxChunk));
    const header = encoder.encode(hex4(slice.length + 5));
    const frame = new Uint8Array(4 + 1 + slice.length);
    frame.set(header, 0);
    frame[4] = 1;
    frame.set(slice, 5);
    parts.push(frame);
  }
  parts.push(encoder.encode(PKT_FLUSH));
  return concatBytes(parts);
}

export async function handleGitUploadPack(options = {}) {
  const snapshot = await buildWorkspaceGitObjects(options.fileMap, options);
  const pack = await buildPackfile(snapshot.objects);
  const reqText = options.requestBody ? decoder.decode(toBytes(options.requestBody)) : "";
  const useSideBand = reqText.includes("side-band-64k") || reqText.includes("side-band");
  const payload = useSideBand ? encodeSideBandPack(pack) : pack;
  const body = concatBytes([encoder.encode(pktLine("NAK\n")), payload]);
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/x-git-upload-pack-result",
      "cache-control": "no-store",
    },
  });
}

export function parsePktLines(input) {
  const bytes = toBytes(input);
  const lines = [];
  let offset = 0;
  let flushed = false;
  while (offset + 4 <= bytes.length) {
    const length = parsePktLength(decoder.decode(bytes.subarray(offset, offset + 4)));
    if (length === 0) {
      offset += 4;
      flushed = true;
      continue;
    }
    if (length === null || length < 4 || offset + length > bytes.length) break;
    const data = bytes.subarray(offset + 4, offset + length);
    lines.push({ length, data, text: decoder.decode(data) });
    offset += length;
  }
  return { lines, flushed, offset, bytesRead: offset };
}

export async function handleGitReceivePack(options = {}) {
  const bytes = toBytes(options.bodyBytes || new Uint8Array(0));
  const parsed = parsePktLines(bytes);
  const refUpdates = [];
  for (const line of parsed.lines) {
    const update = parseRefUpdate(line.text);
    if (update) refUpdates.push(update);
  }
  const packOffset = findPackOffset(bytes, parsed.offset);
  const packBytes = packOffset >= 0 ? bytes.subarray(packOffset) : new Uint8Array(0);
  const packHeader = packOffset >= 0 ? readPackHeader(packBytes) : null;
  const trailingBytes = parsed.offset < bytes.length;
  const packValid = packOffset >= 0 ? packHeader !== null && packHeader.version === 2 : !trailingBytes;
  const ok = refUpdates.length > 0 && packValid;
  const refs = refUpdates.length > 0 ? refUpdates.map((update) => update.ref) : ["refs/heads/main"];
  let responseText = pktLine("unpack ok\n");
  for (const ref of refs) responseText += pktLine(`ok ${ref}\n`);
  responseText += PKT_FLUSH;
  return {
    ok,
    refUpdates,
    packOffset,
    packBytes,
    packHeader,
    packValid,
    responseText,
    responseBytes: encoder.encode(responseText),
  };
}

function hex4(value) {
  return value.toString(16).padStart(4, "0");
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return encoder.encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError("expected a string, ArrayBuffer, or Uint8Array");
}

function concatBytes(parts) {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function uint32(value) {
  const n = value >>> 0;
  return Uint8Array.of((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

function readUint32(bytes, offset) {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  );
}

async function streamThrough(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function normalizeFileMap(fileMap) {
  const entries = [];
  if (fileMap instanceof Map) {
    for (const [path, content] of fileMap) {
      entries.push(toFileEntry(path, content));
    }
    return entries;
  }
  if (fileMap && typeof fileMap === "object") {
    for (const path of Object.keys(fileMap)) {
      entries.push(toFileEntry(path, fileMap[path]));
    }
  }
  return entries;
}

function toFileEntry(path, content) {
  const segments = splitPath(path);
  return { path: segments.join("/"), segments, content: toBytes(content), mode: "100644" };
}

function splitPath(path) {
  const segments = [];
  for (const raw of String(path).split("/")) {
    const segment = raw.trim();
    if (!segment || segment === ".") continue;
    if (segment === "..") throw new Error(`invalid workspace path: ${path}`);
    if (segment.includes("\u0000")) throw new Error(`invalid workspace path: ${path}`);
    segments.push(segment);
  }
  if (segments.length === 0) throw new Error(`empty workspace path: ${path}`);
  return segments;
}

function createTreeNode() {
  return { files: new Map(), dirs: new Map() };
}

function insertFile(root, path, content, mode) {
  const segments = splitPath(path);
  const name = segments[segments.length - 1];
  let node = root;
  for (const segment of segments.slice(0, -1)) {
    if (!node.dirs.has(segment)) node.dirs.set(segment, createTreeNode());
    node = node.dirs.get(segment);
  }
  if (node.dirs.has(name)) throw new Error(`path is both a file and a directory: ${path}`);
  node.files.set(name, { content, mode });
}

async function buildTreeObject(node, objects) {
  const entries = [];
  for (const [name, file] of node.files) {
    const blob = await hashGitObject("blob", file.content);
    objects.push(blob);
    entries.push({ mode: file.mode, name, isDir: false, hashBytes: blob.hashBytes });
  }
  for (const [name, child] of node.dirs) {
    const childOid = await buildTreeObject(child, objects);
    entries.push({ mode: "40000", name, isDir: true, hashBytes: hexToBytes(childOid) });
  }
  entries.sort(compareTreeEntries);
  const parts = [];
  for (const entry of entries) {
    parts.push(encoder.encode(`${entry.mode} ${entry.name}\u0000`));
    parts.push(entry.hashBytes);
  }
  const tree = await hashGitObject("tree", concatBytes(parts));
  objects.push(tree);
  return tree.hash;
}

function compareTreeEntries(left, right) {
  return compareBytes(
    encoder.encode(left.isDir ? `${left.name}/` : left.name),
    encoder.encode(right.isDir ? `${right.name}/` : right.name),
  );
}

function compareBytes(left, right) {
  const limit = Math.min(left.length, right.length);
  for (let i = 0; i < limit; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

async function buildCommitObject(treeOid, opts) {
  const identity = resolveIdentity(opts);
  const timestamp = resolveTimestamp(opts);
  const message = resolveMessage(opts);
  const lines = [
    `tree ${treeOid}`,
    `author ${identity} ${timestamp} +0000`,
    `committer ${identity} ${timestamp} +0000`,
    "",
    message.endsWith("\n") ? message : `${message}\n`,
  ];
  return hashGitObject("commit", encoder.encode(lines.join("\n")));
}

function resolveIdentity(opts) {
  const author = String(opts.author || DEFAULT_AUTHOR);
  const email = String(opts.email || DEFAULT_EMAIL);
  return `${author} <${email}>`;
}

function resolveTimestamp(opts) {
  const value = Number(opts.timestamp);
  if (Number.isFinite(value)) return Math.floor(value);
  return Math.floor(Date.now() / 1000);
}

function resolveMessage(opts) {
  const message = opts.message === undefined ? DEFAULT_MESSAGE : String(opts.message);
  return message.length > 0 ? message : DEFAULT_MESSAGE;
}

function encodeObjectHeader(typeCode, size) {
  const out = [];
  let remaining = size;
  let byte = (typeCode << 4) | (remaining & 0x0f);
  remaining = Math.floor(remaining / 16);
  while (remaining > 0) {
    out.push(byte | 0x80);
    byte = remaining & 0x7f;
    remaining = Math.floor(remaining / 128);
  }
  out.push(byte);
  return Uint8Array.from(out);
}

function parsePktLength(header) {
  let value = 0;
  for (const char of header.toLowerCase()) {
    const digit = HEX_DIGITS.indexOf(char);
    if (digit < 0) return null;
    value = value * 16 + digit;
  }
  return value;
}

function isOid(value) {
  if (typeof value !== "string" || value.length !== 40) return false;
  for (const char of value.toLowerCase()) {
    if (HEX_DIGITS.indexOf(char) < 0) return false;
  }
  return true;
}

function parseRefUpdate(text) {
  if (typeof text !== "string" || text.length === 0) return null;
  const [refspec, ...rest] = text.split("\u0000");
  const tokens = refspec.trim().split(" ").filter((token) => token.length > 0);
  if (tokens.length < 3) return null;
  const [oldOid, newOid, ref] = tokens;
  if (!isOid(oldOid) || !isOid(newOid) || !ref.startsWith("refs/")) return null;
  return { oldOid, newOid, ref, capabilities: rest.join("\u0000").trim() };
}

function findPackOffset(bytes, start) {
  for (let offset = Math.max(0, start); offset + 4 <= bytes.length; offset++) {
    if (
      bytes[offset] === 0x50 &&
      bytes[offset + 1] === 0x41 &&
      bytes[offset + 2] === 0x43 &&
      bytes[offset + 3] === 0x4b
    ) {
      return offset;
    }
  }
  return -1;
}

function readPackHeader(packBytes) {
  if (packBytes.length < 12) return null;
  if (
    packBytes[0] !== 0x50 ||
    packBytes[1] !== 0x41 ||
    packBytes[2] !== 0x43 ||
    packBytes[3] !== 0x4b
  ) {
    return null;
  }
  return { version: readUint32(packBytes, 4), count: readUint32(packBytes, 8) };
}
