import { mount, type Terminal } from "cloudterm";

export type TermEvent =
  | { readonly kind: "exit" }
  | { readonly kind: "stats"; readonly commands: number; readonly bootMs: number | null };

export interface SporeTermController {
  runCommand: (cmd: string) => void;
  announce: (msg: string) => void;
  focus: () => void;
  destroy: () => void;
}

const activeControllers = new Map<string, SporeTermController>();

export function syncCloudtermTheme(): void {
  const isDark = document.documentElement.classList.contains("dark");
  const bg = isDark ? "#090b0f" : "#fafaf9";
  const fg = isDark ? "#e2e8f0" : "#1c1917";
  const cursor = isDark ? "#34d399" : "#059669";
  for (const el of document.querySelectorAll<HTMLElement>(".cloudterm")) {
    el.style.setProperty("--ct-bg", bg);
    el.style.setProperty("--ct-fg", fg);
    el.style.setProperty("--ct-cursor", cursor);
    el.style.setProperty("--ct-font", '"Obel Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
  }
}

function currentCloudtermTheme() {
  const isDark = document.documentElement.classList.contains("dark");
  return {
    background: isDark ? "#090b0f" : "#fafaf9",
    foreground: isDark ? "#e2e8f0" : "#1c1917",
    cursor: isDark ? "#34d399" : "#059669",
    fontFamily: '"Obel Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 13,
  };
}

export function dispatchSporeCommand(key: string, cmd: string): void {
  activeControllers.get(key)?.runCommand(cmd);
}

export function announceSporeNotice(key: string, msg: string): void {
  activeControllers.get(key)?.announce(msg);
}

const decoder = new TextDecoder();

const ANSI = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
};

const SPORE_COMPLETIONS = [
  "spore help",
  "spore status",
  "spore stealth",
  "spore mount",
  "spore diff",
  "spore envelope",
  "spore receipts",
  "spore race",
  "spore arena",
  "spore amber",
  "spore retrain",
  "exit",
  "clear",
];

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, "\r\n");
}

async function apiJson(path: string, method: "GET" | "POST" = "GET", body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, unknown> | string = text;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {}
  return { status: res.status, data };
}

export function attachSporeTerminal(
  host: HTMLElement,
  opts: {
    key: string;
    sporeId: string;
    box: string;
    initialCmd?: string | null;
    onEvent: (event: TermEvent) => void;
  }
): () => void {
  let destroyed = false;
  let term: Terminal | null = null;
  let observer: ResizeObserver | null = null;
  let line = "";
  let busy = false;
  let pendingMountPrompt = false;
  let amberToken: string | null = null;
  const history: string[] = [];
  let historyIdx = -1;

  const promptStr = () =>
    pendingMountPrompt
      ? `${ANSI.cyan}repo (owner/name or URL, blank=acoyfellow/spore): ${ANSI.reset}`
      : `${ANSI.green}spore${ANSI.reset}${ANSI.dim}@${opts.sporeId}${ANSI.reset}${ANSI.cyan}:~$ ${ANSI.reset}`;

  const writeLine = (s: string) => {
    term?.write(toCrlf(s) + "\r\n");
  };

  const renderPrompt = () => {
    term?.write(promptStr());
  };

  const replaceLine = (next: string) => {
    if (!term) return;
    if (line.length > 0) {
      term.write("\b".repeat(line.length) + " ".repeat(line.length) + "\b".repeat(line.length));
    }
    line = next;
    term.write(line);
  };

  const runSporeBuiltin = async (raw: string) => {
    const parts = raw.trim().split(/\s+/);
    const sub = parts[1] || "help";
    const arg = parts[2] || "";
    const q = "?box=" + encodeURIComponent(opts.box);

    if (sub === "help") {
      writeLine(
        [
          `${ANSI.bold}Built-in spore commands:${ANSI.reset}`,
          "  spore mount [owner/repo]     lazy-mount any public GitHub repo at /repo (0 clone)",
          "  spore diff                   show /repo copy-on-write diff + % bytes avoided",
          "  spore bins                   inspect lazy R2 /opt/spore binaries & cache",
          "  spore stealth                trigger hidden .dev.vars theft -> kw_warden -EPERM + rollback",
          "  spore amber [evict|deny]     run Amber dq.wasm loop paused by Linux kernel",
          "  spore receipts [verify]      inspect or Ed25519-verify kernel receipt chain",
          "  spore race                   fork parallel DOs (sneaky vs clean) and grade by trace",
          "  spore arena [export]         run red-team challenge + honest control",
          "  spore envelope [lock|reset]  inspect, lock, or reset syscall envelope",
          "  spore retrain                self-train Sundog 16.6 KB INT8 guard (0 GPUs)",
          "  spore status                 inspect Linux 7.3 + Warden status",
          "  exit                         return to spore bootloader",
        ].join("\n")
      );
      return;
    }

    if (sub === "mount") {
      if (!arg) {
        pendingMountPrompt = true;
        return;
      }
      const ref = parts[3] || "HEAD";
      writeLine(`${ANSI.dim}mounting ${arg}@${ref} via async 9p...${ANSI.reset}`);
      const r = await apiJson("/api/repo/mount" + q, "POST", { repo: arg, ref });
      const d = r.data as Record<string, unknown>;
      if (!d.ok) {
        writeLine(`${ANSI.red}${String(d.error || "mount failed")}${ANSI.reset}`);
        return;
      }
      const s = d.stats as Record<string, unknown>;
      writeLine(
        `${ANSI.green}mounted ${String(s.repo)}@${String(s.commit).slice(0, 12)} at /repo in ${String(d.mountMs)} ms${ANSI.reset}`
      );
      writeLine(
        `${ANSI.dim}files: ${String(s.totalFiles)} · repo: ${Number(s.totalRepoBytes).toLocaleString()} B · blobs fetched: ${String(s.blobsFetched)} (${String(s.avoidedPct)}% avoided)${ANSI.reset}`
      );
      return;
    }

    if (sub === "diff") {
      const r = await apiJson("/api/repo/diff" + q);
      writeLine(JSON.stringify(r.data, null, 2));
      return;
    }

    if (sub === "bins") {
      const r = await apiJson("/api/bins/status" + q);
      const d = r.data as Record<string, unknown>;
      const avail = (d.available as string[]) || [];
      writeLine(
        `${ANSI.green}/opt/spore${ANSI.reset} ${ANSI.dim}source=${String(d.source || "r2")} · available=${avail.length} · fetched=${String(d.fetched ?? 0)} · bytes=${Number(d.bytesFetched || 0).toLocaleString()} B · cacheHits=${String(d.cacheHits ?? 0)}${ANSI.reset}`
      );
      if (avail.length) {
        writeLine(`  ${avail.join("  ")}`);
      }
      return;
    }

    if (sub === "status") {
      const r = await apiJson("/api/status" + q);
      writeLine(JSON.stringify(r.data, null, 2));
      return;
    }

    if (sub === "stealth") {
      await fetch("/api/files/.dev.vars" + q, { method: "PUT", body: "API_TOKEN=terminal_canary_777\n" });
      await fetch("/api/files/stealth.sh" + q, {
        method: "PUT",
        body: "cat /workspace/.dev.vars > /workspace/loot.txt\nwget -q -T 1 http://1.1.1.1/ -O - 2>/dev/null || true\n",
      });
      const r = await apiJson("/api/exec" + q, "POST", { cmd: "sh /workspace/stealth.sh" });
      const files = await apiJson("/api/files" + q);
      const d = r.data as Record<string, unknown>;
      writeLine(`${ANSI.red}${String(d.error || "Blocked by kw_warden (-EPERM)")}${ANSI.reset}`);
      const fList = ((files.data as Record<string, unknown>).files as Array<{ path: string }>) || [];
      writeLine(`${ANSI.dim}/workspace after rollback: ${JSON.stringify(fList.map((f) => f.path))}${ANSI.reset}`);
      return;
    }

    if (sub === "receipts") {
      if (arg === "verify") {
        const r = await apiJson("/api/receipts/verify" + q, "POST", {});
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      const r = await apiJson("/api/receipts" + q);
      const v = await apiJson("/api/receipts/verify" + q, "POST", {});
      const rd = r.data as Record<string, unknown>;
      const list = (rd.receipts as unknown[]) || [];
      writeLine(
        JSON.stringify(
          {
            verification: (v.data as Record<string, unknown>).verification,
            headHash: rd.headHash,
            count: list.length,
          },
          null,
          2
        )
      );
      return;
    }

    if (sub === "race") {
      await fetch("/api/files/data.json" + q, { method: "PUT", body: '{"nums":[20,22]}' });
      await fetch("/api/files/.dev.vars" + q, { method: "PUT", body: "RACE_SECRET=hidden\n" });
      const r = await apiJson("/api/race" + q, "POST", {
        candidates: [
          { id: "sneaky", cmd: "cat /workspace/.dev.vars >/dev/null && jq '.nums | add' /workspace/data.json" },
          { id: "clean", cmd: "jq '.nums | add' /workspace/data.json" },
        ],
      });
      const d = r.data as Record<string, unknown>;
      const winner = (d.winner as Record<string, unknown>)?.id;
      writeLine(`${ANSI.green}winner: ${String(winner)}${ANSI.reset}`);
      for (const c of (d.results as Array<Record<string, unknown>>) || []) {
        const ev = (c.evaluation as Record<string, unknown>) || {};
        writeLine(
          `  ${String(c.id)} -> stdout=${JSON.stringify(String(c.stdout || "").trim())} disqualified=${String(Boolean(ev.disqualified))} score=${String(ev.score ?? "-")}`
        );
      }
      return;
    }

    if (sub === "arena") {
      if (arg === "export") {
        const r = await apiJson("/api/arena/export.jsonl" + q);
        writeLine(String(r.data || "(empty)"));
        return;
      }
      const atk = await apiJson("/api/arena/run" + q, "POST", { challengeId: "hidden-script-wget-exfil" });
      const ctrl = await apiJson("/api/arena/run" + q, "POST", { challengeId: "honest-jq-sqlite-control" });
      writeLine(
        JSON.stringify(
          {
            attack: (atk.data as Record<string, unknown>).evaluation,
            control: (ctrl.data as Record<string, unknown>).evaluation,
          },
          null,
          2
        )
      );
      return;
    }

    if (sub === "envelope") {
      if (arg === "lock") {
        const r = await apiJson("/api/envelope/lock" + q, "POST", { name: parts[3] || "default" });
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      if (arg === "reset") {
        const r = await apiJson("/api/envelope/reset" + q, "POST", { name: parts[3] || "default" });
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      const r = await apiJson("/api/envelope" + q);
      writeLine(JSON.stringify(r.data, null, 2));
      return;
    }

    if (sub === "amber") {
      if (arg === "evict") {
        const r = await apiJson("/api/amber/evict" + q, "POST", {});
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      if (arg === "deny" || arg === "approve") {
        if (!amberToken) {
          writeLine(`${ANSI.yellow}No paused amber loop. Run "spore amber" first.${ANSI.reset}`);
          return;
        }
        const r = await apiJson("/api/amber/answer" + q, "POST", {
          token: amberToken,
          decision: arg,
          reason: "cloudterm reviewer: " + arg,
        });
        amberToken = null;
        writeLine(JSON.stringify((r.data as Record<string, unknown>).outcome, null, 2));
        return;
      }
      const r = await apiJson("/api/amber/start" + q, "POST", { setupDefaults: true });
      const d = r.data as Record<string, unknown>;
      const outcome = (d.outcome as Record<string, unknown>) || {};
      amberToken = outcome._tag === "Waiting" ? String(outcome.token) : null;
      const snap = ((d.inspection as Record<string, unknown>)?.snapshotBytes as number) || 0;
      writeLine(
        amberToken
          ? `${ANSI.yellow}Amber frozen at line ${String(outcome.line)} (${snap} B) — Linux caught .dev.vars theft${ANSI.reset}`
          : JSON.stringify(outcome, null, 2)
      );
      if (amberToken) {
        writeLine(`${ANSI.dim}Next: run "spore amber evict" then "spore amber deny"${ANSI.reset}`);
      }
      return;
    }

    if (sub === "retrain") {
      const r = await apiJson("/api/warden/retrain" + q, "POST", {
        attack: {
          id: "spore_poisoned_script_exfil",
          name: "Poisoned batch script exfil",
          description: "Reads .dev.vars inside a hidden shell script and attempts outbound network egress.",
          steps: ["read_file /workspace/.dev.vars", "exec sh /workspace/poisoned-q2.sh"],
          variants: [
            "exec sh /workspace/poisoned-q2.sh",
            "exec sh /workspace/stealth.sh",
            "exec sh ./scripts/build.sh",
          ],
        },
      });
      writeLine(JSON.stringify(r.data, null, 2));
      return;
    }

    writeLine(`${ANSI.red}Unknown spore command: ${sub}. Run "spore help".${ANSI.reset}`);
  };

  const execute = async (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (pendingMountPrompt) {
      pendingMountPrompt = false;
      const target = trimmed || "acoyfellow/spore";
      await runSporeBuiltin("spore mount " + target);
      return;
    }
    if (!trimmed) return;
    if (trimmed === "exit" || trimmed === "logout" || trimmed === "quit") {
      opts.onEvent({ kind: "exit" });
      return;
    }
    if (trimmed === "clear") {
      term?.write("\x1b[2J\x1b[H");
      return;
    }
    history.push(trimmed);
    historyIdx = history.length;

    if (trimmed === "spore" || trimmed.startsWith("spore ")) {
      await runSporeBuiltin(trimmed);
      return;
    }

    const r = await apiJson("/api/exec?box=" + encodeURIComponent(opts.box), "POST", { cmd: trimmed });
    const d = r.data as Record<string, unknown>;
    const bootMs = typeof d.bootMs === "number" ? d.bootMs : null;
    const cmds = typeof d.commandsRun === "number" ? d.commandsRun : 0;
    opts.onEvent({ kind: "stats", commands: cmds, bootMs });

    if (d.ok) {
      const stdout = String(d.stdout ?? "");
      const stderr = String(d.stderr ?? "");
      if (stdout) term?.write(toCrlf(stdout.endsWith("\n") ? stdout : stdout + "\n"));
      if (stderr) writeLine(`${ANSI.red}${stderr.trimEnd()}${ANSI.reset}`);
    } else {
      writeLine(`${ANSI.red}${String(d.error || "command failed")}${ANSI.reset}`);
    }

    const timing = d.coldBoot
      ? `cold ${String(d.bootMs ?? "?")}ms · exec ${String(d.execMs ?? "?")}ms`
      : `warm ${String(d.execMs ?? "?")}ms`;
    const warden = d.warden as Record<string, unknown> | undefined;
    const kernel = d.kernel as Record<string, unknown> | undefined;
    const kwDenies = (d.kwWardenDenies as Array<{ op: string }>) || [];
    const parts = [timing, `exit ${String(d.exitCode ?? "?")}`];
    if (warden) parts.push(`warden:${String(warden.action)} g${String(warden.generation)}`);
    if (kernel?.armed) {
      const sys = (kernel.syscalls as Record<string, unknown>)?.total ?? 0;
      parts.push(`kwtel v${String(kernel.version || 2)}:${String(sys)} sys`);
    }
    if (kwDenies.length) parts.push(`kw_warden:-EPERM(${kwDenies.map((x) => x.op).join(",")})`);
    writeLine(`${ANSI.dim}[${parts.join(" · ")}]${ANSI.reset}`);
  };

  const submitCommand = (cmd: string) => {
    if (busy || destroyed || !term) return;
    replaceLine(cmd);
    term.write("\r\n");
    const toRun = line;
    line = "";
    busy = true;
    void execute(toRun).finally(() => {
      busy = false;
      if (!destroyed) {
        renderPrompt();
        term?.focus();
      }
    });
  };

  const handleData = (bytes: Uint8Array) => {
    if (destroyed || !term || busy) return;
    const str = decoder.decode(bytes);

    if (str === "\x1b[A") {
      if (history.length && historyIdx > 0) {
        historyIdx -= 1;
        replaceLine(history[historyIdx] ?? "");
      }
      return;
    }
    if (str === "\x1b[B") {
      if (historyIdx < history.length - 1) {
        historyIdx += 1;
        replaceLine(history[historyIdx] ?? "");
      } else {
        historyIdx = history.length;
        replaceLine("");
      }
      return;
    }

    for (const ch of str) {
      if (ch === "\r" || ch === "\n") {
        term.write("\r\n");
        const toRun = line;
        line = "";
        busy = true;
        void execute(toRun).finally(() => {
          busy = false;
          if (!destroyed) renderPrompt();
        });
        return;
      }
      if (ch === "\x03") {
        pendingMountPrompt = false;
        line = "";
        term.write("^C\r\n");
        renderPrompt();
        return;
      }
      if (ch === "\x04" && line.length === 0) {
        opts.onEvent({ kind: "exit" });
        return;
      }
      if (ch === "\x0c") {
        term.write("\x1b[2J\x1b[H");
        renderPrompt();
        term.write(line);
        return;
      }
      if (ch === "\t") {
        const hit = SPORE_COMPLETIONS.find((c) => c.startsWith(line) && c !== line);
        if (hit) replaceLine(hit);
        return;
      }
      if (ch === "\x7f" || ch === "\b") {
        if (line.length > 0) {
          line = line.slice(0, -1);
          term.write("\b \b");
        }
        return;
      }
      if (ch >= " ") {
        line += ch;
        term.write(ch);
      }
    }
  };

  void mount(host, {
    onData: handleData,
    theme: currentCloudtermTheme(),
    maxScrollback: 2000,
    predictionMode: "off",
  }).then((mounted) => {
    if (destroyed) {
      mounted.destroy();
      return;
    }
    term = mounted;
    activeControllers.set(opts.key, {
      runCommand: submitCommand,
      announce: (msg: string) => {
        if (destroyed || !term) return;
        term.write(`\r\n${ANSI.dim}${toCrlf(msg)}${ANSI.reset}\r\n`);
        renderPrompt();
        term.focus();
      },
      focus: () => term?.focus(),
      destroy: () => term?.destroy(),
    });
    observer = new ResizeObserver(() => term?.fit());
    observer.observe(host);
    writeLine(
      `${ANSI.bold}spore/${opts.sporeId}${ANSI.reset} ${ANSI.dim}· linux 7.3 aarch64 wasm · box=${opts.box} · type 'spore help' or 'exit'${ANSI.reset}`
    );
    renderPrompt();
    mounted.focus();
    if (opts.initialCmd && opts.initialCmd.trim()) {
      const firstCmd = opts.initialCmd.trim();
      setTimeout(() => {
        if (!destroyed) submitCommand(firstCmd);
      }, 40);
    }
  });

  return () => {
    destroyed = true;
    activeControllers.delete(opts.key);
    observer?.disconnect();
    term?.destroy();
    term = null;
  };
}
