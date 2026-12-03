import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { verifyGroundingClaims } from "../src/grounding-gate.mjs";
import { parseSemguardJson } from "../src/semguard.mjs";
import { sanitizeBoxName } from "../src/shell.mjs";

const PORT = Number(process.env.GVX_BRIDGE_PORT || 8945);
const IMAGE = process.env.GVX_IMAGE || "alpine:3.20";
const RUNGVX = process.env.RUNGVX_BIN || path.resolve(".cache/gvx/rungvx");
const SEMGUARD = process.env.SEMGUARD_BIN || path.resolve(".cache/semguard-local/semguard");
const STATE_ROOT = path.resolve(".cache/gvx-boxes");

const boxMeta = new Map();

function ensureBoxDir(boxName) {
  const safe = sanitizeBoxName(boxName);
  const dir = path.join(STATE_ROOT, safe);
  fs.mkdirSync(dir, { recursive: true });
  if (!boxMeta.has(safe)) {
    boxMeta.set(safe, { lastExec: null, lastSemguard: null });
  }
  return { safe, dir, meta: boxMeta.get(safe) };
}

function captureHostWorkspaceMap(dir) {
  const map = new Map();
  const walk = (cur, relPrefix) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      const rel = `${relPrefix}/${ent.name}`;
      if (ent.isDirectory()) {
        map.set(rel, { path: rel, kind: "dir", mode: 0o755, data: null });
        walk(full, rel);
      } else if (ent.isFile()) {
        map.set(rel, { path: rel, kind: "file", mode: 0o644, data: new Uint8Array(fs.readFileSync(full)) });
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir, "");
  return map;
}

function restoreHostWorkspaceMap(dir, snapshot) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, entry] of snapshot.entries()) {
    const target = path.join(dir, rel.replace(/^\/+/, ""));
    if (entry.kind === "dir") {
      fs.mkdirSync(target, { recursive: true });
    } else if (entry.kind === "file") {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.data || new Uint8Array(0));
    }
  }
}

function runInGvx(dir, cmd, timeoutMs = 20000) {
  const t0 = Date.now();
  const res = spawnSync(RUNGVX, ["run", "-workspace", dir, IMAGE, "sh", "-c", `cd /workspace && ${cmd}`], {
    encoding: "utf8",
    timeout: timeoutMs,
  });
  return {
    ok: res.status === 0,
    exitCode: res.status ?? 1,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    execMs: Date.now() - t0,
    backend: "gvx-hvf",
  };
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

export function createGvxBridgeServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    const { safe, dir, meta } = ensureBoxDir(url.searchParams.get("box") || "default");

    if (url.pathname === "/api" && req.method === "GET") {
      return sendJson(res, 200, {
        name: "spore-gvx-bridge",
        backend: "gvx (gVisor hvf)",
        image: IMAGE,
        rungvx: RUNGVX,
        contract: "SporeBox v1 parity (/api/exec, claims[], semguardGate, /api/semguard/check, /api/files)",
      });
    }

    if (url.pathname === "/api/files" && req.method === "GET") {
      const map = captureHostWorkspaceMap(dir);
      const files = [...map.values()].map((e) => ({
        path: e.path,
        kind: e.kind,
        size: e.data ? e.data.byteLength : 0,
      }));
      return sendJson(res, 200, { ok: true, box: safe, backend: "gvx-hvf", files });
    }

    if (url.pathname === "/api/reset" && req.method === "POST") {
      if (url.searchParams.get("wipe") === "1") {
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir, { recursive: true });
        meta.lastExec = null;
        meta.lastSemguard = null;
      }
      return sendJson(res, 200, { ok: true, box: safe, backend: "gvx-hvf" });
    }

    if (url.pathname === "/api/semguard/check" && req.method === "POST") {
      const sg = spawnSync(SEMGUARD, ["check", "--no-server", "--no-cache", "--format", "json", "--root", dir], {
        encoding: "utf8",
        timeout: 25000,
      });
      const parsed = parseSemguardJson(sg.stdout || "");
      meta.lastSemguard = parsed;
      return sendJson(res, 200, { ok: parsed.ok, backend: "gvx-hvf", root: "/workspace", ...parsed, exitCode: sg.status ?? 1 });
    }

    if (url.pathname === "/api/exec" && req.method === "POST") {
      const body = await readJsonBody(req);
      const cmd = typeof body.cmd === "string" ? body.cmd.trim() : "";
      if (!cmd) return sendJson(res, 400, { ok: false, error: "cmd is required" });

      let groundingCheck = null;
      if (Array.isArray(body.claims) && body.claims.length > 0) {
        groundingCheck = await verifyGroundingClaims(body.claims, {
          workspaceMap: captureHostWorkspaceMap(dir),
          lastExec: meta.lastExec,
          lastSemguard: meta.lastSemguard,
        });
        if (!groundingCheck.grounded) {
          return sendJson(res, 409, {
            ok: false,
            blocked: true,
            grounded: false,
            backend: "gvx-hvf",
            gateVerdict: "GROUNDING_MISMATCH",
            grounding: groundingCheck,
          });
        }
      }

      const preMap = body.shadow || body.semguardGate ? captureHostWorkspaceMap(dir) : null;
      const ran = runInGvx(dir, cmd, Number(body.timeoutMs || 20000));

      if (body.shadow && preMap) {
        restoreHostWorkspaceMap(dir, preMap);
        return sendJson(res, 200, { ...ran, shadow: true, committed: false });
      }

      meta.lastExec = { cmd, exitCode: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr, at: Date.now() };

      if (body.semguardGate) {
        const sg = spawnSync(SEMGUARD, ["check", "--no-server", "--no-cache", "--format", "json", "--root", dir], {
          encoding: "utf8",
          timeout: 25000,
        });
        const parsed = parseSemguardJson(sg.stdout || "");
        meta.lastSemguard = parsed;
        if (!parsed.passed) {
          if (preMap) restoreHostWorkspaceMap(dir, preMap);
          return sendJson(res, 200, {
            ...ran,
            ok: false,
            rolledBack: true,
            gateVerdict: "BLOCKED_BY_SEMGUARD",
            semguard: parsed,
          });
        }
        return sendJson(res, 200, {
          ...ran,
          rolledBack: false,
          gateVerdict: "PASSED_SEMGUARD",
          semguard: parsed,
        });
      }

      return sendJson(res, 200, {
        ...ran,
        ...(groundingCheck ? { grounded: true, gateVerdict: "GROUNDING_VERIFIED", grounding: groundingCheck } : {}),
      });
    }

    return sendJson(res, 404, { ok: false, error: "Not found" });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createGvxBridgeServer();
  server.listen(PORT, "127.0.0.1", () => {
    console.log(`spore-gvx-bridge listening on http://127.0.0.1:${PORT} (rungvx=${RUNGVX}, image=${IMAGE})`);
  });
}
