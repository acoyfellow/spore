import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Component, Mount } from "effect/ui";

export interface ContribCell {
  readonly key: string;
  readonly count: number;
  readonly future: boolean;
  readonly label: string;
  readonly level: number;
}

export interface ContribMonthMarker {
  readonly weekIndex: number;
  readonly label: string;
}

export interface ContribGraphPayload {
  readonly totalContributions: number;
  readonly activeDays: number;
  readonly totalWeeks: number;
  readonly weeks: ReadonlyArray<ReadonlyArray<ContribCell>>;
  readonly monthMarkers: ReadonlyArray<ContribMonthMarker>;
}

export function buildContribCosmWire(payload: ContribGraphPayload): string {
  const total = payload.totalContributions.toLocaleString();
  const days = payload.activeDays.toLocaleString();
  return [
    `col #contrib-card`,
    `  row #contrib-head`,
    `    h "${total} ${payload.totalContributions === 1 ? "contribution" : "contributions"} in the last year"`,
    `    t "${days} active ${payload.activeDays === 1 ? "day" : "days"}"`,
    `  win #contrib-grid "Contribution activity" ${payload.totalWeeks}x7`,
  ].join("\n");
}

const LIGHT_FILLS = ["#f1f5f2", "#bbf7d0", "#4ade80", "#22c55e", "#15803d"];
const LIGHT_STROKES = ["rgba(15,23,42,0.08)", "rgba(34,197,94,0.38)", "rgba(34,197,94,0.45)", "rgba(22,163,74,0.55)", "rgba(21,128,61,0.75)"];
const DARK_FILLS = ["#181d1a", "#14532d", "#166534", "#15803d", "#4ade80"];
const DARK_STROKES = ["rgba(255,255,255,0.07)", "rgba(34,197,94,0.30)", "rgba(34,197,94,0.40)", "rgba(74,222,128,0.45)", "rgba(134,239,172,0.75)"];

function isDarkTheme(): boolean {
  if (typeof document === "undefined") {return false;}
  const root = document.documentElement;
  if (root.classList.contains("dark")) {return true;}
  if (root.classList.contains("light")) {return false;}
  const attr = root.getAttribute("data-theme");
  if (attr === "dark") {return true;}
  if (attr === "light") {return false;}
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function formatTooltip(cell: ContribCell): string {
  const countStr = cell.count === 0 ? "No" : cell.count.toLocaleString();
  const noun = cell.count === 1 ? "contribution" : "contributions";
  return `${countStr} ${noun} · ${cell.label}`;
}

export const ContribCosmicMount = Mount.make(
  "ContribCosmicMount",
  { args: { payloadJson: Schema.String } },
  (root: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const cleanups: Array<() => void> = [];
        let payload: ContribGraphPayload | null = null;
        try {
          payload = JSON.parse(args.payloadJson) as ContribGraphPayload;
        } catch {
          return () => {};
        }
        if (!payload || !payload.weeks.length) {
          return () => {};
        }

        const scroller = root.querySelector<HTMLElement>("[data-contrib-scroll]");
        const canvas = root.querySelector<HTMLCanvasElement>("[data-contrib-canvas]");
        const rail = root.querySelector<HTMLElement>("[data-contrib-rail]");
        const tooltip = root.querySelector<HTMLElement>("[data-contrib-tooltip]");
        const statusEl = root.querySelector<HTMLElement>("[data-contrib-status]");
        if (!scroller || !canvas) {
          return () => {};
        }

        const cols = payload.weeks.length;
        const rows = 7;
        const gap = 3;
        const minCell = 14;
        const maxCell = 22;
        const monthBand = 20;
        const padTop = 2;
        const padX = 2;
        const padBottom = 4;

        let cellSize = minCell;
        let pitch = cellSize + gap;
        let canvasW = 0;
        let canvasH = 0;
        let active: { w: number; d: number } | null = null;
        let pinned = false;
        let didInitialScroll = false;

        const updateRail = () => {
          if (!rail) {return;}
          rail.style.paddingTop = `${monthBand + padTop}px`;
          rail.style.gap = `${gap}px`;
          const labels = rail.querySelectorAll<HTMLElement>("[data-rail-day]");
          for (const el of labels) {
            el.style.height = `${cellSize}px`;
            el.style.lineHeight = `${cellSize}px`;
          }
        };

        const computeLayout = () => {
          const availW = Math.max(0, scroller.clientWidth - padX * 2);
          const fitCell = availW > 0 ? Math.floor((availW - (cols - 1) * gap) / cols) : minCell;
          cellSize = Math.max(minCell, Math.min(maxCell, fitCell));
          pitch = cellSize + gap;
          const gridW = cols * cellSize + (cols - 1) * gap;
          canvasW = Math.max(availW, gridW) + padX * 2;
          canvasH = monthBand + padTop + rows * cellSize + (rows - 1) * gap + padBottom;
          updateRail();
        };

        const syncTooltip = () => {
          if (!tooltip || !payload) {return;}
          if (!active) {
            tooltip.hidden = true;
            if (statusEl) {
              statusEl.textContent = "Tap or hover any day for details";
            }
            return;
          }
          const cell = payload.weeks[active.w]?.[active.d];
          if (!cell || cell.future) {
            tooltip.hidden = true;
            return;
          }
          const msg = formatTooltip(cell);
          tooltip.textContent = msg;
          tooltip.hidden = false;
          if (statusEl) {
            statusEl.textContent = msg;
          }
          const rootRect = root.getBoundingClientRect();
          const canvasRect = canvas.getBoundingClientRect();
          const cellCenterX = canvasRect.left - rootRect.left + padX + active.w * pitch + cellSize / 2;
          const cellTopY = canvasRect.top - rootRect.top + monthBand + padTop + active.d * pitch;
          const tipW = tooltip.offsetWidth || 180;
          const tipH = tooltip.offsetHeight || 28;
          const clampedX = Math.max(8, Math.min(rootRect.width - tipW - 8, cellCenterX - tipW / 2));
          const aboveY = cellTopY - tipH - 8;
          const clampedY = aboveY >= 4 ? aboveY : cellTopY + cellSize + 8;
          tooltip.style.left = `${Math.round(clampedX)}px`;
          tooltip.style.top = `${Math.round(clampedY)}px`;
        };

        const draw = () => {
          if (!payload) {return;}
          const dpr = Math.min(window.devicePixelRatio || 1, 3);
          canvas.style.width = `${canvasW}px`;
          canvas.style.height = `${canvasH}px`;
          const targetW = Math.max(1, Math.round(canvasW * dpr));
          const targetH = Math.max(1, Math.round(canvasH * dpr));
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          const ctx = canvas.getContext("2d");
          if (!ctx) {return;}
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, canvasW, canvasH);

          const dark = isDarkTheme();
          const fills = dark ? DARK_FILLS : LIGHT_FILLS;
          const strokes = dark ? DARK_STROKES : LIGHT_STROKES;
          const textColor = dark ? "#8aa391" : "#526659";
          const ringColor = dark ? "#f8fafc" : "#0f172a";

          ctx.font = "500 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
          ctx.fillStyle = textColor;
          ctx.textBaseline = "middle";
          let lastLabelRight = -100;
          for (const m of payload.monthMarkers) {
            const mx = padX + m.weekIndex * pitch;
            if (mx < lastLabelRight + 6) {continue;}
            ctx.fillText(m.label, mx, monthBand / 2);
            lastLabelRight = mx + ctx.measureText(m.label).width;
          }

          const radius = Math.max(2, Math.min(4, Math.round(cellSize * 0.22)));
          for (let w = 0; w < cols; w++) {
            const col = payload.weeks[w];
            for (let d = 0; d < rows; d++) {
              const cell = col[d];
              if (!cell || cell.future) {continue;}
              const x = padX + w * pitch;
              const y = monthBand + padTop + d * pitch;
              const lvl = Math.max(0, Math.min(4, cell.level));
              roundRectPath(ctx, x, y, cellSize, cellSize, radius);
              ctx.fillStyle = fills[lvl];
              ctx.fill();
              ctx.lineWidth = 1;
              ctx.strokeStyle = strokes[lvl];
              ctx.stroke();

              if (active && active.w === w && active.d === d) {
                roundRectPath(ctx, x - 0.5, y - 0.5, cellSize + 1, cellSize + 1, radius + 0.5);
                ctx.lineWidth = 1.75;
                ctx.strokeStyle = ringColor;
                ctx.stroke();
              }
            }
          }
          syncTooltip();
        };

        const hitTest = (clientX: number, clientY: number): { w: number; d: number } | null => {
          if (!payload) {return null;}
          const rect = canvas.getBoundingClientRect();
          const x = clientX - rect.left - padX;
          const y = clientY - rect.top - (monthBand + padTop);
          if (x < -2 || y < -2) {return null;}
          const w = Math.floor(x / pitch);
          const d = Math.floor(y / pitch);
          if (w < 0 || w >= cols || d < 0 || d >= rows) {return null;}
          const cell = payload.weeks[w]?.[d];
          if (!cell || cell.future) {return null;}
          return { w, d };
        };

        const setActive = (next: { w: number; d: number } | null) => {
          if (active?.w === next?.w && active?.d === next?.d) {
            syncTooltip();
            return;
          }
          active = next;
          draw();
        };

        const onPointerMove = (ev: PointerEvent) => {
          if (ev.pointerType === "touch") {return;}
          if (pinned) {return;}
          setActive(hitTest(ev.clientX, ev.clientY));
        };

        const onPointerLeave = () => {
          if (!pinned) {setActive(null);}
        };

        const onClick = (ev: MouseEvent) => {
          const hit = hitTest(ev.clientX, ev.clientY);
          if (!hit) {
            pinned = false;
            setActive(null);
            return;
          }
          if (pinned && active && active.w === hit.w && active.d === hit.d) {
            pinned = false;
            setActive(null);
          } else {
            pinned = true;
            setActive(hit);
          }
        };

        const onDocPointerDown = (ev: PointerEvent) => {
          if (!pinned) {return;}
          const target = ev.target as Node | null;
          if (target && !root.contains(target)) {
            pinned = false;
            setActive(null);
          }
        };

        const onScroll = () => {
          if (active) {syncTooltip();}
        };

        const onKeyDown = (ev: KeyboardEvent) => {
          if (!payload) {return;}
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Escape"].includes(ev.key)) {return;}
          ev.preventDefault();
          if (ev.key === "Escape") {
            pinned = false;
            setActive(null);
            return;
          }
          let w = active ? active.w : cols - 1;
          let d = active ? active.d : 0;
          if (ev.key === "ArrowLeft") {w = Math.max(0, w - 1);}
          if (ev.key === "ArrowRight") {w = Math.min(cols - 1, w + 1);}
          if (ev.key === "ArrowUp") {d = Math.max(0, d - 1);}
          if (ev.key === "ArrowDown") {d = Math.min(rows - 1, d + 1);}
          while (w > 0 && payload.weeks[w]?.[d]?.future) {w -= 1;}
          pinned = true;
          setActive({ w, d });
          const targetLeft = padX + w * pitch;
          if (targetLeft < scroller.scrollLeft || targetLeft + cellSize > scroller.scrollLeft + scroller.clientWidth) {
            scroller.scrollTo({ left: Math.max(0, targetLeft - scroller.clientWidth / 2), behavior: "smooth" });
          }
        };

        canvas.addEventListener("pointermove", onPointerMove);
        canvas.addEventListener("pointerleave", onPointerLeave);
        canvas.addEventListener("click", onClick);
        canvas.addEventListener("keydown", onKeyDown);
        scroller.addEventListener("scroll", onScroll, { passive: true });
        document.addEventListener("pointerdown", onDocPointerDown);
        cleanups.push(() => {
          canvas.removeEventListener("pointermove", onPointerMove);
          canvas.removeEventListener("pointerleave", onPointerLeave);
          canvas.removeEventListener("click", onClick);
          canvas.removeEventListener("keydown", onKeyDown);
          scroller.removeEventListener("scroll", onScroll);
          document.removeEventListener("pointerdown", onDocPointerDown);
        });

        const reflow = () => {
          computeLayout();
          draw();
          if (!didInitialScroll && scroller.scrollWidth > scroller.clientWidth + 4) {
            scroller.scrollLeft = scroller.scrollWidth;
            didInitialScroll = true;
          }
        };

        if (typeof ResizeObserver !== "undefined") {
          const ro = new ResizeObserver(() => reflow());
          ro.observe(scroller);
          cleanups.push(() => ro.disconnect());
        } else {
          window.addEventListener("resize", reflow);
          cleanups.push(() => window.removeEventListener("resize", reflow));
        }

        const mo = new MutationObserver(() => draw());
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
        cleanups.push(() => mo.disconnect());

        const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
        if (mq) {
          const onTheme = () => draw();
          mq.addEventListener?.("change", onTheme);
          cleanups.push(() => mq.removeEventListener?.("change", onTheme));
        }

        reflow();

        return () => {
          for (const fn of cleanups) {fn();}
        };
      }),
      (cleanup) => Effect.sync(cleanup)
    ).pipe(Effect.as(Component.noop))
);
