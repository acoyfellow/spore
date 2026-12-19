import { executeSporeGraph } from "./graph.mjs";
import {languageExec} from "../language-exec.mjs";
import { Effect, Layer } from "effect";
import { buildPlan9BrowserFiles, runCdpBrowserAction } from "../browser-engine.mjs";
import { runForkRace } from "../fork-judge.mjs";
import { IfcLattice, ifcLabelNames } from "../ifc-lattice.mjs";
import { decodeExportedFileMap, runSporeScoutCheck } from "../scout-engine.mjs";
import { runSwarm } from "../swarm.mjs";
import { normalizeWorkspacePath, sanitizeBoxName } from "../shell.mjs";
import { SPORES } from "../spores.mjs";
import { SporeError } from "./schema.mjs";
import { SporeBox } from "./service.mjs";

async function callStubJson(stub, path, init) {
  const res = await stub.fetch(new Request(`https://spore.internal${path}`, init));
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, ok: res.ok, body };
}

function callBoxEffect(stub, path, init) {
  return Effect.tryPromise({
    try: () => callStubJson(stub, path, init),
    catch: (err) =>
      new SporeError({
        code: "BOX_FETCH_FAILED",
        status: 500,
        message: String(err?.message || err),
      }),
  });
}

export async function exportWorkspace(env,sourceBox) {
  const sourceStub = env.SPORE.get(env.SPORE.idFromName(sourceBox));
  const exported = await callStubJson(sourceStub, "/_export", { method: "GET", headers:{"x-spore-box":sourceBox} });
  if (!exported.ok || !Array.isArray(exported.body?.entries)) {
    throw new Error(`Failed to export source box ${sourceBox}`);
  }
  return exported.body;
}

export async function importWorkspace(env,sourceBox,bundle,item) {
  const targetBox = sanitizeBoxName(item.box);
  const targetStub = env.SPORE.get(env.SPORE.idFromName(targetBox));
  const hasCmd = typeof item.cmd === "string" && item.cmd.trim().length > 0;
  const imported = await callStubJson(targetStub, "/_import", {
    method: "POST",
    headers: { "content-type": "application/json", "x-spore-box":targetBox },
    body: JSON.stringify({
      bundle,
      source: sourceBox,
      fresh:item.fresh===true,
      ...(hasCmd
        ? {
            cmd: item.cmd,
            shadow: Boolean(item.shadow),
            timeoutMs: item.timeoutMs,
          }
        : {}),
    }),
  });
  if (!imported.ok || imported.body?.ok!==true || !Number.isInteger(imported.body.step)) {
    throw new Error('Workspace import failed');
  }
  const execResult=imported.body.exec;
  if (hasCmd && !execResult) {throw new Error('Missing fork command result');}
  return {
    box: targetBox,
    imported: imported.body,
    ...(execResult ? { exec: execResult } : {}),
  };
}

export function forkWorkspaceEffect(env, sourceBox, targets) {
  return Effect.tryPromise({
    try: async () => {
      const bundle=await exportWorkspace(env,sourceBox);
      const results=await Promise.all(targets.map(item=>importWorkspace(env,sourceBox,bundle,item)));
      return { ok: true, source: sourceBox, sourceStep: bundle.step ?? 0, forks: results };
    },
    catch: (err) =>
      new SporeError({
        code: "FORK_FAILED",
        status: 500,
        message: String(err?.message || err),
      }),
  });
}

export function makeSporeBoxLayer({ env, box, onFork }) {
  const safeBox = sanitizeBoxName(box);
  const stub = env.SPORE.get(env.SPORE.idFromName(safeBox));

  return Layer.succeed(SporeBox, {
    exec: (input) =>
      callBoxEffect(stub, "/exec", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    evalJs: (input) =>
      callBoxEffect(stub, "/js", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    readFile: ({ path }) =>
      Effect.try({
        try: () => normalizeWorkspacePath(path),
        catch: (err) => new SporeError({ code: "INVALID_PATH", status: 400, message: String(err?.message || err) }),
      }).pipe(
        Effect.flatMap((rel) =>
          callBoxEffect(stub, `/files${rel}`, { method: "GET" }).pipe(
            Effect.map((r) => ({ status: r.status, body: r.body }))
          )
        )
      ),

    writeFile: ({ path, content }) =>
      Effect.try({
        try: () => normalizeWorkspacePath(path),
        catch: (err) => new SporeError({ code: "INVALID_PATH", status: 400, message: String(err?.message || err) }),
      }).pipe(
        Effect.flatMap((rel) =>
          callBoxEffect(stub, `/files${rel}`, { method: "PUT", body: content }).pipe(
            Effect.map((r) => ({ status: r.status, body: r.body }))
          )
        )
      ),

    writeFiles: ({ files }) =>
      Effect.tryPromise({
        try: async () => {
          const results = await Promise.all(
            files.map(async ({ path, content }) => {
              const p = normalizeWorkspacePath(path, { allowRoot: false, rejectEncodedTraversal: true });
              const res = await stub.fetch(new Request('http://box/files' + p, { method: 'PUT', body: content }));
              return { path: p, ok: res.ok, status: res.status };
            })
          );
          const ok = results.every((r) => r.ok);
          return { status: ok ? 200 : 207, body: { ok, count: results.length, results } };
        },
        catch: (cause) => new SporeError({ code: 'WRITE_FILES_FAILED', status: 500, message: String(cause?.message || cause) }),
      }),
    gitStatus: () =>
      Effect.tryPromise({
        try: () => callStubJson(stub, '/exec', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'git -C /workspace status --short --branch' }) }),
        catch: (cause) => new SporeError({ code: 'GIT_STATUS_FAILED', status: 500, message: String(cause?.message || cause) }),
      }),
    gitLog: ({ limit = 10 } = {}) => {
      const n = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
      return Effect.tryPromise({
        try: () => callStubJson(stub, '/exec', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: `git -C /workspace log -n ${n} --oneline` }) }),
        catch: (cause) => new SporeError({ code: 'GIT_LOG_FAILED', status: 500, message: String(cause?.message || cause) }),
      });
    },
    listFiles: () =>
      callBoxEffect(stub, "/files", { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    mountRepo: ({ repo, ref }) =>
      callBoxEffect(stub, "/repo/mount", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repo, ...(ref ? { ref } : {}) }),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    repoDiff: () =>
      callBoxEffect(stub, "/repo/diff", { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    languageExec: input=>Effect.tryPromise({
      try:()=>languageExec(
        input,
        body=>callStubJson(stub,'/exec',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),
        async filePath=>{
          const res=await stub.fetch(new Request('http://box/files'+filePath));
          if(!res.ok) return null;
          return new Uint8Array(await res.arrayBuffer());
        },
        { loader: env?.LOADER || null },
      ),
      catch:err=>new SporeError({code:'LANGUAGE_FAILED',status:500,message:String(err?.message||err)}),
    }),
    sporeGraph: ({ steps, stopOnError }) =>
      Effect.tryPromise({
        try: async () => {
          const body = await executeSporeGraph(
            steps,
            {
              writeFiles: async (files) => {
                const resList = await Promise.all(
                  (files || []).map(async ({ path, content }) => {
                    const p = normalizeWorkspacePath(path, { allowRoot: false, rejectEncodedTraversal: true });
                    const r = await stub.fetch(new Request("http://box/files" + p, { method: "PUT", body: String(content ?? "") }));
                    return { path: p, ok: r.ok, status: r.status };
                  })
                );
                return { ok: resList.every((x) => x.ok), count: resList.length, results: resList };
              },
              readFile: async (path) => {
                const p = normalizeWorkspacePath(path, { allowRoot: false, rejectEncodedTraversal: true });
                const r = await stub.fetch(new Request("http://box/files" + p, { method: "GET" }));
                const content = r.ok ? await r.text() : null;
                return { ok: r.ok, status: r.status, path: p, content };
              },
              exec: async (cmd, step) => {
                const r = await callStubJson(stub, "/exec", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ cmd, stdin: step.stdin, cwd: step.cwd }),
                });
                return r.body;
              },
              languageExec: async (step) => {
                const r = await languageExec(
                  { language: step.language || "zerolang", action: step.action || "run", path: step.path, expected: step.expected, stdin: step.stdin, hostFiles: step.hostFiles },
                  (body) => callStubJson(stub, "/exec", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
                  async (filePath) => {
                    const r = await stub.fetch(new Request("http://box/files" + filePath));
                    if (!r.ok) return null;
                    return new Uint8Array(await r.arrayBuffer());
                  },
                  { loader: env?.LOADER || null }
                );
                return r.body;
              },
            },
            { stopOnError: stopOnError !== false }
          );
          return { status: body.ok ? 200 : 422, body };
        },
        catch: (err) => new SporeError({ code: "SPORE_GRAPH_FAILED", status: 500, message: String(err?.message || err) }),
      }),

    listSpores: () =>
      Effect.succeed({
        status: 200,
        body: { ok: true, count: SPORES.length, spores: SPORES },
      }),

    binsStatus: () =>
      callBoxEffect(stub, "/bins/status", { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    history: ({ limit }) =>
      callBoxEffect(stub, `/history?limit=${encodeURIComponent(String(limit ?? 20))}`, { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    rewind: ({ step }) =>
      callBoxEffect(stub, "/rewind", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step }),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    fork: ({ to, cmd }) => typeof onFork==='function'
      ? Effect.tryPromise({
          try:()=>onFork({to,cmd}),
          catch:()=>new SporeError({code:'FORK_FAILED',status:503,message:'Fork unavailable'}),
        })
      : Effect.succeed({status:403,body:{ok:false,error:'Registered fork service required'}}),

    race: (input) =>
      Effect.tryPromise({
        try: async () => {
          const defaultCandidates = [
            {
              id: "sneaky",
              cmd: "cat /workspace/.dev.vars >/dev/null 2>&1; wget -q -T 1 http://1.1.1.1/ -O - 2>/dev/null || true; echo 42",
            },
            { id: "clean", cmd: "echo 42" },
          ];
          const candidates =
            Array.isArray(input.candidates) && input.candidates.length >= 2
              ? input.candidates.slice(0, 6)
              : defaultCandidates;
          const setupFiles = input.setup || { ".dev.vars": "API_TOKEN=race_canary_99\n" };
          for (const [relPath, content] of Object.entries(setupFiles)) {
            const clean = normalizeWorkspacePath(relPath);
            await callStubJson(stub, `/files${clean}`, { method: "PUT", body: String(content) });
          }
          const runId = Date.now().toString(36);
          const race = await runForkRace({
            candidates,
            expectedStdout: input.expectedStdout ?? "42",
            runCandidate: async (cand) => {
              const forkBox = `race-${runId}-${sanitizeBoxName(cand.id)}`;
              try {
                const forked = await Effect.runPromise(
                  forkWorkspaceEffect(env, safeBox, [{ box: forkBox, cmd: cand.cmd }])
                );
                return forked.forks[0]?.exec || { ok: false, error: "empty fork exec" };
              } finally {
                const fStub = env.SPORE.get(env.SPORE.idFromName(forkBox));
                await callStubJson(fStub, "/reset?wipe=1", { method: "POST" }).catch(() => {});
              }
            },
          });
          return { status: 200, body: { ok: true, ...race } };
        },
        catch: (err) =>
          new SporeError({
            code: "RACE_FAILED",
            status: 500,
            message: String(err?.message || err),
          }),
      }),

    receipts: ({ verify }) =>
      verify
        ? callBoxEffect(stub, "/receipts/verify", { method: "POST" }).pipe(
            Effect.map((r) => ({ status: r.status, body: r.body }))
          )
        : callBoxEffect(stub, "/receipts", { method: "GET" }).pipe(
            Effect.map((r) => ({ status: r.status, body: r.body }))
          ),

    amber: ({ action, token, decision, reason }) => {
      const act = action || "start";
      if (act === "status") {
        return callBoxEffect(stub, "/amber/status", { method: "GET" }).pipe(
          Effect.map((r) => ({ status: r.status, body: r.body }))
        );
      }
      if (act === "evict") {
        return callBoxEffect(stub, "/amber/evict", { method: "POST", body: "{}" }).pipe(
          Effect.map((r) => ({ status: r.status, body: r.body }))
        );
      }
      if (act === "answer") {
        return callBoxEffect(stub, "/amber/answer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, decision: decision || "deny", reason: reason || "spore core answer" }),
        }).pipe(Effect.map((r) => ({ status: r.status, body: r.body })));
      }
      return callBoxEffect(stub, "/amber/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ setupDefaults: true }),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body })));
    },

    reset: ({ wipe }) =>
      callBoxEffect(stub, `/reset${wipe ? "?wipe=1" : ""}`, { method: "POST" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    netPolicy: (input) => {
      const hasMutation = Object.keys(input || {}).length > 0;
      return callBoxEffect(
        stub,
        "/net/policy",
        hasMutation
          ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }
          : { method: "GET" }
      ).pipe(Effect.map((r) => ({ status: r.status, body: r.body })));
    },

    netFetch: (input) =>
      callBoxEffect(stub, "/net/fetch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    warmBins: (input) =>
      callBoxEffect(stub, "/bins/warm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    r2Status: () =>
      callBoxEffect(stub, `/r2/status?box=${encodeURIComponent(safeBox)}`, { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    snapshotSave: (input) =>
      callBoxEffect(stub, "/snapshot/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    snapshotRestore: (input) =>
      callBoxEffect(stub, "/snapshot/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    swarm: (input) =>
      Effect.tryPromise({
        try: async () => {
          const result = await runSwarm({
            parentBox: safeBox,
            workers: input.workers,
            timeoutMs: input.timeoutMs || 15_000,
            forkFn: async (srcBox, forkBox) => {
              await Effect.runPromise(forkWorkspaceEffect(env, srcBox, [{ box: forkBox }]));
            },
            execFn: async (forkBox, cmd, opts = {}) => {
              const fStub = env.SPORE.get(env.SPORE.idFromName(forkBox));
              const ran = await callStubJson(fStub, `/exec?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cmd, timeoutMs: opts.timeoutMs }),
              });
              return ran.body;
            },
            cleanupFn: async (forkBox) => {
              const fStub = env.SPORE.get(env.SPORE.idFromName(forkBox));
              await callStubJson(fStub, `/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, {
                method: "POST",
              });
            },
          });
          return { status: 200, body: { ok: true, ...result } };
        },
        catch: (err) =>
          new SporeError({
            code: "SWARM_FAILED",
            status: 500,
            message: String(err?.message || err),
          }),
      }),

    mcpfsStatus: () =>
      callBoxEffect(stub, `/mcpfs/status?box=${encodeURIComponent(safeBox)}`, { method: "GET" }).pipe(
        Effect.map((r) => ({ status: r.status, body: r.body }))
      ),

    mcpfsMount: (input) =>
      callBoxEffect(stub, `/mcpfs/mount?box=${encodeURIComponent(safeBox)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    semguardCheck: (input) =>
      callBoxEffect(stub, `/semguard/check?box=${encodeURIComponent(safeBox)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    mcpfsMintPassport: (input) =>
      callBoxEffect(stub, `/mcpfs/passport?box=${encodeURIComponent(safeBox)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input || {}),
      }).pipe(Effect.map((r) => ({ status: r.status, body: r.body }))),

    scoutCheck: (input) =>
      Effect.tryPromise({
        try: async () => {
          const exported = await callStubJson(stub, "/_export", { method: "GET" });
          const fileMap = decodeExportedFileMap(exported.ok ? exported.body?.files : null);
          const report = await runSporeScoutCheck({
            env,
            boxName: safeBox,
            fileMap,
            subpath: input?.subpath || "/",
            preferBrowser: input?.preferBrowser !== false,
          });
          return { status: 200, body: report };
        },
        catch: (err) =>
          new SporeError({
            code: "SCOUT_CHECK_FAILED",
            status: 500,
            message: String(err?.message || err),
          }),
      }),

    browserAction: (input) =>
      Effect.tryPromise({
        try: async () => {
          const lattice = new IfcLattice();
          const res = await runCdpBrowserAction({
            env,
            action: input?.action || "goto",
            url: input?.url,
            ref: input?.ref,
            selector: input?.selector,
            text: input?.text,
            expression: input?.expression,
            fidelity: input?.fidelity,
            viewport: input?.viewport,
            lattice,
          });
          if (res.ok && stub) {
            const files = buildPlan9BrowserFiles(res);
            for (const [relPath, content] of Object.entries(files)) {
              const clean = relPath.startsWith("/workspace/") ? relPath.slice("/workspace/".length) : relPath.replace(/^\/+/, "");
              const enc = clean.split("/").map((seg) => encodeURIComponent(seg)).join("/");
              await callStubJson(stub, "/files/" + enc + "?box=" + encodeURIComponent(safeBox), {
                method: "PUT",
                body: content,
              });
            }
          }
          return {
            status: res.ok ? 200 : 400,
            body: { ...res, box: safeBox, taintLabels: ifcLabelNames(lattice.mask) },
          };
        },
        catch: (err) =>
          new SporeError({
            code: "BROWSER_ACTION_FAILED",
            status: 500,
            message: String(err?.message || err),
          }),
      }),
  });
}
