const encoder = new TextEncoder();

async function sha256Hex(input) {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toText(content) {
  return typeof content === "string" ? content : new TextDecoder().decode(content);
}

function normalizePath(raw) {
  const path = String(raw);
  if (path.includes("\0")) {
    throw new RangeError("imprint: NUL byte in path");
  }
  const segments = path.replaceAll("\\", "/").split("/").filter((part) => part !== "" && part !== ".");
  if (segments.length === 0) {
    throw new RangeError("imprint: empty path");
  }
  for (const segment of segments) {
    if (segment === ".." || segment.toLowerCase() === "%2e%2e") {
      throw new RangeError("imprint: path traversal rejected");
    }
  }
  return segments.join("/");
}

function entriesOf(fileMap) {
  const source = fileMap instanceof Map ? [...fileMap.entries()] : Object.entries(fileMap ?? {});
  const normalized = new Map();
  for (const [path, content] of source) {
    normalized.set(normalizePath(path), toText(content));
  }
  return [...normalized.entries()].sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
}

async function hashFiles(entries) {
  const files = [];
  for (const [path, text] of entries) {
    files.push({
      path,
      sha256: await sha256Hex(text),
      lines: text === "" ? 0 : text.split("\n").length,
      bytes: encoder.encode(text).length,
    });
  }
  return files;
}

async function rootHash(commitOid, files) {
  const manifest = files.map((file) => `${file.path}\0${file.sha256}`).join("\n");
  return sha256Hex(`imprint-v1\n${commitOid}\n${manifest}`);
}

export async function sealCommitImprint({ boxName, commitOid, fileMap }) {
  const entries = entriesOf(fileMap);
  const files = await hashFiles(entries);
  const sealHash = await rootHash(String(commitOid), files);
  const lineIndex = [];
  for (const [path, text] of entries) {
    const sha = files.find((file) => file.path === path).sha256;
    text.split("\n").forEach((line, index) => {
      if (line.trim() !== "") {
        lineIndex.push({ path, line: index + 1, text: line, fileSha256: sha });
      }
    });
  }
  return {
    ok: true,
    boxName,
    commitOid,
    sealHash,
    fileCount: files.length,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files,
    lineIndex,
  };
}

export async function verifyImprintSeal(seal, fileMap) {
  let entries;
  try {
    entries = entriesOf(fileMap);
  } catch {
    return { ok: false, driftedPaths: ["<invalid-path>"] };
  }
  const current = await hashFiles(entries);
  const sealed = new Map((seal?.files ?? []).map((file) => [file.path, file.sha256]));
  const now = new Map(current.map((file) => [file.path, file.sha256]));
  const drifted = new Set();
  for (const [path, sha] of now) {
    if (sealed.get(path) !== sha) {
      drifted.add(path);
    }
  }
  for (const path of sealed.keys()) {
    if (!now.has(path)) {
      drifted.add(path);
    }
  }
  const recomputed = await rootHash(String(seal?.commitOid), current);
  if (drifted.size === 0 && recomputed === seal?.sealHash) {
    return { ok: true, driftedPaths: [], sealHash: recomputed };
  }
  if (drifted.size === 0) {
    drifted.add("<seal>");
  }
  return { ok: false, driftedPaths: [...drifted].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
}

function tokenize(question) {
  return [...new Set(String(question ?? "").toLowerCase().match(/[a-z0-9_]{2,}/g) ?? [])];
}

export function askSealedImprint(seal, question) {
  const tokens = tokenize(question);
  const scored = [];
  for (const entry of seal?.lineIndex ?? []) {
    const words = new Set(entry.text.toLowerCase().match(/[a-z0-9_]{2,}/g) ?? []);
    const score = tokens.filter((token) => words.has(token)).length;
    if (score > 0) {
      scored.push({ score, entry });
    }
  }
  scored.sort((a, b) => b.score - a.score || (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : a.entry.line - b.entry.line));
  const citations = scored.slice(0, 5).map(({ entry }) => ({
    path: entry.path,
    line: entry.line,
    text: entry.text,
    fileSha256: entry.fileSha256,
  }));
  if (citations.length === 0) {
    return { ok: true, grounded: false, sealHash: seal?.sealHash, answer: "", citations: [] };
  }
  const answer = citations.map((item) => `${item.path}:${item.line} ${item.text.trim()}`).join("\n");
  return { ok: true, grounded: true, sealHash: seal.sealHash, answer, citations };
}

export const IMPRINT_DO_PATH = ".spore/imprint.json";

export async function verifyCommitImprint(seal) {
  if (!seal || typeof seal !== "object" || !Array.isArray(seal.files) || !Array.isArray(seal.lineIndex)) {
    return { ok: false };
  }
  if (typeof seal.sealHash !== "string" || seal.commitOid === undefined || seal.commitOid === null) {
    return { ok: false };
  }
  const shaByPath = new Map();
  for (const file of seal.files) {
    if (!file || typeof file.path !== "string" || typeof file.sha256 !== "string") {
      return { ok: false };
    }
    shaByPath.set(file.path, file.sha256);
  }
  for (const entry of seal.lineIndex) {
    if (!entry || shaByPath.get(entry.path) !== entry.fileSha256 || typeof entry.text !== "string") {
      return { ok: false };
    }
  }
  const recomputed = await rootHash(String(seal.commitOid), seal.files);
  return recomputed === seal.sealHash ? { ok: true, sealHash: recomputed } : { ok: false };
}

function imprintUrl(box) {
  return `https:${String.fromCharCode(47, 47)}spore.internal/files/${IMPRINT_DO_PATH}?box=${encodeURIComponent(box)}`;
}

export async function persistImprintSeal(env, box, seal) {
  if (!env?.SPORE) {
    return { ok: false, error: "env.SPORE missing" };
  }
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(
      new Request(imprintUrl(box), {
        method: "PUT",
        body: JSON.stringify({ seal, savedAt: Date.now() }),
      }),
    );
    if (!res.ok) {
      return { ok: false, error: `PUT failed: ${res.status}` };
    }
    return {
      ok: true,
      path: IMPRINT_DO_PATH,
      commitOid: seal.commitOid,
      manifestHash: seal.manifestHash ?? seal.sealHash,
    };
  } catch (cause) {
    return { ok: false, error: String(cause?.message ?? cause) };
  }
}

export async function loadImprintSeal(env, box) {
  if (!env?.SPORE) {
    return null;
  }
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(new Request(imprintUrl(box)));
    if (!res.ok) {
      return null;
    }
    const saved = await res.json().catch(() => null);
    if (!saved?.seal) {
      return null;
    }
    const verdict = await verifyCommitImprint(saved.seal);
    if (!verdict.ok) {
      return null;
    }
    return { ok: true, seal: saved.seal, savedAt: saved.savedAt };
  } catch {
    return null;
  }
}
