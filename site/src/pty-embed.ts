import type { Terminal } from 'cloudterm';
import { syncCloudtermTheme } from "./term";

export interface EmbeddedPtyEvent {
  readonly kind: "ready" | "peers" | "exit" | "error";
  readonly bootMs?: number | null;
  readonly pts?: number;
  readonly peers?: number;
  readonly message?: string;
}

interface EmbeddedHandle {
  sendInput: (data: string) => void;
  serialize: () => string | null;
  restore: (snap: string) => void;
  disconnect: (notice?: string) => void;
  focus: () => void;
  destroy: () => void;
}

const embeddedHandles = new Map<string, EmbeddedHandle>();

export function sendEmbeddedPtyInput(id: string, data: string): void {
  embeddedHandles.get(id)?.sendInput(data);
}

export function serializeEmbeddedPty(id: string): string | null {
  return embeddedHandles.get(id)?.serialize() ?? null;
}

export function restoreEmbeddedPty(id: string, snap: string): void {
  embeddedHandles.get(id)?.restore(snap);
}

export function disconnectEmbeddedPty(id: string, notice?: string): void {
  embeddedHandles.get(id)?.disconnect(notice);
}

export function attachEmbeddedPty(
  host: HTMLElement,
  opts: {
    id: string;
    box: string;
    owner?: string;
    session?: string | null;
    initialCmd?: string | null;
    restoreSnapshot?: string | null;
    onEvent?: (ev: EmbeddedPtyEvent) => void;
  }
): () => void {
  let destroyed = false;
  let term: Terminal | null = null;
  let observer: ResizeObserver | null = null;
  let ws: WebSocket | null = null;
  let ready = false;
  let cols = typeof window !== "undefined" && window.innerWidth < 640 ? 48 : 68;
  let rows = 16;
  const decoder = new TextDecoder();

  const sendInput = (data: string) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !ready) {return;}
    try {
      ws.send(JSON.stringify({ type: "input", data }));
    } catch {}
  };

  const sendResize = (c: number, r: number) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !ready) {return;}
    try {
      ws.send(JSON.stringify({ type: "resize", cols: c, rows: r }));
    } catch {}
  };

  const connect = () => {
    if (destroyed || typeof WebSocket === "undefined") {return;}
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams({
      box: opts.box,
      cols: String(cols),
      rows: String(rows),
    });
    if (opts.owner) {params.set("owner",opts.owner);}
    if (opts.session) {params.set("session", opts.session);}
    const sock = new WebSocket(`${proto}//${location.host}/ws/pty?${params.toString()}`);
    sock.binaryType = "arraybuffer";
    ws = sock;
    ready = false;

    sock.onmessage = (ev) => {
      if (destroyed || ws !== sock) {return;}
      if (typeof ev.data === "string") {
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          if (msg.type === "ready") {
            ready = true;
            const bootMs = typeof msg.bootMs === "number" ? msg.bootMs : null;
            const pts = typeof msg.pts === "number" ? msg.pts : 0;
            const peers = typeof msg.peers === "number" ? msg.peers : 1;
            opts.onEvent?.({ kind: "ready", bootMs, pts, peers });
            if (opts.initialCmd && opts.initialCmd.trim()) {
              const cmd = opts.initialCmd.trim();
              setTimeout(() => {
                if (!destroyed && ws === sock && sock.readyState === WebSocket.OPEN) {
                  sendInput(cmd + "\r");
                }
              }, 220);
            }
          } else if (msg.type === "peers") {
            opts.onEvent?.({ kind: "peers", peers: Number(msg.count || 1) });
          } else if (msg.type === "deny") {
            term?.write(
              `\r\n\u001b[33m[kw_warden -EPERM(${String(msg.op || "syscall")}): ${String(msg.reason || "denied")} · ${String(msg.bitboard || "")}]\u001b[0m\r\n`
            );
          } else if (msg.type === "exit") {
            ready = false;
            opts.onEvent?.({ kind: "exit" });
          } else if (msg.type === "error") {
            ready = false;
            opts.onEvent?.({ kind: "error", message: String(msg.message || "error") });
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
              const col = cols < 60 ? 3 : Math.min(cols, opts.box.length + 11);
              sendInput(`\u001b[1;${col}R`);
              break;
            }
          }
        }
      }
    };

    sock.onclose = () => {
      if (destroyed || ws !== sock) {return;}
      ready = false;
    };
  };

  host.innerHTML = "";
  const fontSize = typeof window !== "undefined" && window.innerWidth < 640 ? 10 : 12;
  void import("cloudterm")
    .then(({ mount }) =>
      mount(host, {
        onData: (bytes: Uint8Array) => {
          if (destroyed) {return;}
          sendInput(decoder.decode(bytes));
        },
        onResize: (c: number, r: number) => {
          cols = c;
          rows = r;
          sendResize(c, r);
        },
        theme: {
          fontFamily: '"Obel Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize,
        },
        maxScrollback: 1000,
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
    cols = mounted.cols || cols;
    rows = mounted.rows || rows;
    if (opts.restoreSnapshot) {
      try {
        mounted.restore(opts.restoreSnapshot);
        mounted.fit();
      } catch {}
    }
    observer = new ResizeObserver(() => { mounted.fit(); });
    observer.observe(host);
    embeddedHandles.set(opts.id, {
      sendInput: (data: string) => {
        sendInput(data);
        mounted.focus();
      },
      serialize: () => {
        try {
          return String(mounted.serialize());
        } catch {
          return null;
        }
      },
      restore: (snap: string) => {
        try {
          mounted.restore(snap);
          mounted.fit();
        } catch {}
      },
      disconnect: (notice?: string) => {
        ready = false;
        if (ws) {
          try {
            ws.close(1000, "hibernated");
          } catch {}
          ws = null;
        }
        if (notice) {mounted.write(`\r\n\x1b[2m${notice}\x1b[0m\r\n`);}
      },
      focus: () => { mounted.focus(); },
      destroy: () => { mounted.destroy(); },
    });
    connect();
  });

  return () => {
    destroyed = true;
    embeddedHandles.delete(opts.id);
    observer?.disconnect();
    if (ws) {
      try {
        ws.close(1000, "unmount");
      } catch {}
      ws = null;
    }
    term?.destroy();
    term = null;
  };
}
