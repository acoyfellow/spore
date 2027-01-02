import { indexPack, parseTree } from "./git-pack-reader.mjs";
import { PKT_FLUSH, packObjects, pktLine } from "./git-smart-http.mjs";

const MAX_PACK_BYTES = 8 * 1024 * 1024;
const FRAME_BYTES = 65_500;
const GITLINK = "160000";
const encoder = new TextEncoder();

function readLinks(content) {
  const text = new TextDecoder("latin1").decode(content);
  const end = text.indexOf("\n\n");
  const header = end < 0 ? text : text.slice(0, end);
  return {
    target: /^object ([0-9a-f]{40})$/m.exec(header)?.[1],
    tree: /^tree ([0-9a-f]{40})$/m.exec(header)?.[1],
    parents: [...header.matchAll(/^parent ([0-9a-f]{40})$/gm)].map(([, oid]) => oid),
  };
}

async function readObject(index, oid) {
  const object = await index.read(oid);
  if (!object) {throw new Error("Git object is missing from the pack");}
  return object;
}

async function walkCommits(index, starts, skip = new Set()) {
  const commits = new Map();
  const queue = [...starts];
  while (queue.length > 0) {
    const oid = queue.pop();
    if (commits.has(oid) || skip.has(oid)) {continue;}
    const { type, content } = await readObject(index, oid);
    if (type !== "commit") {throw new Error("Git history has an object that is not a commit");}
    const links = readLinks(content);
    commits.set(oid, links);
    queue.push(...links.parents);
  }
  return commits;
}

async function addTree(index, root, seen, onAdd = () => {}) {
  const queue = [root];
  while (queue.length > 0) {
    const oid = queue.pop();
    if (seen.has(oid)) {continue;}
    seen.add(oid);
    onAdd(oid);
    const { content } = await readObject(index, oid);
    for (const entry of parseTree(content)) {
      if (entry.mode === "40000") {
        queue.push(entry.oid);
      } else if (entry.mode !== GITLINK && !seen.has(entry.oid)) {
        seen.add(entry.oid);
        onAdd(entry.oid);
      }
    }
  }
}

export async function selectNewObjects(index, { wants, haves }) {
  const common = haves.filter((oid) => index.stat(oid)?.type === "commit");
  if (common.length === 0) {return null;}
  const known = await walkCommits(index, common);
  const selected = new Set();
  const tips = [];
  for (const want of wants) {
    let oid = want;
    let object = await readObject(index, oid);
    while (object.type === "tag") {
      selected.add(oid);
      oid = readLinks(object.content).target;
      object = await readObject(index, oid);
    }
    if (object.type !== "commit") {return null;}
    tips.push(oid);
  }
  const fresh = await walkCommits(index, tips, known);
  const boundary = new Set(common);
  for (const { parents } of fresh.values()) {
    for (const parent of parents) {if (known.has(parent)) {boundary.add(parent);}}
  }
  const seen = new Set();
  for (const oid of boundary) {await addTree(index, known.get(oid).tree, seen);}
  for (const [oid, { tree }] of fresh) {
    selected.add(oid);
    await addTree(index, tree, seen, (added) => selected.add(added));
  }
  return [...selected];
}

export async function createNewObjectsPack(pack, request, maxBytes = Math.min(MAX_PACK_BYTES, pack.length / 2), known = null) {
  const index = known || await indexPack(pack);
  const oids = await selectNewObjects(index, request);
  if (!oids) {return null;}
  const objects = async function* readAll() {
    for (const oid of oids) {yield await readObject(index, oid);}
  };
  return packObjects(objects(), oids.length, maxBytes);
}

export function createPackResponse(pack, { isOpen, onEnd = () => {} }) {
  const acknowledged = isOpen ? `${pktLine("acknowledgments\n")}${pktLine("ready\n")}0001` : "";
  const start = encoder.encode(`${acknowledged}${pktLine("packfile\n")}`);
  let offset = -1;
  return new Response(new ReadableStream({
    pull(controller) {
      if (offset < 0) {
        controller.enqueue(start);
        offset = 0;
        return;
      }
      if (offset >= pack.length) {
        controller.enqueue(encoder.encode(PKT_FLUSH));
        controller.close();
        onEnd();
        return;
      }
      const part = pack.subarray(offset, offset + FRAME_BYTES);
      const frame = new Uint8Array(part.length + 5);
      frame.set(encoder.encode((part.length + 5).toString(16).padStart(4, "0")));
      frame[4] = 1;
      frame.set(part, 5);
      controller.enqueue(frame);
      offset += part.length;
    },
    cancel: () => onEnd(),
  }), { headers: { "content-type": "application/x-git-upload-pack-result" } });
}
