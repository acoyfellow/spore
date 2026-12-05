export const DEFAULT_SWARM_BOXES = Object.freeze(["lab-swarm3d-alpha", "lab-swarm3d-beta", "lab-swarm3d-gamma"]);

const RING_RADIUS = 8;
const MAX_BOXES = 6;
const MAX_FILES = 24;
const MAX_PROCESSES = 8;
const BOX_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const BASE = "https:" + String.fromCharCode(47, 47) + "spore.internal";
const PS_CMD = "ps -o pid,comm 2>/dev/null || ls /proc | head -n 8";
const round = (n) => Math.round(n * 1000) / 1000;

export function sanitizeBoxes(boxes) {
  const list = Array.isArray(boxes) ? boxes : [];
  const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const name = raw.trim();
    if (!BOX_NAME.test(name) || seen.has(name)) continue;
    seen.add(name);
    if (seen.size >= MAX_BOXES) break;
  }
  return [...seen];
}

export function buildSwarm3dMap(boxSnapshots) {
  const snaps = Array.isArray(boxSnapshots) ? boxSnapshots.filter((s) => s && typeof s.box === "string") : [];
  const islands = [];
  const nodes = [];
  const links = [];
  const count = snaps.length;
  snaps.forEach((snap, i) => {
    const angle = count === 0 ? 0 : (2 * Math.PI * i) / count;
    const x = round(RING_RADIUS * Math.cos(angle));
    const z = round(RING_RADIUS * Math.sin(angle));
    const files = Array.isArray(snap.files) ? snap.files.slice(0, MAX_FILES) : [];
    const processes = Array.isArray(snap.processes) ? snap.processes.slice(0, MAX_PROCESSES) : [];
    islands.push({
      box: snap.box,
      x,
      y: 0,
      z,
      fileCount: files.length,
      processCount: processes.length,
      memBytes: Number(snap.memBytes) || 0,
      uptimeMs: Number(snap.uptimeMs) || 0,
      ptyPath: "/dev/pts/0",
    });
    nodes.push({ id: `${snap.box}:box`, box: snap.box, kind: "box", label: snap.box, x, y: 0, z, size: 1.5, ptyBox: snap.box });
    files.forEach((file, j) => {
      const a = (2 * Math.PI * j) / files.length;
      const name = String(file?.name ?? file);
      const bytes = Number(file?.size) || name.length;
      nodes.push({
        id: `${snap.box}:file:${name}`,
        box: snap.box,
        kind: "file",
        label: name,
        x: round(x + 2.5 * Math.cos(a)),
        y: round(Math.min(4, 0.5 + Math.log2(bytes + 1) / 4) / 2),
        z: round(z + 2.5 * Math.sin(a)),
        size: round(Math.min(4, 0.5 + Math.log2(bytes + 1) / 4)),
        ptyBox: snap.box,
      });
    });
    processes.forEach((proc, j) => {
      const a = (2 * Math.PI * j) / processes.length;
      const label = String(proc?.label ?? proc);
      nodes.push({
        id: `${snap.box}:process:${j}:${label}`,
        box: snap.box,
        kind: "process",
        label,
        x: round(x + 1.8 * Math.cos(a)),
        y: round(4 + (j % 3) * 0.5),
        z: round(z + 1.8 * Math.sin(a)),
        size: 0.4,
        ptyBox: snap.box,
      });
    });
  });
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      links.push({ from: `${snaps[i].box}:box`, to: `${snaps[j].box}:box`, kind: "swarm" });
    }
  }
  return { islands, nodes, links };
}

function post(stub, path, box, body) {
  return stub.fetch(
    new Request(`${BASE}${path}?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

async function safeJson(promise) {
  try {
    const res = await promise;
    return await res.json();
  } catch {
    return null;
  }
}

function listFiles(data) {
  const raw = Array.isArray(data) ? data : Array.isArray(data?.files) ? data.files : [];
  return raw
    .map((f) => (typeof f === "string" ? { name: f, size: 0 } : { name: String(f?.name ?? f?.path ?? ""), size: Number(f?.size) || 0 }))
    .filter((f) => f.name);
}

function listProcesses(stdout) {
  return String(stdout || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^PID\b/i.test(l))
    .slice(0, MAX_PROCESSES)
    .map((l) => ({ label: l.replace(/\s+/g, " ") }));
}

async function probeBox(env, box, seedWorkspace) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  let files = listFiles(await safeJson(stub.fetch(new Request(`${BASE}/files${q}`))));
  if (seedWorkspace && DEFAULT_SWARM_BOXES.includes(box) && files.length < 2) {
    const seeds = ["swarm3d-note.txt", "swarm3d-readme.md"];
    await Promise.all(
      seeds.map((name) =>
        stub
          .fetch(new Request(`${BASE}/files/${name}${q}`, { method: "PUT", body: `${box} ${name}\n` }))
          .catch(() => null)
      )
    );
    files = listFiles(await safeJson(stub.fetch(new Request(`${BASE}/files${q}`))));
  }
  const [status, exec] = await Promise.all([
    safeJson(stub.fetch(new Request(`${BASE}/status${q}`))),
    safeJson(post(stub, "/exec", box, { cmd: PS_CMD })),
  ]);
  return {
    box,
    files,
    processes: listProcesses(exec?.stdout),
    memBytes: Number(status?.memBytes ?? status?.mem ?? 0) || 0,
    uptimeMs: Number(status?.uptimeMs ?? status?.uptime ?? 0) || 0,
  };
}

export async function runSwarm3dLab({ env, boxes = DEFAULT_SWARM_BOXES, seedWorkspace = true } = {}) {
  const t0 = Date.now();
  if (!env?.SPORE) throw new Error("swarm3d: env.SPORE binding required");
  const sanitized = sanitizeBoxes(boxes);
  const probeStart = Date.now();
  const snapshots = await Promise.all(sanitized.map((box) => probeBox(env, box, seedWorkspace)));
  const probeMs = Date.now() - probeStart;
  const map = buildSwarm3dMap(snapshots);
  return {
    ok: true,
    boxCount: sanitized.length,
    totalFiles: map.islands.reduce((n, i) => n + i.fileCount, 0),
    totalProcesses: map.islands.reduce((n, i) => n + i.processCount, 0),
    map,
    boxes: sanitized,
    probeMs,
    zeroContainers: true,
    wallMs: Date.now() - t0,
  };
}
