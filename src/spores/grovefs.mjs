const SLASH = String.fromCharCode(47);
const INTERNAL_ORIGIN = `https:${SLASH}${SLASH}spore.internal`;
const ENC = new TextEncoder();
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;

export const GROVE_MAIN_FILES = {
  "app/main.js": [
    "export function boot(config) {",
    "  const mode = config.mode || \"safe\";",
    "  return { ok: true, mode, box: config.box || \"main\" };",
    "}",
  ].join("\n"),
  "app/config.json": JSON.stringify({ mode: "safe", box: "main", region: "wasm-do", ramMiB: 64 }, null, 2),
  "docs/README.md": [
    "# GroveFS Workspace",
    "",
    "Content-addressed blobs plus a per-branch tree ledger.",
    "Forking a branch copies zero blob bytes.",
  ].join("\n"),
  "tests/spec.js": [
    "import { boot } from \"../app/main.js\";",
    "const out = boot({ mode: \"safe\", box: \"main\" });",
    "if (out.ok !== true) throw new Error(\"boot failed\");",
  ].join("\n"),
};

export const GROVE_BRANCH_A_SCRIPT = [
  "cat > /workspace/app/main.js <<'GROVE_EOF'",
  "export function boot(config) {",
  "  const mode = config.mode || \"turbo\";",
  "  const slots = [1, 2, 3].map((n) => n * (config.multiplier || 7));",
  "  return { ok: true, mode, slots, box: config.box || \"branch-a\" };",
  "}",
  "GROVE_EOF",
  "cat > /workspace/docs/GRAFT.md <<'GROVE_EOF'",
  "# branch-a graft note",
  "",
  "This file only exists on branch-a until the ledger graft runs.",
  "GROVE_EOF",
  "sed -i 's/\"safe\"/\"turbo\"/' /workspace/app/config.json",
  "echo BRANCH_A_MUTATED",
].join("\n");

export const GROVE_BRANCH_B_SCRIPT = [
  "cat > /workspace/tests/spec.js <<'GROVE_EOF'",
  "import { boot } from \"../app/main.js\";",
  "const out = boot({ mode: \"strict\", box: \"branch-b\" });",
  "if (out.mode !== \"strict\") throw new Error(\"strict mode missing\");",
  "GROVE_EOF",
  "echo BRANCH_B_MUTATED",
].join("\n");

export function fnv1a64Hex(input) {
  const bytes = typeof input === "string" ? ENC.encode(input) : input;
  let hash = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV_PRIME) & MASK64;
  }
  return hash.toString(16).padStart(16, "0");
}

export function toBlobBytes(content) {
  if (typeof content === "string") return ENC.encode(content);
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  if (ArrayBuffer.isView(content)) return new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  throw new TypeError("blob content must be a string or bytes");
}

function bytesEqual(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

function decodeText(bytes) {
  return new TextDecoder().decode(bytes);
}

export class GroveLedger {
  constructor(options = {}) {
    this.blobs = new Map();
    this.branches = new Map();
    this.commits = new Map();
    this.forks = [];
    this.seq = 0;
    this.now = options.now ?? (() => Date.now());
  }

  putBlob(content) {
    const bytes = toBlobBytes(content);
    const base = fnv1a64Hex(bytes);
    let key = base;
    let suffix = 0;
    while (this.blobs.has(key)) {
      const existing = this.blobs.get(key);
      if (bytesEqual(existing.bytes, bytes)) {
        existing.refs += 1;
        return key;
      }
      suffix += 1;
      key = `${base}-${suffix}`;
    }
    this.blobs.set(key, { hash: key, bytes: bytes.slice(), size: bytes.byteLength, refs: 1, createdAt: this.now() });
    return key;
  }

  readBlob(hash) {
    const entry = this.blobs.get(String(hash));
    return entry ? entry.bytes.slice() : null;
  }

  readBlobText(hash) {
    const bytes = this.readBlob(hash);
    return bytes ? decodeText(bytes) : null;
  }

  hasBlob(hash) {
    return this.blobs.has(String(hash));
  }

  resolveEntry(value) {
    if (value && typeof value === "object" && !(value instanceof Uint8Array) && !ArrayBuffer.isView(value)) {
      const hash = String(value.blob || "");
      if (!this.blobs.has(hash)) throw new Error(`unknown blob ${hash}`);
      return hash;
    }
    return this.putBlob(value);
  }

  treeDigest(tree) {
    const canonical = [...tree.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, hash]) => `${path}\u0000${hash}`)
      .join("\n");
    return fnv1a64Hex(canonical);
  }

  commitHashes(branch, tree, parentCommit = null) {
    const name = String(branch);
    const commit = this.treeDigest(tree);
    this.seq += 1;
    const record = {
      branch: name,
      commit,
      parent: parentCommit,
      seq: this.seq,
      files: tree.size,
      tree: new Map(tree),
      createdAt: this.now(),
    };
    this.branches.set(name, record);
    if (!this.commits.has(commit)) this.commits.set(commit, record);
    return record;
  }

  commitTree(branch, fileMap) {
    const name = String(branch);
    const previous = this.branches.get(name);
    const entries = fileMap instanceof Map ? [...fileMap.entries()] : Object.entries(fileMap || {});
    const tree = new Map();
    for (const [path, value] of entries) tree.set(String(path).replace(/^\/+/, ""), this.resolveEntry(value));
    const record = this.commitHashes(name, tree, previous ? previous.commit : null);
    return {
      branch: record.branch,
      commit: record.commit,
      parent: record.parent,
      seq: record.seq,
      files: record.files,
      zeroCopy: previous ? previous.commit === record.commit : false,
    };
  }

  head(branch) {
    return this.branches.get(String(branch)) || null;
  }

  treeOf(branch) {
    const head = this.head(branch);
    if (!head) throw new Error(`unknown branch ${branch}`);
    return new Map(head.tree);
  }

  branchNames() {
    return [...this.branches.keys()];
  }

  forkBranch(fromBranch, toBranch) {
    const source = this.head(fromBranch);
    if (!source) throw new Error(`unknown branch ${fromBranch}`);
    const target = String(toBranch);
    if (this.branches.has(target)) throw new Error(`branch ${target} already exists`);
    this.seq += 1;
    const record = {
      branch: target,
      commit: source.commit,
      parent: source.commit,
      seq: this.seq,
      files: source.tree.size,
      tree: new Map(source.tree),
      forkedFrom: String(fromBranch),
      createdAt: this.now(),
    };
    this.branches.set(target, record);
    this.forks.push({ from: String(fromBranch), to: target, commit: source.commit, blobsCopied: 0 });
    return {
      branch: target,
      forkedFrom: String(fromBranch),
      commit: source.commit,
      files: record.files,
      blobsCopied: 0,
      blobsShared: new Set(source.tree.values()).size,
    };
  }

  diffBranches(baseBranch, headBranch) {
    const base = this.treeOf(baseBranch);
    const head = this.treeOf(headBranch);
    const added = [];
    const modified = [];
    const removed = [];
    for (const [path, hash] of head) {
      if (!base.has(path)) added.push(path);
      else if (base.get(path) !== hash) modified.push(path);
    }
    for (const path of base.keys()) if (!head.has(path)) removed.push(path);
    const sort = (list) => list.sort();
    return {
      base: String(baseBranch),
      head: String(headBranch),
      added: sort(added),
      modified: sort(modified),
      removed: sort(removed),
      counts: { added: added.length, modified: modified.length, removed: removed.length },
      baseCommit: this.head(baseBranch)?.commit ?? null,
      headCommit: this.head(headBranch)?.commit ?? null,
    };
  }

  ledgerStats() {
    const unique = new Set();
    let totalRefs = 0;
    let referencedBytes = 0;
    for (const branch of this.branches.values()) {
      for (const hash of branch.tree.values()) {
        unique.add(hash);
        totalRefs += 1;
        referencedBytes += this.blobs.get(hash)?.size ?? 0;
      }
    }
    const blobBytes = [...unique].reduce((sum, hash) => sum + (this.blobs.get(hash)?.size ?? 0), 0);
    return {
      uniqueBlobs: unique.size,
      totalRefs,
      dedupeRatio: totalRefs > 0 ? Number((1 - unique.size / totalRefs).toFixed(4)) : 0,
      blobBytes,
      referencedBytes,
      savedBytes: Math.max(0, referencedBytes - blobBytes),
      branchCount: this.branches.size,
    };
  }

  graftBranch(fromBranch, intoBranch) {
    const source = this.treeOf(fromBranch);
    const target = this.treeOf(intoBranch);
    const diff = this.diffBranches(intoBranch, fromBranch);
    const merged = new Map(target);
    for (const path of diff.added) merged.set(path, source.get(path));
    for (const path of diff.modified) merged.set(path, source.get(path));
    for (const path of diff.removed) merged.delete(path);
    const previous = this.head(intoBranch);
    const record = this.commitHashes(String(intoBranch), merged, previous ? previous.commit : null);
    const stats = this.ledgerStats();
    return {
      branch: record.branch,
      from: String(fromBranch),
      commit: record.commit,
      graftedCommit: record.commit,
      parent: record.parent,
      diff,
      applied: {
        added: diff.added.length,
        modified: diff.modified.length,
        removed: diff.removed.length,
      },
      dedupeStats: {
        uniqueBlobs: stats.uniqueBlobs,
        totalRefs: stats.totalRefs,
        dedupeRatio: stats.dedupeRatio,
        blobBytes: stats.blobBytes,
        referencedBytes: stats.referencedBytes,
        savedBytes: stats.savedBytes,
      },
    };
  }

  exportLedger() {
    return {
      blobs: [...this.blobs.values()].map((blob) => ({ hash: blob.hash, size: blob.size, refs: blob.refs })),
      branches: [...this.branches.values()].map((branch) => ({
        branch: branch.branch,
        commit: branch.commit,
        parent: branch.parent,
        files: branch.files,
        forkedFrom: branch.forkedFrom ?? null,
        tree: [...branch.tree.entries()],
      })),
      forks: [...this.forks],
      stats: this.ledgerStats(),
    };
  }
}

function internalUrl(box, path) {
  return `${INTERNAL_ORIGIN}${path}?box=${encodeURIComponent(box)}`;
}

function stubFor(env, box) {
  return env.SPORE.get(env.SPORE.idFromName(box));
}

function branchBox(baseBox, tag) {
  return `${baseBox}-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

async function resetBox(env, box) {
  const stub = stubFor(env, box);
  await stub.fetch(new Request(`${internalUrl(box, "/reset")}&wipe=1`, { method: "POST" })).catch(() => null);
  return stub;
}

async function writeFiles(stub, box, fileMap) {
  const paths = Object.keys(fileMap);
  await Promise.all(
    paths.map((path) =>
      stub
        .fetch(new Request(internalUrl(box, `/files/${path}`), { method: "PUT", body: fileMap[path] }))
        .then((res) => res.json())
        .catch(() => ({ ok: false }))
    )
  );
  return paths.length;
}

async function readFiles(stub, box, paths) {
  const out = {};
  await Promise.all(
    paths.map(async (path) => {
      const res = await stub.fetch(new Request(internalUrl(box, `/files/${path}`))).catch(() => null);
      if (!res || !res.ok) return;
      out[path] = await res.text();
    })
  );
  return out;
}

async function exportWorkspace(stub, box) {
  const res = await stub.fetch(new Request(internalUrl(box, "/_export"))).catch(() => null);
  if (!res || !res.ok) return { entries: [] };
  return res.json().catch(() => ({ entries: [] }));
}

async function importWorkspace(stub, box, bundle, source) {
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/_import"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bundle, source }),
      })
    )
    .catch(() => null);
  if (!res || !res.ok) return { ok: false };
  return res.json().catch(() => ({ ok: false }));
}

async function execIn(stub, box, cmd) {
  const started = Date.now();
  const res = await stub
    .fetch(
      new Request(internalUrl(box, "/exec"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd, cwd: "/workspace" }),
      })
    )
    .then((r) => r.json())
    .catch((err) => ({ exitCode: -1, stdout: "", stderr: String(err) }));
  return {
    box,
    code: Number(res?.exitCode ?? res?.code ?? -1),
    stdout: String(res?.stdout || "").trim(),
    stderr: String(res?.stderr || "").trim(),
    execMs: Date.now() - started,
  };
}

export async function runGroveFsLab({ env, box = "lab-grove" } = {}) {
  const started = Date.now();
  const ledger = new GroveLedger();
  const mainBox = branchBox(box, "main");
  const branchABox = branchBox(box, "a");
  const branchBBox = branchBox(box, "b");

  const mainStub = await resetBox(env, mainBox);
  await writeFiles(mainStub, mainBox, GROVE_MAIN_FILES);
  const mainCommit = ledger.commitTree("main", GROVE_MAIN_FILES);

  const bundle = await exportWorkspace(mainStub, mainBox);
  const forkA = ledger.forkBranch("main", "branch-a");
  const forkB = ledger.forkBranch("main", "branch-b");

  const [branchAStub, branchBStub] = await Promise.all([resetBox(env, branchABox), resetBox(env, branchBBox)]);
  await Promise.all([
    importWorkspace(branchAStub, branchABox, bundle, mainBox),
    importWorkspace(branchBStub, branchBBox, bundle, mainBox),
  ]);

  const [runA, runB] = await Promise.all([
    execIn(branchAStub, branchABox, GROVE_BRANCH_A_SCRIPT),
    execIn(branchBStub, branchBBox, GROVE_BRANCH_B_SCRIPT),
  ]);

  const branchPaths = [...new Set([...Object.keys(GROVE_MAIN_FILES), "docs/GRAFT.md"])];
  const [filesA, filesB] = await Promise.all([
    readFiles(branchAStub, branchABox, branchPaths),
    readFiles(branchBStub, branchBBox, branchPaths),
  ]);

  const commitA = ledger.commitTree("branch-a", filesA);
  const commitB = ledger.commitTree("branch-b", filesB);
  const diff = ledger.diffBranches("main", "branch-a");
  const graft = ledger.graftBranch("branch-a", "main");

  await writeFiles(mainStub, mainBox, filesA);
  const mainPaths = Object.keys(filesA);
  const materialized = await readFiles(mainStub, mainBox, mainPaths);

  const graftedCommit = graft.graftedCommit;
  const materializedMatch = mainPaths.every((path) => materialized[path] === filesA[path]);

  return {
    ok:
      runA.code === 0 &&
      runB.code === 0 &&
      diff.counts.added + diff.counts.modified + diff.counts.removed > 0 &&
      graftedCommit === commitA.commit &&
      materializedMatch,
    box,
    boxes: { main: mainBox, branchA: branchABox, branchB: branchBBox },
    mainCommit: mainCommit.commit,
    diff,
    graftedCommit,
    graftApplied: graft.applied,
    dedupeStats: graft.dedupeStats,
    branches: ledger.exportLedger().branches.map((branch) => ({
      branch: branch.branch,
      commit: branch.commit,
      parent: branch.parent,
      files: branch.files,
      forkedFrom: branch.forkedFrom,
    })),
    forks: [
      { branch: forkA.branch, from: forkA.forkedFrom, blobsCopied: forkA.blobsCopied, blobsShared: forkA.blobsShared },
      { branch: forkB.branch, from: forkB.forkedFrom, blobsCopied: forkB.blobsCopied, blobsShared: forkB.blobsShared },
    ],
    branchA: { commit: commitA.commit, files: commitA.files, code: runA.code, stdout: runA.stdout, execMs: runA.execMs },
    branchB: { commit: commitB.commit, files: commitB.files, code: runB.code, stdout: runB.stdout, execMs: runB.execMs },
    materializedFiles: mainPaths,
    materializedMatch,
    ledgerStats: ledger.ledgerStats(),
    wallMs: Date.now() - started,
    zeroContainers: true,
  };
}
