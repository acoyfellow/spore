export const MAX_EVENT_CLIENTS = 64;

export class BoxEventsHub {
  constructor() {
    this.clients = new Set();
  }

  get size() {
    return this.clients.size;
  }

  attach(ws, initialPayload = {}) {
    if (!ws || typeof ws.send !== "function") {return false;}
    if (typeof ws.readyState === "number" && ws.readyState > 1) {return false;}
    if (this.clients.size >= MAX_EVENT_CLIENTS) {
      const oldest = this.clients.values().next().value;
      if (oldest) {this.clients.delete(oldest);}
    }
    this.clients.add(ws);
    const cleanup = () => {
      this.clients.delete(ws);
    };
    if (typeof ws.addEventListener === "function") {
      ws.addEventListener("close", cleanup);
      ws.addEventListener("error", cleanup);
      ws.addEventListener("message", (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data || ""));
          if (parsed?.type === "ping") {
            ws.send(JSON.stringify({ type: "pong", ts: new Date().toISOString() }));
          }
        } catch {
          return;
        }
      });
    }
    try {
      ws.send(
        JSON.stringify({
          type: "connected",
          ts: new Date().toISOString(),
          ...initialPayload,
        })
      );
    } catch {
      this.clients.delete(ws);
      return false;
    }
    return true;
  }

  broadcast(event) {
    if (!event || typeof event !== "object") {return { sent: 0, pruned: 0 };}
    const frame = JSON.stringify({
      ts: new Date().toISOString(),
      ...event,
    });
    let sent = 0;
    let pruned = 0;
    for (const ws of [...this.clients]) {
      if (typeof ws.readyState === "number" && ws.readyState > 1) {
        this.clients.delete(ws);
        pruned += 1;
        continue;
      }
      try {
        ws.send(frame);
        sent += 1;
      } catch {
        this.clients.delete(ws);
        pruned += 1;
      }
    }
    return { sent, pruned };
  }
}
