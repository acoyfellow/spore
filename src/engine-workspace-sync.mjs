import { fetchGitEnginePackStream, getGitEngineRepoStatus } from "./git-engine.mjs";
import { isGitOid } from "./git-commit.mjs";
import { indexPack, planWorkspaceSync } from "./git-pack-reader.mjs";
import { sealCommitImprint } from "./imprint.mjs";
import { isUntouchedBlankScaffold } from "./spores/runtime-seed-files.mjs";

const SEAL_PATH = "/.spore/imprint-seal.json";
const COW_PATH = "/.spore/cow-base.json";
const MAX_LINE_INDEX_BYTES = 512 * 1024;

function readSealedCommit(store) {
  const bytes = store.readFile(SEAL_PATH);
  if (!bytes) {return "";}
  try {
    return String(JSON.parse(new TextDecoder().decode(bytes))?.commitOid || "");
  } catch {
    return "";
  }
}

function workspaceFiles(entries) {
  const files = new Map();
  for (const [path, entry] of entries) {
    const clean = String(path || "").replace(/^\/+/, "");
    if (entry.kind === "file" && clean && !clean.startsWith(".spore/")) {files.set(clean, entry.data);}
  }
  return files;
}

async function applyTree({ store, boxName, index, headOid }) {
  const before = store.captureMap();
  const current = workspaceFiles(before);
  const plan = await planWorkspaceSync({ index, commitOid: headOid, current, overwrite: isUntouchedBlankScaffold(current) });
  if (!plan.ok) {return { skipped: plan.skipped };}
  for (const path of plan.deletes) {store.deletePath(`/${path}`);}
  for (const [path, content] of plan.writes) {
    if (before.get(`/${path}`)?.kind === "dir") {store.deletePath(`/${path}`);}
    store.putFile(`/${path}`, content);
  }
  const seal = await sealCommitImprint({
    boxName,
    commitOid: headOid,
    fileMap: workspaceFiles(store.captureMap()),
    withLines: plan.bytes < MAX_LINE_INDEX_BYTES,
  });
  store.putFile(SEAL_PATH, new TextEncoder().encode(JSON.stringify(seal)));
  store.commitStep("git_sync", "main", "ALLOW", before);
  return {
    written: plan.writes.size,
    deleted: plan.deletes.length,
    unchanged: plan.unchanged,
    oversized: plan.oversized.length,
    sealHash: seal.sealHash,
  };
}

export function createEngineWorkspaceSync({ env, boxName, store, enqueue, onChanged }) {
  let running = null;
  let tried = "";

  const run = async (onlyNew) => {
    const startedAt = Date.now();
    if (store.readFile(COW_PATH)) {return { skipped: "branch_overlay" };}
    const status = await getGitEngineRepoStatus(env, boxName);
    const headOid = String(status.headOid || "").toLowerCase();
    if (!status.exists || !isGitOid(headOid)) {return { skipped: "no_engine_head" };}
    if (onlyNew && tried === headOid) {return { skipped: "already_tried", headOid };}
    if (readSealedCommit(store) === headOid) {return { skipped: "current", headOid };}
    const pack = await fetchGitEnginePackStream(env, boxName, headOid);
    tried = headOid;
    const index = await indexPack(pack);
    const out = await enqueue(async () => {
      const applied = await applyTree({ store, boxName, index, headOid });
      if (!applied.skipped) {await onChanged();}
      return applied;
    });
    return { ...out, headOid, elapsedMs: Date.now() - startedAt };
  };

  const start = (onlyNew) => {
    const task = run(onlyNew).finally(() => {
      if (running === task) {running = null;}
    });
    running = task;
    return task;
  };

  return async ({ onlyNew = false } = {}) => {
    if (!running) {return start(onlyNew);}
    if (onlyNew) {return running;}
    while (running) {await running.catch(() => null);}
    return start(false);
  };
}
