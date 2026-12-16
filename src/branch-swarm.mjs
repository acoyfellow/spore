import { scanWorkspaceForSecrets } from "./github-sync.mjs";

const SLASH = String.fromCharCode(47);
const SLASHES = String.fromCharCode(47, 47);
const GITHUB_API = "https:" + SLASHES + "api.github.com";
const GITHUB_WEB = "https:" + SLASHES + "github.com";
const MAX_BRANCH_LIMIT = 10000;
const DEFAULT_SYNC_LIMIT = 100;
const DEFAULT_PR_FILES_BUDGET = 12;
const DEFAULT_CONCURRENCY = 10;

const SECURITY_KEYWORDS = [
  "auth",
  "oauth",
  "token",
  "scope",
  "permission",
  "secret",
  "cors",
  "csrf",
  "ssrf",
  "xss",
  "sandbox",
  "security",
  "credential",
  "jwt",
  "cookie",
];

const BUG_KEYWORDS = [
  "bug",
  "fix",
  "crash",
  "fail",
  "error",
  "broken",
  "mismatch",
  "regression",
  "blocked",
  "timeout",
  "500",
  "404",
  "403",
  "401",
];

const CONTAINER_RE = new RegExp(
  String.raw`(^|\/|\\)(dockerfile|docker-compose\.ya?ml)$|@cloudflare\/sandbox|"containers"\s*:`,
  "i"
);

export function parseTriageRepoSlug(raw) {
  const text = String(raw || "").trim();
  if (!text) {
    return { ok: false, error: "repo is required (e.g. cloudflare/mcp)" };
  }
  let cleaned = text;
  if (cleaned.startsWith(GITHUB_WEB + SLASH)) {
    cleaned = cleaned.slice((GITHUB_WEB + SLASH).length);
  }
  cleaned = cleaned.replace(new RegExp("^/+|/+$", "g"), "").replace(/\.git$/i, "");
  const parts = cleaned.split(SLASH).filter(Boolean);
  if (parts.length < 2) {
    return { ok: false, error: "Expected owner/repo format (e.g. cloudflare/mcp)" };
  }
  const owner = parts[0];
  const repo = parts[1];
  const validRe = /^[A-Za-z0-9._-]{1,80}$/;
  if (!validRe.test(owner) || !validRe.test(repo)) {
    return { ok: false, error: "Invalid GitHub owner or repo name" };
  }
  return { ok: true, owner, repo, slug: `${owner}/${repo}` };
}

function sanitizeBranchSlug(repo) {
  return (
    String(repo || "repo")
      .toLowerCase()
      .replaceAll(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 18) || "repo"
  );
}

export function makeBranchBoxName(repo, kind, numberOrSlug) {
  const cleanRepo = sanitizeBranchSlug(repo);
  const prefix = kind === "pr" ? "pr" : kind === "issue" ? "issue" : "br";
  const suffix = String(numberOrSlug || "main")
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "main";
  return `${cleanRepo}--${prefix}-${suffix}`.slice(0, 48);
}

export function extractReferencedNumbers(text) {
  const source = String(text || "");
  const out = new Set();
  const re = /(?:^|[\s(])#(\d{1,7})\b/g;
  let match = re.exec(source);
  while (match) {
    const num = Number.parseInt(match[1], 10);
    if (Number.isFinite(num) && num > 0) {
      out.add(num);
    }
    match = re.exec(source);
  }
  return [...out].sort((a, b) => a - b);
}

export function buildCrossLinkMap(prs, issues) {
  const issueToPrs = new Map();
  const prToIssues = new Map();
  const issueSet = new Set((issues || []).map((i) => Number(i.number)));
  for (const pr of prs || []) {
    const prNum = Number(pr.number);
    const refs = extractReferencedNumbers(`${pr.title || ""}\n${pr.body || ""}`);
    const linked = refs.filter((n) => n !== prNum && issueSet.has(n));
    if (linked.length > 0) {
      prToIssues.set(prNum, linked);
      for (const issueNum of linked) {
        const list = issueToPrs.get(issueNum) || [];
        list.push(prNum);
        issueToPrs.set(issueNum, list);
      }
    }
  }
  return { issueToPrs, prToIssues };
}

function hasAnyKeyword(haystack, keywords) {
  const lower = String(haystack || "").toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

function daysSince(isoDate, nowMs = Date.now()) {
  const ts = Date.parse(String(isoDate || ""));
  if (!Number.isFinite(ts)) {return 0;}
  return Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
}

function isDocOrTemplatePath(filename) {
  const name = String(filename || "").toLowerCase();
  return (
    name.endsWith(".md") ||
    name.endsWith(".mdx") ||
    name.endsWith(".txt") ||
    name.includes("pull_request_template") ||
    name.startsWith("docs/") ||
    name.includes("/docs/")
  );
}

function isTestFilePath(filename) {
  const name = String(filename || "").toLowerCase();
  return name.includes(".test.") || name.includes(".spec.") || name.startsWith("test/") || name.startsWith("tests/") || name.includes("/test/") || name.includes("/__tests__/");
}

function isSecurityCodePath(filename) {
  const name = String(filename || "").toLowerCase();
  if (isDocOrTemplatePath(name)) {return false;}
  return /(^|\/)(auth|oauth|permissions?|security|policy|policies|cors|csp|rbac|session|warden|crypto|jwt|token|secrets?|verify)/.test(name);
}

function findLikelyFixedByMergedPrs(issue, recentMergedPrs = []) {
  if (!Array.isArray(recentMergedPrs) || recentMergedPrs.length === 0) {return [];}
  const createdMs = Date.parse(String(issue?.created_at || "")) || 0;
  const issueNum = Number(issue?.number || 0);
  if (!Number.isInteger(issueNum) || issueNum <= 0) {return [];}
  const matches = [];
  for (const mp of recentMergedPrs) {
    if (!mp || !mp.mergedAt) {continue;}
    const mergedMs = Date.parse(mp.mergedAt) || 0;
    if (createdMs > 0 && mergedMs > 0 && mergedMs < createdMs) {continue;}
    const direct = Array.isArray(mp.refs) && mp.refs.includes(issueNum);
    if (direct) {
      matches.push({
        pr: mp.number,
        title: mp.title,
        mergedAt: mp.mergedAt,
        reason: "direct-ref",
        score: 100,
      });
    }
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 2);
}

export function classifyPrTriage(pr, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const changedFiles = Array.isArray(opts.changedFiles) ? opts.changedFiles : [];
  const linkedIssues = Array.isArray(opts.linkedIssues) ? opts.linkedIssues : [];
  const labels = Array.isArray(pr.labels) ? pr.labels.map((l) => (typeof l === "string" ? l : l?.name || "")).filter(Boolean) : [];
  const titleLower = String(pr.title || "").toLowerCase();
  const isDocsTitle = titleLower.startsWith("docs:") || titleLower.startsWith("docs(") || titleLower.startsWith("chore: add a pull request template");
  const isDocsOnly =
    changedFiles.length > 0
      ? changedFiles.every((f) => isDocOrTemplatePath(f.filename || f))
      : isDocsTitle;
  const isTestOnly =
    changedFiles.length > 0 &&
    !isDocsOnly &&
    changedFiles.every((f) => isTestFilePath(f.filename || f) || isDocOrTemplatePath(f.filename || f));
  const touchesSecurity =
    changedFiles.length > 0
      ? changedFiles.some((f) => isSecurityCodePath(f.filename || f))
      : !isDocsTitle && hasAnyKeyword(`${pr.title || ""} ${labels.join(" ")}`, SECURITY_KEYWORDS);
  const isBugFix = hasAnyKeyword(`${pr.title || ""} ${labels.join(" ")}`, BUG_KEYWORDS);
  const ageDays = daysSince(pr.updated_at || pr.created_at, nowMs);
  const stale = ageDays >= 30;
  const draft = Boolean(pr.draft);
  const mergeableState = typeof opts.mergeableState === "string" ? opts.mergeableState.toLowerCase() : "";
  const hasConflicts = opts.mergeable === false || mergeableState === "dirty";
  const behindBy = typeof opts.behindBy === "number" && Number.isFinite(opts.behindBy) ? opts.behindBy : null;
  const veryBehind = behindBy !== null && behindBy >= 30;
  const failingChecks = Array.isArray(opts.failingChecks) ? opts.failingChecks.filter(Boolean) : [];
  const passingChecks = Number.isFinite(Number(opts.passingChecks)) ? Number(opts.passingChecks) : 0;
  const hasFailingCi = failingChecks.length > 0;

  const fileMap = {};
  for (const f of changedFiles) {
    if (f && typeof f === "object" && f.filename) {
      fileMap[f.filename] = String(f.patch || "");
    }
  }
  const secretFindings = scanWorkspaceForSecrets(fileMap, Object.keys(fileMap));
  const containerFlags = changedFiles
    .map((f) => String(f?.filename || f || ""))
    .filter((name) => CONTAINER_RE.test(name));

  let risk = "normal";
  if (secretFindings.length > 0 || containerFlags.length > 0 || touchesSecurity) {
    risk = "high";
  } else if (isDocsOnly || isTestOnly) {
    risk = "low";
  }

  let verdict = "ready-for-review";
  if (secretFindings.length > 0) {
    verdict = "secret-flag";
  } else if (draft) {
    verdict = "draft";
  } else if (hasFailingCi) {
    verdict = "ci-failing";
  } else if (hasConflicts) {
    verdict = "merge-conflict";
  } else if (touchesSecurity) {
    verdict = "security-review";
  } else if (stale || veryBehind) {
    verdict = "stale";
  }

  let priority = "p2-normal";
  let score = 60;
  if (secretFindings.length > 0) {
    priority = "p0-critical";
    score = 98;
  } else if (touchesSecurity && !draft) {
    priority = "p0-critical";
    score = 92;
  } else if (isBugFix && !draft) {
    priority = "p1-bug";
    score = 84;
  } else if (linkedIssues.length > 0 && !draft) {
    priority = "p1-bug";
    score = 80;
  } else if (draft) {
    priority = "p3-draft";
    score = 42;
  } else if (stale || hasConflicts || veryBehind) {
    priority = "p3-stale";
    score = 35;
  }
  if (linkedIssues.length > 0) {score = Math.min(99, score + 6);}
  if ((isTestOnly || isDocsOnly) && !draft && !hasConflicts && !hasFailingCi) {score = Math.min(95, score + 5);}
  if (hasConflicts) {score = Math.max(15, score - 18);}
  if (hasFailingCi) {score = Math.max(18, score - 12);}

  const tags = [];
  if (draft) {tags.push("draft");}
  if (hasFailingCi) {tags.push(`ci-fail:${failingChecks.length}`);}
  if (hasConflicts) {tags.push("conflict");}
  if (behindBy !== null && behindBy >= 15) {tags.push(`behind-${behindBy}`);}
  if (touchesSecurity) {tags.push("security/auth");}
  if (isBugFix) {tags.push("bugfix");}
  if (isDocsOnly) {tags.push("docs-only");}
  if (isTestOnly) {tags.push("tests-only");}
  if (stale) {tags.push(`stale-${ageDays}d`);}
  if (linkedIssues.length > 0) {tags.push(`fixes-${linkedIssues.length}`);}
  if (secretFindings.length > 0) {tags.push("secret-flag");}
  if (containerFlags.length > 0) {tags.push("container-ref");}

  let lane = "active";
  if (hasConflicts || hasFailingCi || veryBehind || stale) {
    lane = "stale-dirty";
  } else if (draft) {
    lane = "draft";
  } else if (
    secretFindings.length === 0 &&
    (isDocsOnly || isTestOnly || (linkedIssues.length > 0 && !touchesSecurity) || (!touchesSecurity && changedFiles.length > 0 && changedFiles.length <= 4))
  ) {
    lane = "quick-win";
  }

  return {
    verdict,
    lane,
    priority,
    risk,
    score,
    ageDays,
    stale,
    draft,
    isDocsOnly,
    isTestOnly,
    hasConflicts,
    mergeableState: mergeableState || null,
    behindBy,
    failingChecks,
    passingChecks,
    touchesSecurity,
    secretFindingsCount: secretFindings.length,
    containerFlagsCount: containerFlags.length,
    tags,
    labels,
    linkedNumbers: linkedIssues,
  };
}

export function classifyIssueTriage(issue, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const linkedPrs = Array.isArray(opts.linkedPrs) ? opts.linkedPrs : [];
  const recentMergedPrs = Array.isArray(opts.recentMergedPrs) ? opts.recentMergedPrs : [];
  const likelyFixedBy = findLikelyFixedByMergedPrs(issue, recentMergedPrs);
  const labels = Array.isArray(issue.labels)
    ? issue.labels.map((l) => (typeof l === "string" ? l : l?.name || "")).filter(Boolean)
    : [];
  const lowerLabels = new Set(labels.map((l) => l.toLowerCase()));
  const titleAndLabels = `${issue.title || ""} ${labels.join(" ")}`;
  const titleLower = String(issue.title || "").toLowerCase();
  const isFeature =
    lowerLabels.has("enhancement") ||
    lowerLabels.has("feature") ||
    titleLower.startsWith("feat") ||
    titleLower.startsWith("tracking:") ||
    titleLower.startsWith("add ") ||
    titleLower.startsWith("clarify ") ||
    titleLower.startsWith("expose ") ||
    titleLower.startsWith("support ");
  const touchesSecurity = hasAnyKeyword(titleAndLabels, SECURITY_KEYWORDS);
  const isBug =
    lowerLabels.has("bug") ||
    (!isFeature && hasAnyKeyword(titleAndLabels, BUG_KEYWORDS));
  const ageDays = daysSince(issue.updated_at || issue.created_at, nowMs);
  const stale = ageDays >= 45;
  const comments = Number(issue.comments || 0);

  let verdict = "needs-triage";
  if (likelyFixedBy.length > 0 && linkedPrs.length === 0) {
    verdict = "likely-fixed";
  } else if (linkedPrs.length > 0) {
    verdict = "linked-pr-exists";
  } else if (touchesSecurity && !isFeature) {
    verdict = "security-triage";
  } else if (isBug) {
    verdict = "needs-repro";
  } else if (isFeature) {
    verdict = "feature-request";
  } else if (stale) {
    verdict = "stale";
  }

  let lane = "active";
  if (likelyFixedBy.length > 0 && linkedPrs.length === 0) {
    lane = "quick-win";
  } else if ((isBug && touchesSecurity) || (isBug && comments >= 3)) {
    lane = "p0-bug";
  } else if (stale && linkedPrs.length === 0) {
    lane = "stale-dirty";
  }

  let priority = "p2-normal";
  let score = 55;
  if (touchesSecurity && isBug) {
    priority = "p0-critical";
    score = 94;
  } else if (isBug && linkedPrs.length === 0) {
    priority = "p1-bug";
    score = 82;
  } else if (linkedPrs.length > 0) {
    priority = "p2-linked";
    score = 68;
  } else if (isFeature) {
    priority = "p3-feature";
    score = 48;
  }
  if (comments >= 3) {score = Math.min(99, score + Math.min(10, comments * 2));}
  if (stale && !touchesSecurity) {score = Math.max(20, score - 12);}

  const tags = [];
  if (likelyFixedBy.length > 0) {tags.push(`merged-#${likelyFixedBy[0].pr}`);}
  if (touchesSecurity && !isFeature) {tags.push("security/auth");}
  if (isBug) {tags.push("bug");}
  if (isFeature) {tags.push("feature");}
  if (linkedPrs.length > 0) {tags.push(`pr-#${linkedPrs[0]}`);}
  if (stale) {tags.push(`stale-${ageDays}d`);}

  return {
    verdict,
    lane,
    likelyFixedBy,
    priority,
    risk: touchesSecurity && !isFeature ? "high" : isBug ? "normal" : "low",
    score,
    ageDays,
    stale,
    touchesSecurity: touchesSecurity && !isFeature,
    comments,
    tags,
    labels,
    linkedNumbers: linkedPrs,
  };
}

export async function sha256Short(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function findRelevantRepoFiles(item, treeEntries, maxCount = 8) {
  const entries = Array.isArray(treeEntries) ? treeEntries : [];
  if (entries.length === 0) {return [];}
  const stop = new Set([
    "this", "that", "with", "from", "when", "into", "over", "after", "before", "does", "fails", "fail",
    "error", "errors", "using", "used", "mode", "only", "always", "never", "returns", "return", "have",
    "has", "been", "being", "should", "would", "could", "issue", "bug", "fix", "feat", "chore", "docs",
    "temporarily", "unavailable", "missing", "blocked", "direct", "tools", "client", "web",
  ]);
  const rawTokens = `${item?.title || ""} ${String(item?.body || "").slice(0, 600)}`
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
  const tokens = Array.from(new Set(rawTokens)).slice(0, 14);
  const scored = [];
  for (const e of entries) {
    const p = String(e?.path || "");
    if (!p || p.startsWith(".") || p.includes("lock") || /\.(png|jpg|jpeg|gif|svg|ico|woff2?|ttf|map)$/i.test(p)) {
      continue;
    }
    const lower = p.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) {
        score += tok.length >= 5 ? 5 : 3;
      }
    }
    if (score > 0) {
      if (/\.(ts|tsx|mjs|js|jsx|py|rs|go|c)$/i.test(p)) {score += 2;}
      if (p.includes("/src/") || p.startsWith("src/")) {score += 2;}
      if (lower.includes("test") || lower.includes("spec")) {score -= 1;}
      scored.push({ path: p, size: Number(e.size || 0), score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length);
  const picked = [];
  const seen = new Set();
  for (const s of scored.slice(0, maxCount)) {
    seen.add(s.path);
    picked.push(s);
  }
  const fallbacks = ["README.md", "package.json", "wrangler.jsonc", "wrangler.toml"];
  if (picked.length < 5) {
    for (const fb of fallbacks) {
      const hit = entries.find((e) => e?.path === fb);
      if (hit && !seen.has(hit.path)) {
        seen.add(hit.path);
        picked.push({ path: hit.path, size: Number(hit.size || 0), score: 0 });
      }
    }
  }
  return picked.slice(0, maxCount);
}

function renderDiffHtml(patch) {
  const lines = String(patch || "").split("\n").slice(0, 80);
  return lines
    .map((line) => {
      const cls = line.startsWith("+") && !line.startsWith("+++")
        ? "dl-add"
        : line.startsWith("-") && !line.startsWith("---")
          ? "dl-del"
          : line.startsWith("@@")
            ? "dl-hunk"
            : "dl-ctx";
      return `<div class="${cls}">${escapeHtml(line)}</div>`;
    })
    .join("");
}

const HTTPS_PREFIX = `https:${String.fromCharCode(47, 47)}`;
const HTTP_PREFIX = `http:${String.fromCharCode(47, 47)}`;

function isSafeHttpUrl(raw) {
  const s = String(raw || "").trim();
  return s.startsWith(HTTPS_PREFIX) || s.startsWith(HTTP_PREFIX);
}

function renderInlineMarkdown(escapedLine, tokens) {
  let out = escapedLine;
  const codeSpans = [];
  out = out.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (full, alt, rawUrl) => {
    const cleanUrl = rawUrl.replaceAll("&amp;", "&");
    if (!isSafeHttpUrl(cleanUrl)) {return full;}
    return `<img class="md-img" src="${escapeHtml(cleanUrl)}" alt="${alt || "Image"}" loading="lazy" />`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label, rawUrl) => {
    const cleanUrl = rawUrl.replaceAll("&amp;", "&");
    if (!isSafeHttpUrl(cleanUrl)) {return label;}
    return `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  const bareUrlRe = new RegExp(`(^|[\\s(])(https?:${String.fromCharCode(47, 47)}[^\\s<>")]+)`, "g");
  out = out.replace(bareUrlRe, (_, lead, rawUrl) => {
    const trimmed = rawUrl.replace(/[.,;:!?]+$/, "");
    const trail = rawUrl.slice(trimmed.length);
    const cleanUrl = trimmed.replaceAll("&amp;", "&");
    return `${lead}<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${trimmed}</a>${trail}`;
  });
  out = out.replace(new RegExp(String.raw`\*\*([^*\n]+)\*\*`, "g"), "<strong>$1</strong>");
  out = out.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || "");
  out = out.replace(/\u0000IMG(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || "");
  return out;
}

export function renderMarkdownToSafeHtml(rawText) {
  const input = String(rawText || "").replaceAll("\r\n", "\n").trim();
  if (!input) {return "";}
  const imgTokens = [];
  const imgTagRe = new RegExp(`<img\\b([^>]*?)\\s*${String.fromCharCode(47)}?>`, "gi");
  const withImgTokens = input.replace(imgTagRe, (full, attrs) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const src = String(srcMatch?.[1] || srcMatch?.[2] || "").trim();
    if (!isSafeHttpUrl(src)) {return "";}
    const alt = String(altMatch?.[1] || altMatch?.[2] || "Image").trim();
    const idx = imgTokens.length;
    imgTokens.push(`<img class="md-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />`);
    return `\n\u0000IMG${idx}\u0000\n`;
  });

  const lines = withImgTokens.split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {i += 1;}
      blocks.push(`<pre class="md-pre"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push("<hr class=\"md-hr\" />");
      i += 1;
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, Math.max(2, headingMatch[1].length + 1));
      const textHtml = renderInlineMarkdown(escapeHtml(headingMatch[2].trim()), imgTokens);
      blocks.push(`<h${level} class="md-h${level}">${textHtml}</h${level}>`);
      i += 1;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const qHtml = quoteLines
        .map((l) => renderInlineMarkdown(escapeHtml(l), imgTokens))
        .join("<br />");
      blocks.push(`<blockquote class="md-quote">${qHtml}</blockquote>`);
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^[-*+]\s+/, "");
        const checkMatch = body.match(/^\[([ xX])\]\s+(.+)$/);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === "x";
          items.push(
            `<li class="md-task"><span class="md-box${checked ? " md-box-on" : ""}">${checked ? "✓" : ""}</span><span>${renderInlineMarkdown(escapeHtml(checkMatch[2]), imgTokens)}</span></li>`
          );
        } else {
          items.push(`<li>${renderInlineMarkdown(escapeHtml(body), imgTokens)}</li>`);
        }
        i += 1;
      }
      blocks.push(`<ul class="md-list">${items.join("")}</ul>`);
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^\d+\.\s+/, "");
        items.push(`<li>${renderInlineMarkdown(escapeHtml(body), imgTokens)}</li>`);
        i += 1;
      }
      blocks.push(`<ol class="md-olist">${items.join("")}</ol>`);
      continue;
    }
    if (/^\u0000IMG\d+\u0000$/.test(trimmed)) {
      const idx = Number(trimmed.slice(4, -1));
      blocks.push(`<p class="md-p">${imgTokens[idx] || ""}</p>`);
      i += 1;
      continue;
    }
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    const paraHtml = paraLines
      .map((l) => renderInlineMarkdown(escapeHtml(l), imgTokens))
      .join("<br />");
    blocks.push(`<p class="md-p">${paraHtml}</p>`);
  }

  return blocks.join("\n");
}

function formatBranchStatusLabel(triage) {
  if (triage.likelyFixedBy && triage.likelyFixedBy.length > 0) {
    return { text: `Fixed by #${triage.likelyFixedBy[0].pr}`, dot: "dot-good" };
  }
  if (triage.failingChecks && triage.failingChecks.length > 0) {
    return { text: `CI fail (${triage.failingChecks.length})`, dot: "dot-danger" };
  }
  if (triage.hasConflicts) {
    return { text: "Conflict", dot: "dot-danger" };
  }
  if (triage.lane === "p0-bug") {return { text: "P0 bug", dot: "dot-danger" };}
  if (triage.lane === "quick-win") {return { text: "Quick win", dot: "dot-good" };}
  if (triage.lane === "stale-dirty") {return { text: "Stale", dot: "dot-warn" };}
  if (triage.lane === "draft") {return { text: "Draft", dot: "dot-neutral" };}
  return { text: "Active", dot: "dot-neutral" };
}

export function buildTriageBranchFiles({
  owner,
  repo,
  ownerHandle = "spore",
  baseSha,
  baseKey,
  item,
  triage,
  changedFiles = [],
  treeEntries = [],
  baseFileCount = 0,
}) {
  const slug = `${owner}/${repo}`;
  const kind = item.kind === "pr" ? "pr" : "issue";
  const boxName = item.box;
  const kindLabel = kind === "pr" ? `PR #${item.number}` : `Issue #${item.number}`;
  const totalBaseFiles = Number(baseFileCount || treeEntries.length || 0);
  const fileListMd =
    changedFiles.length > 0
      ? changedFiles
          .map((f) => `- \`${f.filename}\` (${f.status || "modified"} · +${f.additions || 0} / -${f.deletions || 0})`)
          .join("\n")
      : "- _(Copy-on-write overlay inherits base tree from R2 snapshot on demand)_";

  const triageMd = [
    `# ${kindLabel}: ${item.title}`,
    "",
    `- **Repository:** \`${slug}\``,
    `- **Spore Branch:** \`${boxName}\``,
    `- **Base Snapshot (CoW R2):** \`${baseSha.slice(0, 12)}\` (\`${baseKey}\`)`,
    `- **Verdict:** \`${triage.verdict}\` · **Priority:** \`${triage.priority}\` · **Score:** \`${triage.score}/100\``,
    `- **Author:** \`@${item.author || "unknown"}\``,
    item.headRef ? `- **Head Branch:** \`${item.headRef}\`` : null,
    triage.linkedNumbers?.length
      ? `- **Cross-Linked:** ${triage.linkedNumbers.map((n) => `#${n}`).join(", ")}`
      : null,
    `- **Source:** ${item.htmlUrl}`,
    "",
    "## Changed Files / Overlay",
    "",
    fileListMd,
    "",
    "## Description",
    "",
    String(item.body || "_No description provided._").slice(0, 4000),
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");

  const cowMeta = {
    version: 1,
    mode: "copy-on-write",
    baseKey,
    owner,
    repo,
    slug,
    baseSha,
    kind,
    number: item.number,
    title: item.title,
    author: item.author || "",
    headRef: item.headRef || "",
    headSha: item.headSha || "",
    htmlUrl: item.htmlUrl || "",
    verdict: triage.verdict,
    priority: triage.priority,
    score: triage.score,
    risk: triage.risk,
    tags: triage.tags,
    linkedNumbers: triage.linkedNumbers || [],
    changedFiles: changedFiles.map((f) => ({
      filename: f.filename,
      status: f.status || "modified",
      additions: Number(f.additions || 0),
      deletions: Number(f.deletions || 0),
    })),
    createdAt: new Date().toISOString(),
  };

  const githubOriginMeta = {
    owner,
    repo,
    slug,
    branch: item.headRef || "main",
    baseSha: item.headSha || baseSha,
    subdir: "",
    private: false,
    importedAt: new Date().toISOString(),
    fileHashes: {},
  };

  const statusInfo = formatBranchStatusLabel(triage);
  const metaParts = [statusInfo.text];
  if (item.author) {metaParts.push(`@${item.author}`);}
  if (totalBaseFiles > 0) {metaParts.push(`${totalBaseFiles.toLocaleString("en-US")} files`);}
  const bodyClean = String(item.body || "").trim().slice(0, 6000);
  const bodyRenderedHtml = bodyClean
    ? renderMarkdownToSafeHtml(bodyClean)
    : "<p class=\"md-p desc-empty\">No description provided.</p>";

  const changedFilesSectionHtml =
    changedFiles.length > 0
      ? `<section class="panel" aria-labelledby="files-heading">
    <div class="panel-head">
      <h2 id="files-heading" class="panel-title">Changed files (${escapeHtml(changedFiles.length.toLocaleString("en-US"))})</h2>
      <span class="meta">Click any file to edit</span>
    </div>
    <div>${changedFiles
      .map((f) => {
        const diffHtml = f.patch ? `<div class="diff-box">${renderDiffHtml(f.patch)}</div>` : "";
        return `<div class="file-entry"><button type="button" class="file-row" data-open-file="${escapeHtml(
          f.filename
        )}"><span class="file-path">${escapeHtml(f.filename)}</span><span class="file-stat"><span class="st-add">+${Number(
          f.additions || 0
        )}</span> <span class="st-del">-${Number(f.deletions || 0)}</span></span></button>${diffHtml}</div>`;
      })
      .join("")}</div>
  </section>`
      : "";

  const fontHref = [
    "https:",
    "",
    "fonts.googleapis.com",
    "css2?family=Google+Sans+Code:wght@400;500;600&family=Google+Sans+Flex:wght@400;500;600;700&display=swap",
  ].join("/");
  const indexHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escapeHtml(item.title)} · ${escapeHtml(slug)}</title>
<link rel="stylesheet" href="${escapeHtml(fontHref)}" />
<style>
:root { color-scheme: light; --bg:#ffffff; --surface:#fafafa; --hover:#f4f4f5; --border:#e4e4e7; --cell-border:#ededf0; --text:#09090b; --subtle:#52525b; --muted:#71717a; --accent:#15803d; --danger:#dc2626; --warn:#d97706; --add-bg:#f0fdf4; --add-fg:#166534; --del-bg:#fef2f2; --del-fg:#991b1b; --hunk-bg:#f4f4f5; }
html.dark { color-scheme: dark; --bg:#0a0a0a; --surface:#111214; --hover:#18191d; --border:#23252b; --cell-border:#1d1f25; --text:#f4f4f5; --subtle:#a1a1aa; --muted:#71717a; --accent:#4ade80; --danger:#f87171; --warn:#fbbf24; --add-bg:rgba(34,197,94,0.12); --add-fg:#86efac; --del-bg:rgba(239,68,68,0.12); --del-fg:#fca5a5; --hunk-bg:#18191d; }
@media (prefers-color-scheme: dark) { html:not(.light) { color-scheme: dark; --bg:#0a0a0a; --surface:#111214; --hover:#18191d; --border:#23252b; --cell-border:#1d1f25; --text:#f4f4f5; --subtle:#a1a1aa; --muted:#71717a; --accent:#4ade80; --danger:#f87171; --warn:#fbbf24; --add-bg:rgba(34,197,94,0.12); --add-fg:#86efac; --del-bg:rgba(239,68,68,0.12); --del-fg:#fca5a5; --hunk-bg:#18191d; } }
* { box-sizing:border-box; }
[hidden] { display:none !important; }
html, body { margin:0; padding:0; max-width:100%; overflow-x:hidden; background:var(--bg); color:var(--text); font-family:"Google Sans Flex",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; -webkit-font-smoothing:antialiased; }
main { max-width:920px; width:100%; margin:0 auto; padding:28px 24px 72px; display:flex; flex-direction:column; gap:20px; }
.head { display:flex; flex-direction:column; gap:10px; }
h1 { margin:0; font-size:clamp(20px,2.5vw,25px); font-weight:600; letter-spacing:-0.025em; line-height:1.25; }
.sub-bar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; }
.meta { display:inline-flex; align-items:center; gap:8px; font-family:"Google Sans Code",ui-monospace,monospace; font-size:12px; color:var(--muted); }
.dot { width:8px; height:8px; border-radius:999px; display:inline-block; flex-shrink:0; }
.dot-danger { background:var(--danger); }
.dot-good { background:var(--accent); }
.dot-warn { background:var(--warn); }
.dot-neutral { background:var(--muted); opacity:0.65; }
.actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.btn { display:inline-flex; align-items:center; gap:6px; min-height:32px; padding:0 12px; border-radius:8px; border:1px solid var(--border); background:var(--bg); color:var(--text); font-family:inherit; font-size:12.5px; font-weight:500; text-decoration:none; cursor:pointer; transition:background 120ms ease; }
.btn:hover { background:var(--hover); }
.btn-primary { background:var(--text); color:var(--bg); border-color:var(--text); }
.btn-primary:hover { opacity:0.9; background:var(--text); }
.panel { border:1px solid var(--border); border-radius:10px; background:var(--bg); overflow:hidden; }
.panel-head { padding:10px 14px; border-bottom:1px solid var(--cell-border); background:var(--surface); display:flex; align-items:center; justify-content:space-between; gap:8px; }
.panel-title { margin:0; font-family:"Google Sans Code",ui-monospace,monospace; font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); }
.desc { padding:16px 18px; font-size:13.5px; line-height:1.65; color:var(--text); word-break:break-word; display:flex; flex-direction:column; gap:10px; }
.desc-empty { color:var(--muted); font-style:italic; }
.md-p { margin:0; }
.md-h2, .md-h3, .md-h4 { margin:8px 0 2px; font-weight:600; letter-spacing:-0.015em; color:var(--text); line-height:1.3; }
.md-h2 { font-size:16px; }
.md-h3 { font-size:14.5px; }
.md-h4 { font-size:13.5px; color:var(--subtle); }
.md-p:first-child, .md-h2:first-child, .md-h3:first-child, .md-h4:first-child { margin-top:0; }
.md-pre { margin:0; padding:12px 14px; border-radius:8px; border:1px solid var(--cell-border); background:var(--surface); overflow-x:auto; font-family:"Google Sans Code",ui-monospace,monospace; font-size:12px; line-height:1.55; }
.md-pre code { background:transparent; padding:0; border:0; font-size:inherit; }
.desc code { font-family:"Google Sans Code",ui-monospace,monospace; font-size:12px; padding:1.5px 5px; border-radius:5px; background:var(--surface); border:1px solid var(--cell-border); color:var(--text); }
.md-list, .md-olist { margin:0; padding-left:20px; display:flex; flex-direction:column; gap:4px; }
.md-task { list-style:none; margin-left:-18px; display:flex; align-items:flex-start; gap:7px; }
.md-box { width:15px; height:15px; margin-top:3px; border-radius:4px; border:1px solid var(--border); display:inline-flex; align-items:center; justify-content:center; font-size:10px; flex-shrink:0; background:var(--surface); }
.md-box-on { background:var(--accent); border-color:var(--accent); color:#fff; }
.md-quote { margin:0; padding:6px 12px; border-left:3px solid var(--border); color:var(--subtle); background:var(--surface); border-radius:0 6px 6px 0; }
.md-hr { border:0; border-top:1px solid var(--cell-border); margin:4px 0; }
.md-img { display:block; max-width:100%; height:auto; border-radius:8px; border:1px solid var(--border); margin:4px 0; }
.desc a { color:var(--accent); text-decoration:underline; text-underline-offset:2px; }
.file-entry { border-bottom:1px solid var(--cell-border); }
.file-entry:last-child { border-bottom:0; }
.file-row { width:100%; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:11px 14px; border:0; background:transparent; color:var(--text); font-family:"Google Sans Code",ui-monospace,monospace; font-size:12.5px; text-align:left; cursor:pointer; transition:background 100ms ease; }
.file-row:hover { background:var(--hover); }
.file-path { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.file-row:hover .file-path { text-decoration:underline; }
.file-stat { flex-shrink:0; font-size:11.5px; color:var(--muted); }
.st-add { color:var(--accent); }
.st-del { color:var(--danger); }
.diff-box { border-top:1px solid var(--cell-border); background:var(--surface); font-family:"Google Sans Code",ui-monospace,monospace; font-size:11.5px; line-height:1.5; overflow-x:auto; padding:6px 0; }
.diff-box > div { padding:0 14px; white-space:pre; }
.dl-add { background:var(--add-bg); color:var(--add-fg); }
.dl-del { background:var(--del-bg); color:var(--del-fg); }
.dl-hunk { background:var(--hunk-bg); color:var(--muted); }
.dl-ctx { color:var(--subtle); }
.empty-row { padding:16px; font-size:13px; color:var(--muted); }
@media (max-width: 640px) { main { padding:18px 14px 56px; gap:16px; } }
</style>
</head>
<body>
<main data-workbench="/${escapeHtml(ownerHandle)}/${escapeHtml(boxName)}">
  <header class="head">
    <h1>${escapeHtml(item.title)}</h1>
    <div class="sub-bar">
      <div class="meta"><span class="dot ${statusInfo.dot}"></span><span>${escapeHtml(metaParts.join(" · "))}</span></div>
      <div class="actions">
        <button type="button" id="btn-browse-code" class="btn btn-primary">Browse Code</button>
        <button type="button" id="btn-open-term" class="btn">Open Terminal</button>
        ${item.htmlUrl ? `<a class="btn" href="${escapeHtml(item.htmlUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>` : ""}
      </div>
    </div>
  </header>

  ${changedFilesSectionHtml}

  <section class="panel" aria-labelledby="desc-heading">
    <div class="panel-head">
      <h2 id="desc-heading" class="panel-title">Description</h2>
    </div>
    <div class="desc">${bodyRenderedHtml}</div>
  </section>
</main>
<script>
(() => {
  try {
    const inFrame = window.parent && window.parent !== window;
    const pDark = inFrame && window.parent.document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", Boolean(pDark));
    document.documentElement.classList.toggle("light", !pDark);
  } catch {}
  const send = (msg) => {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, window.location.origin);
      }
    } catch {}
  };
  document.getElementById("btn-browse-code")?.addEventListener("click", () => {
    send({ type: "spore:open-explorer" });
  });
  document.getElementById("btn-open-term")?.addEventListener("click", () => {
    send({ type: "spore:open-terminal" });
  });
  for (const btn of document.querySelectorAll("[data-open-file]")) {
    btn.addEventListener("click", () => {
      const path = btn.getAttribute("data-open-file") || "";
      if (path) { send({ type: "spore:open-file", path }); }
    });
  }
})();
</script>
</body>
</html>
`;

  const files = {
    "TRIAGE.md": triageMd,
    "index.html": indexHtml,
    ".spore/cow-base.json": JSON.stringify(cowMeta, null, 2) + "\n",
    ".spore/github-origin.json": JSON.stringify(githubOriginMeta, null, 2) + "\n",
  };

  for (const f of changedFiles) {
    if (f && f.filename && typeof f.patch === "string" && f.patch.length > 0 && f.patch.length <= 64_000) {
      const safePatchName = String(f.filename).replaceAll(/[^A-Za-z0-9._/-]+/g, "_");
      files[`patches/${safePatchName}.diff`] = f.patch;
    }
  }

  return files;
}

function ghHeaders(token) {
  const h = {
    Accept: "application/vnd.github+json",
    "User-Agent": "spore-branch-swarm/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    h.Authorization = `token ${token}`;
  }
  return h;
}

async function ghGetJson(url, token, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: ghHeaders(token) });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`GitHub API ${res.status} for ${url}: ${msg.slice(0, 180)}`);
  }
  return res.json();
}

async function ghFetchPaginated(baseUrl, { token, maxItems = DEFAULT_SYNC_LIMIT, fetchImpl = fetch } = {}) {
  const results = [];
  const cap = Math.max(1, Math.min(MAX_BRANCH_LIMIT, Number(maxItems || DEFAULT_SYNC_LIMIT)));
  const maxPages = Math.min(20, Math.ceil(cap / 100));
  for (let page = 1; page <= maxPages; page += 1) {
    const sep = baseUrl.includes("?") ? "&" : "?";
    const pageData = await ghGetJson(`${baseUrl}${sep}per_page=100&page=${page}`, token, fetchImpl);
    if (!Array.isArray(pageData) || pageData.length === 0) {break;}
    results.push(...pageData);
    if (pageData.length < 100 || results.length >= cap) {break;}
  }
  return results.slice(0, cap);
}

export async function ensureBaseSnapshotInR2({ env, owner, repo, token = "", fetchImpl = fetch }) {
  const repoMeta = await ghGetJson(`${GITHUB_API}/repos/${owner}/${repo}`, token, fetchImpl);
  const defaultBranch = String(repoMeta?.default_branch || "main");
  const commitMeta = await ghGetJson(
    `${GITHUB_API}/repos/${owner}/${repo}/commits/${encodeURIComponent(defaultBranch)}`,
    token,
    fetchImpl
  );
  const baseSha = String(commitMeta?.sha || "000000000000");
  const baseKey = `bases/${owner}/${repo}/${baseSha}.json`;

  if (env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    const existing = await env.SPORE_BINS.get(baseKey).catch(() => null);
    if (existing) {
      const parsed = await existing.json().catch(() => null);
      if (parsed && parsed.baseSha === baseSha) {
        return { ...parsed, baseKey, cached: true };
      }
    }
  }

  let treeEntries;
  try {
    const treeData = await ghGetJson(
      `${GITHUB_API}/repos/${owner}/${repo}/git/trees/${encodeURIComponent(baseSha)}?recursive=1`,
      token,
      fetchImpl
    );
    treeEntries = Array.isArray(treeData?.tree)
      ? treeData.tree
          .filter((n) => n && n.type === "blob" && typeof n.path === "string")
          .slice(0, 2500)
          .map((n) => ({ path: n.path, sha: n.sha, size: Number(n.size || 0) }))
      : [];
  } catch {
    treeEntries = [];
  }

  const snapshot = {
    version: 1,
    owner,
    repo,
    slug: `${owner}/${repo}`,
    defaultBranch,
    baseSha,
    description: String(repoMeta?.description || ""),
    private: Boolean(repoMeta?.private),
    openIssuesCount: Number(repoMeta?.open_issues_count || 0),
    fileCount: treeEntries.length,
    treeEntries,
    files: {
      "BASE_MANIFEST.json":
        JSON.stringify(
          {
            repo: `${owner}/${repo}`,
            branch: defaultBranch,
            baseSha,
            fileCount: treeEntries.length,
            topPaths: treeEntries.slice(0, 80).map((e) => e.path),
          },
          null,
          2
        ) + "\n",
    },
    cachedAt: new Date().toISOString(),
  };

  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    await env.SPORE_BINS.put(baseKey, JSON.stringify(snapshot), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    }).catch(() => {});
  }

  return { ...snapshot, baseKey, cached: false };
}

export async function readCowBaseFiles(env, baseKey) {
  if (!baseKey || !env?.SPORE_BINS || typeof env.SPORE_BINS.get !== "function") {
    return null;
  }
  const obj = await env.SPORE_BINS.get(baseKey).catch(() => null);
  if (!obj) {return null;}
  const parsed = await obj.json().catch(() => null);
  if (!parsed || typeof parsed !== "object") {return null;}
  return parsed;
}

export async function readCowBaseBlob(env, cowMeta, relPath, entry, { fetchImpl = globalThis.fetch } = {}) {
  const cleanRel = String(relPath || "").replace(/^\/+/, "");
  const owner = String(cowMeta?.owner || "");
  const repo = String(cowMeta?.repo || cowMeta?.repoName || "");
  const baseSha = String(cowMeta?.baseSha || "");
  const sha = String(entry?.sha || "");
  if (!cleanRel || !owner || !repo) {return null;}

  const blobKey = sha ? `blobs/${owner}/${repo}/${sha}` : "";
  if (blobKey && env?.SPORE_BINS && typeof env.SPORE_BINS.get === "function") {
    const cached = await env.SPORE_BINS.get(blobKey).catch(() => null);
    if (cached) {
      return new Uint8Array(await cached.arrayBuffer());
    }
  }

  let bytes = null;
  const encodedPath = cleanRel.split("/").map(encodeURIComponent).join("/");
  if (baseSha) {
    const rawUrl = `https:${String.fromCharCode(47, 47)}raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(baseSha)}/${encodedPath}`;
    const rawRes = await fetchImpl(rawUrl, { headers: { "user-agent": "spore-cow-blob/1.0" } }).catch(() => null);
    if (rawRes && rawRes.ok) {
      bytes = new Uint8Array(await rawRes.arrayBuffer());
    }
  }
  if (!bytes && sha) {
    const apiUrl = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(sha)}`;
    const token = String(env?.GITHUB_TOKEN || "").trim();
    const headers = {
      accept: "application/vnd.github.raw+json",
      "user-agent": "spore-cow-blob/1.0",
    };
    if (token) {headers.authorization = `token ${token}`;}
    const apiRes = await fetchImpl(apiUrl, { headers }).catch(() => null);
    if (apiRes && apiRes.ok) {
      bytes = new Uint8Array(await apiRes.arrayBuffer());
    }
  }

  if (bytes && blobKey && env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    await env.SPORE_BINS.put(blobKey, bytes).catch(() => {});
  }
  return bytes;
}

export async function mergeCowBaseWithOverlay(env, overlayFileMap) {
  if (!(overlayFileMap instanceof Map)) {return overlayFileMap;}
  const rawMeta = overlayFileMap.get(".spore/cow-base.json");
  if (!rawMeta) {return overlayFileMap;}
  let parsed;
  try {
    const text = typeof rawMeta === "string" ? rawMeta : new TextDecoder().decode(rawMeta);
    parsed = JSON.parse(text);
  } catch {
    return overlayFileMap;
  }
  const baseKey = String(parsed?.baseKey || "");
  if (!baseKey) {return overlayFileMap;}
  const baseSnap = await readCowBaseFiles(env, baseKey);
  if (!baseSnap || !baseSnap.files || typeof baseSnap.files !== "object") {
    return overlayFileMap;
  }
  const merged = new Map();
  for (const [k, v] of Object.entries(baseSnap.files)) {
    merged.set(k, v);
  }
  for (const [k, v] of overlayFileMap.entries()) {
    merged.set(k, v);
  }
  return merged;
}

export async function runWithConcurrency(items, concurrency, fn) {
  const list = Array.isArray(items) ? items : [];
  const limit = Math.max(1, Math.min(25, Number(concurrency || DEFAULT_CONCURRENCY)));
  const results = new Array(list.length);
  let cursor = 0;

  async function worker() {
    while (cursor < list.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(list[idx], idx);
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(limit, list.length); i += 1) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}

export function boardStorageKey(owner, repo) {
  return `triage/${owner}/${repo}/board.json`;
}

export async function saveTriageBoard(env, owner, repo, board) {
  if (!env?.SPORE_BINS || typeof env.SPORE_BINS.put !== "function") {
    return false;
  }
  await env.SPORE_BINS.put(boardStorageKey(owner, repo), JSON.stringify(board), {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
  return true;
}

export async function loadTriageBoard(env, owner, repo) {
  if (!env?.SPORE_BINS || typeof env.SPORE_BINS.get !== "function") {
    return null;
  }
  const obj = await env.SPORE_BINS.get(boardStorageKey(owner, repo)).catch(() => null);
  if (!obj) {return null;}
  return obj.json().catch(() => null);
}

export function filterTriageItems(board, { kind = "all", verdict = "", q = "", limit = 100, offset = 0 } = {}) {
  const all = Array.isArray(board?.items) ? board.items : [];
  const needle = String(q || "").trim().toLowerCase();
  const vFilter = String(verdict || "").trim().toLowerCase();
  const kFilter = String(kind || "all").trim().toLowerCase();

  const filtered = all.filter((item) => {
    if (kFilter === "pr" || kFilter === "prs") {
      if (item.kind !== "pr") {return false;}
    } else if (kFilter === "issue" || kFilter === "issues") {
      if (item.kind !== "issue") {return false;}
    }
    if (vFilter && String(item.verdict || "").toLowerCase() !== vFilter) {
      return false;
    }
    if (needle) {
      const hay = `${item.number} ${item.title || ""} ${item.box || ""} ${item.author || ""} ${(item.tags || []).join(" ")} ${(item.labels || []).join(" ")}`.toLowerCase();
      if (!hay.includes(needle)) {return false;}
    }
    return true;
  });

  const safeOffset = Math.max(0, Number(offset || 0));
  const safeLimit = Math.max(1, Math.min(500, Number(limit || 100)));
  return {
    total: filtered.length,
    offset: safeOffset,
    limit: safeLimit,
    items: filtered.slice(safeOffset, safeOffset + safeLimit),
  };
}

export async function syncGitHubTriageSwarm({
  env,
  repoSpec,
  origin,
  token = "",
  mode = "all",
  limit = DEFAULT_SYNC_LIMIT,
  materializeBranches = true,
  fetchPrFilesBudget = DEFAULT_PR_FILES_BUDGET,
  concurrency = DEFAULT_CONCURRENCY,
  ownerHandle = "",
  visibility = "private",
  seedBranchFiles,
  fetchImpl = fetch,
}) {
  const startedAt = Date.now();
  const parsed = parseTriageRepoSlug(repoSpec);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error };
  }
  const { owner, repo, slug } = parsed;
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");

  const baseSnap = await ensureBaseSnapshotInR2({ env, owner, repo, token, fetchImpl });

  const wantPrs = mode === "all" || mode === "prs" || mode === "pr";
  const wantIssues = mode === "all" || mode === "issues" || mode === "issue";

  const [rawPrs, rawIssuesAll, rawClosedPrs] = await Promise.all([
    wantPrs
      ? ghFetchPaginated(`${GITHUB_API}/repos/${owner}/${repo}/pulls?state=open&sort=updated&direction=desc`, {
          token,
          maxItems: limit,
          fetchImpl,
        })
      : Promise.resolve([]),
    wantIssues
      ? ghFetchPaginated(`${GITHUB_API}/repos/${owner}/${repo}/issues?state=open&sort=updated&direction=desc`, {
          token,
          maxItems: limit * 2,
          fetchImpl,
        })
      : Promise.resolve([]),
    wantIssues
      ? ghGetJson(
          `${GITHUB_API}/repos/${owner}/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=40`,
          token,
          fetchImpl
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  const recentMergedPrs = Array.isArray(rawClosedPrs)
    ? rawClosedPrs
        .filter((p) => p && p.merged_at)
        .map((p) => ({
          number: p.number,
          title: String(p.title || ""),
          mergedAt: String(p.merged_at),
          refs: extractReferencedNumbers(`${p.title || ""}\n${p.body || ""}`),
        }))
    : [];

  const rawIssues = rawIssuesAll.filter((it) => it && !it.pull_request).slice(0, limit);
  const { issueToPrs, prToIssues } = buildCrossLinkMap(rawPrs, rawIssues);

  const prFilesMap = new Map();
  const prDetailMap = new Map();
  const prFileLimit = Math.max(0, Math.min(rawPrs.length, Number(fetchPrFilesBudget || 0)));
  if (prFileLimit > 0) {
    await runWithConcurrency(rawPrs.slice(0, prFileLimit), 5, async (pr) => {
      const headSha = String(pr.head?.sha || "");
      const [filesRes, detailRes, compareRes, checksRes] = await Promise.all([
        ghGetJson(`${GITHUB_API}/repos/${owner}/${repo}/pulls/${pr.number}/files?per_page=30`, token, fetchImpl).catch(() => []),
        ghGetJson(`${GITHUB_API}/repos/${owner}/${repo}/pulls/${pr.number}`, token, fetchImpl).catch(() => null),
        headSha
          ? ghGetJson(
              `${GITHUB_API}/repos/${owner}/${repo}/compare/${encodeURIComponent(baseSnap.defaultBranch)}...${encodeURIComponent(headSha)}`,
              token,
              fetchImpl
            ).catch(() => null)
          : Promise.resolve(null),
        headSha
          ? ghGetJson(
              `${GITHUB_API}/repos/${owner}/${repo}/commits/${encodeURIComponent(headSha)}/check-runs?per_page=30`,
              token,
              fetchImpl
            ).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (Array.isArray(filesRes)) {
        prFilesMap.set(pr.number, filesRes);
      } else {
        prFilesMap.set(pr.number, []);
      }
      const checkRuns = Array.isArray(checksRes?.check_runs) ? checksRes.check_runs : [];
      const failingChecks = checkRuns
        .filter((c) => c && c.status === "completed" && ["failure", "timed_out", "action_required"].includes(String(c.conclusion || "")))
        .map((c) => String(c.name || "check"));
      const passingChecks = checkRuns.filter((c) => c && c.conclusion === "success").length;
      prDetailMap.set(pr.number, {
        mergeable: detailRes && typeof detailRes.mergeable === "boolean" ? detailRes.mergeable : null,
        mergeableState: detailRes && typeof detailRes.mergeable_state === "string" ? detailRes.mergeable_state : null,
        behindBy: compareRes && Number.isFinite(Number(compareRes.behind_by)) ? Number(compareRes.behind_by) : null,
        failingChecks,
        passingChecks,
      });
    });
  }

  const combined = [];

  for (const pr of rawPrs) {
    const changedFiles = prFilesMap.get(pr.number) || [];
    const detail = prDetailMap.get(pr.number) || {};
    const triage = classifyPrTriage(pr, {
      changedFiles,
      linkedIssues: prToIssues.get(pr.number) || [],
      mergeable: detail.mergeable,
      mergeableState: detail.mergeableState,
      behindBy: detail.behindBy,
      failingChecks: detail.failingChecks,
      passingChecks: detail.passingChecks,
    });
    const box = makeBranchBoxName(repo, "pr", pr.number);
    const proofHash = await sha256Short(`${baseSnap.baseSha}|pr|${pr.number}|${pr.head?.sha || ""}|${triage.verdict}`);
    combined.push({
      kind: "pr",
      number: pr.number,
      box,
      title: String(pr.title || `PR #${pr.number}`),
      body: String(pr.body || "").slice(0, 2000),
      author: String(pr.user?.login || ""),
      headRef: String(pr.head?.ref || ""),
      headSha: String(pr.head?.sha || ""),
      htmlUrl: String(pr.html_url || `${GITHUB_WEB}/${slug}/pull/${pr.number}`),
      updatedAt: String(pr.updated_at || pr.created_at || ""),
      workbenchUrl: `${cleanOrigin}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(box)}`,
      appUrl: `${cleanOrigin}/previews/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(box)}/`,
      shortUrl: `${cleanOrigin}/previews/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(box)}/`,
      changedFilesCount: changedFiles.length,
      changedFilesList: changedFiles.slice(0, 15).map((f) => ({
        filename: f.filename,
        status: f.status || "modified",
        additions: Number(f.additions || 0),
        deletions: Number(f.deletions || 0),
      })),
      proofHash,
      ...triage,
      rawChangedFiles: changedFiles,
    });
  }

  for (const issue of rawIssues) {
    const triage = classifyIssueTriage(issue, {
      linkedPrs: issueToPrs.get(issue.number) || [],
      recentMergedPrs,
    });
    const box = makeBranchBoxName(repo, "issue", issue.number);
    const proofHash = await sha256Short(`${baseSnap.baseSha}|issue|${issue.number}|${triage.verdict}`);
    combined.push({
      kind: "issue",
      number: issue.number,
      box,
      title: String(issue.title || `Issue #${issue.number}`),
      body: String(issue.body || "").slice(0, 2000),
      author: String(issue.user?.login || ""),
      headRef: "",
      headSha: "",
      htmlUrl: String(issue.html_url || `${GITHUB_WEB}/${slug}/issues/${issue.number}`),
      updatedAt: String(issue.updated_at || issue.created_at || ""),
      workbenchUrl: `${cleanOrigin}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(box)}`,
      appUrl: `${cleanOrigin}/previews/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(box)}/`,
      shortUrl: `${cleanOrigin}/previews/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(box)}/`,
      changedFilesCount: 0,
      changedFilesList: [],
      proofHash,
      ...triage,
      rawChangedFiles: [],
    });
  }

  combined.sort((a, b) => b.score - a.score || b.number - a.number);

  let materializedCount = 0;
  let materializeErrors = 0;
  let registeredCount = 0;
  if (materializeBranches && typeof seedBranchFiles === "function") {
    await runWithConcurrency(combined, concurrency, async (item) => {
      try {
        const files = buildTriageBranchFiles({
          owner,
          repo,
          ownerHandle: ownerHandle || "spore",
          baseSha: baseSnap.baseSha,
          baseKey: baseSnap.baseKey,
          item,
          triage: item,
          changedFiles: item.rawChangedFiles,
          treeEntries: baseSnap.treeEntries,
          baseFileCount: baseSnap.fileCount,
        });
        const seeded = await seedBranchFiles(item.box, files, item);
        if (seeded && typeof seeded === "object") {
          if (seeded.ownerHandle) {item.ownerHandle = String(seeded.ownerHandle);}
          if (seeded.workbenchUrl) {item.workbenchUrl = String(seeded.workbenchUrl);}
          if (seeded.visibility) {item.visibility = String(seeded.visibility);}
          if (seeded.registered) {registeredCount += 1;}
        } else if (ownerHandle) {
          item.ownerHandle = ownerHandle;
          item.workbenchUrl = `${cleanOrigin}/${encodeURIComponent(ownerHandle)}/${encodeURIComponent(item.box)}`;
        }
        item.materialized = true;
        materializedCount += 1;
      } catch (err) {
        item.materialized = false;
        item.materializeError = String(err?.message || err);
        materializeErrors += 1;
      }
    });
  }

  const sanitizedItems = combined.map(({ rawChangedFiles: _raw, body: _body, ...rest }) => rest);

  const verdictCounts = {};
  const laneCounts = {};
  for (const item of sanitizedItems) {
    verdictCounts[item.verdict] = (verdictCounts[item.verdict] || 0) + 1;
    const laneKey = item.lane || "active";
    laneCounts[laneKey] = (laneCounts[laneKey] || 0) + 1;
  }

  const board = {
    ok: true,
    repo: slug,
    owner,
    repoName: repo,
    parentBox: sanitizeBranchSlug(repo) || "repo",
    ownerHandle: ownerHandle || "",
    visibility: ownerHandle ? visibility : "public",
    defaultBranch: baseSnap.defaultBranch,
    baseSha: baseSnap.baseSha,
    baseKey: baseSnap.baseKey,
    baseFileCount: baseSnap.fileCount,
    baseCached: baseSnap.cached,
    zeroContainers: true,
    copyOnWrite: true,
    syncedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    summary: {
      totalBranches: sanitizedItems.length,
      openPrs: rawPrs.length,
      openIssues: rawIssues.length,
      linkedIssues: issueToPrs.size,
      materializedCount,
      registeredCount,
      materializeErrors,
      verdicts: verdictCounts,
      lanes: laneCounts,
      cowDuplicatedBaseBytes: 0,
    },
    items: sanitizedItems,
  };

  await saveTriageBoard(env, owner, repo, board);
  return board;
}

export function buildParentRepoSporeFiles({ owner, repo, baseSha, baseKey, board, ownerHandle = "" }) {
  const slug = `${owner}/${repo}`;
  const boxName = sanitizeBranchSlug(repo) || "repo";
  const summary = board?.summary || {};
  const lanes = summary.lanes || {};
  const handlePrefix = ownerHandle ? `/${encodeURIComponent(ownerHandle)}` : "/spore";
  const allItems = Array.isArray(board?.items) ? board.items : [];
  const fontHref = [
    "https:",
    "",
    "fonts.googleapis.com",
    "css2?family=Google+Sans+Code:wght@400;500;600&family=Google+Sans+Flex:wght@400;500;600;700&display=swap",
  ].join("/");

  const readmeLines = [
    `# ${slug}`,
    "",
    `- **Parent Spore:** \`${boxName}\``,
    `- **Base SHA:** \`${String(baseSha || "").slice(0, 12)}\` (\`${Number(board?.baseFileCount || 0).toLocaleString("en-US")}\` files in shared R2 base, \`0 B\` duplicated)`,
    `- **Live CoW Branches:** \`${summary.totalBranches || 0}\` (\`${summary.openPrs || 0}\` PRs · \`${summary.openIssues || 0}\` Issues)`,
    `- **Action Lanes:** P0 Bugs \`${lanes["p0-bug"] || 0}\` · Quick Wins \`${lanes["quick-win"] || 0}\` · Stale/Dirty \`${lanes["stale-dirty"] || 0}\` · Active \`${lanes.active || 0}\` · Drafts \`${lanes.draft || 0}\``,
    "",
    "Open **Branches** in the Workbench header to inspect, filter by lane, fork a new CoW branch, or jump into any PR/Issue sandbox.",
    "",
  ];

  const describeBadge = (it) => {
    if (Array.isArray(it.likelyFixedBy) && it.likelyFixedBy.length > 0) {
      return { text: `Fixed by #${it.likelyFixedBy[0].pr}`, dot: "dot-good" };
    }
    if (Array.isArray(it.failingChecks) && it.failingChecks.length > 0) {
      return { text: `CI fail (${it.failingChecks.length})`, dot: "dot-danger" };
    }
    if (it.hasConflicts) {
      const behind = typeof it.behindBy === "number" && it.behindBy > 0 ? ` · ${it.behindBy} behind` : "";
      return { text: `Conflict${behind}`, dot: "dot-danger" };
    }
    if (it.lane === "p0-bug") {
      return { text: "P0 bug", dot: "dot-danger" };
    }
    if (it.lane === "quick-win") {
      if (it.isDocsOnly) {return { text: "Docs · quick win", dot: "dot-good" };}
      if (it.isTestOnly) {return { text: "Tests · quick win", dot: "dot-good" };}
      return { text: "Quick win", dot: "dot-good" };
    }
    if (it.lane === "stale-dirty") {
      const label = typeof it.behindBy === "number" && it.behindBy >= 30 ? `${it.behindBy} behind` : "Stale";
      return { text: label, dot: "dot-warn" };
    }
    if (it.lane === "draft" || it.draft) {
      return { text: "Draft", dot: "dot-neutral" };
    }
    return { text: "Active", dot: "dot-neutral" };
  };

  const rowsHtml = allItems
    .map((it) => {
      const href = `${handlePrefix}/${encodeURIComponent(it.box)}`;
      const badge = describeBadge(it);
      const metaParts = [badge.text];
      if (it.author) {metaParts.push(`@${it.author}`);}
      metaParts.push(it.box);
      const searchText = `${it.number} ${it.title || ""} ${it.box || ""} ${it.author || ""} ${badge.text}`.toLowerCase();
      return `<tr data-lane="${escapeHtml(it.lane || "active")}" data-kind="${escapeHtml(it.kind || "branch")}" data-box="${escapeHtml(it.box)}" data-search="${escapeHtml(searchText)}" data-href="${escapeHtml(href)}"><td class="c-dot"><span class="dot ${badge.dot}" title="${escapeHtml(badge.text)}" aria-label="${escapeHtml(badge.text)}"></span></td><td class="c-branch"><a class="branch-link" href="${escapeHtml(href)}" data-box="${escapeHtml(it.box)}" target="_top"><span class="title-txt">${escapeHtml(it.title)}</span><span class="sub">${escapeHtml(metaParts.join(" · "))}</span></a></td></tr>`;
    })
    .join("\n");

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${escapeHtml(slug)} · Spore Repo &amp; Branches</title>
<link rel="stylesheet" href="${escapeHtml(fontHref)}" />
<style>
:root { color-scheme: light; --bg: #ffffff; --surface: #fafafa; --recessed: #f4f4f5; --border: #e4e4e7; --cell-border: #ededf0; --text: #09090b; --subtle: #52525b; --muted: #71717a; --accent: #16a34a; --danger: #dc2626; --warn: #d97706; --neutral-dot: #a1a1aa; }
html.dark { color-scheme: dark; --bg: #0a0a0a; --surface: #111214; --recessed: #18191d; --border: #23252b; --cell-border: #1d1f25; --text: #f4f4f5; --subtle: #a1a1aa; --muted: #71717a; --accent: #4ade80; --danger: #f87171; --warn: #fbbf24; --neutral-dot: #52525b; }
@media (prefers-color-scheme: dark) { html:not(.light) { color-scheme: dark; --bg: #0a0a0a; --surface: #111214; --recessed: #18191d; --border: #23252b; --cell-border: #1d1f25; --text: #f4f4f5; --subtle: #a1a1aa; --muted: #71717a; --accent: #4ade80; --danger: #f87171; --warn: #fbbf24; --neutral-dot: #52525b; } }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Google Sans Flex", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; -webkit-font-smoothing: antialiased; }
main { max-width: 980px; margin: 0 auto; padding: 36px 24px 80px; display: flex; flex-direction: column; gap: 24px; }
.head { display: flex; flex-direction: column; gap: 6px; }
.title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
h1 { margin: 0; font-size: 24px; font-weight: 600; letter-spacing: -0.025em; line-height: 1.2; }
.sha-pill { display: inline-flex; align-items: center; min-height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); font-family: "Google Sans Code", ui-monospace, monospace; font-size: 11px; color: var(--subtle); }
.meta { font-family: "Google Sans Code", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--muted); }
.stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); border: 1px solid var(--border); border-radius: 12px; background: var(--bg); overflow: hidden; }
.stat { appearance: none; border: 0; border-right: 1px solid var(--cell-border); background: transparent; padding: 14px 16px; text-align: left; display: flex; flex-direction: column; gap: 4px; cursor: pointer; color: inherit; transition: background 0.12s ease; }
.stat:last-child { border-right: 0; }
.stat:hover { background: var(--surface); }
.stat[aria-pressed="true"] { background: var(--surface); box-shadow: inset 0 -2px 0 var(--text); }
.stat-top { display: flex; align-items: center; gap: 6px; }
.val { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; line-height: 1.15; }
.lbl { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-family: "Google Sans Code", ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap; }
.table-shell { border: 1px solid var(--border); border-radius: 12px; background: var(--bg); overflow: hidden; display: flex; flex-direction: column; }
.toolbar { padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.search { min-height: 34px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 12.5px; width: 280px; max-width: 100%; }
.search:focus { outline: 2px solid var(--border); outline-offset: 1px; }
.count { font-family: "Google Sans Code", ui-monospace, monospace; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.tbl-wrap { width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead th { padding: 9px 14px; text-align: left; font-family: "Google Sans Code", ui-monospace, monospace; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); background: var(--surface); border-bottom: 1px solid var(--border); border-right: 1px solid var(--cell-border); }
thead th:first-child { text-align: center; padding: 9px 0; }
thead th:last-child { border-right: 0; }
tbody tr { cursor: pointer; }
tbody td { padding: 0; vertical-align: middle; border-bottom: 1px solid var(--cell-border); border-right: 1px solid var(--cell-border); }
tbody td:last-child { border-right: 0; }
tbody tr:last-child td { border-bottom: 0; }
tbody tr:hover td { background: var(--surface); }
tbody tr[hidden] { display: none; }
.c-dot { width: 42px; text-align: center; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 999px; vertical-align: middle; }
.dot-good { background: var(--accent); }
.dot-danger { background: var(--danger); }
.dot-warn { background: var(--warn); }
.dot-neutral { background: var(--neutral-dot); }
.c-branch { width: auto; max-width: 0; overflow: hidden; }
.branch-link { display: flex; flex-direction: column; gap: 2px; padding: 13px 16px; color: inherit; text-decoration: none; min-height: 48px; min-width: 0; max-width: 100%; overflow: hidden; justify-content: center; }
.title-txt { display: block; font-size: 13.5px; font-weight: 500; color: var(--text); line-height: 1.38; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
tbody tr:hover .title-txt { text-decoration: underline; }
.sub { display: block; font-family: "Google Sans Code", ui-monospace, monospace; font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.empty { padding: 36px 16px; text-align: center; font-size: 13px; color: var(--muted); }
@media (max-width: 720px) {
  main { padding: 20px 14px 64px; gap: 18px; }
  .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stat { border-bottom: 1px solid var(--cell-border); padding: 12px 12px; }
  .search { width: 100%; }
}
</style>
</head>
<body>
<main>
  <header class="head">
    <div class="title-row">
      <h1>${escapeHtml(slug)}</h1>
      <span class="sha-pill">main · ${escapeHtml(String(baseSha || "").slice(0, 10))}</span>
    </div>
    <div class="meta">${escapeHtml(Number(board?.baseFileCount || 0).toLocaleString("en-US"))} base files in R2 · 0 B duplicated</div>
  </header>

  <section class="stats" id="stat-bar" aria-label="Filter by status">
    <button type="button" class="stat" data-filter="all" aria-pressed="true"><span class="stat-top"><span class="lbl">All</span></span><span class="val">${escapeHtml(Number(summary.totalBranches || 0).toLocaleString("en-US"))}</span></button>
    <button type="button" class="stat" data-filter="p0-bug" aria-pressed="false"><span class="stat-top"><span class="dot dot-danger"></span><span class="lbl">P0</span></span><span class="val">${escapeHtml(Number(lanes["p0-bug"] || 0).toLocaleString("en-US"))}</span></button>
    <button type="button" class="stat" data-filter="quick-win" aria-pressed="false"><span class="stat-top"><span class="dot dot-good"></span><span class="lbl">Quick Win</span></span><span class="val">${escapeHtml(Number(lanes["quick-win"] || 0).toLocaleString("en-US"))}</span></button>
    <button type="button" class="stat" data-filter="stale-dirty" aria-pressed="false"><span class="stat-top"><span class="dot dot-warn"></span><span class="lbl">Dirty</span></span><span class="val">${escapeHtml(Number(lanes["stale-dirty"] || 0).toLocaleString("en-US"))}</span></button>
    <button type="button" class="stat" data-filter="active" aria-pressed="false"><span class="stat-top"><span class="dot dot-neutral"></span><span class="lbl">Active</span></span><span class="val">${escapeHtml(Number(lanes.active || 0).toLocaleString("en-US"))}</span></button>
    <button type="button" class="stat" data-filter="draft" aria-pressed="false"><span class="stat-top"><span class="dot dot-neutral"></span><span class="lbl">Draft</span></span><span class="val">${escapeHtml(Number(lanes.draft || 0).toLocaleString("en-US"))}</span></button>
  </section>

  <section class="table-shell" aria-label="Branches">
    <div class="toolbar">
      <input type="search" id="branch-q" class="search" placeholder="Filter branches…" aria-label="Filter branches" />
      <span id="visible-count" class="count">${escapeHtml(Number(allItems.length).toLocaleString("en-US"))} of ${escapeHtml(Number(allItems.length).toLocaleString("en-US"))}</span>
    </div>
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th class="c-dot" aria-label="Status"></th>
            <th class="c-branch">Branch</th>
          </tr>
        </thead>
        <tbody id="branch-list">
          ${rowsHtml || '<tr><td colspan="2" class="empty">No branches synced yet.</td></tr>'}
        </tbody>
      </table>
    </div>
  </section>
</main>
<script>
(() => {
  let liveOwner = "";
  try {
    const inFrame = window.parent && window.parent !== window;
    const pDark = inFrame && window.parent.document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", Boolean(pDark));
    document.documentElement.classList.toggle("light", !pDark);
    const topPath = (window.top && window.top.location ? window.top.location.pathname : location.pathname) || "";
    const segs = topPath.split("/").filter(Boolean);
    if (segs.length >= 2 && segs[0] !== "app" && segs[0] !== "_" && segs[0] !== "preview" && segs[0] !== "spore") {
      liveOwner = segs[0];
    }
  } catch {}
  let active = "all";
  const qEl = document.getElementById("branch-q");
  const countEl = document.getElementById("visible-count");
  const rows = Array.from(document.querySelectorAll("#branch-list tr[data-lane]"));
  if (liveOwner) {
    for (const r of rows) {
      const box = r.getAttribute("data-box");
      if (!box) { continue; }
      const nextHref = "/" + encodeURIComponent(liveOwner) + "/" + encodeURIComponent(box);
      r.setAttribute("data-href", nextHref);
      const a = r.querySelector("a.branch-link");
      if (a) { a.setAttribute("href", nextHref); }
    }
  }
  const setFilter = (next) => {
    active = next || "all";
    for (const b of document.querySelectorAll("[data-filter]")) {
      b.setAttribute("aria-pressed", b.getAttribute("data-filter") === active ? "true" : "false");
    }
    const q = (qEl && qEl.value ? qEl.value : "").trim().toLowerCase();
    let shown = 0;
    for (const r of rows) {
      const laneOk = active === "all" || r.getAttribute("data-lane") === active;
      const qOk = !q || (r.getAttribute("data-search") || "").includes(q);
      const vis = laneOk && qOk;
      r.hidden = !vis;
      if (vis) { shown += 1; }
    }
    if (countEl) {
      countEl.textContent = shown.toLocaleString("en-US") + " of " + rows.length.toLocaleString("en-US");
    }
  };
  for (const btn of document.querySelectorAll("[data-filter]")) {
    btn.addEventListener("click", () => setFilter(btn.getAttribute("data-filter") || "all"));
  }
  for (const r of rows) {
    r.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest("a")) { return; }
      const href = r.getAttribute("data-href");
      if (href && window.top) { window.top.location.assign(href); }
    });
  }
  if (qEl) { qEl.addEventListener("input", () => setFilter(active)); }
})();
</script>
</body>
</html>
`;

  return {
    "README.md": readmeLines.join("\n"),
    "index.html": indexHtml,
    ".spore/cow-base.json": JSON.stringify(
      {
        version: 1,
        mode: "copy-on-write-parent",
        repo: slug,
        owner,
        repoName: repo,
        baseSha,
        baseKey,
        createdAt: new Date().toISOString(),
      },
      null,
      2
    ),
    ".spore/github-origin.json": JSON.stringify(
      {
        version: 1,
        owner,
        repo,
        slug,
        branch: board?.defaultBranch || "main",
        baseSha,
        mode: "parent-repo-spore",
      },
      null,
      2
    ),
  };
}

