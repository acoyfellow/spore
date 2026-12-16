import { importGitHubRepoToWorkspace, parseGitHubImportSpec } from "./github-sync.mjs";
import { ejectGitHubIntoGitEngine, hasGitEngine } from "./git-engine.mjs";
import { sanitizeRegistryBoxName } from "./core/primitives.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS_PREFIX = ["https:", "", ""].join(SLASH);
const INTERNAL_ORIGIN = ["https:", "", "spore.internal"].join(SLASH);

const SCHEME_RE = new RegExp(`^https?:${SLASH}${SLASH}`, "i");

export function parseEjectSource(rawSource) {
  const trimmed = String(rawSource || "").trim();
  if (!trimmed) {
    return { ok: false, kind: "none", error: "A GitHub repo (owner/repo or URL) or local files map is required." };
  }
  if (/^(?:127\.|10\.|192\.168\.|169\.254\.|localhost\b|\[::1\])/i.test(trimmed.replace(SCHEME_RE, ""))) {
    return { ok: false, kind: "blocked", error: "Private or loopback hosts cannot be ejected." };
  }
  try {
    const spec = parseGitHubImportSpec(trimmed);
    const suggestedBox = sanitizeRegistryBoxName(spec.repo) || sanitizeRegistryBoxName(`${spec.owner}-${spec.repo}`) || "ejected-app";
    return {
      ok: true,
      kind: "github",
      owner: spec.owner,
      repo: spec.repo,
      ref: spec.ref || "",
      subdir: spec.subdir || "",
      suggestedBox,
      sourceLabel: `${spec.owner}/${spec.repo}`,
    };
  } catch (err) {
    return { ok: false, kind: "invalid", error: String(err?.message || "Invalid repository source.") };
  }
}

export function buildEjectCommands({ origin, ownerHandle = "spore", boxName = "app" }) {
  const cleanOrigin = String(origin || `${HTTPS_PREFIX}spore.customer0.dev`).replace(/\/+$/, "");
  const cleanBox = String(boxName || "app").trim();
  const cleanHandle = String(ownerHandle || "spore").trim() || "spore";
  const gitUrl = `${cleanOrigin}/${encodeURIComponent(cleanHandle)}/${encodeURIComponent(cleanBox)}.git`;
  const repoUrl = `${cleanOrigin}/${encodeURIComponent(cleanHandle)}/${encodeURIComponent(cleanBox)}`;
  const previewUrl = `${cleanOrigin}/apps/${encodeURIComponent(cleanHandle)}/${encodeURIComponent(cleanBox)}/`;
  const mcpUrl = `${cleanOrigin}/mcp?box=${encodeURIComponent(cleanBox)}&mode=compact`;
  return {
    gitUrl,
    repoUrl,
    previewUrl,
    mcpUrl,
    commands: [
      `git remote set-url origin ${gitUrl}`,
      "git push -u origin main",
    ],
  };
}

export function sanitizeLocalEjectFiles(rawFiles, { maxFiles = 180, maxFileBytes = 256 * 1024 } = {}) {
  const accepted = {};
  const skipped = [];
  if (!rawFiles || typeof rawFiles !== "object") {
    return { files: accepted, skipped };
  }
  const entries = Object.entries(rawFiles);
  let count = 0;
  for (const [rawPath, rawContent] of entries) {
    const clean = String(rawPath || "")
      .replaceAll("\\", SLASH)
      .replace(/^\/+/, "")
      .replace(/\/+/g, SLASH);
    if (!clean || clean.includes("..") || clean.startsWith(".git/") || clean.startsWith("node_modules/")) {
      skipped.push({ path: clean || rawPath, reason: "ignored-path" });
      continue;
    }
    const base = clean.split(SLASH).pop()?.toLowerCase() || "";
    if (base === ".env" || base.startsWith(".env.") || base.endsWith(".pem") || base.endsWith(".key")) {
      skipped.push({ path: clean, reason: "secret-file" });
      continue;
    }
    const text = typeof rawContent === "string" ? rawContent : "";
    if (text.length > maxFileBytes) {
      skipped.push({ path: clean, reason: "too-large" });
      continue;
    }
    if (count >= maxFiles) {
      skipped.push({ path: clean, reason: "max-files" });
      continue;
    }
    accepted[clean] = text;
    count += 1;
  }
  return { files: accepted, skipped };
}

export async function writeEjectedFilesToBox({ env, boxName, files }) {
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
  const written = [];
  for (const [relPath, content] of Object.entries(files || {})) {
    const encodedPath = String(relPath)
      .split(SLASH)
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join(SLASH);
    const res = await stub.fetch(
      new Request(`${INTERNAL_ORIGIN}/files/${encodedPath}?box=${encodeURIComponent(boxName)}`, {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": boxName },
        body: String(content ?? ""),
      })
    );
    if (res.ok) {
      written.push(relPath);
    }
  }
  return written;
}

export async function ejectRepoToSpore({
  env,
  source = "",
  files = null,
  boxName = "",
  ownerHandle = "spore",
  origin = `${HTTPS_PREFIX}spore.customer0.dev`,
  ref = "",
  githubToken = "",
  fetchImpl = fetch,
} = {}) {
  const fileMap = {};
  let skipped = [];
  let sourceLabel;
  let gitHistory = { ok: false, available: false };
  let resolvedBox = sanitizeRegistryBoxName(boxName);

  if (files && typeof files === "object" && Object.keys(files).length > 0) {
    const cleaned = sanitizeLocalEjectFiles(files);
    Object.assign(fileMap, cleaned.files);
    skipped = cleaned.skipped;
    sourceLabel = source ? String(source) : "local-directory";
    if (!resolvedBox) {
      resolvedBox = sanitizeRegistryBoxName(source) || `ejected-${Date.now().toString(36)}`;
    }
  } else {
    const parsed = parseEjectSource(source);
    if (!parsed.ok) {
      return { ok: false, status: 400, error: parsed.error };
    }
    sourceLabel = `${parsed.owner}/${parsed.repo}`;
    if (!resolvedBox) {
      resolvedBox = parsed.suggestedBox;
    }
    if (hasGitEngine(env)) {
      gitHistory = await ejectGitHubIntoGitEngine(env, resolvedBox, {
        owner: parsed.owner,
        repo: parsed.repo,
        token: githubToken,
        origin,
      });
    }
    try {
      const imported = await importGitHubRepoToWorkspace({
        repo: `${parsed.owner}/${parsed.repo}`,
        ref: ref || parsed.ref,
        subdir: parsed.subdir,
        token: githubToken,
        fetchImpl,
      });
      for (const item of imported.files || []) {
        if (item && typeof item.path === "string" && typeof item.content === "string") {
          fileMap[item.path] = item.content;
        }
      }
      skipped = imported.skipped || [];
    } catch (err) {
      if (!gitHistory.ok) {
        return {
          ok: false,
          status: 502,
          error: String(err?.message || "Failed to fetch repository from upstream."),
        };
      }
      fileMap["README.md"] = `# ${resolvedBox}\n\nEjected from \`${sourceLabel}\` with full persistent Git history (${gitHistory.objects} objects, \`${gitHistory.headRef || "HEAD"}\` @ \`${gitHistory.headOid || ""}\`).\n`;
    }
  }

  if (Object.keys(fileMap).length === 0 && !gitHistory.ok) {
    return { ok: false, status: 400, error: "No eligible source files found to eject." };
  }

  const manifest = {
    name: resolvedBox,
    ejectedFrom: sourceLabel,
    ejectedAt: new Date().toISOString(),
    upstreamSync: "none",
    runtime: fileMap["vite.config.ts"] || fileMap["vite.config.js"] || fileMap["vite.config.mjs"]
      ? "vite-edge"
      : "linux-do",
  };
  if (!fileMap["spore.json"]) {
    fileMap["spore.json"] = `${JSON.stringify(manifest, null, 2)}\n`;
  }

  const written = env?.SPORE
    ? await writeEjectedFilesToBox({ env, boxName: resolvedBox, files: fileMap })
    : Object.keys(fileMap);

  const links = buildEjectCommands({ origin, ownerHandle, boxName: resolvedBox });
  return {
    ok: true,
    ejected: true,
    upstreamSync: "none",
    box: resolvedBox,
    source: sourceLabel,
    filesImported: written.length,
    skippedCount: skipped.length,
    gitHistory,
    manifest,
    ...links,
  };
}
