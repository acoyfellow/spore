export function stripAnsi(s) {
  return String(s ?? "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\r/g, "");
}

export function sanitizeBoxName(raw) {
  const trimmed = String(raw ?? "").trim();
  return trimmed || "default";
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
