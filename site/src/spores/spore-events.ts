export interface SporeLiveEvent {
  readonly type: "connected" | "disconnected" | "files_changed" | "git_pushed" | "branch_changed" | "repo_updated" | "step_changed" | "snapshot_changed" | "policy_changed" | "pong";
  readonly box: string;
  readonly path?: string;
  readonly step?: number;
  readonly files?: number;
  readonly ts?: string;
}

export function attachSporeEventsSocket(
  box: string, owner: string,
  onEvent: (event: SporeLiveEvent) => void,
  scope: "repo" | "owner" | "global" = "repo"
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  if (scope === "repo" && !box) {
    return () => {};
  }
  if (scope === "owner" && !owner) {
    return () => {};
  }
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let attempt = 0;

  const clearTimers = () => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const connect = () => {
    if (closed) {return;}
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams();
    if (scope !== "repo") {
      params.set("scope", scope);
    }
    if (box && scope === "repo") {params.set("box", box);}
    if (owner) {params.set("owner", owner);}
    const url = `${proto}//${window.location.host}/ws/events?${params}`;
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }
    ws.addEventListener("open", () => {
      attempt = 0;
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: "ping" }));
          } catch {
            void 0;
          }
        }
      }, 25_000);
    });
    ws.addEventListener("message", (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data || "")) as Record<string, unknown>;
        const type = String(parsed.type || "") as SporeLiveEvent["type"];
        if (!type || type === "pong") {return;}
        onEvent({
          type,
          box: String(parsed.box || box),
          path: typeof parsed.path === "string" ? parsed.path : undefined,
          step: typeof parsed.step === "number" ? parsed.step : undefined,
          files: typeof parsed.files === "number" ? parsed.files : undefined,
          ts: typeof parsed.ts === "string" ? parsed.ts : undefined,
        });
      } catch {
        void 0;
      }
    });
    ws.addEventListener("close", () => {
      clearTimers();
      if (!closed) {
        onEvent({ type: "disconnected", box });
        scheduleReconnect();
      }
    });
    ws.addEventListener("error", () => {
      try {
        ws?.close();
      } catch {
        void 0;
      }
    });
  };

  const scheduleReconnect = () => {
    if (closed) {return;}
    attempt = Math.min(attempt + 1, 6);
    const delayMs = Math.min(10_000, 400 * 2 ** attempt);
    retryTimer = setTimeout(connect, delayMs);
  };

  connect();

  return () => {
    closed = true;
    clearTimers();
    try {
      ws?.close();
    } catch {
      void 0;
    }
    ws = null;
  };
}
