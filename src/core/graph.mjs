export async function executeSporeGraph(steps, handlers, { stopOnError = true } = {}) {
  const t0 = performance.now();
  const list = Array.isArray(steps) ? steps : [];
  const results = [];
  let ok = true;
  for (let i = 0; i < list.length; i += 1) {
    const step = list[i] || {};
    const op = String(step.op || "");
    const st0 = performance.now();
    try {
      let output;
      if (op === "write_files") {
        output = await handlers.writeFiles(step.files || []);
      } else if (op === "read_file") {
        output = await handlers.readFile(String(step.path || ""));
      } else if (op === "exec") {
        output = await handlers.exec(String(step.cmd || ""), step);
      } else if (op === "fast_wasm" || op === "language_exec") {
        output = await handlers.languageExec(step);
      } else {
        throw new Error(`Unsupported graph op: ${op}`);
      }
      const stepOk = output?.ok !== false;
      results.push({ index: i, op, ok: stepOk, ms: Number((performance.now() - st0).toFixed(3)), output });
      if (!stepOk) {
        ok = false;
        if (stopOnError) {
          break;
        }
      }
    } catch (err) {
      ok = false;
      results.push({ index: i, op, ok: false, ms: Number((performance.now() - st0).toFixed(3)), error: String(err?.message || err) });
      if (stopOnError) {
        break;
      }
    }
  }
  return {
    ok,
    stepCount: list.length,
    completedSteps: results.length,
    totalMs: Number((performance.now() - t0).toFixed(3)),
    results,
  };
}
