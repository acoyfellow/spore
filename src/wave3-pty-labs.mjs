export const TIMETRAVEL_STEPS = [
  {
    step: 1,
    label: "Init workspace & counter",
    cmd: String.raw`echo 'v1:booted' > /workspace/timeline.txt && echo 1 > /workspace/counter.txt && printf '\033[32m[step 1]\033[0m timeline=v1 counter=1\n' && ls -la /workspace`,
  },
  {
    step: 2,
    label: "Build artifact & bump counter",
    cmd: String.raw`echo 'v2:built-artifact' >> /workspace/timeline.txt && echo 2 > /workspace/counter.txt && echo 'BUILD_OK=true' > /workspace/artifact.env && printf '\033[36m[step 2]\033[0m timeline=v2 counter=2 artifact ready\n' && cat /workspace/timeline.txt`,
  },
  {
    step: 3,
    label: "Bad mutation (before rewind)",
    cmd: String.raw`echo 'v3:BROKEN_STATE' >> /workspace/timeline.txt && echo 999 > /workspace/counter.txt && rm -f /workspace/artifact.env && printf '\033[31m[step 3]\033[0m timeline=v3 counter=999 artifact deleted\n' && cat /workspace/timeline.txt`,
  },
];

export const TUI_NOTES_SEED = [
  "# Spore Live PTY Notes",
  "Edit this file in BusyBox vi, click Hibernate RAM, then Wake & Resume.",
  "",
  "- Kernel: Linux 7.3 aarch64 inside a Cloudflare Durable Object",
  "- Device: /dev/pts/0 over kwtty vsock",
  "- Snapshot: compressed VM RAM page-deltas in DO SQLite",
  "",
].join("\n");

export const TUI_DASHBOARD_SCRIPT = [
  "#!/bin/sh",
  String.raw`printf '\033[2J\033[H'`,
  String.raw`printf '\033[1;32m+------------------------------------------------+\033[0m\n'`,
  String.raw`printf '\033[1;32m|\033[0m  SPORE LIVE ANSI TUI  ·  /dev/pts/0 in DO     \033[1;32m|\033[0m\n'`,
  String.raw`printf '\033[1;32m+------------------------------------------------+\033[0m\n'`,
  String.raw`printf '  kernel : %s\n' "$(uname -srm)"`,
  String.raw`printf '  tty    : %s  size: %s\n' "$(tty 2>/dev/null || echo /dev/pts/0)" "$(stty size 2>/dev/null || echo 24x80)"`,
  String.raw`printf '  pid    : %s  files: %s\n' "$$" "$(ls /workspace | wc -l | tr -d ' ')"`,
  String.raw`printf '\n  Notes preview (/workspace/notes.txt):\n'`,
  "sed 's/^/    /' /workspace/notes.txt 2>/dev/null | head -n 5",
  String.raw`printf '\n\033[2mTip: edit /workspace/notes.txt with vi or echo, then Hibernate RAM.\033[0m\n'`,
].join("\n") + "\n";

export const DEFAULT_SKIN_HANDLER = [
  "#!/bin/sh",
  "NOW=$(date -u +%H:%M:%S)",
  "FILES=$(ls /workspace | wc -l | tr -d ' ')",
  "cat <<EOF",
  "<!doctype html>",
  "<html><head><meta charset='utf-8'><style>",
  "body{margin:0;padding:24px;font:13px/1.6 ui-monospace,monospace;background:#070b08;color:#dcfce7}",
  "main{border:1px solid #1e3024;padding:20px;background:#0b120d}",
  "h1{margin:0 0 8px;font-size:18px;color:#84ff4e}",
  ".pill{display:inline-block;padding:2px 8px;border:1px solid #2a4733;color:#84ff4e;font-size:11px}",
  "</style></head><body><main>",
  "<span class='pill'>LIVE FROM DO LINUX 7.3 · $NOW UTC</span>",
  "<h1>Spore Self-Rewriting Surface (v1)</h1>",
  "<p>Rendered by executing <code>/workspace/skin.sh</code> inside this Durable Object.</p>",
  "<p>Workspace files: <strong>$FILES</strong> · Edit <code>/workspace/skin.sh</code> in the PTY to rewrite this page live.</p>",
  "</main></body></html>",
  "EOF",
].join("\n") + "\n";

export const ALT_SKIN_HANDLER = [
  "#!/bin/sh",
  "NOW=$(date -u +%H:%M:%S)",
  "UNAME=$(uname -sr)",
  "cat <<EOF",
  "<!doctype html>",
  "<html><head><meta charset='utf-8'><style>",
  "body{margin:0;padding:24px;font:13px/1.6 ui-monospace,monospace;background:#09111a;color:#e0f2fe}",
  "main{border:1px solid #1d4ed8;padding:20px;background:#0f172a}",
  "h1{margin:0 0 8px;font-size:18px;color:#38bdf8}",
  ".pill{display:inline-block;padding:2px 8px;border:1px solid #0284c7;color:#38bdf8;font-size:11px}",
  "</style></head><body><main>",
  "<span class='pill'>REWRITTEN LIVE · $NOW UTC</span>",
  "<h1>Live Ocean Skin (v2)</h1>",
  "<p>Kernel: <strong>$UNAME</strong> — handler edited directly inside the Durable Object and snapshotted cleanly.</p>",
  "<p>Try clicking <strong>Brick Handler</strong> next to watch auto-rewind restore this exact generation.</p>",
  "</main></body></html>",
  "EOF",
].join("\n") + "\n";

export const BRICKED_SKIN_HANDLER = [
  "#!/bin/sh",
  "echo 'FATAL_HANDLER_CRASH: unexpected EOF in template' >&2",
  "exit 2",
].join("\n") + "\n";

export function validateSkinHtml({ exitCode, stdout, stderr }) {
  const out = String(stdout || "").trim();
  const err = String(stderr || "").trim();
  if (exitCode !== 0) {
    return { ok: false, reason: err || `handler exited with code ${exitCode}` };
  }
  if (out.length < 24) {
    return { ok: false, reason: "handler produced empty or truncated HTML" };
  }
  const lower = out.toLowerCase();
  if (!lower.includes("<main") && !lower.includes("<!doctype")) {
    return { ok: false, reason: "missing required <!doctype html> or <main> landmark" };
  }
  if (lower.includes("fatal_handler_crash") || lower.includes("syntax error")) {
    return { ok: false, reason: "handler emitted fatal error marker" };
  }
  return { ok: true, reason: "ok" };
}
