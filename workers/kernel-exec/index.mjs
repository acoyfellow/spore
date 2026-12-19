import coreKernelMod from "./core-oz-v8.wasm";
import wardenGen1Bin from "../../src/warden/warden_gen1.bin";
import { coreDevices, createKernelOn, MemoryFs, vclock } from "../../vendor/web.mjs";
import { canonicalizeSporeStep, loadWardenPack, stepFixedPoint } from "../../src/warden/warden.mjs";

const EXTERNAL_INITRD_KEY = "unkernel/initrd-f0758ed6.cpio";
const WARDEN_PACK = loadWardenPack(new Uint8Array(wardenGen1Bin));
let cachedInitrd = null;
const cachedBins = new Map();

async function loadInitrd(env) {
  if (cachedInitrd) {
    return cachedInitrd;
  }
  const obj = env?.SPORE_BINS ? await env.SPORE_BINS.get(EXTERNAL_INITRD_KEY).catch(() => null) : null;
  if (!obj) {
    return null;
  }
  cachedInitrd = new Uint8Array(await obj.arrayBuffer());
  return cachedInitrd;
}

async function mountWarmBins(env, fs, warmBins) {
  if (!env?.SPORE_BINS || !Array.isArray(warmBins) || warmBins.length === 0) {
    return;
  }
  for (const name of warmBins) {
    const clean = String(name || "").replace(/[^a-zA-Z0-9._-]/g, "");
    if (!clean) {
      continue;
    }
    let bytes = cachedBins.get(clean) || null;
    if (!bytes) {
      const obj = await env.SPORE_BINS.get(`bins/${clean}`).catch(() => null);
      if (obj) {
        bytes = new Uint8Array(await obj.arrayBuffer());
        cachedBins.set(clean, bytes);
      }
    }
    if (bytes) {
      fs.writeFile(`/opt/spore/${clean}`, bytes, { mode: 0o755 });
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        kernel: "core-oz-v8.wasm",
        exports: WebAssembly.Module.exports(coreKernelMod).length,
        features: ["kw_warden", "workspace-writeback", "r2-initrd-cache", "warm-bins"],
      });
    }
    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = String(body.cmd || "uname -s -m");
      const stepText = canonicalizeSporeStep("exec", cmd);
      const verdict = stepFixedPoint(WARDEN_PACK, stepText, new Int32Array(32));
      if (verdict.guardLabel && verdict.guardLabel !== "ALLOW") {
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.guardLabel}` },
          { status: 403 }
        );
      }
      const initrd = await loadInitrd(env);
      if (!initrd) {
        return Response.json({ ok: false, error: "initrd_missing_in_r2" }, { status: 503 });
      }
      const fs = new MemoryFs();
      const inputFiles = body.files && typeof body.files === "object" ? body.files : {};
      const enc = new TextEncoder();
      const dec = new TextDecoder();
      const beforeSnapshot = new Map();
      for (const [relPath, text] of Object.entries(inputFiles)) {
        const clean = String(relPath).replace(/^\/+/, "");
        if (clean && !clean.includes("..")) {
          const val = String(text);
          fs.writeFile(`/workspace/${clean}`, enc.encode(val));
          beforeSnapshot.set(clean, val);
        }
      }
      await mountWarmBins(env, fs, body.warmBins);
      const platform = {
        defaultKernel: () => coreKernelMod,
        clock: vclock,
        devices: coreDevices,
      };
      const t0 = Date.now();
      const vm = await createKernelOn(platform, {
        kernel: coreKernelMod,
        initrd,
        fs,
        memory: 64,
        log: () => {},
      });
      const bootMs = Date.now() - t0;
      const res = await vm.exec(["/bin/sh", "-c", cmd]);
      const filesOut = {};
      if (typeof fs.listFiles === "function") {
        for (const p of fs.listFiles("/workspace")) {
          const rel = String(p).replace(/^\/workspace\/?/, "");
          if (!rel) {
            continue;
          }
          const raw = fs.readFile(`/workspace/${rel}`);
          if (raw) {
            const txt = dec.decode(raw);
            if (beforeSnapshot.get(rel) !== txt) {
              filesOut[rel] = txt;
            }
          }
        }
      }
      await vm.stop?.().catch(() => {});
      return Response.json({
        ok: res.exitCode === 0,
        bootMs,
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
        warden: verdict,
        filesOut,
      });
    }
    return new Response("spore-kernel-exec ready", { status: 200 });
  },
};
