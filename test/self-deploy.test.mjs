import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildSelfDeployFormData,
  executeSelfDeploy,
  inspectSelfDeployReadiness,
  relativeModulePath,
  rewriteModuleForSelfDeploy,
  SELF_DEPLOY_VENDOR_ASSETS,
  SELF_DEPLOY_VENDOR_PREFIX,
  validateSelfDeployWorkspace,
} from "../src/self-deploy.mjs";
import { CANONICAL_SPORE_REPO_URL, validateSporeDeployRepoUrl } from "../scripts/deploy-from-spore.mjs";

const SLASH = String.fromCharCode(47);

function makeVendorBucket() {
  const store = new Map();
  for (const asset of SELF_DEPLOY_VENDOR_ASSETS) {
    const key = `${SELF_DEPLOY_VENDOR_PREFIX}${asset.key}`;
    const bytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d]);
    store.set(key, bytes);
  }
  return {
    head: async (key) => {
      const hit = store.get(key);
      return hit ? { size: hit.byteLength } : null;
    },
    get: async (key) => {
      const hit = store.get(key);
      if (!hit) {return null;}
      return { arrayBuffer: async () => hit.buffer };
    },
  };
}

const VALID_FILES = {
  "src/index.mjs": 'import { Effect } from "effect"; export default { fetch() { return new Response(String(Boolean(Effect))); } };',
  "src/core/openapi.mjs": 'import { Schema } from "effect"; import { OpenApi } from "effect/http-api"; export const x = [Schema, OpenApi];',
  "src/community.mjs": 'import d from "../shared/spore-descriptions.json" with { type: "json" }; export const desc = d;',
  "shared/canonical-route.mjs": "export const routes = [];",
  "shared/spore-descriptions.json": '{"spore":"edge os"}',
};

describe("self-deploy", () => {
  it("computes relative module paths and rewrites effect and json imports", () => {
    assert.equal(relativeModulePath("src/mcp.mjs", "vendor/effect.mjs"), "../vendor/effect.mjs");
    assert.equal(
      relativeModulePath("src/core/openapi.mjs", "vendor/effect-http-api.mjs"),
      "../../vendor/effect-http-api.mjs"
    );

    const rewrittenCore = rewriteModuleForSelfDeploy("src/core/openapi.mjs", VALID_FILES["src/core/openapi.mjs"]);
    assert.equal(
      rewrittenCore,
      'import { Schema } from "../../vendor/effect.mjs"; import { OpenApi } from "../../vendor/effect-http-api.mjs"; export const x = [Schema, OpenApi];'
    );

    const rewrittenJson = rewriteModuleForSelfDeploy("src/community.mjs", VALID_FILES["src/community.mjs"]);
    assert.equal(
      rewrittenJson,
      'import d from "../shared/spore-descriptions.json.mjs"; export const desc = d;'
    );
  });

  it("rejects workspaces violating ADR-001 or missing src/index.mjs", async () => {
    const missing = await validateSelfDeployWorkspace({ "src/other.mjs": "export const a = 1;" });
    assert.equal(missing.ok, false);
    assert.equal(missing.errors.length, 1);

    const bad = await validateSelfDeployWorkspace({
      ...VALID_FILES,
      "src/bad.mjs": `import y from "@cloudflare${SLASH}sandbox"; export const z = y;`,
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.errors.length, 1);

    const badContainer = await validateSelfDeployWorkspace({
      ...VALID_FILES,
      "src/bad2.mjs": "export const cfg = { containers: [] };",
    });
    assert.equal(badContainer.ok, false);
    assert.equal(badContainer.errors.length, 1);
  });

  it("builds Workers Versions FormData with keep_assets and vendor parts", async () => {
    const bucket = makeVendorBucket();
    const readiness = await inspectSelfDeployReadiness({
      bucket,
      env: { CF_SELF_DEPLOY_TOKEN: "tok", CF_VERSION_METADATA: { id: "v-1" } },
      filesCount: 4,
    });
    assert.equal(readiness.ready, true);
    assert.equal(readiness.vendorAssetsCached, SELF_DEPLOY_VENDOR_ASSETS.length);

    const val = await validateSelfDeployWorkspace(VALID_FILES);
    assert.equal(val.ok, true);
    const { form, metadata, moduleCount } = buildSelfDeployFormData({
      files: val.files,
      vendorParts: SELF_DEPLOY_VENDOR_ASSETS.map((a) => ({
        modulePath: a.modulePath,
        mime: a.mime,
        bytes: new Uint8Array([1, 2, 3]),
      })),
    });
    assert.equal(metadata.main_module, "src/index.mjs");
    assert.equal(metadata.keep_assets, true);
    assert.ok(form.get("shared/canonical-route.mjs"));
    assert.equal(moduleCount, 5 + SELF_DEPLOY_VENDOR_ASSETS.length);
    assert.ok(form.get("metadata"));
    assert.ok(form.get("src/index.mjs"));
    assert.ok(form.get("shared/spore-descriptions.json.mjs"));
    assert.ok(form.get("vendor/unkernel.wasm"));
  });

  it("blocks promotion when preview smoke check fails", async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url, method: init.method || "GET" });
      if (url.endsWith("/versions")) {
        return Response.json({ success: true, result: { id: "abcdef12-0000-0000-0000-000000000001" } });
      }
      if (url.endsWith("/health")) {
        return Response.json({ ok: false }, { status: 500 });
      }
      throw new Error(`unexpected call ${url}`);
    };
    const res = await executeSelfDeploy({
      files: VALID_FILES,
      bucket: makeVendorBucket(),
      apiToken: "cf-tok-test",
      accountId: "acc-1",
      smokeRetries: 1,
      smokeRetryDelayMs: 0,
      fetchImpl,
    });
    assert.equal(res.ok, false);
    assert.equal(res.stage, "smoke_check");
    assert.equal(res.promoted, false);
    assert.equal(calls.length, 2);
  });

  it("retries transient 502 preview propagation responses before promoting", async () => {
    let healthHits = 0;
    const fetchImpl = async (url) => {
      if (url.endsWith("/versions")) {
        return Response.json({ success: true, result: { id: "11223344-5555-6666-7777-888888888888" } });
      }
      if (url.endsWith("/health")) {
        healthHits += 1;
        if (healthHits < 3) {
          return Response.json({ ok: false }, { status: 502 });
        }
        return Response.json({ ok: true, versionId: "11223344-5555-6666-7777-888888888888" });
      }
      if (url.endsWith("/deployments")) {
        return Response.json({ success: true, result: { id: "dep-retry-ok" } });
      }
      throw new Error(`unexpected call ${url}`);
    };
    const res = await executeSelfDeploy({
      files: VALID_FILES,
      bucket: makeVendorBucket(),
      apiToken: "cf-tok-test",
      accountId: "acc-1",
      smokeRetries: 4,
      smokeRetryDelayMs: 0,
      fetchImpl,
    });
    assert.equal(res.ok, true);
    assert.equal(res.stage, "promoted");
    assert.equal(res.smokeCheck.attempts, 3);
    assert.equal(res.deploymentId, "dep-retry-ok");
  });

  it("uploads preview version, verifies /health, and promotes 100%", async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url, method: init.method || "GET", body: init.body });
      if (url.endsWith("/versions")) {
        return Response.json({ success: true, result: { id: "99887766-1111-2222-3333-444444444444" } });
      }
      if (url.endsWith("/health")) {
        return Response.json({ ok: true, versionId: "99887766-1111-2222-3333-444444444444" });
      }
      if (url.endsWith("/deployments")) {
        return Response.json({ success: true, result: { id: "dep-123" } });
      }
      throw new Error(`unexpected call ${url}`);
    };
    const res = await executeSelfDeploy({
      files: VALID_FILES,
      bucket: makeVendorBucket(),
      apiToken: "cf-tok-test",
      accountId: "acc-1",
      fetchImpl,
    });
    assert.equal(res.ok, true);
    assert.equal(res.stage, "promoted");
    assert.equal(res.promoted, true);
    assert.equal(res.versionId, "99887766-1111-2222-3333-444444444444");
    assert.equal(res.deploymentId, "dep-123");
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, "https://99887766-spore.customer0.workers.dev/health");
    const deployPayload = JSON.parse(calls[2].body);
    assert.deepEqual(deployPayload.versions, [{ version_id: "99887766-1111-2222-3333-444444444444", percentage: 100 }]);
  });

  it("forbids GitHub Actions prod deploys and enforces Spore-only deploy source", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..");
    const workflowsDir = path.join(repoRoot, ".github", "workflows");
    assert.equal(fs.existsSync(path.join(workflowsDir, "deploy.yml")), false);
    for (const file of fs.readdirSync(workflowsDir)) {
      if (!file.endsWith(".yml") && !file.endsWith(".yaml")) {continue;}
      const body = fs.readFileSync(path.join(workflowsDir, file), "utf8");
      for (const line of body.split("\n")) {
        if (/\bwrangler\s+deploy\b/.test(line)) {
          assert.match(line, /--dry-run/, `${file} must never run live wrangler deploy`);
        }
      }
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    assert.equal(pkg.scripts.deploy, "node scripts/deploy-from-spore.mjs");
    assert.equal(validateSporeDeployRepoUrl(CANONICAL_SPORE_REPO_URL).ok, true);
    assert.equal(validateSporeDeployRepoUrl(`https:${SLASH}${SLASH}github.com/acoyfellow/spore.git`).ok, false);
    assert.equal(validateSporeDeployRepoUrl(`http:${SLASH}${SLASH}spore.customer0.dev/acoyfellow/spore.git`).ok, false);
  });
});
