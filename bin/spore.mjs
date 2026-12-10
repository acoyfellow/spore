#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

const CONFIG_DIR = path.join(os.homedir(), ".spore");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

function loadSavedConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveConfig(next) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
}

const SAVED_CONFIG = loadSavedConfig();
const DEFAULT_URL = process.env.SPORE_URL || SAVED_CONFIG.url || "https://spore.customer0.dev";

function parseArgs(argv) {
  const flags = {
    url: DEFAULT_URL,
    box: "default",
    token: "",
    base: "main",
    rewriteOrigin: false,
    shadow: false,
    semguardGate: false,
    claims: null,
    wipe: false,
    verify: false,
    json: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) {flags.url = argv[++i];}
    else if (a === "--box" && argv[i + 1]) {flags.box = argv[++i];}
    else if (a === "--token" && argv[i + 1]) {flags.token = argv[++i];}
    else if (a === "--base" && argv[i + 1]) {flags.base = argv[++i];}
    else if (a === "--rewrite-origin") {flags.rewriteOrigin = true;}
    else if (a === "--shadow") {flags.shadow = true;}
    else if (a === "--semguard-gate") {flags.semguardGate = true;}
    else if (a === "--claims" && argv[i + 1]) {flags.claims = JSON.parse(argv[++i]);}
    else if (a === "--wipe") {flags.wipe = true;}
    else if (a === "--verify") {flags.verify = true;}
    else if (a === "--json") {flags.json = true;}
    else if (a === "-h" || a === "--help") {flags.help = true;}
    else {positional.push(a);}
  }
  return { flags, positional };
}

function activeToken(flags = {}) {
  return String(flags.token || process.env.SPORE_AUTH_TOKEN || SAVED_CONFIG.token || "").trim();
}

async function apiFetch(base, reqPath, opts = {}, tokenOverride = "") {
  const token = tokenOverride || activeToken();
  const headers = { ...(opts.headers || {}) };
  if (token) {headers.authorization = `Bearer ${token}`;}
  const res = await fetch(`${base.replace(/\/+$/, "")}${reqPath}`, { ...opts, headers });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

function collectLocalRepoFiles(rootDir, { maxFiles = 150, maxFileBytes = 256 * 1024 } = {}) {
  const files = {};
  const skipDirs = new Set([".git", "node_modules", "dist", ".cache", ".wrangler", "build", "target"]);
  const skipExt = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".wasm", ".zip", ".gz", ".tar", ".pdf", ".mp4", ".mp3", ".bin"]);
  const walk = (dir, relBase) => {
    if (Object.keys(files).length >= maxFiles) {return;}
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (Object.keys(files).length >= maxFiles) {return;}
      const name = entry.name;
      if (skipDirs.has(name)) {continue;}
      const abs = path.join(dir, name);
      const rel = relBase ? `${relBase}/${name}` : name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        const lower = name.toLowerCase();
        if (lower === ".env" || lower.startsWith(".env.") || lower.endsWith(".pem") || lower.endsWith(".key")) {continue;}
        const ext = path.extname(lower);
        if (skipExt.has(ext)) {continue;}
        const stat = fs.statSync(abs);
        if (stat.size > maxFileBytes) {continue;}
        const buf = fs.readFileSync(abs);
        if (buf.includes(0)) {continue;}
        files[rel] = buf.toString("utf8");
      }
    }
  };
  walk(rootDir, "");
  return files;
}

function printHelp() {
  console.log(`spore — zero-container code home CLI

Usage:
  spore login [--token TOKEN] [--url URL]
  spore eject [owner/repo | URL | .] [--box NAME] [--rewrite-origin] [--url URL]
  spore check [--box BRANCH] [--base MAIN] [--url URL]
  spore merge [--box BRANCH] [--base MAIN] [--url URL]
  spore exec "<cmd>" [--box NAME] [--shadow] [--semguard-gate] [--claims JSON] [--url URL]
  spore semguard [root] [--box NAME]    run whole-program semguard Datalog check
  spore passport <server> <tool> [argsJson] [--box NAME] mint an Ed25519 Tool Passport
  spore ssh [BOX] [--url URL]           interactive WebSocket terminal into a box
  spore mount <owner/repo> [ref]        lazy-mount any public GitHub repo at /repo
  spore diff [--box NAME]               show /repo copy-on-write diff
  spore spores                          list live spores
  spore bins [--box NAME]               inspect lazy R2 /opt/spore binaries
  spore history [--box NAME]            show transactional /workspace steps
  spore rewind <step> [--box NAME]      rewind /workspace to a step
  spore fork <to> [cmd] [--box NAME]    clone /workspace into another DO
  spore race [--box NAME]               run parallel fork race graded by kernel trace
  spore receipts [--verify] [--box NAME] inspect or verify Ed25519 receipt chain
  spore reset [--wipe] [--box NAME]     reboot or wipe a box
  spore doors [--url URL]               print all front doors & OpenAPI URL`);
}

async function runInteractiveWs(base, box) {
  const token = process.env.SPORE_AUTH_TOKEN || "";
  const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : "";
  const wsUrl = `${base.replace(/\/+$/, "").replace(/^http/, "ws")}/ws?box=${encodeURIComponent(box)}${tokenQuery}`;
  const ws = new WebSocket(wsUrl);
  let rl = null;
  let nextId = 1;

  const prompt = () => {
    if (rl) {rl.prompt();}
  };

  await new Promise((resolve, reject) => {
    ws.addEventListener("open", () => {
      rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: `spore@${box}:~$ `,
      });
      rl.on("line", (line) => {
        const trimmed = line.trim();
        if (!trimmed) {
          prompt();
          return;
        }
        if (trimmed === "exit" || trimmed === "logout") {
          ws.send("exit");
          return;
        }
        if (trimmed.startsWith(":")) {
          ws.send(trimmed);
          return;
        }
        ws.send(JSON.stringify({ id: nextId++, op: "exec", input: { cmd: trimmed } }));
      });
      rl.on("close", () => {
        if (ws.readyState === WebSocket.OPEN) {ws.close(1000, "eof");}
        resolve();
      });
    });

    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        console.log(String(event.data));
        prompt();
        return;
      }
      if (msg.type === "ready") {
        console.log(`connected to spore/${msg.box} (${msg.core} · type 'exit' to close)`);
        prompt();
        return;
      }
      if (msg.type === "exit") {
        if (rl) {rl.close();}
        resolve();
        return;
      }
      if (msg.type === "error") {
        console.error(`error: ${msg.error}`);
        prompt();
        return;
      }
      if (msg.type === "result") {
        const b = msg.body;
        if (msg.op === "exec" && b && typeof b === "object") {
          if (b.stdout) {process.stdout.write(String(b.stdout).endsWith("\n") ? b.stdout : b.stdout + "\n");}
          if (b.stderr) {process.stderr.write(String(b.stderr).endsWith("\n") ? b.stderr : b.stderr + "\n");}
          if (b.error) {console.error(b.error);}
        } else {
          console.log(typeof b === "string" ? b : JSON.stringify(b, null, 2));
        }
        prompt();
      }
    });

    ws.addEventListener("close", () => {
      if (rl) {rl.close();}
      resolve();
    });

    ws.addEventListener("error", (err) => {
      reject(new Error(`WebSocket error: ${err?.message || "connection failed"}`));
    });
  });
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  if (flags.help || !cmd) {
    printHelp();
    process.exit(0);
  }
  const base = flags.url;
  const q = `?box=${encodeURIComponent(flags.box)}`;

  if (cmd === "ssh" || cmd === "shell") {
    const targetBox = positional[1] || flags.box;
    await runInteractiveWs(base, targetBox);
    return;
  }

  let res;
  if (cmd === "exec") {
    const shellCmd = positional.slice(1).join(" ");
    if (!shellCmd) {throw new Error("exec requires a command string");}
    res = await apiFetch(base, `/api/exec${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cmd: shellCmd,
        ...(flags.shadow ? { shadow: true } : {}),
        ...(flags.semguardGate ? { semguardGate: true } : {}),
        ...(Array.isArray(flags.claims) ? { claims: flags.claims } : {}),
      }),
    });
    if (!flags.json && res.data && typeof res.data === "object") {
      if (res.data.stdout) {process.stdout.write(res.data.stdout);}
      if (res.data.stderr) {process.stderr.write(res.data.stderr);}
      if (res.data.gateVerdict === "BLOCKED_BY_SEMGUARD") {
        console.error(`semguard gate rolled back /workspace (${res.data.semguard?.violations?.length || 0} violation(s))`);
      }
      if (res.data.error) {console.error(res.data.error);}
      process.exit(res.ok && res.data.ok !== false && (res.data.exitCode ?? 0) === 0 ? 0 : 1);
    }
  } else if (cmd === "semguard") {
    const root = positional[1] || "/workspace";
    res = await apiFetch(base, `/api/semguard/check${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ root }),
    });
  } else if (cmd === "passport") {
    const server = positional[1];
    const tool = positional[2];
    if (!server || !tool) {throw new Error("passport requires <server> <tool> [argsJson]");}
    const args = positional[3] ? JSON.parse(positional[3]) : {};
    res = await apiFetch(base, `/api/mcpfs/passport${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ server, tool, args }),
    });
  } else if (cmd === "mount") {
    const repo = positional[1];
    if (!repo) {throw new Error("mount requires owner/repo");}
    res = await apiFetch(base, `/api/repo/mount${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo, ...(positional[2] ? { ref: positional[2] } : {}) }),
    });
  } else if (cmd === "diff") {
    res = await apiFetch(base, `/api/repo/diff${q}`);
  } else if (cmd === "spores") {
    res = await apiFetch(base, "/api/spores");
  } else if (cmd === "bins") {
    res = await apiFetch(base, `/api/bins/status${q}`);
  } else if (cmd === "history") {
    res = await apiFetch(base, `/api/history${q}`);
  } else if (cmd === "rewind") {
    const step = Number(positional[1]);
    if (!Number.isFinite(step)) {throw new Error("rewind requires a numeric step");}
    res = await apiFetch(base, `/api/rewind${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step }),
    });
  } else if (cmd === "fork") {
    const to = positional[1];
    if (!to) {throw new Error("fork requires a target box name");}
    res = await apiFetch(base, `/api/fork${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to, ...(positional[2] ? { cmd: positional.slice(2).join(" ") } : {}) }),
    });
  } else if (cmd === "race") {
    res = await apiFetch(base, `/api/race${q}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
  } else if (cmd === "receipts") {
    res = await apiFetch(base, flags.verify ? `/api/receipts/verify${q}` : `/api/receipts${q}`, {
      method: flags.verify ? "POST" : "GET",
    });
  } else if (cmd === "reset") {
    res = await apiFetch(base, `/api/reset${q}${flags.wipe ? "&wipe=1" : ""}`, { method: "POST" });
  } else if (cmd === "login") {
    const token = activeToken(flags);
    saveConfig({ url: base, token, updatedAt: new Date().toISOString() });
    const session = await apiFetch(base, "/api/auth/session", {}, token);
    const out = {
      ok: true,
      configPath: CONFIG_PATH,
      url: base,
      tokenSaved: Boolean(token),
      authenticated: Boolean(session.data?.authenticated),
      user: session.data?.user || null,
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  } else if (cmd === "eject") {
    const targetArg = positional[1] || ".";
    const isLocalDir = fs.existsSync(targetArg) && fs.statSync(targetArg).isDirectory();
    let payload;
    if (isLocalDir) {
      const absDir = path.resolve(targetArg);
      const repoName = flags.box !== "default" ? flags.box : path.basename(absDir);
      const files = collectLocalRepoFiles(absDir);
      payload = { source: path.basename(absDir), box: repoName, files };
    } else {
      payload = {
        source: targetArg,
        ...(flags.box !== "default" ? { box: flags.box } : {}),
      };
    }
    res = await apiFetch(base, "/api/eject", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok && res.data?.ok && isLocalDir && flags.rewriteOrigin && res.data.gitUrl) {
      try {
        execFileSync("git", ["remote", "set-url", "origin", String(res.data.gitUrl)], {
          cwd: path.resolve(targetArg),
          stdio: "pipe",
        });
        res.data.originRewritten = true;
      } catch (err) {
        res.data.originRewritten = false;
        res.data.originRewriteError = String(err?.message || err);
      }
    }
  } else if (cmd === "check") {
    res = await apiFetch(base, `/api/boxes/${encodeURIComponent(flags.box)}/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ base: flags.base }),
    });
  } else if (cmd === "merge") {
    res = await apiFetch(base, `/api/boxes/${encodeURIComponent(flags.box)}/merge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ base: flags.base }),
    });
  } else if (cmd === "doors") {
    res = await apiFetch(base, "/api");
  } else {
    throw new Error(`Unknown command: ${cmd}`);
  }

  console.log(typeof res.data === "string" ? res.data : JSON.stringify(res.data, null, 2));
  if (!res.ok) {process.exit(1);}
}

main().catch((error) => {
  console.error(String(error?.message || error));
  process.exit(1);
});
