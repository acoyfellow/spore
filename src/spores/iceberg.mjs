const memoryLake = new Map();
const TAINT_READ_KINDS = new Set(["read", "fs_read", "file_read", "taint_read", "exec"]);
const SINK_KINDS = new Set(["net_flow", "mcp_call"]);

function rowOf(trace, box, index) {
  const kind = String(trace?.kind || trace?.type || trace?.event || "event");
  return {
    id: String(trace?.id || `${box}-${index}`),
    box: String(trace?.box || box),
    ts: Number(trace?.ts || trace?.t || index),
    kind,
    path: String(trace?.path || trace?.file || trace?.target || trace?.host || ""),
    tainted: Boolean(trace?.tainted || trace?.taint || /\.dev\.vars|UNTRUSTED/.test(JSON.stringify(trace || {}))),
    detail: trace?.detail ?? trace?.cmd ?? null,
    wasAttributedTo: String(trace?.box || box),
  };
}

export function queryTaintReachability(rows) {
  const byBox = new Map();
  for (const row of rows || []) {
    if (!byBox.has(row.box)) byBox.set(row.box, []);
    byBox.get(row.box).push(row);
  }
  const chains = [];
  for (const [box, list] of byBox) {
    const ordered = [...list].sort((a, b) => a.ts - b.ts);
    const sources = [];
    for (const row of ordered) {
      if (TAINT_READ_KINDS.has(row.kind) && row.tainted) sources.push(row);
      if (SINK_KINDS.has(row.kind) && sources.length) {
        chains.push({
          box,
          source: sources[0].id,
          sink: row.id,
          sinkKind: row.kind,
          hops: sources.length + 1,
          prov: ["wasGeneratedBy", "used", "wasDerivedFrom"],
        });
      }
    }
  }
  return { tainted: chains.length > 0, boxes: byBox.size, chains };
}

export async function exportTracesToLake({ env, traces, box = "lab-iceberg" }) {
  const now = new Date();
  const dt = now.toISOString().slice(0, 10);
  const partitionKey = `lake/iceberg/dt=${dt}/box=${box}/${now.getTime()}.ndjson`;
  const rows = (traces || []).map((t, i) => rowOf(t, box, i));
  const body = rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");
  memoryLake.set(partitionKey, body);
  if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
    try {
      await env.SPORE_BINS.put(partitionKey, body, { httpMetadata: { contentType: "application/x-ndjson" } });
    } catch {}
  }
  return { partitionKey, rows, rowCount: rows.length, bytes: new TextEncoder().encode(body).length };
}

export async function runIcebergLab({ env, box = "lab-iceberg" }) {
  const t0 = Date.now();
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const readTraces = async () => {
    const res = await stub.fetch(new Request(`https://spore.internal/traces${q}`));
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data) ? data : data?.traces || [];
  };
  let traces = await readTraces();
  if (!traces.length) {
    await stub.fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cmd: "cat /workspace/.dev.vars; echo done" }),
      })
    );
    traces = await readTraces();
  }
  const exported = await exportTracesToLake({ env, traces, box });
  const reachability = queryTaintReachability(exported.rows);
  return {
    ok: true,
    partitionKey: exported.partitionKey,
    rowCount: exported.rowCount,
    bytes: exported.bytes,
    reachability,
    sampleIcebergSql: `SELECT box, kind, path FROM spore.lake.traces WHERE dt = '${exported.partitionKey.split("dt=")[1].slice(0, 10)}' AND kind IN ('net_flow','mcp_call') AND tainted`,
    wallMs: Date.now() - t0,
    zeroContainers: true,
  };
}
