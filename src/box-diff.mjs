const MAX_DIFF_FILES = 64;
const MAX_DIFF_LINES_PER_FILE = 120;

function decodeContent(raw) {
  if (typeof raw === "string") {return raw;}
  if (raw instanceof Uint8Array) {return new TextDecoder().decode(raw);}
  if (raw && typeof raw === "object" && typeof raw.content === "string") {return raw.content;}
  return "";
}

function toFileMap(input) {
  const out = new Map();
  if (!input) {return out;}
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input);
  for (const [k, v] of entries) {
    const clean = String(k || "").replace(/^\/+/, "");
    if (!clean) {continue;}
    out.set(clean, decodeContent(v));
  }
  return out;
}

function buildLineDiff(baseText, headText) {
  const a = baseText ? baseText.split("\n") : [];
  const b = headText ? headText.split("\n") : [];
  const lines = [];
  let added = 0;
  let removed = 0;
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    const left = i < a.length ? a[i] : null;
    const right = i < b.length ? b[i] : null;
    if (left === right) {continue;}
    if (left !== null) {
      removed += 1;
      if (lines.length < MAX_DIFF_LINES_PER_FILE) {
        lines.push({ kind: "del", line: i + 1, text: left });
      }
    }
    if (right !== null) {
      added += 1;
      if (lines.length < MAX_DIFF_LINES_PER_FILE) {
        lines.push({ kind: "add", line: i + 1, text: right });
      }
    }
  }
  return { lines, added, removed, truncated: added + removed > lines.length };
}

export function computeWorkspaceDiff({ base = "main", head = "fork", baseFiles = {}, headFiles = {} } = {}) {
  const left = toFileMap(baseFiles);
  const right = toFileMap(headFiles);
  const allPaths = [...new Set([...left.keys(), ...right.keys()])].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

  const files = [];
  let addedCount = 0;
  let modifiedCount = 0;
  let deletedCount = 0;
  let unchangedCount = 0;
  let totalLinesAdded = 0;
  let totalLinesRemoved = 0;

  for (const path of allPaths) {
    const hasLeft = left.has(path);
    const hasRight = right.has(path);
    if (!hasLeft && hasRight) {
      addedCount += 1;
      const diff = buildLineDiff("", right.get(path));
      totalLinesAdded += diff.added;
      if (files.length < MAX_DIFF_FILES) {
        files.push({ path, status: "added", ...diff });
      }
    } else if (hasLeft && !hasRight) {
      deletedCount += 1;
      const diff = buildLineDiff(left.get(path), "");
      totalLinesRemoved += diff.removed;
      if (files.length < MAX_DIFF_FILES) {
        files.push({ path, status: "deleted", ...diff });
      }
    } else {
      const a = left.get(path);
      const b = right.get(path);
      if (a === b) {
        unchangedCount += 1;
      } else {
        modifiedCount += 1;
        const diff = buildLineDiff(a, b);
        totalLinesAdded += diff.added;
        totalLinesRemoved += diff.removed;
        if (files.length < MAX_DIFF_FILES) {
          files.push({ path, status: "modified", ...diff });
        }
      }
    }
  }

  return {
    ok: true,
    base: String(base),
    head: String(head),
    summary: {
      added: addedCount,
      modified: modifiedCount,
      deleted: deletedCount,
      unchanged: unchangedCount,
      changedFiles: addedCount + modifiedCount + deletedCount,
      linesAdded: totalLinesAdded,
      linesRemoved: totalLinesRemoved,
    },
    files,
  };
}
