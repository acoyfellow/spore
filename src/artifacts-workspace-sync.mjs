import { applySyncPlan, readSealedCommit, workspaceFiles } from "./engine-workspace-sync.mjs";
import { isGitOid } from "./git-commit.mjs";
import { PACK_READER_LIMITS, planTreeSync } from "./git-pack-reader.mjs";
import { isUntouchedBlankScaffold } from "./spores/runtime-seed-files.mjs";

const LIMITS = Object.freeze({ ...PACK_READER_LIMITS, files: 1000 });
const HISTORY = 20;
const PARALLEL_READS = 16;
const ATTEMPTS = 3;

function createTreeReader(repo) {
  const seen = new Map();
  return (hash) => {
    if (!seen.has(hash)) {
      seen.set(hash, repo.readTree(hash).then((entries) => {
        if (!Array.isArray(entries)) {throw new Error("Artifacts tree is missing");}
        return entries;
      }));
    }
    return seen.get(hash);
  };
}

async function readTreeFiles(readTree, rootHash, limits) {
  const files = new Map();
  const queue = [{ hash: rootHash, prefix: "" }];
  for (const { hash, prefix } of queue) {
    if (queue.length > limits.files * 4) {throw new Error("Git tree has too many folders");}
    for (const { type, name, hash: entryHash } of await readTree(hash)) {
      if (!name || name === "." || name === ".." || name === ".git" || name.includes("/")) {throw new Error("Git tree has an unsafe name");}
      const path = `${prefix}${name}`;
      if (type === "tree") {queue.push({ hash: entryHash, prefix: `${path}/` });}
      if ((type !== "blob" && type !== "exec") || path.startsWith(".spore/")) {continue;}
      if (files.size >= limits.files) {throw new Error(`This repo has more than ${limits.files.toLocaleString("en-US")} files, the most a workspace holds`);}
      files.set(path, entryHash);
    }
  }
  return { files, skipped: [], bytes: 0 };
}

function createHistoryLookup({ readTree, commits, limits }) {
  const hashes = new Set();
  const waiting = [...commits];
  return async (hash) => {
    while (!hashes.has(hash) && waiting.length > 0) {
      const tree = await readTreeFiles(readTree, waiting.shift().treeHash, limits).catch(() => null);
      for (const found of tree?.files.values() || []) {hashes.add(found);}
    }
    return hashes.has(hash);
  };
}

function isSameWorkspace(before, after) {
  if (before.size !== after.size) {return false;}
  for (const [path, entry] of before) {
    const now = after.get(path);
    if (now?.kind !== entry.kind || now.target !== entry.target || now.data?.length !== entry.data?.length || entry.data?.some((byte, at) => byte !== now.data[at])) {return false;}
  }
  return true;
}

function createBlobReader(repo, limits) {
  const contents = new Map();
  let total = 0;
  const load = async (hash) => {
    const blob = await repo.readBlob(hash);
    if (!blob) {throw new Error("Artifacts file is missing");}
    if (blob.size > limits.fileBytes) {
      contents.set(hash, null);
      return;
    }
    total += blob.size;
    if (total > limits.totalBytes) {throw new Error(`This repo has more than ${Math.floor(limits.totalBytes / 1024 / 1024)} MB of files, the most a workspace holds`);}
    contents.set(hash, new Uint8Array(await blob.arrayBuffer()));
  };
  return async (hashes) => {
    const wanted = [...new Set(hashes)].filter((hash) => !contents.has(hash));
    for (let at = 0; at < wanted.length; at += PARALLEL_READS) {await Promise.all(wanted.slice(at, at + PARALLEL_READS).map(load));}
    return contents;
  };
}

function skipOversized(next, contents) {
  const oversized = [...next.files].filter(([, hash]) => contents.get(hash) === null);
  for (const [path] of oversized) {
    next.files.delete(path);
    next.skipped.push(path);
  }
  return oversized.length > 0;
}

export async function syncArtifactsWorkspace({ repo, branch, boxName, store, enqueue, skipHead = "", limits = LIMITS }) {
  const commits = await repo.log({ ref: branch, limit: HISTORY });
  const head = commits?.[0];
  if (!head?.hash || !head.treeHash) {return { skipped: "empty_repo" };}
  const headOid = String(head.hash);
  if (skipHead === headOid) {return { skipped: "local_modifications" };}
  const readTree = createTreeReader(repo);
  const next = await readTreeFiles(readTree, head.treeHash, limits);
  const readBlobs = createBlobReader(repo, limits);
  const isCommitted = createHistoryLookup({ readTree, commits, limits });
  for (let attempt = 0; attempt < ATTEMPTS;) {
    const before = store.captureMap();
    const current = workspaceFiles(before);
    const sealed = readSealedCommit(store);
    const plan = await planTreeSync({
      current,
      next,
      overwrite: isUntouchedBlankScaffold(current),
      readBase: () => (isGitOid(sealed) ? readTreeFiles(readTree, sealed, limits).catch(() => null) : null),
      isCommitted,
      readBlob: (hash) => hash,
    });
    if (!plan.ok) {return { skipped: plan.skipped, path: plan.path, headOid };}
    const contents = await readBlobs([...plan.writes.values(), ...plan.local.values()].filter(Boolean));
    if (skipOversized(next, contents)) {continue;}
    for (const files of [plan.writes, plan.local]) {
      for (const [path, hash] of files) {files.set(path, hash && contents.get(hash));}
    }
    const out = await enqueue(() => (isSameWorkspace(before, store.captureMap()) ? applySyncPlan({ store, boxName, headOid, before, plan, branch }) : null));
    if (out) {return { ...out, headOid };}
    attempt += 1;
  }
  throw new Error("The workspace kept changing during the sync");
}
