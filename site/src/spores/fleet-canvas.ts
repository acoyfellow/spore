import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

export interface FleetNodeItem {
  readonly id: string;
  readonly name: string;
  readonly owner: string;
  readonly href: string;
  readonly runtime: string;
  readonly stars: number;
}

type RendererKind = "webgpu" | "canvas2d" | "dom-fallback";

interface GpuNavigatorLike {
  readonly gpu?: {
    requestAdapter?: () => Promise<object | null>;
  };
}

export function detectFleetRendererSupport(nav: GpuNavigatorLike | undefined): RendererKind {
  if (nav && nav.gpu && typeof nav.gpu.requestAdapter === "function") {
    return "webgpu";
  }
  if (typeof document !== "undefined") {
    return "canvas2d";
  }
  return "dom-fallback";
}

function drawCanvas2dFleet(canvas: HTMLCanvasElement, items: ReadonlyArray<FleetNodeItem>) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {return false;}
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(320, canvas.clientWidth || 720);
  const h = 220;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#090f0b";
  ctx.fillRect(0, 0, w, h);

  const cols = Math.max(3, Math.min(10, Math.ceil(Math.sqrt(items.length || 1) * 1.8)));
  const cellW = w / cols;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const cellH = h / Math.max(2, rows);

  items.slice(0, 60).forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = col * cellW + cellW * 0.5;
    const cy = row * cellH + cellH * 0.5;
    const r = Math.min(16, Math.max(6, 7 + Math.min(8, item.stars)));

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = item.owner === "spore" ? "#4ade80" : "#38bdf8";
    ctx.fill();

    ctx.fillStyle = "#dcfce7";
    ctx.font = "10px monospace";
    ctx.textAlign = "center";
    ctx.fillText(item.name.slice(0, 12), cx, Math.min(h - 6, cy + r + 11));
  });
  return true;
}

export const FleetCanvasToggleMount = Mount.make(
  "FleetCanvasToggleMount",
  {
    args: {
      itemsJson: Schema.String,
    },
  },
  (host: HTMLElement, args: { readonly itemsJson: string }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let disposed = false;
        let open = false;
        let renderer: RendererKind = "dom-fallback";
        let items: ReadonlyArray<FleetNodeItem> = [];
        try {
          const parsed = JSON.parse(args.itemsJson || "[]");
          if (Array.isArray(parsed)) {items = parsed;}
        } catch {
          items = [];
        }

        const initSurface = async (canvas: HTMLCanvasElement, badge: HTMLElement) => {
          const nav = typeof navigator !== "undefined" ? (navigator as unknown as GpuNavigatorLike) : undefined;
          let active: RendererKind = "dom-fallback";
          if (nav?.gpu?.requestAdapter) {
            try {
              const adapter = await nav.gpu.requestAdapter();
              if (adapter) {
                active = "webgpu";
              }
            } catch {
              active = "dom-fallback";
            }
          }
          const drew2d = drawCanvas2dFleet(canvas, items);
          if (active !== "webgpu") {
            active = drew2d ? "canvas2d" : "dom-fallback";
          }
          if (disposed) {return;}
          renderer = active;
          canvas.setAttribute("data-renderer", renderer);
          badge.textContent =
            renderer === "webgpu"
              ? "gpucanvas · WebGPU ready"
              : renderer === "canvas2d"
                ? "gpucanvas · Canvas2D + DOM fallback"
                : "DOM fallback";
        };

        const render = () => {
          if (disposed) {return;}
          host.textContent = "";

          const wrapper = document.createElement("div");
          wrapper.className = "flex flex-col gap-3";

          const bar = document.createElement("div");
          bar.className = "flex items-center justify-between gap-2";
          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.id = "btn-explore-fleet-toggle";
          toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
          toggleBtn.className = open
            ? "sp-btn sp-btn-primary sp-btn-xs font-mono"
            : "sp-btn sp-btn-secondary sp-btn-xs font-mono";
          toggleBtn.textContent = open ? "Hide Fleet Map (gpucanvas)" : "Fleet Map (gpucanvas)";
          toggleBtn.onclick = () => {
            open = !open;
            render();
          };
          bar.append(toggleBtn);
          wrapper.append(bar);

          if (open) {
            const panel = document.createElement("section");
            panel.id = "spore-fleet-gpucanvas-panel";
            panel.setAttribute("aria-label", "Fleet map progressive canvas with DOM fallback");
            panel.className =
              "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-3 flex flex-col gap-3";

            const head = document.createElement("div");
            head.className = "flex items-center justify-between gap-2 text-xs font-mono";
            const title = document.createElement("span");
            title.className = "font-semibold text-[var(--sp-text)]";
            title.textContent = "Spore Fleet Topology (" + items.length + " boxes)";
            const badge = document.createElement("span");
            badge.id = "fleet-renderer-badge";
            badge.className = "px-2 py-0.5 rounded bg-[var(--sp-recessed)] text-[var(--sp-text-muted)] text-[11px]";
            badge.textContent = "Detecting gpucanvas…";
            head.append(title, badge);
            panel.append(head);

            const canvas = document.createElement("canvas");
            canvas.id = "spore-fleet-gpucanvas";
            canvas.className = "gpucanvas w-full h-[220px] rounded-lg border border-[var(--sp-hairline)]";
            canvas.setAttribute("data-renderer", renderer);
            canvas.setAttribute("aria-label", "Spore fleet hardware canvas");
            panel.append(canvas);

            const domFallback = document.createElement("div");
            domFallback.setAttribute("data-fleet-dom-fallback", "1");
            domFallback.className = "grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-1.5";
            for (const item of items.slice(0, 24)) {
              const link = document.createElement("a");
              link.href = item.href;
              link.className =
                "px-2 py-1.5 rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-base)] hover:border-[var(--sp-accent-border)] text-[11px] font-mono text-[var(--sp-text)] no-underline truncate";
              link.textContent = item.owner + "/" + item.name;
              domFallback.append(link);
            }
            panel.append(domFallback);
            wrapper.append(panel);
            void initSurface(canvas, badge);
          }

          host.append(wrapper);
        };

        render();
        return () => {
          disposed = true;
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
