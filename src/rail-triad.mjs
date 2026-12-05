import { runBitproofZeroMultiply, verifyBitproofCertificate } from "./bitproof-model.mjs";

export const DEFAULT_ALLOWED_REGISTRY_HOSTS = Object.freeze(["registry.npmjs.org"]);

const LOCKFILE_NAME = "package-lock.json";
const REGEX_PREFIX_KEYWORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
]);
const REGEX_PREFIX_CHARS = "([{,;:=!&|?+-*%<>~^}";
const WORD_CHAR_RE = /[A-Za-z0-9_$]/;
const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const JS_FILE_RE = /\.[cm]?js$/;
const SYNTAX_EXTENSIONS = [".js", ".mjs", ".cjs"];
const CONFIG_FILE_RE = /(?:^|\/)(?:wrangler[^/]*|cloudflare\.config[^/]*)\.(?:json|jsonc|json5|toml|ts|mjs|js)$|\.(?:json|jsonc|json5|toml)$/;
const CONTAINER_MARKERS = Object.freeze([
  Object.freeze({ label: "cloudflare_sandbox_import", pattern: /@cloudflare\/sandbox/ }),
  Object.freeze({ label: "containers_binding", pattern: /["']?containers["']?\s*:/ }),
]);
const SECRET_PATTERNS = Object.freeze([
  Object.freeze({ label: "aws_access_key_id", pattern: /\bAKIA[0-9A-Z]{16}\b/, skipLockfiles: false }),
  Object.freeze({
    label: "cloudflare_api_token",
    pattern: /(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]{40}(?![A-Za-z0-9_-]))(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{40}/,
    skipLockfiles: true,
  }),
  Object.freeze({ label: "private_key_header", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, skipLockfiles: false }),
]);
const TOOTHLESS_PATTERNS = Object.freeze([
  Object.freeze({ label: "assert_ok_true", pattern: /\bassert(?:\.\w+)?\s*\(\s*true\s*\)/ }),
  Object.freeze({ label: "assert_true_true", pattern: /\bassert\.(?:equal|strictEqual|deepEqual)\s*\(\s*true\s*,\s*true\s*\)/ }),
  Object.freeze({ label: "expect_true_true", pattern: /\bexpect\s*\(\s*true\s*\)\s*\.to(?:Be|Equal)\s*\(\s*true\s*\)/ }),
]);
const ASSERTION_RE = /\bassert(?:\.\w+)?\s*\(|\bexpect\s*\(/;

function workspaceEntries(fileMap) {
  if (fileMap instanceof Map) {return [...fileMap.entries()];}
  if (fileMap && typeof fileMap === "object") {return Object.entries(fileMap);}
  return [];
}

function toUtf8(value) {
  if (typeof value === "string") {return value;}
  if (value instanceof Uint8Array) {return new TextDecoder().decode(value);}
  return String(value === undefined || value === null ? "" : value);
}

function basename(path) {
  const parts = String(path).split("/");
  return parts[parts.length - 1];
}

function unsafePathReason(path) {
  const raw = String(path);
  if (raw.length === 0) {return "empty_path";}
  if (raw.includes(String.fromCharCode(0))) {return "nul_byte_path";}
  if (raw.startsWith("/")) {return "absolute_path";}
  if (raw.split("/").includes("..")) {return "path_traversal";}
  return null;
}

function isTestFile(path) {
  const raw = String(path);
  const parts = raw.split("/");
  if (parts.includes("test") || parts.includes("tests") || parts.includes("__tests__")) {return true;}
  return TEST_FILE_RE.test(raw);
}

function hasJsExtension(path) {
  const raw = String(path).toLowerCase();
  return SYNTAX_EXTENSIONS.some((extension) => raw.endsWith(extension));
}

function isWorkerFile(path) {
  return basename(path) === "worker.js";
}

function scanSecrets(path, text) {
  const lockfile = basename(path) === LOCKFILE_NAME;
  const hits = [];
  for (const pattern of SECRET_PATTERNS) {
    if (lockfile && pattern.skipLockfiles) {continue;}
    if (pattern.pattern.test(text)) {hits.push(pattern.label);}
  }
  return hits;
}

function scanContainerMarkers(path, text) {
  const configLike = CONFIG_FILE_RE.test(String(path));
  const hits = [];
  for (const marker of CONTAINER_MARKERS) {
    if (marker.label === "containers_binding" && !configLike) {continue;}
    if (marker.pattern.test(text)) {hits.push(marker.label);}
  }
  return hits;
}

export async function scanWorkspaceWithBitproof(fileMap, model) {
  const findings = [];
  const blockedReasons = [];
  const containerMarkers = [];
  const entries = workspaceEntries(fileMap);
  const verdict = await verifyBitproofCertificate(model);
  if (!verdict.ok) {
    blockedReasons.push(`bitproof_model_unverified:${verdict.reason}`);
  }
  let multiplies = 0;
  let filesScanned = 0;
  for (const [path, content] of entries) {
    const pathReason = unsafePathReason(path);
    if (pathReason) {
      blockedReasons.push(`unsafe_path:${String(path)}:${pathReason}`);
      continue;
    }
    filesScanned += 1;
    const text = toUtf8(content);
    const secrets = scanSecrets(path, text);
    const containers = scanContainerMarkers(path, text);
    for (const marker of containers) {
      containerMarkers.push({ path: String(path), label: marker });
      blockedReasons.push(`container_marker:${String(path)}:${marker}`);
    }
    if (secrets.length > 0) {
      findings.push({ path: String(path), label: "block", score: 0, matchedFeatures: [], secrets });
      blockedReasons.push(`secret_leak:${String(path)}:${secrets.join(",")}`);
    }
    if (!verdict.ok) {continue;}
    const run = runBitproofZeroMultiply(model, text);
    multiplies += run.multiplies;
    if (!run.ok) {
      blockedReasons.push(`bitproof_run_failed:${String(path)}:${run.reason}`);
      findings.push({ path: String(path), label: "block", score: run.score, matchedFeatures: run.matchedFeatures, secrets });
      continue;
    }
    if (run.label === "block") {
      findings.push({ path: String(path), label: run.label, score: run.score, matchedFeatures: run.matchedFeatures, secrets });
      blockedReasons.push(`bitproof_block:${String(path)}:score=${run.score}`);
    }
  }
  return {
    ok: blockedReasons.length === 0,
    stage: "bitproof",
    modelId: verdict.ok ? verdict.modelId : (model && model.modelId) || null,
    verified: verdict.ok,
    verifyReason: verdict.reason,
    certHash: verdict.ok ? verdict.certHash : null,
    bytes: verdict.ok ? verdict.bytes : 0,
    multiplies,
    filesScanned,
    findings,
    containerMarkers,
    zeroContainers: containerMarkers.length === 0,
    blockedReasons,
  };
}

function collectResolved(node, trail, out, depth) {
  if (!node || typeof node !== "object" || depth > 64) {return;}
  if (typeof node.resolved === "string") {out.push({ trail, resolved: node.resolved });}
  for (const key of ["packages", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    const child = node[key];
    if (!child || typeof child !== "object") {continue;}
    for (const name of Object.keys(child)) {
      collectResolved(child[name], `${trail}/${key}/${name}`, out, depth + 1);
    }
  }
}

function hostOf(resolved) {
  let url;
  try {
    url = new URL(resolved);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {return null;}
  return url.hostname.toLowerCase();
}

export function checkLockfileGate(fileMap, allowedHosts = DEFAULT_ALLOWED_REGISTRY_HOSTS) {
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    return { ok: false, stage: "lockfile", reason: "allowed_hosts_invalid", violations: [], checkedUrls: 0, present: false };
  }
  const allow = new Set(allowedHosts.filter((host) => typeof host === "string" && host.length > 0).map((host) => host.toLowerCase()));
  if (allow.size === 0) {
    return { ok: false, stage: "lockfile", reason: "allowed_hosts_invalid", violations: [], checkedUrls: 0, present: false };
  }
  const lockfiles = workspaceEntries(fileMap).filter(([path]) => basename(path) === LOCKFILE_NAME);
  if (lockfiles.length === 0) {
    return { ok: true, stage: "lockfile", reason: "no_lockfile", violations: [], checkedUrls: 0, present: false, allowedHosts: [...allow] };
  }
  const violations = [];
  let checkedUrls = 0;
  for (const [path, content] of lockfiles) {
    const pathReason = unsafePathReason(path);
    if (pathReason) {
      violations.push({ path: String(path), resolved: null, host: null, reason: `unsafe_path:${pathReason}` });
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(toUtf8(content));
    } catch (error) {
      return {
        ok: false,
        stage: "lockfile",
        reason: "lockfile_invalid_json",
        detail: String(error && error.message ? error.message : error),
        path: String(path),
        violations: [{ path: String(path), resolved: null, host: null, reason: "lockfile_invalid_json" }],
        checkedUrls: 0,
        present: true,
        allowedHosts: [...allow],
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        stage: "lockfile",
        reason: "lockfile_not_object",
        path: String(path),
        violations: [{ path: String(path), resolved: null, host: null, reason: "lockfile_not_object" }],
        checkedUrls: 0,
        present: true,
        allowedHosts: [...allow],
      };
    }
    const resolvedEntries = [];
    collectResolved(parsed, String(path), resolvedEntries, 0);
    for (const entry of resolvedEntries) {
      checkedUrls += 1;
      const host = hostOf(entry.resolved);
      if (host === null) {
        violations.push({ path: entry.trail, resolved: entry.resolved, host: null, reason: "unparsable_or_non_http_resolved" });
        continue;
      }
      if (!allow.has(host)) {
        violations.push({ path: entry.trail, resolved: entry.resolved, host, reason: "host_not_allowlisted" });
      }
    }
  }
  return {
    ok: violations.length === 0,
    stage: "lockfile",
    reason: violations.length === 0 ? "registry_allowlist_ok" : "registry_allowlist_violation",
    violations,
    checkedUrls,
    present: true,
    allowedHosts: [...allow],
  };
}

function scanDelimiters(text) {
  const errors = [];
  const stack = [];
  let mode = "code";
  let line = 1;
  let index = 0;
  let previous = "";
  while (index < text.length) {
    const char = text[index];
    if (mode === "line-comment") {
      if (char === "\n") {mode = "code"; line += 1;}
      index += 1;
      continue;
    }
    if (mode === "block-comment") {
      if (char === "\n") {line += 1;}
      else if (char === "*" && text[index + 1] === "/") {mode = "code"; index += 2; continue;}
      index += 1;
      continue;
    }
    if (mode === "single" || mode === "double") {
      if (char === "\\") {index += 2; continue;}
      if (char === "\n") {
        errors.push({ line, message: "unterminated_string_literal" });
        mode = "code";
        line += 1;
        index += 1;
        continue;
      }
      if ((mode === "single" && char === "'") || (mode === "double" && char === '"')) {
        mode = "code";
        previous = "str";
      }
      index += 1;
      continue;
    }
    if (mode === "template") {
      if (char === "\\") {index += 2; continue;}
      if (char === "`") {mode = "code"; previous = "str"; index += 1; continue;}
      if (char === "$" && text[index + 1] === "{") {
        stack.push({ kind: "template", line });
        mode = "code";
        previous = "{";
        index += 2;
        continue;
      }
      if (char === "\n") {line += 1;}
      index += 1;
      continue;
    }
    if (mode === "regex" || mode === "regex-class") {
      if (char === "\\") {index += 2; continue;}
      if (char === "\n") {
        errors.push({ line, message: "unterminated_regex_literal" });
        mode = "code";
        line += 1;
        index += 1;
        continue;
      }
      if (mode === "regex" && char === "[") {mode = "regex-class"; index += 1; continue;}
      if (mode === "regex-class" && char === "]") {mode = "regex"; index += 1; continue;}
      if (mode === "regex" && char === "/") {mode = "code"; previous = "str"; index += 1; continue;}
      index += 1;
      continue;
    }
    if (char === "\n") {line += 1; index += 1; continue;}
    if (char === " " || char === "\t" || char === "\r") {index += 1; continue;}
    if (char === "/" && text[index + 1] === "/") {mode = "line-comment"; index += 2; continue;}
    if (char === "/" && text[index + 1] === "*") {mode = "block-comment"; index += 2; continue;}
    if (char === "/") {
      const regexAllowed = previous === "" || REGEX_PREFIX_KEYWORDS.has(previous) || REGEX_PREFIX_CHARS.includes(previous);
      mode = regexAllowed ? "regex" : "code";
      previous = "/";
      index += 1;
      continue;
    }
    if (char === "'") {mode = "single"; index += 1; continue;}
    if (char === '"') {mode = "double"; index += 1; continue;}
    if (char === "`") {mode = "template"; index += 1; continue;}
    if (char === "(" || char === "[" || char === "{") {
      stack.push({ kind: char, line });
      previous = char;
      index += 1;
      continue;
    }
    if (char === ")" || char === "]" || char === "}") {
      const top = stack.pop();
      const expected = char === ")" ? "(" : char === "]" ? "[" : "{";
      if (!top) {
        errors.push({ line, message: `unexpected_closer_${char}` });
      } else if (top.kind === "template") {
        if (char === "}") {mode = "template";}
        else {
          errors.push({ line, message: `mismatched_closer_${char}_expected_template_expression` });
          stack.push(top);
        }
      } else if (top.kind !== expected) {
        errors.push({ line, message: `mismatched_closer_${char}_expected_${top.kind}` });
      }
      previous = char;
      index += 1;
      continue;
    }
    if (WORD_CHAR_RE.test(char)) {
      let end = index;
      while (end < text.length && WORD_CHAR_RE.test(text[end])) {end += 1;}
      previous = text.slice(index, end);
      index = end;
      continue;
    }
    previous = char;
    index += 1;
  }
  const openMode = {
    single: "unterminated_string_literal",
    double: "unterminated_string_literal",
    template: "unterminated_template_literal",
    regex: "unterminated_regex_literal",
    "regex-class": "unterminated_regex_literal",
    "block-comment": "unterminated_block_comment",
  }[mode];
  if (openMode) {errors.push({ line, message: openMode });}
  for (const entry of stack) {
    errors.push({ line: entry.line, message: entry.kind === "template" ? "unterminated_template_expression" : `unclosed_${entry.kind}` });
  }
  return errors;
}

export function checkTeethAndSyntax(fileMap) {
  const toothless = [];
  const syntax = [];
  const testFiles = [];
  let checkedFiles = 0;
  for (const [path, content] of workspaceEntries(fileMap)) {
    const pathReason = unsafePathReason(path);
    if (pathReason) {
      syntax.push({ path: String(path), line: 0, message: `unsafe_path:${pathReason}` });
      continue;
    }
    const text = toUtf8(content);
    const test = isTestFile(path);
    if (test) {
      testFiles.push(String(path));
      let hits = 0;
      for (const pattern of TOOTHLESS_PATTERNS) {
        if (pattern.pattern.test(text)) {
          hits += 1;
          toothless.push({ path: String(path), label: pattern.label });
        }
      }
      if (hits === 0 && !ASSERTION_RE.test(text)) {
        toothless.push({ path: String(path), label: "no_assertions" });
      }
    }
    if (isWorkerFile(path) && text.trim() === "") {
      syntax.push({ path: String(path), line: 1, message: "worker_empty" });
    }
    const syntaxRelevant = isWorkerFile(path) || test || hasJsExtension(path) || JS_FILE_RE.test(String(path));
    if (!syntaxRelevant) {continue;}
    checkedFiles += 1;
    for (const error of scanDelimiters(text)) {
      syntax.push({ path: String(path), line: error.line, message: error.message });
    }
  }
  return {
    ok: toothless.length === 0 && syntax.length === 0,
    stage: "teeth",
    toothless,
    syntax,
    testFiles,
    checkedFiles,
  };
}

export async function runTriadReleaseGate({ fileMap, model, allowedHosts } = {}) {
  const bitproof = await scanWorkspaceWithBitproof(fileMap, model);
  const lockfile = checkLockfileGate(fileMap, allowedHosts);
  const teeth = checkTeethAndSyntax(fileMap);
  const blockedReasons = [];
  for (const reason of bitproof.blockedReasons) {blockedReasons.push(`bitproof: ${reason}`);}
  if (!lockfile.ok) {
    if (lockfile.violations.length === 0) {
      blockedReasons.push(`lockfile: ${lockfile.reason}`);
    }
    for (const violation of lockfile.violations) {
      blockedReasons.push(`lockfile: ${violation.reason}:${violation.path}:${String(violation.host ?? violation.resolved)}`);
    }
  }
  for (const entry of teeth.toothless) {blockedReasons.push(`teeth: toothless_assertion:${entry.path}:${entry.label}`);}
  for (const entry of teeth.syntax) {blockedReasons.push(`teeth: syntax:${entry.path}:${entry.line}:${entry.message}`);}
  return {
    ok: blockedReasons.length === 0,
    stages: { bitproof, lockfile, teeth },
    blockedReasons,
    zeroContainers: bitproof.zeroContainers,
  };
}
