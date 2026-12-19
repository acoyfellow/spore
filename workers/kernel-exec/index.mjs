import coreKernelMod from "./core-oz-v8.wasm";
import { coreDevices, createKernelOn, MemoryFs, vclock } from "../../vendor/web.mjs";

const EXTERNAL_INITRD_KEY = "unkernel/initrd-f0758ed6.cpio";
let cachedInitrd = null;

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        kernel: "core-oz-v8.wasm",
        exports: WebAssembly.Module.exports(coreKernelMod).length,
      });
    }
    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = String(body.cmd || "uname -s -m");
      const initrd = await loadInitrd(env);
      if (!initrd) {
        return Response.json({ ok: false, error: "initrd_missing_in_r2" }, { status: 503 });
      }
      const fs = new MemoryFs();
      const inputFiles = body.files && typeof body.files === "object" ? body.files : {};
      const enc = new TextEncoder();
      for (const [relPath, text] of Object.entries(inputFiles)) {
        const clean = String(relPath).replace(/^\/+/, "");
        if (clean && !clean.includes("..")) {
          fs.writeFile(`/workspace/${clean}`, enc.encode(String(text)));
        }
      }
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
      await vm.stop?.().catch(() => {});
      return Response.json({
        ok: res.exitCode === 0,
        bootMs,
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
      });
    }
    return new Response("spore-kernel-exec ready", { status: 200 });
  },
};
