import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEST_DIR = path.join(ROOT, "test");
const MAX_INCLUDES_RATIO = 0.25;
const MIN_ASSERTS_FOR_RATIO = 12;

export function inspectTestFileHygiene(filePath, source) {
  const rel = path.relative(ROOT, filePath);
  const issues = [];
  const assertMatches = source.match(/\bassert\.[a-zA-Z0-9_]+\(/g) || [];
  const includesMatches = source.match(/\.includes\(/g) || [];
  const assertCount = assertMatches.length;
  const includesCount = includesMatches.length;

  if (assertCount === 0) {
    issues.push(`${rel}: contains 0 assertions`);
  }
  if (assertCount >= MIN_ASSERTS_FOR_RATIO && includesCount / assertCount > MAX_INCLUDES_RATIO) {
    const pct = Math.round((includesCount / assertCount) * 100);
    issues.push(
      `${rel}: brittle substring-assert density ${includesCount}/${assertCount} (${pct}% > ${Math.round(MAX_INCLUDES_RATIO * 100)}%); parse or execute generated artifacts instead of .includes() scraping`,
    );
  }
  const configScrapes = source.match(/CfConfig[\s\S]{0,400}\.includes\(\s*['"](?:bindings|env|main|worker|triggers|exports):/g) || [];
  if (configScrapes.length > 0) {
    issues.push(
      `${rel}: scrapes generated cloudflare.config.ts via .includes() (${configScrapes.length}x); use test/helpers/validate-cf-config.mjs instead`,
    );
  }
  return { rel, assertCount, includesCount, issues };
}

export function runTestHygieneAudit() {
  const entries = fs.readdirSync(TEST_DIR).filter((name) => name.endsWith(".test.mjs")).sort();
  const reports = [];
  const failures = [];
  for (const name of entries) {
    const full = path.join(TEST_DIR, name);
    const source = fs.readFileSync(full, "utf8");
    const report = inspectTestFileHygiene(full, source);
    reports.push(report);
    failures.push(...report.issues);
  }
  return { ok: failures.length === 0, filesChecked: reports.length, failures, reports };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runTestHygieneAudit();
  if (!result.ok) {
    for (const msg of result.failures) console.error(`[test-hygiene] ${msg}`);
    process.exit(1);
  }
  console.log(`Test hygiene clean across ${result.filesChecked} test files.`);
}
