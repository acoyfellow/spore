import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { serveBoxLivePreview } from "../src/box-preview.mjs";
import { isBuiltinPublicBox } from "../src/box-registry.mjs";
import {
  BRANCH_STATES,
  computeBranchMergePlan,
  deriveBranchLifecycleState,
  runBranchCheckGate,
} from "../src/branch-merge.mjs";
import {
  CommunityStore,
  DEFAULT_ACOYFELLOW_PROFILE,
  OFFICIAL_SPORE_BOX_NAMES,
} from "../src/community.mjs";
import { buildEjectCommands, ejectRepoToSpore, parseEjectSource, sanitizeLocalEjectFiles } from "../src/eject.mjs";
import { verifyReceiptChain } from "../src/receipt-chain.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import {
  buildViteHmrEvent,
  injectViteDevHtml,
  isViteOrTypeScriptWorkspace,
  renderViteHmrClientJs,
  transformViteDevModule,
} from "../src/vite-bridge.mjs";
import { createSeededDoSqlite } from "./helpers/do-sqlite.mjs";

test("repo-meta-rail verified check and clock SVG paths fit inside 16x16 viewBox", () => {
  const src = fs.readFileSync(new URL("../site/src/spores/repo-meta-rail.ts", import.meta.url), "utf8");
  assert.match(src, /const CHECK_PATH = "M3\.25 8\.5 6\.5 11\.75 12\.75 4\.5"/);
  assert.match(src, /const CLOCK_PATH = "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm0 3v3\.25l2\.25 1\.25"/);
  assert.equal(/M5 13l4 4L19 7/.test(src), false);
  assert.equal(/M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z/.test(src), false);
});

test("Stage 1: @acoyfellow built-in profile exists and @spore official starters include starter-vite", () => {
  const { sql } = createSeededDoSqlite();
  const store = new CommunityStore({ storage: { sql } });
  const acoy = store.getProfileByHandle("acoyfellow");
  assert.ok(acoy);
  assert.equal(acoy.handle, DEFAULT_ACOYFELLOW_PROFILE.handle);
  assert.equal(acoy.displayName, "Jordan Coeyman");
  assert.equal(OFFICIAL_SPORE_BOX_NAMES.has("starter-vite"), true);
  assert.equal(OFFICIAL_SPORE_BOX_NAMES.has("lab-kitchen-sink"), true);
  assert.equal(OFFICIAL_SPORE_BOX_NAMES.has("lab-aigw"), false);
  assert.equal(isBuiltinPublicBox("starter-vite"), true);
});

test("Stage 2: branch check gate signs verifiable Ed25519 receipt and merge plan detects conflicts", async () => {
  const baseFiles = {
    "index.html": "<!doctype html><html lang=\"en\"><head><title>App</title></head><body><main><h1>Main</h1></main></body></html>",
    "app.js": "export const version = 1;\n",
  };
  const headFiles = {
    "index.html": "<!doctype html><html lang=\"en\"><head><title>App</title></head><body><main><h1>Branch</h1></main></body></html>",
    "app.js": "export const version = 2;\n",
    "extra.js": "export const added = true;\n",
  };

  const check = await runBranchCheckGate({
    branchBox: "feat-branch",
    baseBox: "main-app",
    fileMap: headFiles,
  });
  assert.equal(check.ok, true);
  assert.equal(check.passed, true);
  assert.equal(check.verdict, "CHECK_PASS");
  assert.equal(check.lifecycleState, "ready for human");
  assert.deepEqual([...BRANCH_STATES], ["building", "ready for human", "killed"]);
  assert.equal(deriveBranchLifecycleState({ passed: false }), "building");
  assert.equal(deriveBranchLifecycleState({ passed: true }), "ready for human");
  assert.equal(deriveBranchLifecycleState({ killed: true }), "killed");
  const verified = await verifyReceiptChain([check.receipt], check.publicKeyJwk);
  assert.equal(verified.ok, true);

  const taintedCheck = await runBranchCheckGate({
    branchBox: "tainted-branch",
    baseBox: "main-app",
    fileMap: headFiles,
    kwWardenStatus: { tainted: true, blockedCount: 1 },
  });
  assert.equal(taintedCheck.passed, false);
  assert.equal(taintedCheck.verdict, "CHECK_FAIL");

  const plan = await computeBranchMergePlan({
    baseBox: "main-app",
    branchBox: "feat-branch",
    baseFiles,
    headFiles,
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.diff.summary.changedFiles, 3);
  assert.equal(plan.operations.put.length, 3);
  assert.equal(plan.operations.del.length, 0);

  const conflict = await computeBranchMergePlan({
    baseBox: "main-app",
    branchBox: "feat-branch",
    baseFiles,
    headFiles,
    expectedBaseHash: "deadbeef",
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, "MERGE_CONFLICT");
});

test("Stage 3: one-way eject validates sources, strips secrets, and emits native Spore Git commands", async () => {
  const blocked = parseEjectSource("http://127.0.0.1/org/repo");
  assert.equal(blocked.ok, false);
  const parsed = parseEjectSource("acoyfellow/spore");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.owner, "acoyfellow");
  assert.equal(parsed.repo, "spore");

  const cleaned = sanitizeLocalEjectFiles({
    "src/main.ts": "export const ok = true;\n",
    ".env": "SECRET=123",
    ".git/config": "[core]",
    "keys/prod.pem": "PRIVATE",
  });
  assert.deepEqual(Object.keys(cleaned.files), ["src/main.ts"]);
  assert.equal(cleaned.skipped.length, 3);

  const ejected = await ejectRepoToSpore({
    source: "my-vite-app",
    boxName: "my-vite-app",
    ownerHandle: "acoyfellow",
    files: {
      "index.html": "<!doctype html><html><body><script type=\"module\" src=\"/src/main.ts\"></script></body></html>",
      "src/main.ts": "console.log('hi');\n",
      "vite.config.ts": "export default {};\n",
    },
  });
  assert.equal(ejected.ok, true);
  assert.equal(ejected.ejected, true);
  assert.equal(ejected.upstreamSync, "none");
  assert.equal(ejected.manifest.runtime, "vite-edge");
  const cmds = buildEjectCommands({ origin: "https://spore.customer0.dev", ownerHandle: "acoyfellow", boxName: "my-vite-app" });
  assert.match(cmds.commands[0], /^git remote set-url origin https:\/\/spore\.customer0\.dev\/acoyfellow\/my-vite-app\.git$/);
});

test("Stage 4: starter-vite serves real Vite HMR client, transformed TS/CSS modules, and WS HMR payloads", async () => {
  const files = buildLabSeedFiles("starter-vite");
  assert.ok(files);
  assert.equal(isViteOrTypeScriptWorkspace(files), true);
  assert.equal(typeof files["server.ts"], "string");
  assert.equal(typeof files["src/greeting.ts"], "string");

  const htmlRes = await serveBoxLivePreview({
    env: {},
    boxName: "starter-vite",
    fileMap: files,
    request: new Request("https://spore.customer0.dev/apps/leo/starter-vite/"),
    subpath: "/",
    appBase: "/apps/leo/starter-vite",
  });
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get("X-Spore-Preview-Mode"), "vite-hmr");
  const html = await htmlRes.text();
  assert.match(html, /\/apps\/leo\/starter-vite\/@vite\/client/);
  assert.match(html, /\/apps\/leo\/starter-vite\/src\/main\.ts/);

  const clientRes = await serveBoxLivePreview({
    env: {},
    boxName: "starter-vite",
    fileMap: files,
    request: new Request("https://spore.customer0.dev/apps/leo/starter-vite/@vite/client"),
    subpath: "/@vite/client",
    appBase: "/apps/leo/starter-vite",
  });
  assert.equal(clientRes.status, 200);
  const clientJs = await clientRes.text();
  assert.match(clientJs, /export function createHotContext/);
  assert.match(clientJs, /APP_BASE \+ \'\/@vite\/ws/);

  const mainRes = await serveBoxLivePreview({
    env: {},
    boxName: "starter-vite",
    fileMap: files,
    request: new Request("https://spore.customer0.dev/apps/leo/starter-vite/src/main.ts"),
    subpath: "/src/main.ts",
    appBase: "/apps/leo/starter-vite",
  });
  assert.equal(mainRes.status, 200);
  const mainJs = await mainRes.text();
  assert.match(mainJs, /import\.meta\.hot = __vite__createHotContext\("\/src\/main\.ts"\)/);
  assert.match(mainJs, /\/apps\/leo\/starter-vite\/src\/style\.css\?import/);
  assert.match(mainJs, /\/apps\/leo\/starter-vite\/src\/greeting\.ts/);

  const cssMod = await transformViteDevModule({
    boxName: "starter-vite",
    appBase: "/apps/leo/starter-vite",
    modulePath: "src/style.css",
    files,
    isCssImport: true,
  });
  assert.equal(cssMod.ok, true);
  assert.match(cssMod.code, /__vite__updateStyle/);
  assert.match(cssMod.code, /__hot\.accept\(\)/);

  const jsEvt = buildViteHmrEvent("/src/greeting.ts");
  assert.equal(jsEvt.type, "update");
  assert.equal(jsEvt.updates[0].type, "js-update");
  assert.equal(jsEvt.updates[0].path, "/src/greeting.ts");

  const cssEvt = buildViteHmrEvent("src/style.css");
  assert.equal(cssEvt.type, "update");
  assert.equal(cssEvt.updates[0].type, "css-update");

  const injected = injectViteDevHtml({ html: files["index.html"], appBase: "/apps/leo/starter-vite", boxName: "starter-vite" });
  assert.match(injected, /@vite\/client/);
  const hmrClientDirect = renderViteHmrClientJs({ boxName: "starter-vite", appBase: "/apps/leo/starter-vite" });
  assert.match(hmrClientDirect, /window\.__SPORE_HMR__/);
});
