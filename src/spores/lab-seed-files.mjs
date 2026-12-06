import { MARIO_FREEZE_DSL, MARIO_POLICY_DSL, buildMarioVmCSource } from "./mario-vm.mjs";
import { SPLAT_PRESETS } from "./splat.mjs";
import { PHYSICS_SIM_C } from "./universes.mjs";

const SPORE_HOST = ["https:", "", "spore.customer0.dev"].join("/");

function normalizeLabId(boxName) {
  const raw = String(boxName || "").trim().toLowerCase();
  if (!raw.startsWith("lab-")) {return "";}
  return raw.slice(4);
}

function buildGenericReadme(boxName, labId, title, summary, files) {
  const fileList = files.map((f) => `- \`${f}\``).join("\n");
  return [
    `# ${title}`,
    "",
    summary,
    "",
    "## Files",
    "",
    fileList,
    "",
    "## Front doors",
    "",
    "```bash",
    `git clone ${SPORE_HOST}/git/${boxName}.git`,
    `curl -X POST ${SPORE_HOST}/api/lab/${labId}`,
    "```",
    "",
  ].join("\n");
}

function buildManifestJson(boxName, labId, title, runtime, entry) {
  return JSON.stringify(
    {
      name: boxName,
      owner: "spore",
      lab: labId,
      title,
      runtime,
      entry,
      endpoint: `/api/lab/${labId}`,
      git: `${SPORE_HOST}/git/${boxName}.git`,
      containers: 0,
    },
    null,
    2
  ) + "\n";
}

export function buildLabSeedFiles(boxName) {
  const labId = normalizeLabId(boxName);
  if (!labId) {return null;}

  if (labId === "mariovm") {
    const files = {
      "mario_vm.c": buildMarioVmCSource(),
      "policy.mario": `${MARIO_POLICY_DSL}\n`,
      "freeze.mario": `${MARIO_FREEZE_DSL}\n`,
      "spore.json": buildManifestJson(
        boxName,
        labId,
        "Mario Zero-Dep Bytecode VM",
        "linux-7.3-do+tcc",
        "mario_vm.c"
      ),
    };
    files["README.md"] = buildGenericReadme(
      boxName,
      labId,
      "Mario Zero-Dep Bytecode VM",
      "Compile a tiny policy DSL to MVM1 bytecode, run it inside a single-file C99 VM compiled with tcc in Linux 7.3, freeze mid-YIELD, and trap infinite loops at exact gas limits.",
      ["README.md", "mario_vm.c", "policy.mario", "freeze.mario", "spore.json"]
    );
    return files;
  }

  if (labId === "splat") {
    const files = {
      "scene.c": SPLAT_PRESETS["torus-knot"],
      "spore.json": buildManifestJson(
        boxName,
        labId,
        "Gaussian Splat 3D + tcc PLY",
        "linux-7.3-do+tcc",
        "scene.c"
      ),
    };
    files["README.md"] = buildGenericReadme(
      boxName,
      labId,
      "Gaussian Splat 3D",
      "Edit C99 in the browser, compile inside Linux 7.3 with tcc to emit /workspace/scene.ply, and hot-reload the live Three.js Gaussian point cloud.",
      ["README.md", "scene.c", "spore.json"]
    );
    return files;
  }

  if (labId === "universes") {
    const files = {
      "physics.c": PHYSICS_SIM_C,
      "spore.json": buildManifestJson(
        boxName,
        labId,
        "Universes 3D · tcc Physics + RAM Fork",
        "linux-7.3-do+tcc",
        "physics.c"
      ),
    };
    files["README.md"] = buildGenericReadme(
      boxName,
      labId,
      "Universes 3D",
      "Compile physics.c inside Durable Object A, fork a live RAM snapshot into sibling DO B with altered gravity, and measure divergence frame by frame.",
      ["README.md", "physics.c", "spore.json"]
    );
    return files;
  }

  if (labId === "aigw") {
    const jobC = [
      "#include <stdio.h>",
      "",
      "int main(void) {",
      "  int sum = 0;",
      "  for (int i = 1; i <= 100; i++) sum += i;",
      String.raw`  printf("aigw-artifact sum=%d\n", sum);`,
      "  return 0;",
      "}",
      "",
    ].join("\n");
    const files = {
      "job.c": jobC,
      "spore.json": buildManifestJson(boxName, labId, "R2 Artifact Cache & tcc Compile", "linux-7.3-do+r2", "job.c"),
    };
    files["README.md"] = buildGenericReadme(
      boxName,
      labId,
      "R2 Artifact Cache (lab-aigw)",
      "Compiles job.c inside Linux 7.3 with tcc, caches the static aarch64 binary in R2 by SHA-256 content hash, and serves warm hits in sub-millisecond time.",
      ["README.md", "job.c", "spore.json"]
    );
    return files;
  }

  if (labId === "circuit" || labId === "policy-circuit" || labId === "divergence") {
    const circuitJs = [
      "export function evaluateCircuit(inputs) {",
      "  const secret = Number(inputs.secret ?? 0);",
      "  const query = Number(inputs.query ?? 0);",
      "  const allowed = Math.max(0, Math.min(1, query));",
      "  return { egress: allowed, secretTainted: secret > 0 };",
      "}",
      "",
    ].join("\n");
    const files = {
      "circuit.mjs": circuitJs,
      "spore.json": buildManifestJson(boxName, labId, `Marionette · ${labId}`, "circuit-box-f32", "circuit.mjs"),
    };
    files["README.md"] = buildGenericReadme(
      boxName,
      labId,
      `Marionette · ${labId}`,
      "Deterministic Float32 circuit box with bit-exact fork/rewind, SAT policy verification, and first-divergence oracle.",
      ["README.md", "circuit.mjs", "spore.json"]
    );
    return files;
  }

  const runSh = [
    "#!/bin/sh",
    "set -eu",
    `echo "spore=${boxName}"`,
    "uname -a",
    "ls -la /workspace",
    "",
  ].join("\n");
  const title = `spore / ${labId}`;
  const files = {
    "run.sh": runSh,
    "spore.json": buildManifestJson(boxName, labId, title, "linux-7.3-do", "run.sh"),
  };
  files["README.md"] = buildGenericReadme(
    boxName,
    labId,
    title,
    `Live Linux 7.3 Durable Object repository for ${labId}. Edit files in the left repo rail, run the stage on the right, or clone over Git Smart HTTP.`,
    ["README.md", "run.sh", "spore.json"]
  );
  return files;
}
