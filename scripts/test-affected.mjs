import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REGISTRY_PATH = path.join(ROOT, "golden-paths.json");

export function loadRegistry() {
  return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
}

export function selectAffectedPlan(changedFiles, registry = loadRegistry()) {
  const normalized = [...new Set((changedFiles || []).map((f) => String(f).trim()).filter(Boolean))];
  if (normalized.length === 0) {
    return {
      mode: "fast",
      reason: "no_changed_files",
      paths: [],
      specIds: [],
      testFiles: [],
    };
  }

  const coreSet = new Set([...(registry.coreFiles || []), ...(registry.protectedGuardFiles || [])]);
  const touchesCore = normalized.some((f) => coreSet.has(f) || f === "package.json");
  if (touchesCore) {
    return {
      mode: "full",
      reason: "core_or_guard_file_changed",
      paths: registry.paths.map((p) => p.id),
      specIds: registry.paths.map((p) => p.id),
      testFiles: [
        ...registry.paths.map((p) => p.e2eTest),
        registry.fuzzSuite,
        "test/golden-guards.test.mjs",
        "test/*.test.mjs",
      ],
    };
  }

  const matchedPaths = [];
  const testSet = new Set();

  for (const gp of registry.paths) {
    const owned = new Set([
      ...gp.ownerFiles,
      gp.spec,
      gp.e2eTest,
      ...gp.unitTests,
    ]);
    if (normalized.some((f) => owned.has(f))) {
      matchedPaths.push(gp.id);
      testSet.add(gp.e2eTest);
      for (const ut of gp.unitTests) {
        testSet.add(ut);
      }
    }
  }

  const touchedFuzz = normalized.includes(registry.fuzzSuite);
  if (matchedPaths.length > 0 || touchedFuzz) {
    testSet.add(registry.fuzzSuite);
    testSet.add("test/golden-guards.test.mjs");
    return {
      mode: "targeted",
      reason: "golden_path_files_changed",
      paths: matchedPaths,
      specIds: matchedPaths,
      testFiles: [...testSet],
    };
  }

  const directTests = normalized.filter((f) => f.startsWith("test/") && f.endsWith(".test.mjs"));
  return {
    mode: "fast",
    reason: "no_golden_path_touched",
    paths: [],
    specIds: [],
    testFiles: directTests,
  };
}

function detectChangedFiles(baseRef) {
  const files = new Set();
  if (baseRef) {
    const diff = spawnSync("git", ["diff", "--name-only", `${baseRef}...HEAD`], { cwd: ROOT, encoding: "utf8" });
    if (diff.status === 0) {
      for (const line of diff.stdout.split(/\r?\n/)) {
        if (line.trim()) {files.add(line.trim());}
      }
    }
  }
  const wt = spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
  if (wt.status === 0) {
    for (const line of wt.stdout.split(/\r?\n/)) {
      const entry = line.slice(3).trim();
      if (!entry) {continue;}
      const arrow = entry.indexOf(" -> ");
      files.add(arrow !== -1 ? entry.slice(arrow + 4) : entry);
    }
  }
  return [...files];
}

function expandGlobs(patterns) {
  const out = [];
  for (const pat of patterns) {
    if (pat === "test/*.test.mjs") {
      const dir = path.join(ROOT, "test");
      for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".test.mjs")).sort()) {
        out.push(`test/${name}`);
      }
    } else if (fs.existsSync(path.join(ROOT, pat))) {
      out.push(pat);
    }
  }
  return [...new Set(out)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const baseIdx = args.indexOf("--base");
  const baseRef = baseIdx !== -1 ? args[baseIdx + 1] : process.env.TEST_BASE_REF || null;
  const filesIdx = args.indexOf("--files");
  const changed = filesIdx !== -1 ? args.slice(filesIdx + 1) : detectChangedFiles(baseRef);
  const plan = selectAffectedPlan(changed);

  console.log(
    `[test-affected] mode=${plan.mode} reason=${plan.reason} paths=${plan.paths.join(",") || "none"}`
  );

  if (plan.specIds.length > 0) {
    const specRun = spawnSync("node", ["scripts/model-check.mjs", ...plan.specIds], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (specRun.status !== 0) {
      process.exit(specRun.status ?? 1);
    }
  }

  const testFiles = expandGlobs(plan.testFiles);
  if (testFiles.length === 0) {
    console.log("[test-affected] Fast path: no golden paths or test files touched.");
    process.exit(0);
  }

  const run = spawnSync("node", ["--test", ...testFiles], { cwd: ROOT, stdio: "inherit" });
  process.exit(run.status ?? 1);
}
