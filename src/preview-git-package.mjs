import { PACK_READER_LIMITS, indexPack, readCommitTree, readUploadPackStream } from "./git-pack-reader.mjs";

const GITHUB_COMMIT = /^git\+(?:ssh:\/\/git@|https:\/\/)github\.com\/([\w-]+\/[\w-][\w.-]*?)(?:\.git)?#([0-9a-f]{40})$/;
const MAX_OBJECTS = 5000;

export function parseGitHubPackage(resolved) {
  const match = GITHUB_COMMIT.exec(String(resolved || ""));
  return match ? { repo: match[1], commit: match[2] } : null;
}

function encodeLine(text) {
  return `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;
}

export async function fetchGitHubPackage({ repo, commit }, { fetchPackage, signal, limits, keep }) {
  const response = await fetchPackage(`https://github.com/${repo}.git/git-upload-pack`, {
    method: "POST",
    redirect: "manual",
    signal,
    headers: { "content-type": "application/x-git-upload-pack-request", "user-agent": "git/spore-preview" },
    body: `${encodeLine(`want ${commit} side-band-64k ofs-delta no-progress shallow\n`)}${encodeLine("deepen 1\n")}0000${encodeLine("done\n")}`,
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error(`GitHub returned HTTP ${response.status}`);
  }
  const bounds = { ...PACK_READER_LIMITS, objects: MAX_OBJECTS, objectBytes: limits.keptBytes };
  const index = await indexPack(await readUploadPackStream(response, limits.tarballBytes), bounds);
  const tree = await readCommitTree(index, commit, bounds);
  const files = new Map();
  let bytes = 0;
  for (const [path, oid] of tree.files) {
    if (!keep.test(path)) {continue;}
    const { content } = await index.read(oid);
    bytes += content.length;
    if (bytes > limits.keptBytes) {throw new Error("package is too large");}
    files.set(path, content);
  }
  return { files, bytes };
}
