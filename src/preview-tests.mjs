import { canonicalJsonString } from "./core/primitives.mjs";
import { BUILD_RECEIPT_SCHEMA, RENDERER_TARGET, SITE_TARGET, buildDeployment, buildSite, compileSite, readBuildTarget, selectSiteLoader, streamDeployment } from "./preview-build.mjs";
import { CHECK_RECEIPT_SCHEMA, CHECK_RUNNER, CHECK_RUNTIME, MAX_OUTPUT_CHARS, listChecks, readCheckCommand, wrapScript } from "./preview-checks.mjs";
import { findStaleTestFiles, hashSources, loadPrebuiltFiles, sha256Hex } from "./preview-prebuilt.mjs";
import { RELEASE_RECEIPT_SCHEMA, findCheckProblem, judgeRelease, readReleasePolicy } from "./preview-release.mjs";
import { REPO_ROOT, TEST_FS_ALIASES, TEST_FS_PATHS, TEST_FS_SOURCES, packRepoFiles } from "./preview-test-fs.mjs";
import { MAX_IMPORT_ROUNDS, TEST_IMPORT_PATHS, TEST_IMPORTS_SOURCE, createGeneratedModules } from "./preview-test-imports.mjs";
import { SQLITE_SOURCE, SQLITE_WRAPPERS_SOURCE, sqliteWrapperModules, TEST_SQLITE_ALIASES, TEST_SQLITE_PATHS } from "./preview-test-sqlite.mjs";
import { PREVIEW_COMPILER_VERSION, buildPreviewModuleGraph } from "./preview-modules.mjs";

export const PREVIEW_TEST_PATH = "/__spore/test";
export const TEST_RECEIPT_SCHEMA = "spore.test-receipt.v1";
export const SUITE_RECEIPT_SCHEMA = "spore.suite-receipt.v1";
const MAX_SUITE_BYTES = 4 * 1024 * 1024;
const TEST_FILE = /\.test\.(?:mjs|js|jsx|ts|mts|tsx)$/i;
const RUNNER = "__spore_test__/node-test.mjs";
const MAIN = "__spore_test__/main.mjs";
const TIMEOUT_MS = 25_000;
const CPU_LIMIT_MS = 15_000;
const encoder = new TextEncoder();
const RUNNER_FILES = () => ({ [RUNNER]: NODE_TEST_RUNTIME, [CHECK_RUNNER]: CHECK_RUNTIME, ...TEST_FS_SOURCES, [TEST_IMPORT_PATHS.hook]: TEST_IMPORTS_SOURCE, [TEST_SQLITE_PATHS.api]: SQLITE_SOURCE, [TEST_SQLITE_PATHS.wrappers]: SQLITE_WRAPPERS_SOURCE });

export const NODE_TEST_RUNTIME = String.raw`const HOOKS = ["before", "after", "beforeEach", "afterEach"];
const MAX_RESULTS = 2000;
const createNode = (kind, name, options, fn, parent) => ({ kind, name, options, fn, parent, children: [], hooks: Object.fromEntries(HOOKS.map((hook) => [hook, []])) });
const root = createNode("suite", "", {}, null, null);
const results = [];
let current = root;

function readArgs(args) {
  const fn = args.find((arg) => typeof arg === "function");
  const options = args.find((arg) => arg && typeof arg === "object") || {};
  const name = typeof args[0] === "string" ? args[0] : fn?.name || "<anonymous>";
  return { name, options, fn };
}

function declare(kind, args, extra) {
  const { name, options, fn } = readArgs(args);
  const node = createNode(kind, name, { ...options, ...extra }, fn, current);
  current.children.push(node);
  if (kind === "suite" && fn && !node.options.skip) {
    const outer = current;
    current = node;
    try {
      node.pending = fn();
    } catch (error) {
      node.error = error;
    } finally {
      current = outer;
    }
  }
  return Promise.resolve();
}

function describeError(error) {
  return String(error?.message || error || "failed").slice(0, 600);
}

function pathOf(node) {
  return node.parent ? [...pathOf(node.parent), node.name] : [];
}

function record(node, status, error) {
  if (results.length >= MAX_RESULTS) {throw new Error("Too many tests in one file");}
  results.push({ name: pathOf(node).join(" > ").slice(0, 400), status, ...(error === undefined ? {} : { error: describeError(error) }) });
}

function inherited(node, hook) {
  const own = node.hooks[hook];
  if (!node.parent) {return own;}
  return hook === "beforeEach" ? [...inherited(node.parent, hook), ...own] : [...own, ...inherited(node.parent, hook)];
}

async function withTimeout(promise, ms) {
  if (!Number.isFinite(ms) || ms <= 0) {return promise;}
  let timer;
  const expired = new Promise((_resolve, reject) => {timer = setTimeout(() => reject(new Error("test timed out after " + ms + "ms")), ms);});
  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(timer);
  }
}

function createTimers() {
  let real = null;
  const reset = () => {
    if (real) {globalThis.Date = real;}
    real = null;
  };
  return {
    enable({ apis, now = 0 } = {}) {
      if (!Array.isArray(apis) || apis.length !== 1 || apis[0] !== "Date") {throw new Error("Spore tests can only mock the Date timer");}
      if (real) {throw new Error("MockTimers is already enabled!");}
      real = globalThis.Date;
      const time = Number(now);
      globalThis.Date = new Proxy(real, {
        apply: (target) => new target(time).toString(),
        construct: (target, args, newTarget) => Reflect.construct(target, args.length > 0 ? args : [time], newTarget),
        get: (target, name) => (name === "now" ? () => time : Reflect.get(target, name)),
      });
    },
    reset,
  };
}

function createMock() {
  const timers = createTimers();
  const restores = [];
  const track = (original, implementation) => {
    const calls = [];
    const mocked = function (...args) {
      const call = { arguments: args, error: undefined, result: undefined, stack: new Error("call"), target: new.target, this: this };
      calls.push(call);
      try {
        call.result = new.target ? Reflect.construct(implementation, args, new.target) : Reflect.apply(implementation, this, args);
        return call.result;
      } catch (error) {
        call.error = error;
        throw error;
      }
    };
    const state = { get calls() {return [...calls];}, callCount: () => calls.length, resetCalls() {calls.length = 0;}, restore() {implementation = original;}, mockImplementation(next) {implementation = next;} };
    Object.defineProperty(mocked, "mock", { value: state });
    return mocked;
  };
  return {
    timers,
    fn(original = () => {}, implementation = original, ...rest) {
      if (typeof original !== "function" || typeof implementation !== "function" || rest.length > 0) {throw new Error("mock.fn options are not supported in Spore tests");}
      return track(original, implementation);
    },
    method(target, name, implementation, ...rest) {
      const original = target[name];
      if (typeof original !== "function") {throw new TypeError("The method to mock must be a function");}
      if ((implementation !== undefined && typeof implementation !== "function") || rest.length > 0) {throw new Error("mock.method options are not supported in Spore tests");}
      const own = Object.getOwnPropertyDescriptor(target, name);
      const mocked = track(original, implementation || original);
      const restore = () => {
        if (own) {Object.defineProperty(target, name, own);} else {delete target[name];}
      };
      mocked.mock.restore = restore;
      restores.push(restore);
      Object.defineProperty(target, name, { configurable: true, enumerable: own?.enumerable ?? false, writable: true, value: mocked });
      return mocked;
    },
    restoreAll() {
      timers.reset();
      for (const restore of restores.splice(0).reverse()) {restore();}
    },
  };
}

async function runTest(node) {
  const { options } = node;
  if (options.skip) {record(node, "skip"); return true;}
  if (!node.fn) {record(node, options.todo ? "todo" : "pass"); return true;}
  let marked = options.todo ? "todo" : "";
  let failedChildren = 0;
  const context = {
    name: node.name,
    signal: new AbortController().signal,
    diagnostic() {},
    mock: createMock(),
    skip() {marked = "skip";},
    todo() {marked = "todo";},
    before: async (fn) => {await fn(context);},
    after: (fn) => {node.hooks.after.push(fn);},
    beforeEach: (fn) => {node.hooks.beforeEach.push(fn);},
    afterEach: (fn) => {node.hooks.afterEach.push(fn);},
    test: async (...args) => {
      const { name, options: childOptions, fn } = readArgs(args);
      const passed = await runTest(createNode("test", name, childOptions, fn, node));
      if (!passed) {failedChildren += 1;}
    },
  };
  let error;
  let failed = false;
  const attempt = async (run) => {
    try {
      await run();
    } catch (caught) {
      if (!failed) {error = caught;}
      failed = true;
    }
  };
  await attempt(async () => {
    if (node.fn.length > 1) {throw new Error("Callback-style tests are not supported");}
    for (const hook of inherited(node.parent, "beforeEach")) {await hook(context);}
    await withTimeout(node.fn(context), options.timeout);
    if (failedChildren > 0) {throw new Error(failedChildren + " subtest" + (failedChildren === 1 ? "" : "s") + " failed");}
  });
  for (const hook of [...node.hooks.after, ...inherited(node.parent, "afterEach")]) {await attempt(() => hook(context));}
  await attempt(() => context.mock.restoreAll());
  if (marked) {record(node, marked, failed ? error : undefined); return true;}
  record(node, failed ? "fail" : "pass", failed ? error : undefined);
  return !failed;
}

function failAll(node, error) {
  if (node.kind === "test") {record(node, "fail", error); return;}
  if (node.children.length === 0) {record(node, "fail", error);}
  for (const child of node.children) {failAll(child, error);}
}

async function runSuite(node) {
  if (node.options.skip) {return;}
  try {
    await node.pending;
    if (node.error !== undefined) {throw node.error;}
    for (const hook of node.hooks.before) {await hook();}
  } catch (error) {
    failAll(node, error);
    return;
  }
  for (const child of node.children) {await (child.kind === "suite" ? runSuite(child) : runTest(child));}
  for (const hook of node.hooks.after) {
    try {
      await hook();
    } catch (error) {
      record(node, "fail", error);
    }
  }
}

function createDeclaration(kind) {
  const declaration = (...args) => declare(kind, args);
  declaration.skip = (...args) => declare(kind, args, { skip: true });
  declaration.todo = (...args) => declare(kind, args, { todo: true });
  declaration.only = declaration;
  return declaration;
}

export const test = createDeclaration("test");
export const it = test;
export const describe = createDeclaration("suite");
export const suite = describe;
export const before = (fn) => {current.hooks.before.push(fn);};
export const after = (fn) => {current.hooks.after.push(fn);};
export const beforeEach = (fn) => {current.hooks.beforeEach.push(fn);};
export const afterEach = (fn) => {current.hooks.afterEach.push(fn);};
Object.assign(test, { test, it, describe, suite, before, after, beforeEach, afterEach });
export default test;

export async function runRegisteredTests() {
  await runSuite(root);
  return results;
}
`;

const comparePaths = (left, right) => (left < right ? -1 : Number(left > right));

export function listTestFiles(workspace) {
  return [...workspace.keys()].filter((path) => TEST_FILE.test(path) && !path.split("/").includes("node_modules")).sort(comparePaths);
}

function readRepoFiles(workspace, prebuilt) {
  const entries = [...prebuilt, ...workspace].map(([name, value]) => [name, typeof value === "string" ? encoder.encode(value) : value]);
  return new Map(entries.filter(([name]) => !name.split("/").includes("node_modules")));
}

async function loadSqliteModules(loadSqlite) {
  if (!loadSqlite) {throw new Error("node:sqlite is not available here");}
  const { driver, engine } = await loadSqlite();
  return {
    modules: { [TEST_SQLITE_PATHS.driver]: { js: new TextDecoder().decode(driver) }, [TEST_SQLITE_PATHS.engine]: { wasm: engine }, ...Object.fromEntries([...sqliteWrapperModules()].map(([name, bytes]) => [name, { wasm: bytes.buffer }])) },
    summary: { sqliteSha256: (await hashSources(new Map([["driver.bin", new Uint8Array(driver)], ["engine.bin", new Uint8Array(engine)]]))).sourcesSha256 },
  };
}

function summarize(results) {
  const count = (status) => results.filter((result) => result.status === status).length;
  return { tests: results.length, pass: count("pass"), fail: count("fail"), skipped: count("skip"), todo: count("todo") };
}

function isResult(value) {
  return value && typeof value.name === "string" && ["pass", "fail", "skip", "todo"].includes(value.status);
}

const hashResults = (results) => sha256Hex(encoder.encode(canonicalJsonString(results)));

const TEST_ENTRY = {
  label: "test file",
  empty: [],
  main: (target) => `import "./setup.mjs";\nimport { listNeeds, start } from "./imports.mjs";\nimport { runRegisteredTests } from "./node-test.mjs";\nimport ${JSON.stringify(target)};\nexport default { fetch: async () => {start(); const outcome = await runRegisteredTests(); return Response.json({ outcome, needs: listNeeds() });} };\n`,
  isValid: (results) => Array.isArray(results) && results.length <= 2000 && results.every(isResult),
  problem: (results) => (results.length === 0 ? "The file registered no tests" : ""),
  async summarize(results) {
    const counts = summarize(results);
    return { passed: counts.fail === 0, fields: { ...counts, resultsSha256: await hashResults(results) } };
  },
};

function createCheckEntry({ command, file, args }, name) {
  return {
    label: "check",
    prepare: (code) => wrapScript(code),
    empty: { exitCode: null, output: "" },
    main: (target) => `import "./setup.mjs";\nimport { listNeeds, start } from "./imports.mjs";\nimport { runScript } from "./run-script.mjs";\nexport default { fetch: async () => {start(); const outcome = await runScript(${JSON.stringify(`${REPO_ROOT}/${file}`)}, ${JSON.stringify(args)}, async () => (await import(${JSON.stringify(target)})).default()); return Response.json({ outcome, needs: listNeeds() });} };\n`,
    isValid: (outcome) => Number.isInteger(outcome?.exitCode) && typeof outcome.output === "string" && outcome.output.length <= MAX_OUTPUT_CHARS + 100,
    problem: ({ exitCode, output }) => (exitCode === 0 && !output.trim() ? "The check printed nothing, so there is no evidence it ran" : ""),
    async summarize({ exitCode, output }) {
      return { passed: exitCode === 0, fields: { check: name, command, exitCode, outputSha256: await sha256Hex(encoder.encode(output)) } };
    },
  };
}

async function runInIsolate({ loader, modules, compatibilityDate, timeoutMs, entry }) {
  const worker = loader.get(`spore-test-${crypto.randomUUID()}`, () => ({
    compatibilityDate,
    compatibilityFlags: ["nodejs_compat"],
    mainModule: MAIN,
    modules,
    env: {},
    globalOutbound: null,
    limits: { cpuMs: CPU_LIMIT_MS },
  }));
  let timer;
  const expired = new Promise((_resolve, reject) => {timer = setTimeout(() => reject(new Error(`The ${entry.label} did not finish within ${timeoutMs} ms`)), timeoutMs);});
  try {
    const output = await Promise.race([worker.getEntrypoint().fetch("https://test.spore.internal/").then((response) => response.json()), expired]);
    const { outcome, needs } = output || {};
    if (!Array.isArray(needs) || needs.length > 1000 || !needs.every((need) => typeof need === "string")) {throw new Error("The test runner returned an invalid result");}
    if (!entry.isValid(outcome)) {throw new Error("The test runner returned an invalid result");}
    return { outcome, needs };
  } finally {
    clearTimeout(timer);
  }
}

export async function runPreviewTestFile({ loader, workspace, file, rules, prebuiltBucket, compatibilityDate, loadSqlite, timeoutMs = TIMEOUT_MS, entry = TEST_ENTRY }) {
  const [prebuilt, stale] = await Promise.all([loadPrebuiltFiles(workspace, prebuiltBucket, { tests: true }), findStaleTestFiles(workspace)]);
  const repoFiles = readRepoFiles(workspace, prebuilt);
  const identity = await identifyRun(repoFiles);
  try {
    return await runLinkedTestFile({ loader, workspace, file, rules, compatibilityDate, loadSqlite, timeoutMs, prebuilt, stale, repoFiles, identity, entry });
  } catch (error) {
    const outcome = entry.empty;
    const { fields } = await entry.summarize(outcome);
    const { sources, sourcesSha256 } = await hashSources(new Map());
    const summary = { file, ok: false, ...fields, error: String(error?.message || error).slice(0, 1000), sourcesSha256, sourceCount: 0, ...identity };
    return { blocked: true, outcome, sources, summary };
  }
}

async function identifyRun(repoFiles) {
  return {
    repoSha256: (await hashSources(repoFiles)).sourcesSha256,
    repoCount: repoFiles.size,
    runnerSha256: await sha256Hex(encoder.encode(canonicalJsonString(RUNNER_FILES()))),
    compiler: PREVIEW_COMPILER_VERSION,
  };
}

async function runLinkedTestFile({ loader, workspace, file, rules, compatibilityDate, loadSqlite, timeoutMs, prebuilt, stale, repoFiles, identity, entry }) {
  const runnerFiles = RUNNER_FILES();
  const placeholders = Object.keys(runnerFiles).map((name) => [name, ""]);
  const generated = createGeneratedModules(new Map([...prebuilt, ...workspace]));
  const buildGraph = () => buildPreviewModuleGraph(workspace, file, {
    rules,
    generated,
    prebuilt: new Map([...prebuilt, ...placeholders]),
    aliases: new Map([["node:test", RUNNER], ...TEST_FS_ALIASES, ...TEST_SQLITE_ALIASES]),
    root: REPO_ROOT,
  });
  const deadline = Date.now() + timeoutMs;
  let rounds = 0;
  let linked;
  let outcome;
  let error;
  let needs = [];
  let retry;
  do {
    rounds += 1;
    retry = false;
    for (const need of needs) {await generated.add(need);}
    linked = await linkTestModules({ graph: await buildGraph(), generated, stale, runnerFiles, repoFiles, loadSqlite, entry });
    outcome = entry.empty;
    needs = [];
    try {
      ({ outcome, needs } = await runInIsolate({ loader, modules: linked.modules, compatibilityDate, timeoutMs: Math.max(1, deadline - Date.now()), entry }));
      error = entry.problem(outcome);
    } catch (caught) {
      error = String(caught?.message || caught).slice(0, 1000);
      retry = generated.rejectBrokenSource(error, linked.keys);
    }
  } while ((retry || (!error && needs.length > 0)) && rounds < MAX_IMPORT_ROUNDS);
  if (!error && needs.length > 0) {error = `The file still imported new generated code after ${rounds} runs`;}
  const { readsRepo, sources, sourcesSha256, sourceCount, sqlite } = linked;
  const { passed, fields } = await entry.summarize(outcome);
  return {
    outcome,
    sources,
    summary: {
      file,
      ok: !error && passed,
      ...fields,
      ...(error ? { error } : {}),
      sourcesSha256,
      sourceCount,
      pinnedRepoOnly: generated.files.size === 0,
      hasGeneratedModules: generated.files.size > 0,
      ...(rounds > 1 ? { generatedModules: generated.files.size, rounds } : {}),
      ...(readsRepo && stale.length ? { staleFiles: stale } : {}),
      ...sqlite.summary,
      ...identity,
    },
  };
}

async function linkTestModules({ graph, generated, stale, runnerFiles, repoFiles, loadSqlite, entry }) {
  const readsRepo = graph.sources.has(TEST_FS_PATHS.fs) || graph.sources.has(TEST_FS_PATHS.promises);
  const outdated = stale.find((name) => graph.sources.has(name));
  if (outdated) {throw new Error(`${outdated} was built from different source files, so this test would check old code. Rebuild it and update the pinned copy`);}
  const usesSqlite = graph.sources.has(TEST_SQLITE_PATHS.api);
  const sqlite = usesSqlite ? await loadSqliteModules(loadSqlite) : { modules: {}, summary: {} };
  for (const name of Object.keys(runnerFiles)) {graph.sources.delete(name);}
  const { sources, sourcesSha256 } = await hashSources(graph.sources);
  const mainCode = graph.modules[graph.mainModule];
  const runModule = entry.prepare ? graph.mainModule.replace(/\.(\w+)$/, ".__spore_run.$1") : graph.mainModule;
  const modules = {
    ...graph.modules,
    ...Object.fromEntries(Object.entries(runnerFiles).filter(([name]) => (readsRepo || !name.includes("/fs")) && (usesSqlite || !name.includes("/sqlite"))).map(([name, js]) => [name, { js }])),
    ...(readsRepo ? packRepoFiles(repoFiles) : {}),
    ...sqlite.modules,
    [TEST_IMPORT_PATHS.table]: { js: generated.tableSource(graph.keys) },
    ...(entry.prepare ? { [runModule]: { js: entry.prepare(mainCode.js ?? mainCode) } } : {}),
    [MAIN]: { js: entry.main(`../${runModule}`) },
  };
  return { keys: graph.keys, modules, readsRepo, sources, sourcesSha256, sourceCount: graph.sources.size, sqlite };
}

const isSigned = (item, key) => item?.receipt && typeof item.receipt === "object" && typeof item.receipt[key] === "string" && typeof item.receiptSha256 === "string" && typeof item.signature === "string";
const readSigned = (items, key) => (Array.isArray(items) && items.every((item) => isSigned(item, key)) ? items.map(({ receipt, receiptSha256, signature }) => ({ receipt, receiptSha256, signature })) : null);

async function readSuiteReceipts(request) {
  if (Number(request.headers.get("content-length")) > MAX_SUITE_BYTES) {return null;}
  const text = await request.text();
  if (text.length > MAX_SUITE_BYTES) {return null;}
  try {
    const { receipts, checks } = JSON.parse(text);
    return { receipts: readSigned(receipts, "file"), checks: readSigned(checks, "check") };
  } catch {
    return null;
  }
}

function findSuiteProblem({ receipts, valid, available, expected }) {
  const list = (reason, files) => (files.length ? { error: reason, files } : null);
  const names = receipts.map(({ receipt }) => receipt.file);
  const covered = new Set(names);
  return list("These receipts were not signed by this Spore", names.filter((_name, index) => !valid[index])) ||
    list("These receipts are from other code, another Spore version or another runner. Run them again", receipts.filter(({ receipt }) => Object.entries(expected).some(([key, value]) => receipt[key] !== value)).map(({ receipt }) => receipt.file)) ||
    list("These files have more than one receipt", [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]) ||
    list("These are not test files in this workspace", names.filter((name) => !available.includes(name))) ||
    list("These test files have no receipt", available.filter((name) => !covered.has(name)));
}

async function summarizeSuite(receipts, identity) {
  const lines = receipts.map(({ receipt, receiptSha256 }) => [receipt.file, `${receiptSha256}  ${receipt.file}\n`]).sort(([a], [b]) => comparePaths(a, b)).map(([, line]) => line).join("");
  const summaries = receipts.map(({ receipt }) => receipt);
  const failedFiles = summaries.filter(({ ok }) => ok !== true).map(({ file }) => file).sort(comparePaths);
  const staleFiles = [...new Set(summaries.flatMap((summary) => summary.staleFiles || []))].sort(comparePaths);
  const generatedFiles = summaries.filter((summary) => summary.hasGeneratedModules === true || Number(summary.generatedModules || 0) > 0).map(({ file }) => file).sort(comparePaths);
  const total = (key) => summaries.reduce((sum, summary) => sum + summary[key], 0);
  return {
    ok: failedFiles.length === 0,
    files: summaries.length,
    filesOk: summaries.length - failedFiles.length,
    failedFiles,
    pinnedRepoOnly: generatedFiles.length === 0,
    hasGeneratedModules: generatedFiles.length > 0,
    ...(generatedFiles.length ? { generatedFiles } : {}),
    ...Object.fromEntries(["tests", "pass", "fail", "skipped", "todo"].map((key) => [key, total(key)])),
    ...(staleFiles.length ? { staleFiles } : {}),
    firstFinishedAt: Math.min(...summaries.map(({ finishedAt }) => finishedAt)),
    lastFinishedAt: Math.max(...summaries.map(({ finishedAt }) => finishedAt)),
    receiptsSha256: await sha256Hex(encoder.encode(lines)),
    ...identity,
  };
}

async function serveSuiteReceipt({ env, request, workspace, available, box, worker, sign, verify, reply, release }) {
  const { receipts, checks } = (await readSuiteReceipts(request)) || {};
  if (release && !checks) {return reply({ ok: false, error: "Send { receipts: [...], checks: [...] } with one signed receipt for each test file and required check" }, 400);}
  if (!receipts || receipts.length === 0 || receipts.length > available.length * 2) {return reply({ ok: false, error: "Send { receipts: [...] } with one signed receipt for each test file" }, 400);}
  const identity = await identifyRun(readRepoFiles(workspace, await loadPrebuiltFiles(workspace, env.SPORE_BINS, { tests: true })));
  const problem = findSuiteProblem({ receipts, valid: await verify(receipts), available, expected: { schema: TEST_RECEIPT_SCHEMA, box, worker, ...identity } });
  if (problem) {return reply({ ok: false, ...problem }, 422);}
  if (release) {return serveReleaseReceipt({ release, receipts, checks, identity, box, worker, sign, verify, reply });}
  const signed = await sign({ schema: SUITE_RECEIPT_SCHEMA, box, worker, ...(await summarizeSuite(receipts, identity)) });
  return reply({ ok: signed.receipt.ok, ...signed });
}

async function serveReleaseReceipt({ release, receipts, checks, identity, box, worker, sign, verify, reply }) {
  const { policy, policySha256 } = release;
  const problem = findCheckProblem({ checks, valid: await verify(checks), required: policy.checks, expected: { schema: CHECK_RECEIPT_SCHEMA, box, worker, ...identity } });
  if (problem) {return reply({ ok: false, ...problem }, 422);}
  const suite = await summarizeSuite(receipts, {});
  const signed = await sign({ schema: RELEASE_RECEIPT_SCHEMA, box, worker, ...judgeRelease({ policy, receipts, checks, staleFiles: suite.staleFiles }), policySha256, suite, ...identity });
  return reply({ ok: signed.receipt.ok, ...signed });
}

export async function buildIdentified({ workspace, config, bucket, commit, aliases = null, loader = null, siteLoader = null }) {
  const site = siteLoader ? await compileSite({ workspace, bucket, loader: siteLoader }) : null;
  const pinned = await loadPrebuiltFiles(workspace, bucket, { tests: true });
  const built = loader ? await buildSite({ workspace, bucket, commit, loader }) : await buildDeployment({ workspace, config, bucket, commit, pinned, aliases, site });
  return { built, identity: await identifyRun(readRepoFiles(workspace, pinned)) };
}

export async function buildRelease({ workspace, config, bucket, commit, siteLoader = null }) {
  const site = siteLoader ? await compileSite({ workspace, bucket, loader: siteLoader }) : null;
  const pinned = await loadPrebuiltFiles(workspace, bucket, { tests: true });
  const target = readBuildTarget(workspace, RENDERER_TARGET);
  const built = await buildDeployment({ workspace, config, bucket, commit, pinned, site });
  const renderer = { built: await buildDeployment({ workspace, bucket, commit, pinned, ...target }), config: target.config };
  return { built, renderer, identity: await identifyRun(readRepoFiles(workspace, pinned)) };
}

async function serveBuild({ env, workspace, config, target, site, commit, box, worker, sign, reply }) {
  let built;
  let identity;
  try {
    if (site !== null && (site !== "source" || target !== null)) {throw new Error("Only ?build&site=source, without a target, is supported");}
    let source;
    if (target === SITE_TARGET) {source = { loader: env.LOADER };} else if (target === null) {source = { config, siteLoader: await selectSiteLoader({ workspace, config, site, loader: env.LOADER }) };} else {source = readBuildTarget(workspace, target);}
    ({ built, identity } = await buildIdentified({ workspace, bucket: env.SPORE_BINS, commit, ...source }));
  } catch (error) {
    return reply({ ok: false, error: String(error?.message || error).slice(0, 1000) }, 422);
  }
  const { summary, index, files } = built;
  const signed = await sign({ schema: BUILD_RECEIPT_SCHEMA, box, worker, ...summary, ...identity });
  return new Response(streamDeployment({ signed, index, files }), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

export async function servePreviewTest({ env, request, workspace, config = null, rules = config?.rules, compatibilityDate, box, worker, sign, verify, loadSqlite, now = Date.now }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  const url = new URL(request.url);
  const file = url.searchParams.get("file");
  const available = listTestFiles(workspace);
  if (request.method === "GET" && url.searchParams.has("repo")) {
    const { sources } = await hashSources(readRepoFiles(workspace, await loadPrebuiltFiles(workspace, env.SPORE_BINS, { tests: true })));
    return new Response(sources, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }
  let release = null;
  if (file === null && url.searchParams.has("release")) {
    try {
      release = await readReleasePolicy(workspace);
    } catch (error) {
      return reply({ ok: false, error: error.message }, 422);
    }
    if (request.method === "GET") {return reply({ ok: true, box, ...release });}
  }
  if (file === null && request.method === "GET") {return reply({ ok: true, box, files: available, checks: listChecks(workspace) });}
  if (request.method !== "POST") {return new Response(null, { status: 405, headers: { allow: "GET, POST" } });}
  if (file === null && url.searchParams.has("build")) {return serveBuild({ env, workspace, config, target: url.searchParams.get("target"), site: url.searchParams.get("site"), commit: url.searchParams.get("commit"), box, worker, sign, reply });}
  if (release || (file === null && url.searchParams.has("suite"))) {return serveSuiteReceipt({ release, env, request, workspace, available, box, worker, sign, verify, reply });}
  const check = file === null ? url.searchParams.get("check") : null;
  const target = check === null ? null : readCheckCommand(workspace, check);
  if (target && !target.file) {return reply({ ok: false, error: target.command ? "Spore can only run checks of the form: node <file in this workspace> [arguments]" : "No such script in package.json", checks: listChecks(workspace) }, 404);}
  if (!target && !available.includes(file)) {return reply({ ok: false, error: "No such test file in this workspace" }, 404);}
  const startedAt = now();
  let run;
  try {
    run = await runPreviewTestFile({ loader: env.LOADER, workspace, file: target?.file || file, rules, prebuiltBucket: env.SPORE_BINS, compatibilityDate, loadSqlite, ...(target ? { entry: createCheckEntry(target, check) } : {}) });
  } catch (error) {
    return reply({ ok: false, file, error: String(error?.message || error).slice(0, 1000) }, 422);
  }
  const finishedAt = now();
  const signed = await sign({ schema: target ? CHECK_RECEIPT_SCHEMA : TEST_RECEIPT_SCHEMA, box, worker, finishedAt, ...run.summary });
  return reply({ ok: run.summary.ok, durationMs: finishedAt - startedAt, ...signed, ...(target ? { output: run.outcome.output } : { results: run.outcome }), sources: run.sources, ...(run.blocked ? { error: run.summary.error } : {}) }, run.blocked ? 422 : 200);
}
