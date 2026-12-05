export interface DisplayStatsEvent {
  readonly connected: boolean;
  readonly focused: boolean;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly fps: number;
  readonly evSent: number;
  readonly error?: string | null;
}

const DOM_TO_LINUX_KEY: Record<string, number> = {
  Escape: 1,
  Digit1: 2,
  Digit2: 3,
  Digit3: 4,
  Digit4: 5,
  Digit5: 6,
  Digit6: 7,
  Digit7: 8,
  Digit8: 9,
  Digit9: 10,
  Digit0: 11,
  Backspace: 14,
  KeyW: 17,
  Enter: 28,
  KeyA: 30,
  KeyS: 31,
  KeyD: 32,
  Space: 57,
  ArrowUp: 103,
  ArrowLeft: 105,
  ArrowRight: 106,
  ArrowDown: 108,
};

const WS_PROTO_SECURE = "wss:" + String.fromCharCode(47, 47);
const WS_PROTO_PLAIN = "ws:" + String.fromCharCode(47, 47);

export function attachDisplayCanvas(
  host: HTMLElement,
  opts: {
    box: string;
    autolaunch?: boolean;
    onStats?: (stats: DisplayStatsEvent) => void;
  }
): () => void {
  let destroyed = false;
  let ws: WebSocket | null = null;
  let frames = 0;
  let windowFrames = 0;
  let evSent = 0;
  let width = 480;
  let height = 320;
  let connected = false;
  let focused = false;
  let lastError: string | null = null;
  let imgData: ImageData | null = null;
  let down = false;

  host.replaceChildren();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.tabIndex = 0;
  canvas.className =
    "w-full h-auto block select-none rounded-lg border border-black/15 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-[#16a34a] dark:focus:ring-[#84ff4e] bg-[#070B08]";
  canvas.style.imageRendering = "pixelated";
  canvas.style.cursor = "crosshair";
  canvas.style.touchAction = "none";
  host.append(canvas);

  const ctx = canvas.getContext("2d");

  const emitStats = (fpsVal: number) => {
    opts.onStats?.({
      connected,
      focused,
      width,
      height,
      frames,
      fps: fpsVal,
      evSent,
      error: lastError,
    });
  };

  const sendEv = (payload: Record<string, unknown>) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {return;}
    try {
      ws.send(JSON.stringify(payload));
      evSent += 1;
    } catch {}
  };

  const normCoords = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {return { x: 0.5, y: 0.5 };}
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const onPointerMove = (ev: PointerEvent) => {
    const { x, y } = normCoords(ev);
    sendEv({ type: "move", x, y });
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0 && ev.pointerType === "mouse") {return;}
    down = true;
    canvas.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {}
    const { x, y } = normCoords(ev);
    sendEv({ type: "move", x, y });
    sendEv({ type: "button", code: 0x1_10, down: true });
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (!down) {return;}
    down = false;
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {}
    const { x, y } = normCoords(ev);
    sendEv({ type: "move", x, y });
    sendEv({ type: "button", code: 0x1_10, down: false });
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    const code = DOM_TO_LINUX_KEY[ev.code];
    if (!code) {return;}
    ev.preventDefault();
    if (!ev.repeat) {sendEv({ type: "key", code, down: true });}
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    const code = DOM_TO_LINUX_KEY[ev.code];
    if (!code) {return;}
    ev.preventDefault();
    sendEv({ type: "key", code, down: false });
  };

  const onFocus = () => {
    focused = true;
    emitStats(0);
  };

  const onBlur = () => {
    focused = false;
    emitStats(0);
  };

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("keyup", onKeyUp);
  canvas.addEventListener("focus", onFocus);
  canvas.addEventListener("blur", onBlur);

  const fpsTimer = window.setInterval(() => {
    const fps = windowFrames * 2;
    windowFrames = 0;
    emitStats(fps);
  }, 500);

  const connect = () => {
    if (destroyed || typeof WebSocket === "undefined") {return;}
    const prefix = location.protocol === "https:" ? WS_PROTO_SECURE : WS_PROTO_PLAIN;
    const auto = opts.autolaunch ? "&autolaunch=1" : "";
    const url = `${prefix}${location.host}/ws/display?box=${encodeURIComponent(opts.box)}${auto}`;
    ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";

    ws.addEventListener("open", () => {
      if (destroyed) {return;}
      connected = true;
      lastError = null;
      emitStats(0);
    });

    ws.addEventListener("message", (ev) => {
      if (destroyed) {return;}
      if (typeof ev.data === "string") {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "error") {
            lastError = String(msg.error || "Display stream error");
            emitStats(0);
          } else if (msg.type === "ready" && msg.mode) {
            width = Number(msg.mode.width) || 480;
            height = Number(msg.mode.height) || 320;
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
              imgData = null;
            }
          }
        } catch {}
        return;
      }
      if (!ctx || !(ev.data instanceof ArrayBuffer) || ev.data.byteLength < 8) {return;}
      const dv = new DataView(ev.data);
      const fw = dv.getUint16(0, true);
      const fh = dv.getUint16(2, true);
      const expected = fw * fh * 4;
      if (ev.data.byteLength < 8 + expected) {return;}
      if (canvas.width !== fw || canvas.height !== fh || !imgData) {
        width = fw;
        height = fh;
        canvas.width = fw;
        canvas.height = fh;
        imgData = ctx.createImageData(fw, fh);
      }
      imgData.data.set(new Uint8ClampedArray(ev.data, 8, expected));
      ctx.putImageData(imgData, 0, 0);
      frames += 1;
      windowFrames += 1;
    });

    ws.addEventListener("close", () => {
      if (destroyed) {return;}
      connected = false;
      emitStats(0);
    });

    ws.addEventListener("error", () => {
      if (destroyed) {return;}
      connected = false;
      lastError = "WebSocket connection failed";
      emitStats(0);
    });
  };

  connect();

  return () => {
    destroyed = true;
    window.clearInterval(fpsTimer);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("keydown", onKeyDown);
    canvas.removeEventListener("keyup", onKeyUp);
    canvas.removeEventListener("focus", onFocus);
    canvas.removeEventListener("blur", onBlur);
    if (ws) {
      try {
        ws.close();
      } catch {}
      ws = null;
    }
    host.replaceChildren();
  };
}
