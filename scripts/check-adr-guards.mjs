import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { verifyDriftLock } from "./check-drift-lock.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const REGISTRY_PATH = path.join(ROOT, "golden-paths.json");

const DISABLE_PATTERNS = [
  { label: ["oxlint", "disable"].join("-"), re: new RegExp(`${["oxlint", "disable"].join("-")}`, "i") },
  { label: ["eslint", "disable"].join("-"), re: new RegExp(`${["eslint", "disable"].join("-")}`, "i") },
  { label: ["@ts", "ignore"].join("-"), re: new RegExp(`${["@ts", "ignore"].join("-")}`, "i") },
  { label: ["@ts", "nocheck"].join("-"), re: new RegExp(`${["@ts", "nocheck"].join("-")}`, "i") },
  { label: ["@ts", "expect", "error"].join("-"), re: new RegExp(`${["@ts", "expect", "error"].join("-")}`, "i") },
  { label: ["semguard", "ignore"].join("-"), re: new RegExp(`${["semguard", "ignore"].join("-")}`, "i") },
];

const SKIP_TEST_PATTERNS = [
  { label: "test.skip", re: /\b(?:test|it|describe)\.skip\s*\(/ },
  { label: "test.only", re: /\b(?:test|it|describe)\.only\s*\(/ },
  { label: "test.todo", re: /\b(?:test|it)\.todo\s*\(/ },
  { label: "{ skip: true }", re: /\{\s*skip\s*:\s*true\b/ },
  { label: "{ only: true }", re: /\{\s*only\s*:\s*true\b/ },
];

const BYPASS_FLAG_PATTERNS = [
  { label: ["--no", "verify"].join("-"), re: new RegExp(`${["--no", "verify"].join("-")}`) },
  { label: ["HUSKY", "0"].join("="), re: new RegExp(`${["HUSKY", "0"].join("=")}`) },
];

const DUPLICATE_PRIMITIVE_RE =
  /\bfunction\s+(sha256Hex|canonicalize|canonicalValue|sanitizeRegistryBoxName|normalizeBoxName)\s*\(/g;

const FORBIDDEN_CONTAINER_RE = /@cloudflare\/sandbox|durable_objects.*container|new_sqlite_containers|"containers"\s*:/;
const FORBIDDEN_UI_IMPORT_RE = /\bfrom\s+["'](?:react|react-dom|preact|vue)(?:\/[^"']*)?["']/;

const SELF_GUARD_EXEMPT_FILES = new Set([
  "scripts/check-adr-guards.mjs",
  "test/golden-guards.test.mjs",
]);

const CONTAINER_ALLOWLIST_FILES = new Set([
  "src/rail-gate.mjs",
  "src/rail-triad.mjs",
  "src/cell/deployer.mjs",
  "src/box-preview.mjs",
  "test/rail-gate.test.mjs",
  "test/rail-triad.test.mjs",
  "test/cell-deployer.test.mjs",
  "test/box-preview.test.mjs",
  "test/golden-e2e/rail-deploy-gate.e2e.test.mjs",
  "test/golden-guards.test.mjs",
  "scripts/check-adr-guards.mjs",
]);

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".cache" || entry.name === ".wrangler") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

export function inspectSourceForAdrGuards(relPath, content, opts = {}) {
  const { isTestFile = false, isGoldenOwner = false, isSiteFile = false, isWorkflowOrScript = false } = opts;
  const failures = [];

  if (!SELF_GUARD_EXEMPT_FILES.has(relPath)) {
    for (const { label, re } of DISABLE_PATTERNS) {
      if (re.test(content)) {
        failures.push(
          `[ADR-004] ${relPath}: forbidden guard suppression "${label}". Fix: remove "${label}" and fix the underlying lint/type error.`
        );
      }
    }
  }

  if (isTestFile && !SELF_GUARD_EXEMPT_FILES.has(relPath)) {
    for (const { label, re } of SKIP_TEST_PATTERNS) {
      if (re.test(content)) {
        failures.push(
          `[ADR-004] ${relPath}: skipped or isolated test "${label}" is forbidden. Fix: remove "${label}" so all tests execute in CI.`
        );
      }
    }
  }

  if (isWorkflowOrScript && !SELF_GUARD_EXEMPT_FILES.has(relPath)) {
    for (const { label, re } of BYPASS_FLAG_PATTERNS) {
      if (re.test(content)) {
        failures.push(
          `[ADR-004] ${relPath}: hook bypass flag "${label}" is forbidden. Fix: remove "${label}" from scripts/workflows.`
        );
      }
    }
  }

  if (isGoldenOwner && relPath !== "src/core/primitives.mjs") {
    DUPLICATE_PRIMITIVE_RE.lastIndex = 0;
    const match = DUPLICATE_PRIMITIVE_RE.exec(content);
    if (match) {
      failures.push(
        `[ADR-002] ${relPath}: re-declares canonical primitive "${match[1]}". Fix: import "${match[1]}" from "./core/primitives.mjs" and delete the local duplicate.`
      );
    }
  }

  if (!CONTAINER_ALLOWLIST_FILES.has(relPath) && FORBIDDEN_CONTAINER_RE.test(content)) {
    failures.push(
      `[ADR-001] ${relPath}: forbidden Cloudflare Container / @cloudflare/sandbox reference. Fix: remove container usage and use Durable Objects only.`
    );
  }

  if (isSiteFile && FORBIDDEN_UI_IMPORT_RE.test(content)) {
    failures.push(
      `[ADR-005] ${relPath}: forbidden non-Effect UI framework import. Fix: use pure effect/ui + effect/ui/html.`
    );
  }

  return failures;
}

function getChangedFiles(baseRef) {
  if (!baseRef) {
    return [];
  }
  const res = spawnSync("git", ["diff", "--name-only", `${baseRef}...HEAD`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    return [];
  }
  return res.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function runAdrGuards({ baseRef = null, skipDrift = false } = {}) {
  const failures = [];
  if (!fs.existsSync(REGISTRY_PATH)) {
    return {
      ok: false,
      failures: ["[ADR-003] Missing golden-paths.json. Fix: restore the golden path registry."],
    };
  }
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
  const goldenOwnerSet = new Set();

  for (const gp of registry.paths) {
    for (const f of gp.ownerFiles) {
      goldenOwnerSet.add(f);
      if (!fs.existsSync(path.join(ROOT, f))) {
        failures.push(`[ADR-003] Golden path "${gp.id}" references missing owner file "${f}". Fix: update golden-paths.json or restore "${f}".`);
      }
    }
    if (!fs.existsSync(path.join(ROOT, gp.spec))) {
      failures.push(`[ADR-003] Golden path "${gp.id}" is missing formal spec "${gp.spec}". Fix: add "${gp.spec}" and run \`npm run specs:check\`.`);
    }
    if (!fs.existsSync(path.join(ROOT, gp.e2eTest))) {
      failures.push(`[ADR-003] Golden path "${gp.id}" is missing E2E test "${gp.e2eTest}". Fix: add "${gp.e2eTest}".`);
    }
    for (const ut of gp.unitTests) {
      if (!fs.existsSync(path.join(ROOT, ut))) {
        failures.push(`[ADR-003] Golden path "${gp.id}" references missing unit test "${ut}". Fix: update golden-paths.json.`);
      }
    }
  }
  if (!fs.existsSync(path.join(ROOT, registry.fuzzSuite))) {
    failures.push(`[ADR-003] Missing boundary fuzz suite "${registry.fuzzSuite}". Fix: restore "${registry.fuzzSuite}".`);
  }

  const srcFiles = walkFiles(path.join(ROOT, "src"), [".mjs", ".js", ".ts"]);
  const siteFiles = walkFiles(path.join(ROOT, "site", "src"), [".ts", ".mjs", ".js"]);
  const testFiles = walkFiles(path.join(ROOT, "test"), [".mjs", ".js", ".ts"]);
  const scriptFiles = walkFiles(path.join(ROOT, "scripts"), [".mjs", ".js", ".sh"]);
  const workflowFiles = walkFiles(path.join(ROOT, ".github", "workflows"), [".yml", ".yaml"]);

  for (const abs of srcFiles) {
    const rel = path.relative(ROOT, abs);
    const content = fs.readFileSync(abs, "utf8");
    failures.push(...inspectSourceForAdrGuards(rel, content, { isGoldenOwner: goldenOwnerSet.has(rel) }));
  }
  for (const abs of siteFiles) {
    const rel = path.relative(ROOT, abs);
    const content = fs.readFileSync(abs, "utf8");
    failures.push(...inspectSourceForAdrGuards(rel, content, { isSiteFile: true, isGoldenOwner: goldenOwnerSet.has(rel) }));
  }
  for (const abs of testFiles) {
    const rel = path.relative(ROOT, abs);
    const content = fs.readFileSync(abs, "utf8");
    failures.push(...inspectSourceForAdrGuards(rel, content, { isTestFile: true }));
  }
  for (const abs of [...scriptFiles, ...workflowFiles]) {
    const rel = path.relative(ROOT, abs);
    const content = fs.readFileSync(abs, "utf8");
    failures.push(...inspectSourceForAdrGuards(rel, content, { isWorkflowOrScript: true }));
  }
  for (const cfgFile of ["wrangler.jsonc", "cloudflare.config.ts", "package.json"]) {
    const abs = path.join(ROOT, cfgFile);
    if (fs.existsSync(abs)) {
      const content = fs.readFileSync(abs, "utf8");
      failures.push(...inspectSourceForAdrGuards(cfgFile, content, { isWorkflowOrScript: cfgFile === "package.json" }));
    }
  }

  if (!skipDrift) {
    const drift = verifyDriftLock({ baseRef });
    if (!drift.ok) {
      failures.push(...drift.failures);
    }
  }

  const changed = getChangedFiles(baseRef);
  if (changed.length > 0) {
    const protectedSet = new Set(registry.protectedGuardFiles || []);
    const touchedGuards = changed.filter((f) => protectedSet.has(f));
    const touchedAdr = changed.some((f) => f.startsWith("docs/adr/") && f.endsWith(".md"));
    if (touchedGuards.length > 0 && !touchedAdr) {
      failures.push(
        `[ADR-004] Protected guard files modified without an ADR update (${touchedGuards.join(", ")}). Fix: document the guard change in docs/adr/ alongside your edit.`
      );
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    checkedCount: srcFiles.length + siteFiles.length + testFiles.length + scriptFiles.length + workflowFiles.length,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const baseIdx = args.indexOf("--base");
  const baseRef = baseIdx !== -1 ? args[baseIdx + 1] : process.env.GUARD_BASE_REF || null;
  const result = runAdrGuards({ baseRef });
  if (!result.ok) {
    for (const msg of result.failures) {
      console.error(msg);
    }
    process.exit(1);
  }
  console.log(`ADR guards clean across ${result.checkedCount} files.`);
}
