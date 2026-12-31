const MIN_COLS = 20;
const MAX_COLS = 300;
const MIN_ROWS = 6;
const MAX_ROWS = 120;

const ALLOWED_SIGNALS = new Set(["INT", "TERM", "HUP", "KILL", "QUIT", "STOP", "CONT"]);

export function clampPtyDimensions(rawCols, rawRows) {
  const c = Number(rawCols);
  const r = Number(rawRows);
  const cols = Number.isFinite(c) ? Math.max(MIN_COLS, Math.min(MAX_COLS, Math.round(c))) : 80;
  const rows = Number.isFinite(r) ? Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.round(r))) : 24;
  return { cols, rows };
}

export function parsePtyControlMessage(raw) {
  if (typeof raw !== "string") {return null;}
  try {
    const msg = JSON.parse(raw);
    if (!msg || typeof msg !== "object") {return null;}
    if (msg.type === "resize") {
      const { cols, rows } = clampPtyDimensions(msg.cols, msg.rows);
      return { type: "resize", cols, rows };
    }
    if (msg.type === "input" && typeof msg.data === "string") {
      return { type: "input", data: msg.data };
    }
    if (msg.type === "signal" && typeof msg.signal === "string") {
      const sig = msg.signal.toUpperCase().replace(/^SIG/, "");
      if (ALLOWED_SIGNALS.has(sig)) {return { type: "signal", signal: sig };}
      return null;
    }
    if (msg.type === "ping") {
      return { type: "ping" };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildPtyEnv({ box, cols, pathEnv }) {
  const safeBox = String(box || "default").replaceAll(/[^a-zA-Z0-9._-]/g, "").slice(0, 32) || "default";
  const cwdPs1 = cols < 60 ? "$ " : `spore@${safeBox}:\\w$ `;
  return {
    PATH: pathEnv,
    HOME: "/workspace",
    TERM: "xterm-256color",
    EDITOR: "nano",
    VISUAL: "nano",
    ENV: "/opt/bin/spore-shrc",
    HISTFILE: "/tmp/.ash_history",
    HISTFILESIZE: "1000",
    PS1: cwdPs1,
    COLUMNS: String(cols),
  };
}

export function sanitizePtySession(raw) {
  const clean = String(raw || "")
    .trim()
    .replaceAll(/[^a-zA-Z0-9._-]/g, "")
    .slice(0, 48);
  return clean || null;
}

export function appendPtyReplay(ring, chunk, maxBytes = 16_384) {
  if (!chunk || chunk.byteLength === 0) {return ring;}
  const copy = chunk instanceof Uint8Array ? chunk.slice() : new Uint8Array(chunk);
  ring.chunks.push(copy);
  ring.bytes += copy.byteLength;
  while (ring.bytes > maxBytes && ring.chunks.length > 1) {
    const dropped = ring.chunks.shift();
    ring.bytes -= dropped.byteLength;
  }
  return ring;
}
