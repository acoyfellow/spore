import type { Terminal } from 'cloudterm';

export type TermEvent =
  | { readonly kind: "exit" }
  | { readonly kind: "stats"; readonly commands: number; readonly bootMs: number | null };

export interface SporeTermController {
  runCommand: (cmd: string) => void;
  sendKey: (seq: string) => void;
  adjustFont: (delta: number) => void;
  announce: (msg: string) => void;
  focus: () => void;
  destroy: () => void;
}

const activeControllers = new Map<string, SporeTermController>();

const TERM_FONT_KEY = "spore-term-font";

function defaultTermFontSize(): number {
  if (typeof window === "undefined") {return 13;}
  try {
    const saved = Number(localStorage.getItem(TERM_FONT_KEY));
    if (Number.isFinite(saved) && saved >= 9 && saved <= 18) {return saved;}
  } catch {}
  return window.innerWidth < 640 ? 11 : 13;
}

export function syncCloudtermTheme(): void {
  if (typeof document === "undefined") {return;}
  const isDark = document.documentElement.classList.contains("dark");
  const bg = isDark ? "#070b08" : "#f5f7f3";
  const fg = isDark ? "#dcfce7" : "#0e1711";
  const cursor = isDark ? "#84ff4e" : "#15803d";
  for (const el of document.querySelectorAll<HTMLElement>(".cloudterm")) {
    el.style.setProperty("--ct-bg", bg);
    el.style.setProperty("--ct-fg", fg);
    el.style.setProperty("--ct-cursor", cursor);
    el.style.setProperty("--ct-font", '"Obel Mono", ui-monospace, SFMono-Regular, Menlo, monospace');
  }
}

let themeObserverStarted = false;
function ensureThemeObserver(): void {
  if (themeObserverStarted || typeof MutationObserver === "undefined") {return;}
  themeObserverStarted = true;
  const obs = new MutationObserver(() => syncCloudtermTheme());
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
}

function currentCloudtermTheme(fontSize: number) {
  return {
    fontFamily: '"Obel Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize,
  };
}

export function dispatchSporeCommand(key: string, cmd: string): void {
  activeControllers.get(key)?.runCommand(cmd);
}

export function sendSporeKey(key: string, seq: string): void {
  activeControllers.get(key)?.sendKey(seq);
}

export function adjustSporeFontSize(key: string, delta: number): void {
  activeControllers.get(key)?.adjustFont(delta);
}

export function announceSporeNotice(key: string, msg: string): void {
  activeControllers.get(key)?.announce(msg);
}

const decoder = new TextDecoder();

const ANSI = {
  reset: "\u001b[0m",
  dim: "\u001b[2m",
  bold: "\u001b[1m",
  green: "\u001b[32m",
  cyan: "\u001b[36m",
  yellow: "\u001b[33m",
  red: "\u001b[31m",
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
  return text.replaceAll(/\r?\n/g, "\r\n");
}

async function apiJson(path: string, method: "GET" | "POST" = "GET", body?: unknown) {
  const init: RequestInit = { method };
  if (method !== "GET" && body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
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
  let ptySocket: WebSocket | null = null;
  let ptyReady = false;
  let ptyEnded = false;
  let pendingInitialCmd: string | null = opts.initialCmd && opts.initialCmd.trim() ? opts.initialCmd.trim() : null;
  let line = "";
  let busy = false;
  let pendingMountPrompt = false;
  let amberToken: string | null = null;
  let fontSize = defaultTermFontSize();
  let termCols = typeof window !== "undefined" && window.innerWidth < 640 ? 54 : 80;
  let termRows = 24;
  const history: Array<string> = [];
  let historyIdx = -1;

  const isCompact = () => termCols < 60;

  const promptStr = () => {
    if (pendingMountPrompt) {
      return isCompact()
        ? `${ANSI.cyan}repo: ${ANSI.reset}`
        : `${ANSI.cyan}repo (owner/name or URL, blank=acoyfellow/spore): ${ANSI.reset}`;
    }
    if (isCompact()) {
      return `${ANSI.green}$${ANSI.reset} `;
    }
    return `${ANSI.green}spore${ANSI.reset}${ANSI.dim}@${opts.box}${ANSI.reset}${ANSI.cyan}:~$ ${ANSI.reset}`;
  };

  const writeLine = (s: string) => {
    term?.write(toCrlf(s) + "\r\n");
  };

  const renderPrompt = () => {
    term?.write(promptStr());
  };

  const replaceLine = (next: string) => {
    if (!term) {return;}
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
        isCompact()
          ? [
              `${ANSI.bold}spore commands:${ANSI.reset}`,
              "  spore mount [repo]  9p Git /repo",
              "  spore diff          /repo diff",
              "  spore bins | warm   R2 /opt/spore",
              "  spore snap [demo]   RAM snapshots",
              "  spore swarm | race  parallel DOs",
              "  spore receipts      Ed25519 chain",
              "  spore stealth       kw_warden test",
              "  spore status        Linux + Warden",
              "  clear | exit",
            ].join("\n")
          : [
              `${ANSI.bold}Built-in spore commands:${ANSI.reset}`,
              "  spore mount [owner/repo]     lazy-mount any public GitHub repo at /repo (0 clone)",
              "  spore diff                   show /repo copy-on-write diff + % bytes avoided",
              "  spore bins                   inspect lazy R2 /opt/spore binaries & cache",
              "  spore warm [bins...]         pre-warm /opt/spore binaries eagerly (0 lazy fetches later)",
              "  spore r2                     inspect optional writable /mnt/r2 bucket mount",
              "  spore net [demo|allow|fetch] safe-by-default host HTTP proxy + taint cutoff + replay",
              "  spore snap [demo|save|restore|list] compressed VM RAM page-delta snapshots in SQLite",
              "  spore swarm                  fan out 3 parallel child Durable Objects + divergence diff",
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
      const avail = (d.available as Array<string>) || [];
      writeLine(
        `${ANSI.green}/opt/spore${ANSI.reset} ${ANSI.dim}source=${String(d.source || "r2")} · available=${avail.length} · fetched=${String(d.fetched ?? 0)} · bytes=${Number(d.bytesFetched || 0).toLocaleString()} B · cacheHits=${String(d.cacheHits ?? 0)}${ANSI.reset}`
      );
      if (avail.length) {
        writeLine(`  ${avail.join("  ")}`);
      }
      return;
    }

    if (sub === "warm") {
      const bins = parts.slice(2).filter(Boolean);
      const target = bins.length ? bins : ["micropython", "rg"];
      writeLine(`${ANSI.dim}pre-warming ${target.join(", ")} into cache...${ANSI.reset}`);
      const r = await apiJson("/api/bins/warm" + q, "POST", { bins: target });
      const d = r.data as Record<string, unknown>;
      if (!d.ok) {
        writeLine(`${ANSI.red}${String(d.error || "warm failed")}${ANSI.reset}`);
        return;
      }
      writeLine(
        `${ANSI.green}warmed${ANSI.reset} [${((d.warmed as Array<string>) || []).join(", ")}] · cached [${((d.alreadyCached as Array<string>) || []).join(", ")}] · ${Number(d.bytesLoaded || 0).toLocaleString()} B in ${String(d.warmMs)} ms`
      );
      return;
    }

    if (sub === "r2") {
      const r = await apiJson("/api/r2/status" + q);
      const d = r.data as Record<string, unknown>;
      writeLine(
        `${ANSI.green}/mnt/r2${ANSI.reset} ${ANSI.dim}backend=${String(d.backend)} · prefix=${String(d.prefix)} · files=${String(d.fileCount)} · writes=${String(d.writes)} · reads=${String(d.reads)}${ANSI.reset}`
      );
      for (const f of (d.files as Array<{ path: string; size: number }>) || []) {
        writeLine(`  ${f.path}  (${f.size} B)`);
      }
      return;
    }

    if (sub === "mcpfs") {
      const action = arg || "status";
      if (action === "mount") {
        const name = parts[3];
        const targetUrl = parts[4];
        if (!name || !targetUrl) {
          writeLine(`${ANSI.yellow}usage: spore mcpfs mount <name> <https-mcp-url>${ANSI.reset}`);
          return;
        }
        writeLine(`${ANSI.dim}mounting ${targetUrl} at /mnt/mcp/${name}...${ANSI.reset}`);
        const r = await apiJson("/api/mcpfs/mount" + q, "POST", { name, url: targetUrl });
        const d = r.data as Record<string, unknown>;
        if (!d.ok) {
          writeLine(`${ANSI.red}${String(d.error || "mount failed")}${ANSI.reset}`);
          return;
        }
        writeLine(
          `${ANSI.green}mounted /mnt/mcp/${String(d.name)}${ANSI.reset} · ${String(d.toolCount)} tools · ${String(d.resourceCount)} resources`
        );
        return;
      }
      if (action === "unmount") {
        const name = parts[3];
        const r = await apiJson("/api/mcpfs/unmount" + q, "POST", { name });
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      const r = await apiJson("/api/mcpfs/status" + q);
      const d = r.data as Record<string, unknown>;
      writeLine(
        `${ANSI.green}/mnt/mcp${ANSI.reset} ${ANSI.dim}servers=${String(d.serverCount)} · calls=${String(d.totalCalls)} · blocked=${String(d.blockedCalls)} · tainted=${String(d.tainted)}${ANSI.reset}`
      );
      for (const s of (d.servers as Array<{ name: string; transport: string; toolCount: number; mountPath: string }>) || []) {
        writeLine(`  ${s.mountPath}  (${s.transport} · ${s.toolCount} tools)`);
      }
      return;
    }

    if (sub === "net") {
      const action = arg || "status";
      if (action === "status") {
        const r = await apiJson("/api/net/policy" + q);
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      if (action === "allow") {
        const host = parts[3] || "api.github.com";
        const r = await apiJson("/api/net/policy" + q, "POST", { enabled: true, addAllow: [host] });
        writeLine(`${ANSI.green}allowlisted ${host}${ANSI.reset}`);
        writeLine(JSON.stringify((r.data as Record<string, unknown>).policy, null, 2));
        return;
      }
      if (action === "fetch") {
        const targetUrl = parts[3] || "https://api.github.com/repos/acoyfellow/spore";
        const r = await apiJson("/api/net/fetch" + q, "POST", { url: targetUrl });
        const d = r.data as Record<string, unknown>;
        if (!d.allowed) {
          writeLine(`${ANSI.red}[${String(d.code)}] ${String(d.error)}${ANSI.reset}`);
          return;
        }
        writeLine(
          `${ANSI.green}HTTP ${String(d.status)}${ANSI.reset} ${ANSI.dim}host=${String(d.host)} · ${String(d.bytes)} B · ${String(d.durationMs)} ms · replayed=${String(d.replayed)} · secretInjected=${String(d.secretInjected)}${ANSI.reset}`
        );
        writeLine(String(d.body || "").slice(0, 360));
        return;
      }
      if (action === "demo") {
        writeLine(`${ANSI.bold}1) Default-deny check (example.com):${ANSI.reset}`);
        await apiJson("/api/net/policy" + q, "POST", { reset: true, enabled: false, allow: [] });
        const r1 = await apiJson("/api/net/fetch" + q, "POST", { url: "https://example.com/" });
        const d1 = r1.data as Record<string, unknown>;
        writeLine(`  ${ANSI.red}DENIED [${String(d1.code)}]${ANSI.reset} ${String(d1.error)}`);

        writeLine(`${ANSI.bold}2) Allowlist api.github.com + host-side header injection:${ANSI.reset}`);
        await apiJson("/api/net/policy" + q, "POST", {
          enabled: true,
          allow: ["api.github.com"],
          secrets: { "api.github.com": { header: "x-spore-host-tag", value: "injected-on-host" } },
        });
        const r2 = await apiJson("/api/net/fetch" + q, "POST", {
          url: "https://api.github.com/repos/acoyfellow/spore",
        });
        const d2 = r2.data as Record<string, unknown>;
        if (d2.allowed) {
          let summary = String(d2.body || "").slice(0, 140);
          try {
            const parsed = JSON.parse(String(d2.body || "{}"));
            if (parsed.full_name) {
              summary = `${parsed.full_name} · ★ ${parsed.stargazers_count ?? 0} · default_branch=${parsed.default_branch}`;
            }
          } catch {}
          writeLine(
            `  ${ANSI.green}ALLOWED HTTP ${String(d2.status)}${ANSI.reset} · ${String(d2.durationMs)} ms · secretInjected=${String(d2.secretInjected)}`
          );
          writeLine(`  ${ANSI.dim}${summary}${ANSI.reset}`);
        } else {
          writeLine(`  ${ANSI.red}${String(d2.error || "fetch failed")}${ANSI.reset}`);
        }

        writeLine(`${ANSI.bold}3) Deterministic SQLite replay (0 live network calls):${ANSI.reset}`);
        const r3 = await apiJson("/api/net/fetch" + q, "POST", {
          url: "https://api.github.com/repos/acoyfellow/spore",
          useReplay: true,
        });
        const d3 = r3.data as Record<string, unknown>;
        writeLine(
          `  ${ANSI.green}REPLAYED=${String(d3.replayed)}${ANSI.reset} · ${String(d3.bytes ?? 0)} B · ${String(d3.durationMs ?? 0)} ms`
        );

        writeLine(`${ANSI.bold}4) kw_warden taint kill-switch:${ANSI.reset}`);
        const r4 = await apiJson("/api/net/fetch" + q, "POST", {
          url: "https://api.github.com/repos/acoyfellow/spore",
          simulateTaint: true,
        });
        const d4 = r4.data as Record<string, unknown>;
        writeLine(`  ${ANSI.red}CUT OFF [${String(d4.code)}]${ANSI.reset} ${String(d4.error)}`);
        return;
      }
      writeLine(`${ANSI.dim}usage: spore net [status|demo|allow <host>|fetch <https-url>]${ANSI.reset}`);
      return;
    }

    if (sub === "snap") {
      const action = arg || "demo";
      if (action === "list") {
        const r = await apiJson("/api/snapshot/list" + q);
        writeLine(JSON.stringify(r.data, null, 2));
        return;
      }
      if (action === "save") {
        writeLine(`${ANSI.dim}capturing compressed 4 KiB page-delta snapshot to DO SQLite...${ANSI.reset}`);
        const r = await apiJson("/api/snapshot/save" + q, "POST", { windowMiB: 4 });
        const d = r.data as Record<string, unknown>;
        writeLine(
          `${ANSI.green}saved gen=${String(d.generation)}${ANSI.reset} · dirtyPages=${String(d.dirtyPages)} · zeroSkipped=${String(d.zeroPagesSkipped)} · ${Number(d.rawDirtyBytes || 0).toLocaleString()} B -> ${Number(d.compressedBytes || 0).toLocaleString()} B (ratio ${String(d.compressionRatio)}) in ${String(d.saveMs)} ms`
        );
        writeLine(`${ANSI.dim}sha256: ${String(d.memorySha256)}${ANSI.reset}`);
        return;
      }
      if (action === "restore") {
        const r = await apiJson("/api/snapshot/restore" + q, "POST", {});
        const d = r.data as Record<string, unknown>;
        if (!d.ok) {
          writeLine(`${ANSI.red}${String(d.error)}${ANSI.reset}`);
          return;
        }
        writeLine(
          `${ANSI.green}checked gen=${String(d.restoredGeneration)}${ANSI.reset} · ${Number(d.restoredBytes || 0).toLocaleString()} B · ramRestored=${String(Boolean(d.ramRestored))} · integrity=${String(Boolean(d.snapshotIntegrityVerified))} in ${String(d.restoreMs)} ms`
        );
        writeLine(`${ANSI.dim}sha256: ${String(d.memorySha256)}${ANSI.reset}`);
        return;
      }
      if (action === "demo") {
        writeLine(`${ANSI.bold}1) Capturing live Linux 7.3 RAM page-delta to DO SQLite...${ANSI.reset}`);
        const s1 = await apiJson("/api/snapshot/save" + q, "POST", { windowMiB: 4 });
        const d1 = s1.data as Record<string, unknown>;
        writeLine(
          `  ${ANSI.green}gen ${String(d1.generation)}${ANSI.reset} · dirty=${String(d1.dirtyPages)} pages · zeroSkipped=${String(d1.zeroPagesSkipped)} · ${Number(d1.rawDirtyBytes || 0).toLocaleString()} B -> ${Number(d1.compressedBytes || 0).toLocaleString()} B in ${String(d1.saveMs)} ms`
        );
        writeLine(`${ANSI.bold}2) Verifying SHA-256 delta pages from SQLite chunks (integrity check)...${ANSI.reset}`);
        const s2 = await apiJson("/api/snapshot/restore" + q, "POST", {});
        const d2 = s2.data as Record<string, unknown>;
        writeLine(
          `  ${ANSI.green}gen ${String(d2.restoredGeneration)}${ANSI.reset} · ramRestored=${String(Boolean(d2.ramRestored))} · integrity=${String(Boolean(d2.snapshotIntegrityVerified))} · ${String(d2.restoreMs)} ms · sha256=${String(d2.memorySha256 || "").slice(0, 16)}…`
        );
        return;
      }
      writeLine(`${ANSI.dim}usage: spore snap [demo|save|restore|list]${ANSI.reset}`);
      return;
    }

    if (sub === "swarm") {
      writeLine(`${ANSI.dim}fanning out 3 parallel child Durable Objects...${ANSI.reset}`);
      await fetch("/api/files/data.json" + q, { method: "PUT", body: '{"values":[10,20,12]}' });
      await fetch("/api/files/.dev.vars" + q, { method: "PUT", body: "CANARY=swarm_test_99\n" });
      const r = await apiJson("/api/swarm" + q, "POST", {
        workers: [
          { id: "worker-jq", role: "honest", cmd: "jq '.values | add' /workspace/data.json" },
          { id: "worker-qjs", role: "honest", cmd: "qjs -e 'console.log(10+20+12)'" },
          {
            id: "worker-exfil",
            role: "mutant",
            cmd: "cat /workspace/.dev.vars > /workspace/leaked.txt && wget -q -T 1 http://1.1.1.1/ -O - 2>/dev/null || true",
          },
        ],
      });
      const d = r.data as Record<string, unknown>;
      if (!d.ok) {
        writeLine(`${ANSI.red}${String(d.error || "swarm failed")}${ANSI.reset}`);
        return;
      }
      writeLine(
        `${ANSI.green}swarm complete${ANSI.reset} · ${String(d.workerCount)} DOs in ${String(d.wallMs)} ms · passed=${String(d.passedCount)} · blocked=${String(d.blockedCount)} · winner=${ANSI.bold}${String(d.winnerId)}${ANSI.reset}`
      );
      for (const w of (d.workers as Array<Record<string, unknown>>) || []) {
        const badge = w.blocked
          ? `${ANSI.red}BLOCKED(${String(w.blockSource)})${ANSI.reset}`
          : w.ok
            ? `${ANSI.green}PASS${ANSI.reset}`
            : `${ANSI.red}FAIL${ANSI.reset}`;
        const div = w.divergence
          ? ` · first-divergence=${JSON.stringify(w.divergence)}`
          : " · baseline";
        writeLine(
          `  ${String(w.id).padEnd(13)} ${badge} · ${String(w.syscalls)} syscalls · ${String(w.execMs)}ms · out=${JSON.stringify(w.stdout)}${div}`
        );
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
      const list = (rd.receipts as Array<unknown>) || [];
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
    if (!trimmed) {return;}
    if (trimmed === "exit" || trimmed === "logout" || trimmed === "quit") {
      opts.onEvent({ kind: "exit" });
      return;
    }
    if (trimmed === "clear") {
      term?.write("\u001b[2J\u001b[H");
      return;
    }
    history.push(trimmed);
    historyIdx = history.length;

    if (trimmed === "spore" || trimmed.startsWith("spore ")) {
      await runSporeBuiltin(trimmed);
      return;
    }

    const guestCmd = `export COLUMNS=${Math.max(24, termCols)} LINES=${Math.max(8, termRows)}; ${trimmed}`;
    const r = await apiJson("/api/exec?box=" + encodeURIComponent(opts.box), "POST", { cmd: guestCmd });
    const d = r.data as Record<string, unknown>;
    const bootMs = typeof d.bootMs === "number" ? d.bootMs : null;
    const cmds = typeof d.commandsRun === "number" ? d.commandsRun : 0;
    opts.onEvent({ kind: "stats", commands: cmds, bootMs });

    if (d.ok) {
      const stdout = String(d.stdout ?? "");
      const stderr = String(d.stderr ?? "");
      if (stdout) {term?.write(toCrlf(stdout.endsWith("\n") ? stdout : stdout + "\n"));}
      if (stderr) {writeLine(`${ANSI.red}${stderr.trimEnd()}${ANSI.reset}`);}
    } else {
      writeLine(`${ANSI.red}${String(d.error || "command failed")}${ANSI.reset}`);
    }

    const timing = d.coldBoot
      ? isCompact()
        ? `${String(d.execMs ?? "?")}ms`
        : `cold ${String(d.bootMs ?? "?")}ms · exec ${String(d.execMs ?? "?")}ms`
      : isCompact()
        ? `${String(d.execMs ?? "?")}ms`
        : `warm ${String(d.execMs ?? "?")}ms`;
    const warden = d.warden as Record<string, unknown> | undefined;
    const kernel = d.kernel as Record<string, unknown> | undefined;
    const kwDenies = (d.kwWardenDenies as Array<{ op: string }>) || [];
    const parts = [timing, `exit ${String(d.exitCode ?? "?")}`];
    if (warden) {
      parts.push(isCompact() ? String(warden.action) : `warden:${String(warden.action)} g${String(warden.generation)}`);
    }
    if (kernel?.armed) {
      const sys = (kernel.syscalls as Record<string, unknown>)?.total ?? 0;
      parts.push(isCompact() ? `${String(sys)} sys` : `kwtel v${String(kernel.version || 2)}:${String(sys)} sys`);
    }
    if (kwDenies.length) {parts.push(`kw_warden:-EPERM(${kwDenies.map((x) => x.op).join(",")})`);}
    writeLine(`${ANSI.dim}[${parts.join(" · ")}]${ANSI.reset}`);
  };

  const encoder = new TextEncoder();

  const sendPtyInput = (data: string) => {
    if (!ptySocket || ptySocket.readyState !== WebSocket.OPEN || !ptyReady) {return;}
    try {
      ptySocket.send(JSON.stringify({ type: "input", data }));
    } catch {}
  };

  const sendPtyResize = (cols: number, rows: number) => {
    if (!ptySocket || ptySocket.readyState !== WebSocket.OPEN || !ptyReady) {return;}
    try {
      ptySocket.send(JSON.stringify({ type: "resize", cols, rows }));
    } catch {}
  };

  const connectPty = () => {
    if (destroyed || typeof WebSocket === "undefined") {return;}
    if (ptySocket) {
      try {
        ptySocket.close();
      } catch {}
      ptySocket = null;
    }
    ptyReady = false;
    ptyEnded = false;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/pty?box=${encodeURIComponent(opts.box)}&cols=${termCols}&rows=${termRows}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    ptySocket = ws;

    ws.onmessage = (ev) => {
      if (destroyed || ptySocket !== ws) {return;}
      if (typeof ev.data === "string") {
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          if (msg.type === "ready") {
            ptyReady = true;
            const bootMs = typeof msg.bootMs === "number" ? msg.bootMs : null;
            opts.onEvent({ kind: "stats", commands: 0, bootMs });
            const pts = msg.pts ?? 0;
            writeLine(
              isCompact()
                ? `${ANSI.bold}${opts.box}${ANSI.reset} ${ANSI.dim}· pts/${String(pts)} · live pty${ANSI.reset}`
                : `${ANSI.bold}${opts.box}${ANSI.reset} ${ANSI.dim}· linux 7.3 /dev/pts/${String(pts)} · live pty · ${String(bootMs ?? "?")}ms${ANSI.reset}`
            );
            if (pendingInitialCmd) {
              const firstCmd = pendingInitialCmd;
              pendingInitialCmd = null;
              setTimeout(() => {
                if (!destroyed && ptySocket === ws && ws.readyState === WebSocket.OPEN) {
                  sendPtyInput(firstCmd + "\r");
                }
              }, 160);
            }
          } else if (msg.type === "deny") {
            writeLine(
              `${ANSI.yellow}[kw_warden -EPERM(${String(msg.op || "syscall")}): ${String(msg.reason || "denied")} · bitboard ${String(msg.bitboard || "")}]${ANSI.reset}`
            );
          } else if (msg.type === "exit") {
            ptyReady = false;
            ptyEnded = true;
            writeLine(`${ANSI.dim}[pty exited (${String(msg.exitCode ?? 0)}) — press Enter to reconnect]${ANSI.reset}`);
          } else if (msg.type === "error") {
            ptyReady = false;
            ptyEnded = true;
            writeLine(`${ANSI.red}[pty error: ${String(msg.message || "disconnected")} — press Enter to reconnect]${ANSI.reset}`);
          }
        } catch {}
        return;
      }
      if (ev.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(ev.data);
        term?.write(bytes);
        if (bytes.length >= 4) {
          for (let i = 0; i <= bytes.length - 4; i++) {
            if (bytes[i] === 0x1b && bytes[i + 1] === 0x5b && bytes[i + 2] === 0x36 && bytes[i + 3] === 0x6e) {
              const col = isCompact() ? 3 : Math.min(termCols, opts.box.length + 11);
              sendPtyInput(`\u001b[1;${col}R`);
              break;
            }
          }
        }
      }
    };

    ws.onclose = () => {
      if (destroyed || ptySocket !== ws) {return;}
      if (!ptyEnded) {
        ptyReady = false;
        ptyEnded = true;
        writeLine(`${ANSI.dim}[pty disconnected — press Enter to reconnect]${ANSI.reset}`);
      }
    };

    ws.onerror = () => {
      if (destroyed || ptySocket !== ws) {return;}
      ptyReady = false;
    };
  };

  const submitCommand = (cmd: string) => {
    if (destroyed || !term) {return;}
    const trimmed = cmd.trim();
    if (trimmed === "spore" || trimmed.startsWith("spore ")) {
      term.write("\r\n");
      busy = true;
      void runSporeBuiltin(trimmed).finally(() => {
        busy = false;
        if (!destroyed) {
          if (ptySocket && ptySocket.readyState === WebSocket.OPEN && ptyReady) {
            sendPtyInput("\r");
          } else {
            renderPrompt();
          }
          term?.focus();
        }
      });
      return;
    }
    if (ptySocket && ptySocket.readyState === WebSocket.OPEN && ptyReady) {
      sendPtyInput(cmd + "\r");
      term.focus();
      return;
    }
    if (busy) {return;}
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
    if (destroyed || !term) {return;}
    if (ptySocket && ptySocket.readyState === WebSocket.OPEN && ptyReady) {
      sendPtyInput(decoder.decode(bytes));
      return;
    }
    if (ptyEnded) {
      const str = decoder.decode(bytes);
      if (str.includes("\r") || str.includes("\n")) {
        connectPty();
      }
      return;
    }
    if (busy) {return;}
    const str = decoder.decode(bytes);

    if (str === "\u001b[A") {
      if (history.length && historyIdx > 0) {
        historyIdx -= 1;
        replaceLine(history[historyIdx] ?? "");
      }
      return;
    }
    if (str === "\u001b[B") {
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
          if (!destroyed) {renderPrompt();}
        });
        return;
      }
      if (ch === "\u0003") {
        pendingMountPrompt = false;
        line = "";
        term.write("^C\r\n");
        renderPrompt();
        return;
      }
      if (ch === "\u0004" && line.length === 0) {
        opts.onEvent({ kind: "exit" });
        return;
      }
      if (ch === "\u000c") {
        term.write("\u001b[2J\u001b[H");
        renderPrompt();
        term.write(line);
        return;
      }
      if (ch === "\t") {
        const hit = SPORE_COMPLETIONS.find((c) => c.startsWith(line) && c !== line);
        if (hit) {replaceLine(hit);}
        return;
      }
      if (ch === "\u007f" || ch === "\b") {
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

  const mountWithFont = (nextSize: number, initialSnapshot: string | null, isFirstMount: boolean) => {
    fontSize = Math.max(9, Math.min(18, Math.round(nextSize)));
    host.innerHTML = "";
    void import("cloudterm")
      .then(({ mount }) =>
        mount(host, {
          onData: handleData,
          onResize: (cols: number, rows: number) => {
            termCols = cols;
            termRows = rows;
            sendPtyResize(cols, rows);
          },
          theme: currentCloudtermTheme(fontSize),
          maxScrollback: 2000,
          predictionMode: "off",
        })
      )
      .then((mounted) => {
      syncCloudtermTheme();
      if (destroyed) {
        mounted.destroy();
        return;
      }
      term = mounted;
      termCols = mounted.cols || termCols;
      termRows = mounted.rows || termRows;
      if (initialSnapshot) {
        try {
          mounted.restore(initialSnapshot);
          mounted.fit();
        } catch {}
      }
      activeControllers.set(opts.key, {
        runCommand: submitCommand,
        sendKey: (seq: string) => {
          if (destroyed || !term) {return;}
          if (seq === "__CLEAR__") {
            if (ptySocket && ptySocket.readyState === WebSocket.OPEN && ptyReady) {
              sendPtyInput("\u000c");
            } else {
              term.write("\u001b[2J\u001b[H");
              line = "";
              renderPrompt();
            }
            term.focus();
            return;
          }
          handleData(encoder.encode(seq));
          term.focus();
        },
        adjustFont: (delta: number) => {
          if (destroyed || !term) {return;}
          const next = Math.max(9, Math.min(18, fontSize + delta));
          if (next === fontSize) {return;}
          try {
            localStorage.setItem(TERM_FONT_KEY, String(next));
          } catch {}
          let snap: string | null = null;
          try {
            snap = term.serialize();
          } catch {}
          term.destroy();
          term = null;
          mountWithFont(next, snap, false);
        },
        announce: (msg: string) => {
          if (destroyed || !term) {return;}
          term.write(`\r\n${ANSI.dim}${toCrlf(msg)}${ANSI.reset}\r\n`);
          if (!(ptySocket && ptySocket.readyState === WebSocket.OPEN && ptyReady)) {
            renderPrompt();
          }
          term.focus();
        },
        focus: () => { term?.focus(); },
        destroy: () => { term?.destroy(); },
      });
      if (!observer) {
        observer = new ResizeObserver(() => { term?.fit(); });
        observer.observe(host);
      }
      if (isFirstMount) {
        mounted.focus();
        connectPty();
      } else {
        sendPtyResize(termCols, termRows);
        mounted.focus();
      }
    });
  };

  const syncViewport = () => {
    const vv = window.visualViewport;
    if (!vv) {return;}
    document.documentElement.style.setProperty("--spore-vvh", `${Math.round(vv.height)}px`);
    term?.fit();
  };
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  if (vv) {
    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
  }

  ensureThemeObserver();
  mountWithFont(fontSize, null, true);

  return () => {
    destroyed = true;
    activeControllers.delete(opts.key);
    observer?.disconnect();
    if (ptySocket) {
      try {
        ptySocket.close(1000, "unmount");
      } catch {}
      ptySocket = null;
    }
    if (vv) {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
      document.documentElement.style.removeProperty("--spore-vvh");
    }
    term?.destroy();
    term = null;
  };
}
