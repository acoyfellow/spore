import { buildReceivePackRequestBody, parseReceivePackReport } from "./git-commit.mjs";
import { extractFilesFromCommit } from "./git-smart-http.mjs";
import { parseGitHubImportSpec, scanWorkspaceForSecrets } from "./github-sync.mjs";

const SLASH = String.fromCharCode(47);
const SLASHES = String.fromCharCode(47, 47);
const GITHUB_API = "https:" + SLASHES + "api.github.com";
const GITHUB_WEB = "https:" + SLASHES + "github.com";
const ZERO_OID = "0".repeat(40);
export const GITHUB_FILE_LIMIT_BYTES = 100 * 1024 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBytes(value) {
  if (value instanceof Uint8Array) {return value;}
  if (value instanceof ArrayBuffer) {return new Uint8Array(value);}
  return encoder.encode(String(value ?? ""));
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", toBytes(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function isBinaryBytes(bytes) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  for (const byte of sample) {
    if (byte === 0) {return true;}
  }
  return false;
}

function commitParents(objects, oid) {
  const commit = objects.get(oid);
  if (!commit || commit.type !== "commit") {return [];}
  const text = decoder.decode(toBytes(commit.content));
  const parents = [];
  for (const line of text.split("\n")) {
    if (line === "") {break;}
    if (line.startsWith("parent ")) {parents.push(line.slice(7).trim().toLowerCase());}
  }
  return parents;
}

export function countCommits(objects, headOid) {
  const seen = new Set();
  const queue = [String(headOid || "").toLowerCase()];
  while (queue.length > 0) {
    const oid = queue.pop();
    if (!oid || seen.has(oid)) {continue;}
    const object = objects.get(oid);
    if (!object || object.type !== "commit") {continue;}
    seen.add(oid);
    queue.push(...commitParents(objects, oid));
  }
  return seen.size;
}

export async function buildPublishManifest(objects, headOid) {
  const files = extractFilesFromCommit(objects, headOid);
  const entries = [];
  for (const path of Object.keys(files).sort((a, b) => (a < b ? -1 : 1))) {
    const bytes = toBytes(files[path]);
    entries.push({
      path,
      bytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
      binary: isBinaryBytes(bytes),
    });
  }
  const binaryFiles = entries.filter((entry) => entry.binary);
  const binaryManifestHash = await sha256Hex(
    encoder.encode(binaryFiles.map((entry) => `${entry.path} ${entry.bytes} ${entry.sha256}`).join("\n"))
  );
  return {
    fileCount: entries.length,
    totalBytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
    entries,
    binaryFiles,
    binaryManifestHash,
    tooLarge: entries.filter((entry) => entry.bytes > GITHUB_FILE_LIMIT_BYTES),
    commitCount: countCommits(objects, headOid),
    files,
  };
}

export function classifyDrift({ link, sporeSha, githubSha }) {
  if (!link) {return "unlinked";}
  const spore = String(sporeSha || "");
  const github = String(githubSha || "");
  if (github && github === spore) {return "in-sync";}
  const sporeMoved = spore !== String(link.lastSyncedSporeSha || "");
  const githubMoved = github !== String(link.lastSyncedGithubSha || "");
  if (sporeMoved && githubMoved) {return "diverged";}
  if (githubMoved) {return "github-ahead";}
  if (sporeMoved) {return "spore-ahead";}
  return "in-sync";
}

function base64Url(bytes) {
  let bin = "";
  for (const byte of toBytes(bytes)) {bin += String.fromCharCode(byte);}
  return btoa(bin).replaceAll("+", "-").replaceAll(SLASH, "_").replace(/=+$/, "");
}

async function mintGitHubAppJwt(appId, privateKeyPem) {
  const pemBody = String(privateKeyPem || "")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "")
    .replace(/-----END [A-Z ]*PRIVATE KEY-----/, "")
    .replaceAll(/\s+/g, "");
  if (!pemBody) {throw new Error("empty private key");}
  const der = Uint8Array.from(atob(pemBody), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64Url(
    encoder.encode(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }))
  );
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(signingInput));
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
}

export function createGitHubAppVault({ env = {}, installation = null, fetchImpl = fetch } = {}) {
  const appId = String(env?.GITHUB_APP_ID || "").trim();
  const privateKey = String(env?.GITHUB_APP_PRIVATE_KEY || "").trim();
  const installationId = installation?.installationId ? Number(installation.installationId) : null;
  const login = installation?.login ? String(installation.login) : null;
  return {
    async status() {
      if (!appId || !privateKey) {
        return {
          kind: "github-app",
          configured: false,
          code: "GITHUB_APP_NOT_CONFIGURED",
          installationId,
          login,
          expiresAt: null,
        };
      }
      if (!installationId) {
        return {
          kind: "github-app",
          configured: false,
          code: "GITHUB_INSTALLATION_MISSING",
          installationId: null,
          login,
          expiresAt: null,
        };
      }
      return { kind: "github-app", configured: true, installationId, login, expiresAt: null };
    },
    async mintToken() {
      if (!appId || !privateKey) {
        return {
          ok: false,
          code: "GITHUB_APP_NOT_CONFIGURED",
          error: "No GitHub App is configured on this cell (GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY unset). Register the Spore GitHub App and set both secrets; no credential exists until then.",
        };
      }
      if (!installationId) {
        return {
          ok: false,
          code: "GITHUB_INSTALLATION_MISSING",
          error: "The Spore GitHub App is not installed for this cell owner. Install it on the GitHub account and record the installation id in the cell vault.",
        };
      }
      let jwt;
      try {
        jwt = await mintGitHubAppJwt(appId, privateKey);
      } catch {
        return {
          ok: false,
          code: "GITHUB_APP_AUTH_FAILED",
          error: "Could not sign a GitHub App JWT with the configured private key (expected PKCS#8 PEM).",
        };
      }
      const res = await fetchImpl(`${GITHUB_API}/app/installations/${installationId}/access_tokens`, {
        method: "POST",
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${jwt}`,
          "user-agent": "spore-github-publish/1.0",
          "x-github-api-version": "2022-11-28",
        },
      }).catch(() => null);
      if (!res || !res.ok) {
        return {
          ok: false,
          code: "GITHUB_APP_AUTH_FAILED",
          error: `GitHub refused to mint an installation token (${res ? res.status : "network"}). The installation may have been revoked.`,
        };
      }
      const body = await res.json().catch(() => ({}));
      if (!body?.token) {
        return { ok: false, code: "GITHUB_APP_AUTH_FAILED", error: "GitHub returned no installation token." };
      }
      return { ok: true, token: String(body.token), expiresAt: body.expires_at || null, login };
    },
  };
}

function githubHeaders(token) {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "user-agent": "spore-github-publish/1.0",
    "x-github-api-version": "2022-11-28",
  };
}

async function githubJson(fetchImpl, token, path, init = {}) {
  const res = await fetchImpl(`${GITHUB_API}${path}`, {
    ...init,
    headers: { ...githubHeaders(token), ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

async function readGithubRef(fetchImpl, token, slug, branch) {
  const res = await githubJson(
    fetchImpl,
    token,
    `/repos/${slug.split(SLASH).map(encodeURIComponent).join(SLASH)}/git/ref/heads/${encodeURIComponent(branch)}`
  );
  if (res.status === 404) {return { exists: false, sha: null };}
  if (!res.ok) {throw new Error(`GitHub ref lookup failed (${res.status}).`);}
  return { exists: true, sha: String(res.body?.object?.sha || "").toLowerCase() || null };
}

export async function githubSyncStatus({ boxName, headOid, link, vault, fetchImpl = fetch, branch = "main" }) {
  const credential = await vault.status();
  const base = {
    ok: true,
    box: boxName,
    linkedRepo: link?.githubRepo || null,
    repoUrl: link?.githubRepo ? `${GITHUB_WEB}/${link.githubRepo}` : null,
    lastSyncedSporeSha: link?.lastSyncedSporeSha || null,
    lastSyncedGithubSha: link?.lastSyncedGithubSha || null,
    sporeSha: headOid || null,
    githubSha: null,
    credential: {
      kind: credential.kind,
      configured: credential.configured,
      code: credential.code || null,
      login: credential.login || null,
      expiresAt: credential.expiresAt || null,
    },
    lastReceipt: link?.lastReceipt || null,
  };
  if (!credential.configured) {
    return { ...base, drift: "credential-missing" };
  }
  if (!link) {
    return { ...base, drift: "unlinked" };
  }
  const minted = await vault.mintToken();
  if (!minted.ok) {
    return { ...base, drift: "credential-missing", credential: { ...base.credential, configured: false, code: minted.code } };
  }
  const ref = await readGithubRef(fetchImpl, minted.token, link.githubRepo, branch).catch(() => null);
  const githubSha = ref?.sha || null;
  return {
    ...base,
    githubSha,
    credential: { ...base.credential, expiresAt: minted.expiresAt || null },
    drift: classifyDrift({ link, sporeSha: headOid, githubSha }),
  };
}

export async function publishToGitHub(input) {
  const {
    boxName,
    boxDescription = "",
    boxVisibility = "private",
    ownerHandle = "",
    objects,
    headOid,
    link = null,
    vault,
    fetchImpl = fetch,
    actorKind = "crew",
    gateGreen = false,
    appendLog = async () => null,
    saveLink = async () => {},
    target = "",
    visibility = "",
    description = "",
    topics = [],
    branch = "main",
    mode = "publish",
    force = false,
    adopt = false,
    confirmVisibility = false,
  } = input;
  const sporeSha = String(headOid || "").toLowerCase();
  const cleanBranch = String(branch || "main").replace(/^refs\/heads\//, "");
  const finish = async (result) => {
    const entry = {
      tool: "github_publish",
      box: boxName,
      actorKind,
      mode,
      target: result.plan?.target || result.receipt?.repo || target || null,
      sporeSha,
      githubSha: result.receipt?.githubSha || result.githubSha || null,
      verdict: result.ok ? (result.receipt?.drift || "dry-run") : result.code,
      receiptHash: result.receipt?.receiptHash || null,
    };
    const stamp = await appendLog(entry).catch(() => null);
    if (result.receipt) {result.receipt.contractLogStamp = stamp;}
    result.contractLogStamp = stamp;
    return result;
  };
  const refuse = (code, error, extra = {}) =>
    finish({ ok: false, status: extra.status || 409, code, error, ...extra });

  let slug;
  try {
    slug = parseGitHubImportSpec(target || `${ownerHandle}/${boxName}`).slug;
  } catch (error) {
    return refuse("INVALID_TARGET", String(error?.message || error), { status: 400 });
  }
  const [targetOwner, targetRepo] = slug.split(SLASH);
  const finalDescription = String(description || boxDescription || "").trim();
  const finalVisibility = visibility === "public" || visibility === "private" ? visibility : boxVisibility;
  const finalTopics = (Array.isArray(topics) ? topics : [])
    .map((topic) => String(topic).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);

  if (!finalDescription) {
    return refuse(
      "DESCRIPTION_REQUIRED",
      "A description is required to publish. Set the box description or pass description; no description is a miss.",
      { status: 400 }
    );
  }
  if (boxVisibility !== "public" && finalVisibility === "public" && !confirmVisibility) {
    return refuse(
      "VISIBILITY_CONFIRMATION_REQUIRED",
      "This box is not public. Publishing it as a public GitHub repo requires confirmVisibility: true in the call.",
      { status: 400 }
    );
  }
  if (!sporeSha || !objects?.get(sporeSha)) {
    return refuse("NO_TRUNK_HEAD", "This box has no git trunk head to publish.", { status: 409 });
  }

  const manifest = await buildPublishManifest(objects, sporeSha);
  if (manifest.tooLarge.length > 0) {
    return refuse(
      "FILE_TOO_LARGE",
      `Files over GitHub's 100 MB limit cannot publish in v1: ${manifest.tooLarge.map((f) => f.path).join(", ")}`,
      { paths: manifest.tooLarge.map((f) => f.path) }
    );
  }
  const fileMap = new Map(Object.entries(manifest.files));
  const violations = scanWorkspaceForSecrets(fileMap, [...fileMap.keys()]);
  if (violations.length > 0) {
    return refuse(
      "SECRET_SUSPECTED",
      `Secret scan blocked publish: ${violations.map((v) => `${v.path} (${v.rule})`).join(", ")}. Values are never printed.`,
      { paths: [...new Set(violations.map((v) => v.path))] }
    );
  }

  const plan = {
    target: slug,
    repoUrl: `${GITHUB_WEB}/${slug}`,
    branch: cleanBranch,
    visibility: finalVisibility,
    description: finalDescription,
    topics: finalTopics,
    sporeSha,
    commits: manifest.commitCount,
    fileCount: manifest.fileCount,
    bytes: manifest.totalBytes,
    binaryFiles: manifest.binaryFiles,
    binaryManifestHash: manifest.binaryManifestHash,
    repoAction: "unknown-until-credential",
    drift: link ? "unknown-until-credential" : "unlinked",
  };

  if (mode === "dry-run") {
    const credential = await vault.status();
    if (credential.configured) {
      const minted = await vault.mintToken();
      if (minted.ok) {
        const repo = await githubJson(fetchImpl, minted.token, `/repos/${slug}`);
        if (repo.status === 404) {
          plan.repoAction = "create";
        } else if (repo.ok) {
          const ref = await readGithubRef(fetchImpl, minted.token, slug, cleanBranch).catch(() => null);
          plan.repoAction = ref?.sha ? "push" : "push-to-empty";
          plan.githubSha = ref?.sha || null;
          plan.drift = classifyDrift({ link, sporeSha, githubSha: ref?.sha || null });
        }
      }
    }
    return finish({ ok: true, dryRun: true, plan });
  }

  const ownerAuthorized = actorKind === "owner" || (gateGreen && link?.policy?.autoSync === true);
  if (!ownerAuthorized) {
    return refuse(
      "OWNER_AUTHORIZATION_REQUIRED",
      "Publish is a merge/deploy-class action. A crew passport may request it; the owner executes it, or gate-green exact SHA plus a per-box auto-sync policy does. Dry-run plan attached.",
      { status: 403, plan }
    );
  }

  const minted = await vault.mintToken();
  if (!minted.ok) {
    return refuse(
      "CREDENTIAL_MISSING",
      minted.error,
      { status: 401, credentialCode: minted.code, plan }
    );
  }
  const token = minted.token;
  if (minted.login && minted.login.toLowerCase() !== targetOwner.toLowerCase()) {
    return refuse(
      "TARGET_OWNER_MISMATCH",
      `The installed GitHub App belongs to ${minted.login}; v1 publishes only into the installation account, not ${targetOwner}. Org targets are v2.`,
      { status: 400, plan }
    );
  }

  const repo = await githubJson(fetchImpl, token, `/repos/${slug}`);
  let created = false;
  let githubSha = null;
  if (repo.status === 404) {
    const create = await githubJson(fetchImpl, token, "/user/repos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: targetRepo,
        description: finalDescription,
        private: finalVisibility !== "public",
        auto_init: false,
      }),
    });
    if (!create.ok) {
      return refuse(
        "REPO_CREATE_FAILED",
        `GitHub repo creation failed (${create.status}). The GitHub App needs Administration: write on the installation account.`,
        { status: 502, plan }
      );
    }
    created = true;
  } else if (!repo.ok) {
    return refuse("GITHUB_LOOKUP_FAILED", `GitHub repo lookup failed (${repo.status}).`, { status: 502, plan });
  } else {
    const ref = await readGithubRef(fetchImpl, token, slug, cleanBranch).catch((error) => ({ error }));
    if (ref.error) {
      return refuse("GITHUB_LOOKUP_FAILED", String(ref.error?.message || ref.error), { status: 502, plan });
    }
    githubSha = ref.sha;
  }

  const drift = classifyDrift({ link, sporeSha, githubSha });
  plan.drift = drift;
  plan.githubSha = githubSha;
  plan.repoAction = created ? "create" : githubSha ? "push" : "push-to-empty";

  if (!created && githubSha && githubSha !== sporeSha && !link && !adopt) {
    return refuse(
      "TARGET_NOT_EMPTY",
      `${slug} already exists with ${cleanBranch} at ${githubSha} and this box is not linked to it. Refusing to overwrite; pass adopt: true only when the histories match.`,
      { plan, githubSha }
    );
  }
  if (!created && githubSha && githubSha !== sporeSha && !link && adopt) {
    return refuse(
      "TARGET_NOT_EMPTY",
      `${slug} ${cleanBranch} is at ${githubSha}, which does not match this box head ${sporeSha}. Adopt requires matching history; resolve by hand.`,
      { plan, githubSha }
    );
  }
  if ((drift === "github-ahead" || drift === "diverged") && !(force && actorKind === "owner")) {
    return refuse(
      drift === "github-ahead" ? "GITHUB_AHEAD" : "DIVERGED",
      drift === "github-ahead"
        ? `GitHub ${cleanBranch} moved to ${githubSha} since the last sync. Refusing to overwrite; import that direction first.`
        : `Spore (${sporeSha}) and GitHub (${githubSha}) both moved since the last sync. Refusing; resolution is a human decision (owner force, or sync-back draft PR).`,
      { plan, githubSha }
    );
  }

  let pushedCommits = 0;
  let packBytes = 0;
  if (githubSha !== sporeSha) {
    const objectList = [...objects.values()];
    const body = await buildReceivePackRequestBody({
      oldOid: githubSha || ZERO_OID,
      newOid: sporeSha,
      ref: `refs/heads/${cleanBranch}`,
      objects: objectList,
    });
    packBytes = body.byteLength;
    const basic = btoa(`x-access-token:${token}`);
    const pushRes = await fetchImpl(`${GITHUB_WEB}/${slug}.git/git-receive-pack`, {
      method: "POST",
      headers: {
        authorization: `Basic ${basic}`,
        "content-type": "application/x-git-receive-pack-request",
        "user-agent": "spore-github-publish/1.0",
      },
      body,
    }).catch(() => null);
    if (!pushRes || !pushRes.ok) {
      return refuse(
        "PUSH_FAILED",
        `Smart HTTP push to ${slug} failed (${pushRes ? pushRes.status : "network"}). Re-running resumes idempotently.`,
        { status: 502, plan, githubSha }
      );
    }
    const report = parseReceivePackReport(new Uint8Array(await pushRes.arrayBuffer()), `refs/heads/${cleanBranch}`);
    if (!report.ok) {
      return refuse("PUSH_FAILED", `GitHub rejected the push: ${report.error}`, { status: 502, plan, githubSha });
    }
    const verify = await readGithubRef(fetchImpl, token, slug, cleanBranch).catch(() => null);
    if (verify?.sha !== sporeSha) {
      return refuse(
        "PUSH_VERIFY_FAILED",
        `Push reported ok but GitHub ${cleanBranch} reads ${verify?.sha || "missing"}, expected ${sporeSha}.`,
        { status: 502, plan, githubSha: verify?.sha || null }
      );
    }
    pushedCommits = manifest.commitCount;
    githubSha = sporeSha;
  }

  const currentDescription = created ? finalDescription : String(repo.body?.description || "");
  if (currentDescription !== finalDescription) {
    await githubJson(fetchImpl, token, `/repos/${slug}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ description: finalDescription }),
    }).catch(() => null);
  }
  const currentTopics = created ? [] : Array.isArray(repo.body?.topics) ? repo.body.topics : [];
  if (JSON.stringify([...currentTopics].sort((a, b) => (a < b ? -1 : 1))) !== JSON.stringify([...finalTopics].sort((a, b) => (a < b ? -1 : 1)))) {
    await githubJson(fetchImpl, token, `/repos/${slug}/topics`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ names: finalTopics }),
    }).catch(() => null);
  }

  const receipt = {
    repo: slug,
    repoUrl: `${GITHUB_WEB}/${slug}`,
    branch: cleanBranch,
    sporeSha,
    githubSha,
    created,
    pushedCommits,
    bytes: packBytes || manifest.totalBytes,
    fileCount: manifest.fileCount,
    binaryManifestHash: manifest.binaryManifestHash,
    drift: pushedCommits > 0 ? drift : "in-sync",
    contractLogStamp: null,
  };
  receipt.receiptHash = await sha256Hex(encoder.encode(JSON.stringify(receipt)));
  await saveLink({
    githubRepo: slug,
    branch: cleanBranch,
    lastSyncedSporeSha: sporeSha,
    lastSyncedGithubSha: githubSha,
    policy: link?.policy || { autoSync: false },
    createdAt: link?.createdAt || new Date().toISOString(),
    lastReceipt: receipt,
  });
  return finish({ ok: true, receipt, plan });
}
