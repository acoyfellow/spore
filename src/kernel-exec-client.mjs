export async function execViaKernelWorker(env, { cmd, files = {}, warmBins = [] } = {}) {
  const svc = env?.KERNEL_EXEC;
  if (!svc || typeof svc.fetch !== "function") {
    return { supported: false, reason: "no_kernel_exec_binding" };
  }
  const res = await svc.fetch(
    new Request("https://kernel-exec.internal/exec", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: String(cmd || ""), files, warmBins }),
    })
  );
  if (res.status === 403) {
    const blocked = await res.json().catch(() => ({}));
    return { supported: true, ok: false, blocked: true, exitCode: 126, ...blocked };
  }
  if (!res.ok) {
    return { supported: false, reason: `kernel_exec_http_${res.status}` };
  }
  const body = await res.json();
  return { supported: true, ...body };
}

export function applyKernelExecFilesOut(workspaceFs, filesOut) {
  if (!workspaceFs || !filesOut || typeof filesOut !== "object") {
    return 0;
  }
  const enc = new TextEncoder();
  let written = 0;
  for (const [relPath, text] of Object.entries(filesOut)) {
    const clean = String(relPath || "").replace(/^\/+/, "");
    if (!clean || clean.includes("..")) {
      continue;
    }
    workspaceFs.writeFile(`/${clean}`, enc.encode(String(text)));
    written++;
  }
  return written;
}
