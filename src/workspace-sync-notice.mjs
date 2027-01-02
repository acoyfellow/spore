import { explainSyncProblem } from "./preview-sync-notice.mjs";

const STORAGE_KEY = "workspace-sync-problem";
const MAX_STATE = 2000;
const MISSING = "The latest push hasn’t reached this workspace";

export function explainWorkspaceSync(state) {
  const text = String(state || "");
  const blocked = /^local_modifications (?:([0-9a-f]{12}) )?(.+)$/s.exec(text);
  if (blocked) {
    const [, commit = "", path] = blocked;
    return {
      title: commit ? `Commit ${commit.slice(0, 7)} hasn’t reached this workspace` : MISSING,
      path,
      reason: `This workspace has its own version of ${path} that the push would replace or delete, so no files here were updated.`,
      advice: `To use the pushed version, save a copy of ${path} somewhere else, delete it here, then try again.`,
    };
  }
  if (!text.startsWith("failed: ")) {return null;}
  const limit = explainSyncProblem(text);
  return limit
    ? { title: MISSING, path: "", ...limit }
    : { title: "The latest push may not have reached this workspace", path: "", reason: "Something went wrong while copying the pushed files here.", advice: "Try again in a moment." };
}

export async function saveSyncProblem(storage, state) {
  const text = String(state || "");
  if (explainWorkspaceSync(text)) {
    await storage.put(STORAGE_KEY, text.slice(0, MAX_STATE));
  } else if (/^(?:synced|current)\b/.test(text)) {
    await storage.delete(STORAGE_KEY);
  }
}

export async function readSyncProblem(storage) {
  return explainWorkspaceSync(await storage.get(STORAGE_KEY));
}
