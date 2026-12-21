import { DurableObject } from "cloudflare:workers";
import { MemoryFs } from "unkernel";
import { Effect } from "effect";
import { exportWorkspace, forkWorkspaceEffect } from "../../src/core/live.mjs";
import { ScoutWarmForkCache, handoffScoutWarmFork } from "../../src/scout-warm-fork.mjs";
import { WorkspaceStore } from "../../src/workspace-store.mjs";
import {
  HEAD_A,
  HEAD_B,
  applyScoutEdits,
  buildFixtureRepo,
  handleWorkspaceRoute,
  readVfs,
  writeVfs,
} from "../helpers/scout-warm-fork-core.mjs";

export class WorkspaceBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new WorkspaceStore(ctx.storage.sql, new MemoryFs());
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/_seed") {
      const files = await request.json();
      const enc = new TextEncoder();
      const before = this.store.captureMap();
      for (const [p, text] of Object.entries(files)) {
        this.store.putFile(`/${p}`, enc.encode(text));
      }
      this.store.commitStep("exec", "seed", "ALLOW", before);
      return Response.json({ ok: true, step: this.store.currentStep() });
    }
    return handleWorkspaceRoute(this.store, request);
  }
}

function countingTsrs(binding) {
  const tsrs = {
    calls: 0,
    totalMs: 0,
    async fetch(request) {
      tsrs.calls += 1;
      const res = await binding.fetch(request);
      const data = await res.clone().json();
      tsrs.totalMs += Number(data.ms || 0);
      return res;
    },
  };
  return tsrs;
}

const state = { tsrs: null, cache: null, ref: null, seeded: false, lanes: [] };

function world(env) {
  if (!state.tsrs) {state.tsrs = countingTsrs(env.TSRS_SERVICE);}
  return { TSRS: state.tsrs, SPORE: env.SPORE };
}

async function seed(env) {
  if (state.seeded) {return;}
  const headFiles = applyScoutEdits(buildFixtureRepo({ modules: 40 }), 2);
  const stub = env.SPORE.get(env.SPORE.idFromName("scout-src"));
  await stub.fetch(new Request("https://spore.internal/_seed", { method: "POST", body: JSON.stringify(headFiles) }));
  state.seeded = true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const wenv = world(env);
    await seed(env);
    const baseFiles = buildFixtureRepo({ modules: 40 });
    const headFiles = applyScoutEdits(baseFiles, 2);
    try {
      if (url.pathname === "/cold") {
        const i = url.searchParams.get("i");
        const before = state.tsrs.calls;
        const cache = new ScoutWarmForkCache({ env: wenv });
        await Effect.runPromise(forkWorkspaceEffect(wenv, "scout-src", [{ box: `cold-${i}`, fresh: true }]));
        const bundle = await exportWorkspace(wenv, `cold-${i}`);
        const files = {};
        for (const e of bundle.entries) {
          if (e.kind === "file") {files[e.path.replace(/^\//, "")] = new TextDecoder().decode(Uint8Array.from(atob(e.dataBase64), (c) => c.charCodeAt(0)));}
        }
        const ref = await cache.warm({ repoHeadSha: HEAD_A, baseFiles, files, boxName: `cold-${i}` });
        return Response.json({ ok: ref.typecheck.ok, tsrsCalls: state.tsrs.calls - before });
      }
      if (url.pathname === "/warm-setup") {
        state.cache = new ScoutWarmForkCache({ env: wenv });
        state.ref = await state.cache.warm({ repoHeadSha: HEAD_A, baseFiles, files: headFiles, boxName: "scout-src" });
        return Response.json({ ok: true, key: state.ref.key, overlaySha: state.ref.overlaySha, tsrsCalls: state.tsrs.calls });
      }
      if (url.pathname === "/warm") {
        const i = url.searchParams.get("i");
        const before = state.tsrs.calls;
        const handoff = await handoffScoutWarmFork({
          env: wenv,
          cache: state.cache,
          sourceBox: "scout-src",
          repoHeadSha: HEAD_A,
          overlaySha: state.ref.overlaySha,
          targets: [{ box: `warm-${i}`, fresh: true }],
        });
        const lane = handoff.forks[0];
        await writeVfs(lane.typecheckFs, "run", "workspace");
        const diag = JSON.parse(await readVfs(lane.typecheckFs, "diagnostics.json"));
        return Response.json({ ok: diag.ok, warm: diag.warm === true, recomputes: lane.typecheckFs.recomputeCount, tsrsCalls: state.tsrs.calls - before });
      }
      if (url.pathname === "/invalidate") {
        const missHead = await state.cache.fork({ repoHeadSha: HEAD_B, overlaySha: state.ref.overlaySha });
        const dropped = state.cache.invalidate({ repoHeadSha: HEAD_B });
        const after = await state.cache.fork({ repoHeadSha: HEAD_A, overlaySha: state.ref.overlaySha });
        const before = state.tsrs.calls;
        const rewarm = await state.cache.warm({ repoHeadSha: HEAD_B, baseFiles, files: headFiles });
        return Response.json({
          missHead: missHead.hit === false,
          dropped,
          missAfterInvalidate: after.hit === false,
          rewarmTsrsCalls: state.tsrs.calls - before,
          rewarmPrevHashLinked: rewarm.receipt.prevHash === state.ref.receipt.entryHash,
          rewarmVerified: (await state.cache.verify(rewarm)).ok,
        });
      }
      if (url.pathname === "/verify") {
        const v = await state.cache.verify(state.ref);
        return Response.json({ ...v, receipt: state.ref.receipt, stats: state.cache.stats, overlayBytes: state.ref.overlay.pages.reduce((a, p) => a + p.after.byteLength, 0), sharedBaseBytes: state.ref.baseBytes.byteLength, dirtyPages: state.ref.overlay.dirtyPages });
      }
      return new Response("not found", { status: 404 });
    } catch (error) {
      return Response.json({ ok: false, error: String(error?.stack || error) }, { status: 500 });
    }
  },
};
