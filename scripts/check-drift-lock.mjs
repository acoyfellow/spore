import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REGISTRY_PATH = path.join(ROOT, "golden-paths.json");
const LOCK_PATH = path.join(ROOT, "specs", "drift-lock.json");

function sha256File(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) {
    return null;
  }
  return crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
}

function loadRegistry() {
  return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
}

export function computeDriftLock() {
  const registry = loadRegistry();
  const entries = {};
  for (const gp of registry.paths) {
    const ownerHashes = {};
    for (const file of [...gp.ownerFiles].sort()) {
      const hash = sha256File(file);
      if (!hash) {
        throw new Error(`Golden path ${gp.id}: missing owner file ${file}`);
      }
      ownerHashes[file] = hash;
    }
    const specHash = sha256File(gp.spec);
    if (!specHash) {
      throw new Error(`Golden path ${gp.id}: missing spec file ${gp.spec}`);
    }
    entries[gp.id] = {
      spec: gp.spec,
      specSha256: specHash,
      ownerFiles: ownerHashes,
    };
  }
  return { version: 1, entries };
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

export function verifyDriftLock({ baseRef = null } = {}) {
  const failures = [];
  if (!fs.existsSync(LOCK_PATH)) {
    return {
      ok: false,
      failures: [
        "Missing specs/drift-lock.json. Fix: run `npm run drift:update` after `npm run specs:check` passes (ADR-003).",
      ],
    };
  }

  const saved = JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
  const current = computeDriftLock();

  for (const [id, curEntry] of Object.entries(current.entries)) {
    const prevEntry = saved.entries?.[id];
    if (!prevEntry) {
      failures.push(
        `[drift-lock] Golden path "${id}" is missing from specs/drift-lock.json. Fix: update ${curEntry.spec} and run \`npm run drift:update\` (ADR-003).`
      );
      continue;
    }
    if (prevEntry.spec !== curEntry.spec || prevEntry.specSha256 !== curEntry.specSha256) {
      failures.push(
        `[drift-lock] Spec "${curEntry.spec}" changed without updating specs/drift-lock.json. Fix: run \`npm run specs:check && npm run drift:update\` (ADR-003).`
      );
    }
    for (const [file, hash] of Object.entries(curEntry.ownerFiles)) {
      if (prevEntry.ownerFiles?.[file] !== hash) {
        failures.push(
          `[drift-lock] Modeled file "${file}" (${id}) changed without updating its spec "${curEntry.spec}" and drift lock. Fix: review/update ${curEntry.spec}, run \`npm run specs:check\`, then \`npm run drift:update\` (ADR-003).`
        );
      }
    }
    for (const prevFile of Object.keys(prevEntry.ownerFiles || {})) {
      if (!(prevFile in curEntry.ownerFiles)) {
        failures.push(
          `[drift-lock] Removed owner file "${prevFile}" from "${id}" without updating specs/drift-lock.json. Fix: run \`npm run drift:update\` (ADR-003).`
        );
      }
    }
  }

  const changed = getChangedFiles(baseRef);
  if (changed.length > 0) {
    const changedSet = new Set(changed);
    for (const [id, curEntry] of Object.entries(current.entries)) {
      const touchedOwners = Object.keys(curEntry.ownerFiles).filter((f) => changedSet.has(f));
      if (touchedOwners.length > 0 && !changedSet.has(curEntry.spec)) {
        failures.push(
          `[drift-lock] PR changed modeled code (${touchedOwners.join(", ")}) for "${id}" without updating its formal spec "${curEntry.spec}". Fix: update ${curEntry.spec} to reflect the contract change and re-run \`npm run specs:check && npm run drift:update\` (ADR-003).`
        );
      }
    }
  }

  return { ok: failures.length === 0, failures, pathsChecked: Object.keys(current.entries).length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes("--update")) {
    const lock = computeDriftLock();
    fs.writeFileSync(LOCK_PATH, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
    console.log(`Updated specs/drift-lock.json (${Object.keys(lock.entries).length} golden paths).`);
    process.exit(0);
  }
  const baseIdx = args.indexOf("--base");
  const baseRef = baseIdx !== -1 ? args[baseIdx + 1] : process.env.DRIFT_BASE_REF || null;
  const result = verifyDriftLock({ baseRef });
  if (!result.ok) {
    for (const msg of result.failures) {
      console.error(msg);
    }
    process.exit(1);
  }
  console.log(`Drift lock clean across ${result.pathsChecked} golden paths.`);
}
