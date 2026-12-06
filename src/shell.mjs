export { sanitizeBoxName, normalizeWorkspacePath } from "./core/primitives.mjs";

export function stripAnsi(s) {
  return String(s ?? "")
    .replaceAll(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replaceAll('\r', "");
}

export function clampTimeoutMs(raw, fallbackMs, maxMs = 30_000) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {return fallbackMs;}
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
