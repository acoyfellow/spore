const RESERVED_OWNERS = new Set([
  "api",
  "ws",
  "git",
  "live",
  "labs",
  "box",
  "repo",
  "docs",
  "assets",
  "brand",
  "u",
  "p",
  "auth",
  "mcp",
  "bench",
  "fonts",
  "admin",
  "sketch",
  "pi",
  "demo",
  "explore",
  "new",
  "cell",
  "offline",
  "spores",
  "workbench",
]);

const CANONICAL_LAB_IDS = new Set([
  "gui",
  "thesis",
  "timetravel",
  "tui",
  "multiplayer",
  "skin",
  "grounding",
  "semguard",
  "passport",
  "assay",
  "polyglot",
  "regret",
  "fault",
  "valkey",
  "heisen",
  "split",
  "detonate",
  "crash",
  "shed",
  "swarmfs",
  "llmfs",
  "tcc",
  "cadical",
  "nats",
  "xray",
  "redteamc",
  "synth",
  "kpatch",
  "savetree",
  "browserfs",
  "oscilloscope",
  "cam",
  "proof",
  "traces",
  "v8sidecar",
  "cell",
  "workflows",
  "memfs",
  "queues",
  "iceberg",
  "mailfs",
  "aigw",
  "grove",
  "ifcverify",
  "offline",
  "cffs",
  "mariovm",
  "xnu-edge",
  "killjoy",
  "heist-os",
  "cast-mario",
  "talkto",
  "train-do",
  "kernel3d",
  "universes",
  "splat",
  "world3d",
  "swarm3d",
  "circuit",
  "policy-circuit",
  "divergence",
]);

export function parseCanonicalOwnerRepoRoute(pathname) {
  const match = /^\/([a-z0-9][a-z0-9_-]{1,31})\/([a-z0-9][a-z0-9._-]{0,63})\/?$/i.exec(String(pathname || ""));
  if (!match) {return null;}
  const owner = match[1].toLowerCase();
  const name = match[2];
  if (RESERVED_OWNERS.has(owner)) {return null;}
  if (owner === "spore") {
    const lower = name.toLowerCase();
    if (CANONICAL_LAB_IDS.has(lower) || lower.startsWith("lab-")) {
      return { owner, name, isLab: CANONICAL_LAB_IDS.has(lower) };
    }
    return null;
  }
  return { owner, name, isLab: false };
}
