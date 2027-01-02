import { buildPackfile, buildWorkspaceGitObjects, hashGitObject, pktLine, PKT_FLUSH } from "./git-smart-http.mjs";
import { evaluateCrewGitPush } from "./crew-passports.mjs";
import { compareWithParent, createObjectReader } from "./git-commit-tree.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ZERO_OID = "0".repeat(40);
const OID_PATTERN = /^[0-9a-f]{40}$/;
const BRANCH_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/;
const TRAILER_KEY_PATTERN = /^\s*(agent(-[a-z]+)?|delegated-by|committed-via|spore-[a-z-]+)\s*:/i;
const CREW_EMAIL_DOMAIN = "crew.spore.customer0.dev";
const MAX_MESSAGE_CHARS = 4000;

function compareCodeUnits(left, right) {
  if (left === right) {return 0;}
  return left < right ? -1 : 1;
}

export function isGitOid(value) {
  return typeof value === "string" && OID_PATTERN.test(value);
}

export function normalizeCrewBranchRef(rawBranch) {
  const input = String(rawBranch || "").trim();
  const branch = input.startsWith("refs/heads/") ? input.slice("refs/heads/".length) : input;
  const malformed =
    !BRANCH_NAME_PATTERN.test(branch) ||
    branch.includes("..") ||
    branch.includes("//") ||
    branch.endsWith("/") ||
    branch.endsWith(".") ||
    branch.endsWith(".lock") ||
    branch.includes("@{");
  if (!branch || malformed) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BRANCH",
      error: "branch must be a plain branch name like 'rig/step-1' (refs/heads/ prefix optional).",
    };
  }
  return { ok: true, branch, ref: `refs/heads/${branch}` };
}

export function evaluateCrewCommitTarget({ rawBranch, isBranchBox, agent }) {
  if (!agent?.agentId) {
    return {
      ok: false,
      status: 401,
      code: "AGENT_PASSPORT_REQUIRED",
      error: "git_commit requires an enrolled Crew Passport.",
    };
  }
  const normalized = normalizeCrewBranchRef(rawBranch);
  if (!normalized.ok) {return normalized;}
  const push = evaluateCrewGitPush({ refUpdates: [{ ref: normalized.ref }], isBranchBox, requireRefs: true });
  if (!push.allow) {
    return { ok: false, status: push.status, code: push.code, error: push.error };
  }
  return normalized;
}

function cleanIdentityPart(value, fallback) {
  const cleaned = String(value || "").replace(/[<>\r\n\u0000]/g, "").trim();
  return cleaned || fallback;
}

export function buildCrewCommitIdentity(agent) {
  const agentId = cleanIdentityPart(agent?.agentId, "agent");
  const handle = cleanIdentityPart(agent?.handle, agentId);
  const emailLocal = agentId.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  return { name: handle, email: `${emailLocal}@${CREW_EMAIL_DOMAIN}` };
}

export function buildCrewCommitMessage({ message, agent, box }) {
  const userLines = String(message || "")
    .replace(/\r\n?/g, "\n")
    .slice(0, MAX_MESSAGE_CHARS)
    .split("\n")
    .filter((line) => !TRAILER_KEY_PATTERN.test(line));
  const body = userLines.join("\n").trim() || "Crew workspace commit";
  const trailers = [
    `Agent-Id: ${cleanIdentityPart(agent?.agentId, "")}`,
    `Agent-Handle: ${cleanIdentityPart(agent?.handle, "")}`,
    `Agent-Role: ${cleanIdentityPart(agent?.role, "")}`,
    `Delegated-By: ${cleanIdentityPart(agent?.ownerEmail, "")}`,
    `Spore-Box: ${cleanIdentityPart(box, "")}`,
    "Committed-Via: spore-mcp git_commit",
  ];
  return `${body}\n\n${trailers.join("\n")}\n`;
}

export async function buildCrewCommit({ fileMap, parentSha, agent, box, message, timestamp, modes, kept }) {
  if (parentSha && !isGitOid(parentSha)) {
    throw new Error(`invalid parent sha: ${parentSha}`);
  }
  const snapshot = await buildWorkspaceGitObjects(fileMap, { modes, kept });
  const treeAndBlobs = snapshot.objects.filter((object) => object.type !== "commit");
  const identity = buildCrewCommitIdentity(agent);
  const seconds = Math.floor(Number.isFinite(Number(timestamp)) ? Number(timestamp) : Date.now() / 1000);
  const signature = `${identity.name} <${identity.email}> ${seconds} +0000`;
  const header = [`tree ${snapshot.treeOid}`];
  if (parentSha) {header.push(`parent ${parentSha}`);}
  header.push(`author ${signature}`, `committer ${signature}`);
  const text = `${header.join("\n")}\n\n${buildCrewCommitMessage({ message, agent, box })}`;
  const commit = await hashGitObject("commit", encoder.encode(text));
  return {
    sha: commit.hash,
    treeSha: snapshot.treeOid,
    objects: [...treeAndBlobs, commit],
    author: identity,
  };
}

export async function buildReceivePackRequestBody({ oldOid, newOid, ref, objects }) {
  const command = pktLine(`${oldOid || ZERO_OID} ${newOid} ${ref}\u0000report-status side-band-64k\n`);
  const pack = await buildPackfile(objects);
  const head = encoder.encode(`${command}${PKT_FLUSH}`);
  const body = new Uint8Array(head.length + pack.length);
  body.set(head, 0);
  body.set(pack, head.length);
  return body;
}

function readPktFrames(bytes) {
  const frames = [];
  let offset = 0;
  while (offset + 4 <= bytes.length) {
    const length = Number.parseInt(decoder.decode(bytes.subarray(offset, offset + 4)), 16);
    if (!Number.isFinite(length)) {break;}
    if (length === 0) {
      offset += 4;
      continue;
    }
    if (length < 4 || offset + length > bytes.length) {break;}
    frames.push(bytes.subarray(offset + 4, offset + length));
    offset += length;
  }
  return frames;
}

function demuxSideBand(bytes) {
  const data = [];
  const messages = [];
  for (const frame of readPktFrames(bytes)) {
    const band = frame[0];
    if (band === 1) {data.push(frame.subarray(1));}
    else if (band === 2 || band === 3) {messages.push(decoder.decode(frame.subarray(1)));}
  }
  const total = data.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of data) {
    joined.set(part, offset);
    offset += part.length;
  }
  return { data: joined, messages };
}

export function parseReceivePackReport(bytes, ref) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const { data, messages } = demuxSideBand(raw);
  const reportText = (data.length > 0 ? readPktFrames(data) : readPktFrames(raw))
    .map((frame) => decoder.decode(frame))
    .join("");
  const unpackOk = /(^|\n)unpack ok\n/.test(reportText);
  const refOk = reportText.split("\n").includes(`ok ${ref}`);
  if (unpackOk && refOk) {return { ok: true };}
  const detail = `${reportText} ${messages.join(" ")}`.replace(/\s+/g, " ").trim().slice(0, 300);
  return { ok: false, error: detail || "git engine rejected the push" };
}

export function extractPackFromUploadPackResponse(bytes) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const { data } = demuxSideBand(raw);
  if (!data.length) {
    const header = decoder.decode(raw.subarray(0, 12));
    if (header.startsWith("PACK")) {return raw;}
    if (header === "0008NAK\nPACK") {return raw.subarray(8);}
    return null;
  }
  const start = findPackStart(data);
  if (start < 0) {return null;}
  return data.subarray(start);
}

function findPackStart(bytes) {
  for (let i = 0; i + 4 <= bytes.length; i++) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x41 && bytes[i + 2] === 0x43 && bytes[i + 3] === 0x4b) {return i;}
  }
  return -1;
}

export function readRefOid(refs, ref) {
  for (const entry of Array.isArray(refs) ? refs : []) {
    if (typeof entry === "string") {
      const [oid, name] = entry.trim().split(/\s+/);
      if (name === ref && isGitOid(oid)) {return oid;}
      continue;
    }
    const name = String(entry?.refname || entry?.name || entry?.ref || "");
    const oid = String(entry?.oid || entry?.target || entry?.sha || "").toLowerCase();
    if (name === ref && isGitOid(oid)) {return oid;}
  }
  return "";
}

export async function runCrewGitCommit({ agent, box, branch, message, isBranchBox, deps }) {
  const decision = evaluateCrewCommitTarget({ rawBranch: branch, isBranchBox, agent });
  if (!decision.ok) {return decision;}
  const branchStatus = await deps.readRepoStatus(box);
  const branchHead = readRefOid(branchStatus?.refs, decision.ref);
  let parentSha = branchHead;
  let baseObjects = [];
  if (!parentSha) {
    const trunk = await deps.readTrunkBase();
    if (!trunk?.ok || !isGitOid(trunk.headSha)) {
      return {
        ok: false,
        status: 409,
        code: "TRUNK_BASE_UNAVAILABLE",
        error: trunk?.error || "Could not resolve the parent trunk's main head to base a new branch on.",
      };
    }
    parentSha = trunk.headSha;
    const branchHasParent = Boolean(readRefOidByValue(branchStatus?.refs, parentSha));
    baseObjects = branchHasParent ? [] : trunk.objects || [];
  }
  const problems = [];
  const fileMap = await deps.readWorkspaceFiles(box, problems);
  if (problems.length > 0) {
    return { ok: false, status: 503, code: "WORKSPACE_READ_FAILED", error: "Some workspace files could not be read, so nothing was committed. Try again." };
  }
  const filesCommitted = [...(fileMap instanceof Map ? fileMap.keys() : Object.keys(fileMap || {}))].sort(compareCodeUnits);
  if (filesCommitted.length === 0) {
    return { ok: false, status: 409, code: "EMPTY_WORKSPACE", error: "The box workspace has no files to commit." };
  }
  const wants = [...new Set([branchHead, String(branchStatus?.headOid || "").toLowerCase()])].filter(isGitOid);
  const repo = wants.length > 0 ? await deps.readRepoObjects(box, wants) : createObjectReader([]);
  if (!repo) {
    return {
      ok: false,
      status: 502,
      code: "GIT_ENGINE_READ_FAILED",
      error: "Could not read the branch repo's existing objects, so nothing was committed.",
    };
  }
  const reader = repo.stat(parentSha) ? repo : createObjectReader(baseObjects);
  const parent = await compareWithParent({ reader, parentSha, paths: filesCommitted }).catch((error) => ({ error }));
  if (parent.error) {
    return { ok: false, status: 409, code: "PARENT_COMPARE_FAILED", error: `Nothing was committed: ${parent.error.message}.` };
  }
  const { modes, kept, removed } = parent;
  const built = await buildCrewCommit({ fileMap, parentSha, agent, box: deps.displayBox || box, message, timestamp: deps.now?.(), modes, kept });
  const seen = new Set(repo.oids());
  const objects = [];
  for (const object of [...baseObjects, ...built.objects]) {
    if (seen.has(object.hash)) {continue;}
    seen.add(object.hash);
    objects.push(object);
  }
  const body = await buildReceivePackRequestBody({
    oldOid: branchHead || ZERO_OID,
    newOid: built.sha,
    ref: decision.ref,
    objects,
  });
  const pushed = await deps.pushReceivePack(box, body);
  const report = pushed?.bytes ? parseReceivePackReport(pushed.bytes, decision.ref) : { ok: false, error: pushed?.error };
  if (!pushed?.ok || !report.ok) {
    return {
      ok: false,
      status: 502,
      code: "GIT_ENGINE_PUSH_FAILED",
      error: report.error || pushed?.error || `git engine returned ${pushed?.status}`,
    };
  }
  return {
    ok: true,
    sha: built.sha,
    branch: decision.ref,
    parentSha,
    filesCommitted,
    filesKept: [...kept.keys()],
    filesRemoved: removed,
    treeSha: built.treeSha,
    author: built.author,
    pushedOids: objects.map((object) => object.hash),
  };
}

function readRefOidByValue(refs, oid) {
  for (const entry of Array.isArray(refs) ? refs : []) {
    const value = String(entry?.oid || entry?.target || "").toLowerCase();
    if (value === oid) {return value;}
  }
  return "";
}
