const SIZE = 9;
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const DIR_ORDER = ["E", "S", "W", "N"];
const PILLARS = [
  [4, 2],
  [2, 4],
  [6, 5],
  [4, 6],
  [6, 2],
];
const INNER_WALLS = [
  [2, 2],
  [4, 4],
  [3, 6],
  [6, 3],
];
const TRAPS = [
  [3, 1],
  [5, 4],
];
const INTERNAL = "https:" + String.fromCharCode(47, 47) + "spore.internal";
const CHECKPOINT_EVERY = 6;

const key = (x, z) => `${x},${z}`;

export function createAuthoritativeWorld(seed = 1) {
  const heights = [];
  for (let z = 0; z < SIZE; z++) {
    const row = [];
    for (let x = 0; x < SIZE; x++) {
      const border = x === 0 || z === 0 || x === SIZE - 1 || z === SIZE - 1;
      row.push(border ? 3 : 0);
    }
    heights.push(row);
  }
  for (const [x, z] of INNER_WALLS) heights[z][x] = 3;
  PILLARS.forEach(([x, z], index) => {
    heights[z][x] = 2 + ((Number(seed) + index) % 2);
  });
  return {
    size: SIZE,
    seed,
    heights,
    start: { x: 1, z: 1 },
    goal: { x: 7, z: 7 },
    traps: TRAPS.map(([x, z]) => ({ x, z })),
    revealed: [],
    agent: { x: 1, z: 1, y: 0, hp: 100, status: "EXPLORING" },
    triggeredTrap: null,
  };
}

function cellKind(world, x, z) {
  if (x < 0 || z < 0 || x >= world.size || z >= world.size) return "bound";
  if (world.heights[z][x] > 0) return "wall";
  if (x === world.goal.x && z === world.goal.z) return "goal";
  if (world.revealed.some((t) => t.x === x && t.z === z)) return "trap";
  return "open";
}

function pose(world) {
  const { x, z, y, hp, status } = world.agent;
  return { x, z, y, hp, status };
}

function look(world, args) {
  const radius = Math.max(1, Math.min(4, Number(args?.radius ?? 2)));
  const cells = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = world.agent.x + dx;
      const z = world.agent.z + dz;
      const kind = cellKind(world, x, z);
      if (kind === "bound") continue;
      cells.push({ x, z, kind, height: world.heights[z][x] });
    }
  }
  return { ok: true, pose: pose(world), cells };
}

function raycast(world, args) {
  const dx = Math.sign(Number(args?.dx ?? 0));
  const dz = Math.sign(Number(args?.dz ?? 0));
  const origin = { x: world.agent.x, y: 1, z: world.agent.z };
  if (dx === 0 && dz === 0) return { ok: false, error: "zero ray", pose: pose(world) };
  let distance = 0;
  let x = origin.x;
  let z = origin.z;
  let hitKind = "bound";
  for (let guard = 0; guard < world.size * 2; guard++) {
    const nx = x + dx;
    const nz = z + dz;
    const kind = cellKind(world, nx, nz);
    if (kind === "wall" || kind === "goal" || kind === "bound") {
      hitKind = kind;
      distance += 1;
      x = nx;
      z = nz;
      break;
    }
    x = nx;
    z = nz;
    distance += 1;
  }
  return {
    ok: true,
    hitDistance: distance,
    hitKind,
    from: origin,
    to: { x, y: 1, z },
    pose: pose(world),
  };
}

function move(world, args) {
  const delta = DIRS[args?.dir];
  if (!delta) return { ok: false, error: "bad direction", pose: pose(world) };
  if (world.agent.status !== "EXPLORING") return { ok: false, error: "agent not exploring", pose: pose(world) };
  const x = world.agent.x + delta[0];
  const z = world.agent.z + delta[1];
  const kind = cellKind(world, x, z);
  if (kind === "wall" || kind === "bound") return { ok: false, blocked: kind, pose: pose(world) };
  world.agent.x = x;
  world.agent.z = z;
  if (world.traps.some((t) => t.x === x && t.z === z)) {
    world.agent.status = "TRAPPED";
    world.agent.hp = 0;
    world.triggeredTrap = { x, z };
    return { ok: true, event: "trap", pose: pose(world) };
  }
  if (kind === "goal") {
    world.agent.status = "GOAL_REACHED";
    return { ok: true, event: "goal", pose: pose(world) };
  }
  return { ok: true, event: "moved", pose: pose(world) };
}

export function applyWorldMcpTool(worldState, toolName, args = {}) {
  if (!worldState || !worldState.agent) return { ok: false, error: "no world" };
  if (toolName === "look") return look(worldState, args);
  if (toolName === "raycast") return raycast(worldState, args);
  if (toolName === "move") return move(worldState, args);
  return { ok: false, error: `unknown tool ${toolName}` };
}

function planPath(world, from, blocked) {
  const goalKey = key(world.goal.x, world.goal.z);
  const prev = new Map([[key(from.x, from.z), null]]);
  const queue = [{ x: from.x, z: from.z }];
  while (queue.length) {
    const cur = queue.shift();
    if (key(cur.x, cur.z) === goalKey) break;
    for (const dir of DIR_ORDER) {
      const x = cur.x + DIRS[dir][0];
      const z = cur.z + DIRS[dir][1];
      const k = key(x, z);
      if (prev.has(k) || blocked.has(k)) continue;
      const kind = cellKind(world, x, z);
      if (kind === "wall" || kind === "bound") continue;
      prev.set(k, { from: key(cur.x, cur.z), dir });
      queue.push({ x, z });
    }
  }
  if (!prev.has(goalKey)) return null;
  const dirs = [];
  let at = goalKey;
  while (prev.get(at)) {
    const step = prev.get(at);
    dirs.unshift(step.dir);
    at = step.from;
  }
  return dirs;
}

async function call(env, box, path, init) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const res = await stub.fetch(new Request(`${INTERNAL}${path}${path.includes("?") ? "&" : "?"}box=${encodeURIComponent(box)}`, init));
  return res;
}

async function putJson(env, box, name, value) {
  const res = await call(env, box, `/files/${name}`, { method: "PUT", body: JSON.stringify(value) });
  if (res && res.ok === false) throw new Error(`PUT ${name} failed`);
}

async function postJson(env, box, path, body) {
  const res = await call(env, box, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok !== false && data.ok !== false, data };
}

export const WORLD_MCP_MANIFEST = {
  mount: "/mnt/mcp/world",
  tools: [
    { name: "look", args: { radius: "number" } },
    { name: "raycast", args: { dx: "number", dz: "number" } },
    { name: "move", args: { dir: "N|S|E|W" } },
  ],
};

export async function runWorld3dLab({ env, box = "lab-world3d", seed = 1 } = {}) {
  if (!env || !env.SPORE) throw new Error("env.SPORE binding required");
  const started = Date.now();
  const world = createAuthoritativeWorld(seed);
  await putJson(env, box, "world.json", world);
  await putJson(env, box, "mcp-world-tools.json", WORLD_MCP_MANIFEST);

  const steps = [];
  const blocked = new Set();
  let snapshotGen = 0;
  let snapshotPose = null;
  let snapshotWorld = null;
  let rewindCount = 0;
  let rewindMs = 0;
  let safeMoves = 0;

  const record = (tool, args, result, extra = {}) => {
    steps.push({
      step: steps.length + 1,
      tool,
      args,
      pose: result.pose,
      ray: result.from ? { from: result.from, to: result.to, hitKind: result.hitKind, hitDistance: result.hitDistance } : null,
      event: result.event ?? null,
      snapshotGen,
      rewindMs: null,
      ...extra,
    });
  };

  const checkpoint = async () => {
    let snap = await postJson(env, box, "/snapshot/take", { windowMiB: 1, compress: false });
    if (!snap.ok) {
      await postJson(env, box, "/exec", { cmd: "true" }).catch(() => null);
      snap = await postJson(env, box, "/snapshot/take", { windowMiB: 1, compress: false });
    }
    if (!snap.ok) throw new Error("snapshot/take failed");
    snapshotGen = snap.data.generation ?? snap.data.gen ?? snapshotGen + 1;
    snapshotPose = { x: world.agent.x, z: world.agent.z };
    snapshotWorld = JSON.parse(JSON.stringify(world));
  };

  const scan = (dx, dz) => {
    const args = { dx, dz };
    record("raycast", args, applyWorldMcpTool(world, "raycast", args));
  };

  await postJson(env, box, "/snapshot/clear", {}).catch(() => null);
  await checkpoint();
  record("look", { radius: 2 }, applyWorldMcpTool(world, "look", { radius: 2 }));

  let guard = 0;
  while (world.agent.status !== "GOAL_REACHED" && guard++ < 200) {
    const path = planPath(world, world.agent, blocked);
    if (!path) throw new Error("no route to goal");
    const dir = path[0];
    scan(DIRS[dir][0], DIRS[dir][1]);
    const before = { x: world.agent.x, z: world.agent.z };
    const args = { dir };
    const result = applyWorldMcpTool(world, "move", args);
    if (!result.ok) throw new Error(`move rejected: ${result.error ?? result.blocked}`);
    if (result.event === "trap") {
      const trap = { ...world.triggeredTrap };
      const t0 = Date.now();
      const restore = await postJson(env, box, "/snapshot/restore", { generation: snapshotGen });
      const elapsed = Math.max(0, Date.now() - t0);
      if (!restore.ok) throw new Error("snapshot/restore failed");
      const measured = typeof restore.data.rewindMs === "number" ? restore.data.rewindMs : elapsed;
      rewindCount += 1;
      rewindMs += measured;
      record("move", args, result, { rewindMs: measured });
      Object.assign(world, JSON.parse(JSON.stringify(snapshotWorld)));
      world.agent.x = before.x === snapshotPose.x && before.z === snapshotPose.z ? before.x : snapshotPose.x;
      world.agent.z = before.x === snapshotPose.x && before.z === snapshotPose.z ? before.z : snapshotPose.z;
      world.agent.hp = 100;
      world.agent.status = "EXPLORING";
      world.triggeredTrap = null;
      world.revealed.push(trap);
      blocked.add(key(trap.x, trap.z));
      await putJson(env, box, "world.json", world);
      record("look", { radius: 2 }, applyWorldMcpTool(world, "look", { radius: 2 }));
      continue;
    }
    record("move", args, result);
    safeMoves += 1;
    if (result.event !== "goal" && safeMoves % CHECKPOINT_EVERY === 0) await checkpoint();
  }
  if (world.agent.status !== "GOAL_REACHED") throw new Error("goal not reached");
  await putJson(env, box, "world.json", world);

  return {
    ok: true,
    box,
    seed,
    world,
    steps,
    rewindCount,
    rewindMs,
    snapshotGen,
    reachedGoal: true,
    llmCallsUsed: 0,
    mcpMountPath: "/mnt/mcp/world",
    zeroContainers: true,
    wallMs: Date.now() - started,
  };
}
