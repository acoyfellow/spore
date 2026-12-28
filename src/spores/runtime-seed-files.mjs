import { normalizeRuntimeId } from "../runtimes.mjs";
import { buildSporeNetSeedFiles } from "./sporenet-seed-files.mjs";

export function buildRuntimeStarterFiles({ name, runtime, image = "blank" } = {}) {
  const cleanName = String(name || "spore").trim() || "spore";
  const rt = normalizeRuntimeId(runtime);
  const manifest = JSON.stringify(
    {
      name: cleanName,
      runtime: rt,
      image,
      zeroContainers: true,
    },
    null,
    2
  );

  if (rt === "v8-isolate") {
    return {
      "spore.json": `${manifest}\n`,
      "README.md": `# ${cleanName}\n\nZero-container **V8 Worker Isolate** spore running inside Cloudflare Dynamic Worker Loaders (\`env.LOADER\`) with \`globalOutbound: null\`.\n\nEdit \`worker.js\` and reload Display to run your isolated Worker live.\n`,
      "worker.js": `export default {\n  async fetch(request) {\n    const url = new URL(request.url);\n    return new Response(\n      \`<!doctype html><meta charset="utf-8"><title>${cleanName}</title><style>body{font-family:system-ui,sans-serif;padding:32px;background:#0a0f0c;color:#e8f5ec}code{color:#84ff4e}</style><h1>${cleanName}</h1><p>Running in an isolated V8 Worker (<code>env.LOADER</code>, <code>globalOutbound: null</code>).</p><p>Path: <code>\${url.pathname}</code></p>\`,\n      { headers: { "content-type": "text/html; charset=utf-8" } }\n    );\n  },\n};\n`,
    };
  }

  if (rt === "mario-vm") {
    return {
      "spore.json": `${manifest}\n`,
      "README.md": `# ${cleanName}\n\nDeterministic **Mario / BEAM micro-VM** spore with explicit gas metering, mid-execution \`YIELD\`, and byte-exact SQLite snapshot resume.\n\nInspect or edit \`program.mario\` and run it from the terminal or \`POST /api/lab/mariovm\`.\n`,
      "program.mario": `PUSH 21\nPUSH 2\nMUL\nYIELD\nPRINT\nHALT\n`,
      "index.html": `<!doctype html><meta charset="utf-8"><title>${cleanName} · Mario VM</title><style>body{font-family:system-ui,sans-serif;padding:32px;background:#0a0f0c;color:#e8f5ec}pre{background:#111a14;border:1px solid #1e3024;padding:16px;border-radius:10px;color:#84ff4e}</style><h1>${cleanName}</h1><p>Runtime: <strong>Mario / BEAM Micro-VM</strong> (deterministic gas-metered bytecode)</p><pre>PUSH 21\nPUSH 2\nMUL\nYIELD\nPRINT\nHALT</pre>`,
    };
  }

  if (rt === "circuit-box") {
    return {
      "spore.json": `${manifest}\n`,
      "README.md": `# ${cleanName}\n\nDeterministic **Circuit Box** spore with Float32 DAG replay, 0-ULP rewind, and input-only branching.\n\nEdit \`circuit.json\` to customize weights, clamps, and probes.\n`,
      "circuit.json": `${JSON.stringify(
        {
          name: cleanName,
          precision: "float32",
          nodes: [
            { id: "in", op: "input", value: 1.0 },
            { id: "gain", op: "scale", from: "in", factor: 2.5 },
            { id: "out", op: "clamp", from: "gain", min: 0, max: 10 },
          ],
        },
        null,
        2
      )}\n`,
      "index.html": `<!doctype html><meta charset="utf-8"><title>${cleanName} · Circuit Box</title><style>body{font-family:system-ui,sans-serif;padding:32px;background:#0a0f0c;color:#e8f5ec}code{color:#84ff4e}</style><h1>${cleanName}</h1><p>Runtime: <strong>Circuit Box</strong> (Float32 deterministic DAG · 0 ULP fork/rewind)</p><p>Edit <code>circuit.json</code> in the file tree or run checks from the terminal.</p>`,
    };
  }

  if (rt === "darwin-xnu") {
    return {
      "spore.json": `${manifest}\n`,
      "README.md": `# ${cleanName}\n\nBrowser-tethered **Darwin 25.6 / XNU** spore backed by a Durable Object relay.\n\nPair this workspace with a local macOS / XNU tether host to stream console frames and execute commands over WebSocket.\n`,
      "tether.json": `${JSON.stringify(
        {
          runtime: "darwin-xnu",
          relay: "durable-object",
          isolation: "coop-coep",
        },
        null,
        2
      )}\n`,
      "index.html": `<!doctype html><meta charset="utf-8"><title>${cleanName} · Darwin XNU</title><style>body{font-family:system-ui,sans-serif;padding:32px;background:#0a0f0c;color:#e8f5ec}code{color:#84ff4e}</style><h1>${cleanName}</h1><p>Runtime: <strong>Darwin 25.6 XNU Tether</strong> (Durable Object relay)</p><p>Configure your tether settings in <code>tether.json</code> or open the terminal below.</p>`,
    };
  }

  if (image === "multiplayer") {
    return buildSporeNetSeedFiles({ boxName: cleanName, roomName: cleanName });
  }

  return {
    "spore.json": `${manifest}\n`,
    "README.md": `# ${cleanName}\n\nZero-container **Linux 7.3 aarch64** Durable Object spore (\`${image}\`).\n\n- Edit \`index.html\` or add \`worker.js\` to update the live Display.\n- Clone or push with Git Smart HTTP (\`/git/${cleanName}.git\`).\n- Open the terminal below or connect over MCP (\`/mcp?box=${cleanName}\`).\n`,
    "main.sh": `#!/bin/sh\nuname -a\nls -la /workspace\n`,
    "index.html": `<!doctype html><meta charset="utf-8"><title>${cleanName}</title><style>body{font-family:system-ui,sans-serif;padding:32px;background:#0a0f0c;color:#e8f5ec;line-height:1.6}code{background:#122017;padding:2px 6px;border-radius:4px;color:#84ff4e}</style><h1>${cleanName}</h1><p>Live <strong>Linux 7.3 aarch64</strong> Durable Object spore.</p><p>Edit <code>index.html</code>, add <code>worker.js</code>, or run commands in the terminal below.</p>`,
  };
}

const BLANK_SCAFFOLD_PATHS = new Set(["README.md", "index.html", "main.sh", "spore.json"]);
const SHELL_HISTORY_PATHS = new Set([".ash_history", ".bash_history", ".sh_history"]);

export function isBlankOrScaffoldFileList(files) {
  if (!Array.isArray(files) || files.length === 0) {return true;}
  let nonHistoryCount = 0;
  for (const f of files) {
    const clean = String(typeof f === "string" ? f : f?.path || "").replace(/^\/+/, "");
    if (!clean || SHELL_HISTORY_PATHS.has(clean)) {continue;}
    nonHistoryCount += 1;
    if (!BLANK_SCAFFOLD_PATHS.has(clean)) {return false;}
  }
  return nonHistoryCount <= 4;
}

export function isUntouchedBlankScaffold(fileMap) {
  const entries = fileMap instanceof Map ? Array.from(fileMap.entries()) : Object.entries(fileMap || {});
  const significant = entries.filter(([rawPath]) => {
    const clean = String(rawPath || "").replace(/^\/+/, "");
    return clean && !SHELL_HISTORY_PATHS.has(clean);
  });
  if (significant.length === 0 || significant.length > 4) {return false;}
  let readmeText = "";
  for (const [rawPath, rawVal] of significant) {
    const clean = String(rawPath || "").replace(/^\/+/, "");
    if (!BLANK_SCAFFOLD_PATHS.has(clean)) {return false;}
    if (clean === "README.md") {
      readmeText = typeof rawVal === "string"
        ? rawVal
        : rawVal instanceof Uint8Array
          ? new TextDecoder().decode(rawVal)
          : "";
    }
  }
  return readmeText.includes("Durable Object spore (`blank`)") || (readmeText.includes("Zero-container") && readmeText.includes("blank"));
}

export function isUntouchedBlankScaffoldFile(rawPath, rawVal) {
  const clean = String(rawPath || "").replace(/^\/+/, "");
  if (!BLANK_SCAFFOLD_PATHS.has(clean)) {return false;}
  const text = typeof rawVal === "string"
    ? rawVal
    : rawVal instanceof Uint8Array
      ? new TextDecoder().decode(rawVal)
      : "";
  if (clean === "README.md") {
    return text.includes("Durable Object spore (`blank`)") || (text.includes("Zero-container") && text.includes("blank"));
  }
  if (clean === "index.html") {
    return text.includes("Durable Object spore.</p>") && text.includes("Zero-container") || text.includes("Live <strong>Linux 7.3 aarch64</strong> Durable Object spore.");
  }
  if (clean === "main.sh") {
    return text.trim() === "#!/bin/sh\nuname -a\nls -la /workspace";
  }
  if (clean === "spore.json") {
    return text.includes("\"starter\": \"blank\"") || text.includes("\"image\": \"blank\"");
  }
  return false;
}
