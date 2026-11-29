export function stripAnsi(s) {
  return String(s ?? "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\r/g, "");
}

export function sanitizeBoxName(raw) {
  const trimmed = String(raw ?? "").trim();
  return trimmed || "default";
}

export function normalizeWorkspacePath(raw) {
  const input = String(raw ?? "").replace(/\\/g, "/");
  const segments = [];
  for (const part of input.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      throw new Error("Path traversal is not allowed");
    }
    segments.push(part);
  }
  return segments.length ? `/${segments.join("/")}` : "/";
}

export function clampTimeoutMs(raw, fallbackMs, maxMs = 30000) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallbackMs;
  return Math.min(Math.max(100, Math.floor(n)), maxMs);
}

export function buildExecMarkers(id) {
  return {
    startMark: `__SPORE_S_${id}__`,
    endMark: `__SPORE_E_${id}__`,
  };
}

export function buildExecScript(cmd, startMark, endMark) {
  return `echo ${startMark}\n${cmd}\necho "${endMark}:$?"\n`;
}

export function parseExecOutput(raw, startMark, endMark) {
  let clean = stripAnsi(raw);
  const startIndex = clean.indexOf(startMark);
  if (startIndex !== -1) {
    clean = clean.slice(startIndex + startMark.length).replace(/^\n/, "");
  }
  const endIndex = clean.indexOf(endMark);
  if (endIndex !== -1) {
    clean = clean.slice(0, endIndex);
  }
  return clean;
}
