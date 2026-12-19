export async function execViaKernelWorker(env, { cmd, files = {} } = {}) {
  const svc = env?.KERNEL_EXEC;
  if (!svc || typeof svc.fetch !== "function") {
    return { supported: false, reason: "no_kernel_exec_binding" };
  }
  const res = await svc.fetch(
    new Request("https://kernel-exec.internal/exec", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cmd: String(cmd || ""), files }),
    })
  );
  if (!res.ok) {
    return { supported: false, reason: `kernel_exec_http_${res.status}` };
  }
  const body = await res.json();
  return { supported: true, ...body };
}
