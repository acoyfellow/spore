import { Effect } from "effect";
import { exportWorkspace, forkWorkspaceEffect } from "../../src/core/live.mjs";
import { ScoutWarmForkCache, handoffScoutWarmFork } from "../../src/scout-warm-fork.mjs";
import { TypecheckFs } from "../../src/typecheck-fs.mjs";

export const HEAD_A = "a".repeat(40);
export const HEAD_B = "b".repeat(40);
const enc = new TextEncoder();
const dec = new TextDecoder();

export function buildFixtureRepo({ modules = 40 } = {}) {
  const files = {};
  for (let i = 0; i < modules; i += 1) {
    const dep = i > 0 ? `import { make${i - 1}, type Item${i - 1} } from "./mod${i - 1}";\n` : "";
    const lines = [
      dep,
      `export interface Item${i} { id: number; name: string; tags: readonly string[]; next?: Item${i} }`,
      `export type Mapper${i}<T> = (input: T, idx: number) => Item${i};`,
      `export class Store${i}<T extends { id: number }> {`,
      `  private readonly rows = new Map<number, T>();`,
      `  put(row: T): this { this.rows.set(row.id, row); return this; }`,
      `  get(id: number): T | undefined { return this.rows.get(id); }`,
      `  map<U>(fn: (row: T) => U): U[] { return [...this.rows.values()].map(fn); }`,
      `}`,
      `export function make${i}(id: number, name: string): Item${i} {`,
      `  const tags = [name, String(id), "m${i}"] as const;`,
      `  return { id, name, tags };`,
      `}`,
      i > 0
        ? `export function chain${i}(seed: number): Item${i} {\n  const prev: Item${i - 1} = make${i - 1}(seed, "p");\n  return { ...make${i}(prev.id + 1, prev.name), next: undefined };\n}`
        : `export function chain${i}(seed: number): Item${i} { return make${i}(seed, "root"); }`,
      `export const store${i} = new Store${i}<Item${i}>().put(make${i}(${i}, "s${i}"));`,
    ];
    files[`src/mod${i}.ts`] = lines.join("\n") + "\n";
  }
  files["index.html"] =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Scout fixture</title></head><body><main><h1>Fixture</h1><img src="a.png"><button></button><a href="#">x</a></main></body></html>\n';
  files["README.md"] = "# scout warm fork fixture\n";
  return files;
}

export function applyScoutEdits(files, edits = 2) {
  const out = { ...files };
  for (let i = 0; i < edits; i += 1) {
    const key = `src/mod${i * 7}.ts`;
    out[key] = `${out[key]}export const scoutPatched${i}: number = ${i + 1};\n`;
  }
  return out;
}

export function createTsrsBinding(ts, { libDir, readLib }) {
  const libCache = new Map();
  const options = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts"],
    skipLibCheck: true,
    types: [],
  };
  const binding = {
    calls: 0,
    totalMs: 0,
    async fetch(request) {
      const t0 = performance.now();
      binding.calls += 1;
      const body = await request.json();
      const files = body?.files || {};
      const rooted = new Map(Object.entries(files).map(([k, v]) => [`/p/${k}`, String(v)]));
      const readAny = (f) => (rooted.has(f) ? rooted.get(f) : f.startsWith(`${libDir}/`) ? readLib(f.slice(libDir.length + 1)) : undefined);
      const host = {
        getSourceFile(fileName, lang) {
          if (rooted.has(fileName)) {
            return ts.createSourceFile(fileName, rooted.get(fileName), lang);
          }
          if (!libCache.has(fileName)) {
            const text = readAny(fileName);
            libCache.set(fileName, text === undefined ? undefined : ts.createSourceFile(fileName, text, lang));
          }
          return libCache.get(fileName);
        },
        getDefaultLibFileName: () => `${libDir}/lib.es2022.d.ts`,
        getDefaultLibLocation: () => libDir,
        writeFile: () => undefined,
        getCurrentDirectory: () => "/p",
        getDirectories: () => [],
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: (f) => readAny(f) !== undefined,
        readFile: (f) => readAny(f),
        directoryExists: (d) => d === "/p" || d === libDir || [...rooted.keys()].some((k) => k.startsWith(`${d}/`)),
        realpath: (f) => f,
      };
      const program = ts.createProgram([...rooted.keys()].filter((f) => f.endsWith(".ts")), options, host);
      const diagnostics = ts.getPreEmitDiagnostics(program).map((d) => ({
        code: d.code,
        line: d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 0,
        file: d.file ? d.file.fileName : "",
        text: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
      }));
      const ms = performance.now() - t0;
      binding.totalMs += ms;
      return Response.json(
        { ok: diagnostics.length === 0, exitCode: diagnostics.length ? 1 : 0, diagnostics, checkedFiles: rooted.size, ms },
        { status: diagnostics.length ? 422 : 200 }
      );
    },
  };
  return binding;
}

export async function handleWorkspaceRoute(store, request, counters = { exports: 0, imports: 0 }) {
  const url = new URL(request.url);
  if (url.pathname === "/_export" && request.method === "GET") {
    counters.exports += 1;
    return Response.json(store.exportBundle());
  }
  if (url.pathname === "/_import" && request.method === "POST") {
    counters.imports += 1;
    const body = await request.json();
    try {
      if (body.fresh && (store.currentStep() || store.listFiles().length)) {
        throw new Error("Fork destination already contains workspace data");
      }
      const imported = store.importBundle(body.bundle, body.fresh ? "workspace" : String(body.source || "fork"));
      return Response.json({ ok: true, ...imported });
    } catch (error) {
      return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
    }
  }
  return new Response("not found", { status: 404 });
}

export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) {return 0;}
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

export async function writeVfs(vfs, name, text) {
  const handle = await vfs.create(name);
  handle.write(0, enc.encode(text));
  await handle.close();
}

export async function readVfs(vfs, name) {
  const handle = await vfs.open(name);
  const attr = handle.getattr();
  return dec.decode(handle.read(0, attr.size));
}

function decodeB64Utf8(b64) {
  const bin = atob(String(b64 || ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {bytes[i] = bin.charCodeAt(i);}
  return dec.decode(bytes);
}

function memDelta(a, b) {
  if (!a || !b) {return null;}
  const out = {};
  for (const k of Object.keys(a)) {out[k] = b[k] - a[k];}
  return out;
}

async function coldFrontierSetup({ env, sourceBox, targetBox, baseFiles }) {
  await Effect.runPromise(forkWorkspaceEffect(env, sourceBox, [{ box: targetBox, fresh: true }]));
  const bundle = await exportWorkspace(env, targetBox);
  const files = {};
  for (const e of bundle.entries) {
    if (e.kind === "file") {files[e.path.replace(/^\//, "")] = decodeB64Utf8(e.dataBase64);}
  }
  const coldCache = new ScoutWarmForkCache({ env });
  const ref = await coldCache.warm({ repoHeadSha: HEAD_A, baseFiles, files, boxName: targetBox });
  const vfs = new TypecheckFs({ env, listWorkspaceFiles: async () => files });
  vfs.lastResult = ref.typecheck;
  return JSON.parse(await readVfs(vfs, "diagnostics.json"));
}

async function warmFrontierHandoff({ env, cache, ref, sourceBox, targetBox }) {
  const handoff = await handoffScoutWarmFork({
    env,
    cache,
    sourceBox,
    repoHeadSha: HEAD_A,
    overlaySha: ref.overlaySha,
    targets: [{ box: targetBox, fresh: true }],
  });
  const lane = handoff.forks[0];
  await writeVfs(lane.typecheckFs, "run", "workspace");
  const diag = JSON.parse(await readVfs(lane.typecheckFs, "diagnostics.json"));
  return { lane, diag };
}

export async function runScoutWarmForkBench({ env, tsrs, baseFiles, headFiles, sourceBox, iterations, memSnapshot = () => null, runtime, typecheckBackend }) {
  await coldFrontierSetup({ env, sourceBox, targetBox: "cold-warmup", baseFiles });
  const coldMs = [];
  const coldTsrsMs = [];
  const callsColdStart = tsrs.calls;
  const memColdA = memSnapshot();
  for (let i = 0; i < iterations; i += 1) {
    const tsBefore = tsrs.totalMs;
    const t0 = performance.now();
    const diag = await coldFrontierSetup({ env, sourceBox, targetBox: `cold-${i}`, baseFiles });
    coldMs.push(performance.now() - t0);
    coldTsrsMs.push(tsrs.totalMs - tsBefore);
    if (diag.ok !== true) {throw new Error("cold typecheck failed");}
  }
  const memColdB = memSnapshot();
  const coldCalls = tsrs.calls - callsColdStart;

  const cache = new ScoutWarmForkCache({ env });
  const ref = await cache.warm({ repoHeadSha: HEAD_A, baseFiles, files: headFiles, boxName: sourceBox });
  await warmFrontierHandoff({ env, cache, ref, sourceBox, targetBox: "warm-warmup" });
  const hitsBase = cache.stats.typecheckWarmHits;
  const callsWarmStart = tsrs.calls;
  const warmMs = [];
  const lanes = [];
  const memWarmA = memSnapshot();
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    const { lane, diag } = await warmFrontierHandoff({ env, cache, ref, sourceBox, targetBox: `warm-${i}` });
    warmMs.push(performance.now() - t0);
    if (diag.ok !== true || diag.warm !== true) {throw new Error("warm typecheck miss");}
    lanes.push(lane);
  }
  const memWarmB = memSnapshot();
  const warmCalls = tsrs.calls - callsWarmStart;
  const recomputes = lanes.reduce((acc, l) => acc + l.typecheckFs.recomputeCount, 0);
  const verdict = await cache.verify(ref);
  const overlayBytes = ref.overlay.pages.reduce((acc, p) => acc + p.after.byteLength, 0);
  const coldP50 = percentile(coldMs, 50);
  const warmP50 = percentile(warmMs, 50);
  return {
    runtime,
    typecheckBackend,
    fixture: { tsModules: 40, files: Object.keys(headFiles).length, scoutEditedFiles: 2 },
    iterations,
    cold: {
      p50Ms: coldP50,
      p95Ms: percentile(coldMs, 95),
      typecheckP50Ms: percentile(coldTsrsMs, 50),
      tsrsCalls: coldCalls,
      memDelta: memDelta(memColdA, memColdB),
    },
    warm: {
      p50Ms: warmP50,
      p95Ms: percentile(warmMs, 95),
      tsrsCalls: warmCalls,
      typecheckRecomputes: recomputes,
      typecheckWarmHits: cache.stats.typecheckWarmHits - hitsBase,
      memDelta: memDelta(memWarmA, memWarmB),
      sharedBaseBytes: ref.baseBytes.byteLength,
      overlayBytes,
      overlayDirtyPages: ref.overlay.dirtyPages,
    },
    speedupP50: Number((coldP50 / Math.max(warmP50, 0.001)).toFixed(2)),
    receipt: {
      warmKey: ref.key,
      repoHeadSha: ref.repoHeadSha,
      overlaySha: ref.overlaySha,
      entryHash: ref.receipt.entryHash,
      prevHash: ref.receipt.prevHash,
      verified: verdict.ok,
      verifiedCount: verdict.chain.verifiedCount,
    },
  };
}
