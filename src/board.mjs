const ENC = new TextEncoder();
const DEC = new TextDecoder();

export const BOARD_STATUS_MAX_BYTES = 2048;

export function validBoardTaskId(raw) {
  const s = String(raw || "").trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s) ? s : "";
}

export function validBoardSessionId(raw) {
  const s = String(raw || "").trim();
  return s.length >= 1 && s.length <= 128 ? s : "";
}

export function summarizeBoardLine(raw, maxLen = 100) {
  const clean = String(raw || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) {return clean;}
  return clean.slice(0, Math.max(0, maxLen - 1)) + "…";
}

function readJsonEntry(workspaceStore, path) {
  const bytes = workspaceStore.readFile(path);
  if (!bytes) {return null;}
  try {
    return JSON.parse(DEC.decode(bytes));
  } catch {
    return null;
  }
}

export function applyBoardClaim(workspaceStore, { taskId, sessionId, branch = "main", now = new Date().toISOString() }) {
  const claimPath = `/board/claims/${taskId}.json`;
  const existing = readJsonEntry(workspaceStore, claimPath);
  if (existing && existing.sessionId && existing.sessionId !== sessionId && existing.status !== "released") {
    return {
      ok: false,
      conflict: {
        taskId,
        sessionId: existing.sessionId,
        status: existing.status || "claimed",
        updatedAt: existing.updatedAt || "",
      },
    };
  }
  const nextClaim = {
    taskId,
    sessionId,
    status: "claimed",
    branch: String(branch || "main").trim() || "main",
    updatedAt: now,
  };
  workspaceStore.putFile(claimPath, ENC.encode(JSON.stringify(nextClaim, null, 2) + "\n"));
  return { ok: true, claim: nextClaim };
}

export function applyBoardPost(
  workspaceStore,
  { taskId, sessionId, status, summary, commitSha = "", receiptSha256 = "", now = new Date().toISOString() },
) {
  const claimPath = `/board/claims/${taskId}.json`;
  const existing = readJsonEntry(workspaceStore, claimPath);
  if (existing && existing.sessionId && existing.sessionId !== sessionId && existing.status !== "released") {
    return {
      ok: false,
      conflict: {
        taskId,
        sessionId: existing.sessionId,
        status: existing.status || "claimed",
        updatedAt: existing.updatedAt || "",
      },
    };
  }
  const oneLineSummary = summarizeBoardLine(summary, 100);
  const nextClaim = {
    taskId,
    sessionId,
    status,
    branch: existing?.branch || "main",
    oneLineSummary,
    ...(commitSha ? { commitSha: String(commitSha).trim() } : existing?.commitSha ? { commitSha: existing.commitSha } : {}),
    ...(receiptSha256 ? { receiptSha256: String(receiptSha256).trim() } : {}),
    updatedAt: now,
  };
  workspaceStore.putFile(claimPath, ENC.encode(JSON.stringify(nextClaim, null, 2) + "\n"));
  if (status === "done") {
    const mdLines = [
      `# ${taskId}`,
      "",
      `- status: done`,
      `- session: ${sessionId}`,
      `- updatedAt: ${now}`,
      ...(nextClaim.commitSha ? [`- commit: ${nextClaim.commitSha}`] : []),
      ...(receiptSha256 ? [`- receiptSha256: ${receiptSha256}`] : []),
      "",
      String(summary || "").trim(),
      "",
    ];
    workspaceStore.putFile(`/board/done/${taskId}.md`, ENC.encode(mdLines.join("\n")));
  } else if (status === "checkpoint") {
    const prefix = `/board/checkpoints/${taskId}/`;
    const existingFiles = workspaceStore.listFiles().filter((f) => String(f?.path || "").startsWith(prefix));
    const seq = existingFiles.length + 1;
    const cpPayload = {
      taskId,
      sessionId,
      seq,
      summary: String(summary || "").trim(),
      ...(commitSha ? { commitSha: String(commitSha).trim() } : {}),
      ...(receiptSha256 ? { receiptSha256: String(receiptSha256).trim() } : {}),
      updatedAt: now,
    };
    workspaceStore.putFile(`${prefix}${seq}.json`, ENC.encode(JSON.stringify(cpPayload, null, 2) + "\n"));
  }
  return { ok: true, claim: nextClaim };
}

export function buildBoardStatus(workspaceStore, box, maxBytes = BOARD_STATUS_MAX_BYTES) {
  const claimFiles = workspaceStore
    .listFiles()
    .filter((f) => f?.kind === "file" && /^\/?board\/claims\/[^/]+\.json$/.test(String(f.path || "")))
    .sort((a, b) => String(a.path).localeCompare(String(b.path)));
  const counts = { total: 0, claimed: 0, checkpoint: 0, done: 0, blocked: 0 };
  const allTasks = [];
  for (const file of claimFiles) {
    const rel = String(file.path || "").startsWith("/") ? String(file.path) : `/${String(file.path)}`;
    const parsed = readJsonEntry(workspaceStore, rel);
    if (!parsed || !parsed.taskId) {continue;}
    const st = String(parsed.status || "claimed");
    counts.total += 1;
    if (st === "done") {counts.done += 1;}
    else if (st === "checkpoint") {counts.checkpoint += 1;}
    else if (st === "blocked") {counts.blocked += 1;}
    else {counts.claimed += 1;}
    allTasks.push({
      taskId: String(parsed.taskId),
      status: st,
      ...(parsed.commitSha ? { commitSha: String(parsed.commitSha).slice(0, 12) } : {}),
      oneLineSummary: summarizeBoardLine(parsed.oneLineSummary || parsed.sessionId || "", 64),
    });
  }
  const tasks = [];
  let truncated = false;
  for (const task of allTasks) {
    tasks.push(task);
    const candidate = JSON.stringify({ ok: true, box, counts, tasks, ...(allTasks.length > tasks.length ? { truncated: true } : {}) });
    if (candidate.length > maxBytes) {
      tasks.pop();
      truncated = true;
      break;
    }
  }
  return {
    ok: true,
    box,
    counts,
    tasks,
    ...(truncated ? { truncated: true } : {}),
  };
}
