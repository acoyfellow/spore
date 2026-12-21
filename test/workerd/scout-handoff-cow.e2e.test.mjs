import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { percentile } from "../helpers/scout-warm-fork-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const ITERATIONS = Number(process.env.SCOUT_WARM_FORK_ITERS || 25);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function rssBytes(pid) {
  const procPath = `/proc/${pid}/status`;
  if (fs.existsSync(procPath)) {
    const status = fs.readFileSync(procPath, "utf8");
    const match = status.match(/VmRSS:\s+(\d+)\s+kB/);
    return match ? Number(match[1]) * 1024 : null;
  }
  try {
    const out = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).trim();
    const kb = Number(out);
    return Number.isFinite(kb) ? kb * 1024 : null;
  } catch {
    return null;
  }
}

async function bundle(outDir) {
  const siteRequire = createRequire(path.join(REPO, "site", "package.json"));
  const tsEntry = siteRequire.resolve("typescript");
  const libDir = path.dirname(siteRequire.resolve("typescript/lib/lib.es2022.d.ts"));
  const libs = {};
  for (const name of fs.readdirSync(libDir)) {
    if (/^lib\.(es5|es20(1[5-9]|2[0-2])|decorators|decorators\.legacy)(\.[a-z.]+)?\.d\.ts$/.test(name)) {
      libs[name] = fs.readFileSync(path.join(libDir, name), "utf8");
    }
  }
  const common = {
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd", "worker", "browser"],
    external: ["cloudflare:*", "node:*"],
    logLevel: "error",
    define: { "import.meta.url": JSON.stringify("file:///bundle.mjs"), "process.browser": "true" },
  };
  await esbuild.build({ ...common, entryPoints: [path.join(HERE, "scout-warm-fork-harness.mjs")], outfile: path.join(outDir, "harness.mjs") });
  await esbuild.build({
    ...common,
    entryPoints: [path.join(HERE, "scout-warm-fork-tsrs.mjs")],
    outfile: path.join(outDir, "tsrs.mjs"),
    alias: { typescript: tsEntry },
    banner: { js: `globalThis.__SCOUT_WARM_FORK_LIBS__ = ${JSON.stringify(libs)};` },
  });
  return { libCount: Object.keys(libs).length };
}

function capnpConfig(port, diskDir) {
  return [
    'using Workerd = import "/workerd/workerd.capnp";',
    "const config :Workerd.Config = (",
    `  services = [ (name = "main", worker = .mainWorker), (name = "tsrs", worker = .tsrsWorker), (name = "do-disk", disk = (path = ${JSON.stringify(diskDir)}, writable = true)) ],`,
    `  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "main") ],`,
    ");",
    "const mainWorker :Workerd.Worker = (",
    '  modules = [ (name = "harness.mjs", esModule = embed "harness.mjs") ],',
    '  compatibilityDate = "2025-09-01",',
    '  compatibilityFlags = ["nodejs_compat"],',
    '  bindings = [ (name = "TSRS_SERVICE", service = "tsrs"), (name = "SPORE", durableObjectNamespace = "WorkspaceBox") ],',
    '  durableObjectNamespaces = [ (className = "WorkspaceBox", uniqueKey = "scout-warm-fork-box", enableSql = true) ],',
    '  durableObjectStorage = (localDisk = "do-disk"),',
    ");",
    "const tsrsWorker :Workerd.Worker = (",
    '  modules = [ (name = "tsrs.mjs", esModule = embed "tsrs.mjs") ],',
    '  compatibilityDate = "2025-09-01",',
    '  compatibilityFlags = ["nodejs_compat"],',
    ");",
    "",
  ].join("\n");
}

async function getJson(baseUrl, pathname) {
  const res = await fetch(`${baseUrl}${pathname}`);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {throw new Error(`${pathname} -> ${res.status} ${text.slice(0, 2000)}`);}
  return data;
}

test("real workerd E2E: scout_warm_fork CoW handoff vs cold frontier setup (DO SQLite WorkspaceStore + env.TSRS service binding)", { timeout: 600_000 }, async () => {
  const outDir = path.join(REPO, ".cache", `scout-warm-fork-workerd-${Date.now()}`);
  fs.mkdirSync(outDir, { recursive: true });
  const { libCount } = await bundle(outDir);
  const port = await getFreePort();
  const diskDir = path.join(outDir, "do");
  fs.mkdirSync(diskDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "config.capnp"), capnpConfig(port, diskDir));
  const workerdBin = createRequire(import.meta.url)("workerd").default;
  const child = spawn(workerdBin, ["serve", "config.capnp", "--experimental"], { cwd: outDir, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", (d) => {
    logs += d;
  });
  child.stderr.on("data", (d) => {
    logs += d;
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const deadline = Date.now() + 30_000;
    let up = false;
    while (Date.now() < deadline && !up) {
      if (child.exitCode !== null) {throw new Error(`workerd exited ${child.exitCode}: ${logs}`);}
      try {
        const res = await fetch(`${baseUrl}/nope`);
        up = res.status === 404;
      } catch {
        await sleep(100);
      }
    }
    assert.ok(up, `workerd did not start: ${logs}`);

    await getJson(baseUrl, "/cold?i=warmup");
    const coldMs = [];
    let coldCalls = 0;
    const rssColdA = rssBytes(child.pid);
    for (let i = 0; i < ITERATIONS; i += 1) {
      const t0 = performance.now();
      const r = await getJson(baseUrl, `/cold?i=${i}`);
      coldMs.push(performance.now() - t0);
      assert.equal(r.ok, true);
      coldCalls += r.tsrsCalls;
    }
    const rssColdB = rssBytes(child.pid);

    const setup = await getJson(baseUrl, "/warm-setup");
    assert.match(setup.key, /^[0-9a-f]{64}$/);
    await getJson(baseUrl, "/warm?i=warmup");
    const warmMs = [];
    let warmCalls = 0;
    let recomputes = 0;
    const rssWarmA = rssBytes(child.pid);
    for (let i = 0; i < ITERATIONS; i += 1) {
      const t0 = performance.now();
      const r = await getJson(baseUrl, `/warm?i=${i}`);
      warmMs.push(performance.now() - t0);
      assert.equal(r.ok, true);
      assert.equal(r.warm, true);
      warmCalls += r.tsrsCalls;
      recomputes += r.recomputes;
    }
    const rssWarmB = rssBytes(child.pid);
    const verify = await getJson(baseUrl, "/verify");
    const inval = await getJson(baseUrl, "/invalidate");

    assert.equal(coldCalls, ITERATIONS);
    assert.equal(warmCalls, 0);
    assert.equal(recomputes, 0);
    assert.equal(verify.ok, true);
    assert.equal(verify.chain.verifiedCount, 1);
    assert.equal(verify.stats.typecheckRecomputes, 0);
    assert.equal(inval.missHead, true);
    assert.equal(inval.dropped, 1);
    assert.equal(inval.missAfterInvalidate, true);
    assert.equal(inval.rewarmTsrsCalls, 1);
    assert.equal(inval.rewarmPrevHashLinked, true);
    assert.equal(inval.rewarmVerified, true);

    const receipts = {
      runtime: "workerd serve (npm workerd package binary), wall ms timed from node per HTTP request",
      typecheckBackend: `env.TSRS service binding -> separate workerd worker running bundled typescript createProgram (${libCount} lib files embedded)`,
      iterations: ITERATIONS,
      cold: { p50Ms: percentile(coldMs, 50), p95Ms: percentile(coldMs, 95), tsrsCalls: coldCalls, workerdRssDeltaBytes: rssColdB - rssColdA },
      warm: {
        p50Ms: percentile(warmMs, 50),
        p95Ms: percentile(warmMs, 95),
        tsrsCalls: warmCalls,
        typecheckRecomputes: recomputes,
        workerdRssDeltaBytes: rssWarmB - rssWarmA,
        sharedBaseBytes: verify.sharedBaseBytes,
        overlayBytes: verify.overlayBytes,
        overlayDirtyPages: verify.dirtyPages,
      },
      speedupP50: Number((percentile(coldMs, 50) / Math.max(percentile(warmMs, 50), 0.001)).toFixed(2)),
      invalidation: inval,
      receipt: {
        warmKey: verify.key,
        entryHash: verify.entryHash,
        recomputedEntryHash: verify.recomputedEntryHash,
        overlaySha: verify.receipt.proofs.overlaySha,
        verified: verify.ok,
      },
    };
    fs.writeFileSync(path.join(REPO, ".cache", "scout-warm-fork-bench.workerd.json"), JSON.stringify(receipts, null, 2));
    console.log(`SCOUT_WARM_FORK_WORKERD_RECEIPTS ${JSON.stringify(receipts)}`);
    assert.ok(receipts.warm.p50Ms < receipts.cold.p50Ms);
  } finally {
    child.kill("SIGTERM");
  }
});
