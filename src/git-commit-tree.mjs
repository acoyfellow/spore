import { PACK_READER_LIMITS, parseTree } from "./git-pack-reader.mjs";

const EXECUTABLE = "100755";
const MAX_TREE_ENTRIES = 100_000;

export function createObjectReader(objects) {
  const byOid = new Map(Array.from(objects, (object) => [object.hash, object]));
  const stat = (oid) => {
    const object = byOid.get(oid);
    return object ? { type: object.type, length: object.content.length } : null;
  };
  return { stat, oids: () => [...byOid.keys()], read: async (oid) => byOid.get(oid) || null };
}

async function readParentEntries(reader, commitOid) {
  const commit = await reader.read(commitOid);
  const root = commit?.type === "commit" && /^tree ([0-9a-f]{40})\n/.exec(new TextDecoder().decode(commit.content.subarray(0, 64)))?.[1];
  if (!root) {throw new Error("the parent commit is missing");}
  const entries = new Map();
  const queue = [{ oid: root, prefix: "" }];
  for (const { oid, prefix } of queue) {
    const tree = await reader.read(oid);
    if (tree?.type !== "tree") {throw new Error("a folder of the parent commit is missing");}
    for (const { mode, name, oid: entryOid } of parseTree(tree.content)) {
      if (mode === "40000") {queue.push({ oid: entryOid, prefix: `${prefix}${name}/` });}
      else {entries.set(`${prefix}${name}`, { mode, oid: entryOid });}
    }
    if (queue.length + entries.size > MAX_TREE_ENTRIES) {throw new Error("the parent commit has too many files");}
  }
  return entries;
}

const parentFolders = (path) => path.split("/").slice(1).map((_, at) => path.split("/").slice(0, at + 1).join("/"));

export async function compareWithParent({ reader, parentSha, paths, fileBytes = PACK_READER_LIMITS.fileBytes }) {
  const entries = await readParentEntries(reader, parentSha);
  const present = new Set(paths.map((path) => path.replace(/^\/+/, "")));
  const folders = new Set([...present].flatMap(parentFolders));
  const modes = new Map();
  const kept = new Map();
  const removed = [];
  const isOutsideWorkspace = (path, { mode, oid }) => !mode.startsWith("100") || path.startsWith(".spore/") || !(reader.stat(oid)?.length <= fileBytes);
  for (const [path, entry] of entries) {
    if (present.has(path)) {
      if (entry.mode === EXECUTABLE) {modes.set(path, entry.mode);}
    } else if (!isOutsideWorkspace(path, entry)) {
      removed.push(path);
    } else if (folders.has(path) || parentFolders(path).some((folder) => present.has(folder))) {
      throw new Error(`${path} can't be kept because the workspace has something else in its place`);
    } else {
      kept.set(path, entry);
    }
  }
  return { modes, kept, removed };
}
