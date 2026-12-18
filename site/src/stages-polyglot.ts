import languages from "../../shared/language-lab.json";
import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

export interface PolyglotLangResult {
  readonly id: string;
  readonly name: string;
  readonly runtime: string;
  readonly source: string;
  readonly binPath: string;
  readonly binaryBytes: number | null;
  readonly exitCode: number;
  readonly ok: boolean;
  readonly execMs: number;
  readonly syscallsTotal: number;
  readonly syscallsUnique: number;
  readonly faults: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly agentRole: string;
}

export interface PolyglotPipeResult {
  readonly stages: ReadonlyArray<string>;
  readonly exitCode: number;
  readonly ok: boolean;
  readonly execMs: number;
  readonly syscallsTotal: number;
  readonly execveCount: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface PolyglotFieldNoteItem {
  readonly tier: string;
  readonly langs: string;
  readonly why: string;
}

export interface PolyglotState {
  readonly loading: boolean;
  readonly error: string | null;
  readonly wallMs: number | null;
  readonly results: ReadonlyArray<PolyglotLangResult>;
  readonly pipe: PolyglotPipeResult | null;
  readonly fieldNote: ReadonlyArray<PolyglotFieldNoteItem>;
}

export const INITIAL_POLYGLOT_STATE: PolyglotState = {
  loading: false,
  error: null,
  wallMs: null,
  results: [],
  pipe: null,
  fieldNote: [
    {
      tier: "Tier 1 — Core Agent Workhorses",
      langs: "QuickJS (JS), MicroPython, SQLite3, BusyBox sh",
      why: "Highest LLM first-shot accuracy, lowest syscall tax, zero JIT overhead. QuickJS handles JSON/MCP schemas cleanly; MicroPython covers Pythonic data shaping in 578 KB; SQLite3 gives agents deterministic relational storage and query verification.",
    },
    {
      tier: "Tier 2 — Embedded Specialist Power",
      langs: "Lua 5.4 (283 KB), Janet (789 KB), TinyCC (C)",
      why: "Lua is the smallest full scripting VM for sandboxed hooks and config filters. Janet ships a built-in PEG parser that beats fragile regexes for log/protocol extraction. TinyCC compiles and runs real ARM64 C repros in milliseconds.",
    },
    {
      tier: "Tier 3 — Prebuilt Static & Safe Systems Tools",
      langs: "Blood (bgrep/bfd/bdu/bjq/bawk), Static Rust (355 KB), Static Go (1.5 MB)",
      why: "Ship prebuilt ARM64 binaries via R2 lazy mounts instead of running heavy compilers in 64 MiB. Blood delivers zero-unsafe drop-in replacements for rg, fd, du, jq, and awk over a 3-file lazy glibc 2.36 overlay; Rust wins on footprint; Go unlocks existing infra CLIs with GOMAXPROCS=1.",
    },
  ],
};

interface LangSpec {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly fast: boolean;
}

const LIVE_LANGS: ReadonlyArray<LangSpec> = [
  { id: "libcf", label: "libcf C++23", color: "#f97316", fast: true },
  { id: "libcf-simd", label: "libcf SIMD128", color: "#fb923c", fast: false },
  { id: "ultra", label: "Ultra JIT", color: "#7c3aed", fast: false },
  { id: "zero", label: "Zero · verify only", color: "#0891b2", fast: false },
  { id: "blood", label: "Blood CLI", color: "#dc1f3a", fast: false },
  { id: "sh", label: "BusyBox sh", color: "#16a34a", fast: true },
  { id: "qjs", label: "QuickJS", color: "#eab308", fast: true },
  { id: "sqlite3", label: "SQLite 3", color: "#0284c7", fast: true },
  { id: "lua", label: "Lua 5.4", color: "#6366f1", fast: false },
  { id: "micropython", label: "MicroPython", color: "#3b82f6", fast: false },
  { id: "rust", label: "Rust", color: "#b91c1c", fast: false },
  { id: "janet", label: "Janet", color: "#a855f7", fast: false },
  { id: "go", label: "Go", color: "#06b6d4", fast: false },
  { id: "c", label: "TinyCC C", color: "#64748b", fast: false },
  { id: "beam", label: "BEAM", color: "#ec4899", fast: false },
];

interface PingSample {
  readonly seq: number;
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly ok: boolean;
  readonly execMs: number;
  readonly rttMs: number;
  readonly syscalls: number;
  readonly faults: number;
  readonly stdout: string;
  readonly stderr: string;
}

const SVG_NS = ["http:", "", "www.w3.org", "2000", "svg"].join("/");

function svgEl(tag: string, attrs: Record<string, string | number>): Element {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function median(nums: ReadonlyArray<number>): number {
  if (nums.length === 0) {return 0;}
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : Math.round(sorted[mid]);
}

function fmtSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) {return "-";}
  if (bytes >= 1024 * 1024) {return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;}
  return `${Math.round(bytes / 1024)} KB`;
}

const PolyglotLiveChartMount = Mount.make("PolyglotLiveChartMount", { args: {} }, (root: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let alive = true;
      let running = false;
      let sweepMode = false;
      let scope: "fast" | "h2h" | "all" | string = "h2h";
      let seq = 0;
      let cursor = 0;
      let inFlight = false;
      let timerId: number | null = null;
      let activeAbort: AbortController | null = null;
      let selectedSample: PingSample | null = null;
      const samples: Array<PingSample> = [];
      const latestByLang = new Map<string, PingSample>();

      const getActiveQueue = (): ReadonlyArray<LangSpec> => {
        if (scope === "h2h") {
          const ids = new Set(["libcf", "libcf-simd", "blood", "sh", "qjs", "rust", "go"]);
          return LIVE_LANGS.filter((l) => ids.has(l.id));
        }
        if (scope === "fast") {return LIVE_LANGS.filter((l) => l.fast);}
        if (scope === "all") {return LIVE_LANGS.filter(l=>l.id!=="zero");}
        const found = LIVE_LANGS.find((l) => l.id === scope);
        return found ? [found] : LIVE_LANGS.filter((l) => l.fast);
      };

      const render = () => {
        if (!alive) {return;}
        root.textContent = "";

        const verifying = scope === "zero";
        const phaseSamples = samples.filter(s => (s.id === "zero") === verifying);
        const okSamples = phaseSamples.filter((s) => s.ok);
        const execSeries = okSamples.map((s) => s.execMs);
        const rttSeries = okSamples.map((s) => s.rttMs);
        const last = phaseSamples[phaseSamples.length - 1] || null;
        const inspected = selectedSample || last;
        const p50Exec = median(execSeries);
        const p50Rtt = median(rttSeries);
        const minExec = execSeries.length > 0 ? Math.min(...execSeries) : 0;
        const passPct = phaseSamples.length > 0 ? Math.round((okSamples.length / phaseSamples.length) * 100) : 100;

        const wrap = document.createElement("div");
        wrap.className = "flex flex-col gap-4";

        const header = document.createElement("div");
        header.className = "flex flex-wrap items-center justify-between gap-3";

        const titleWrap = document.createElement("div");
        titleWrap.className = "flex flex-col gap-1";
        const kicker = document.createElement("div");
        kicker.className = "flex items-center gap-2";
        const pulseDot = document.createElement("span");
        pulseDot.className = running
          ? "w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] animate-pulse"
          : "w-2 h-2 rounded-full bg-[var(--sp-border)]";
        const kickerText = document.createElement("span");
        kickerText.className = "text-[11px] font-mono uppercase tracking-wider text-[var(--sp-accent)] font-semibold";
        kickerText.textContent = running
          ? "Live Durable Object Telemetry · Streaming"
          : "Live Durable Object Telemetry · Linux 7.3 aarch64";
        kicker.append(pulseDot, kickerText);

        const sub = document.createElement("p");
        sub.className = "m-0 text-xs text-[var(--sp-text-subtle)] max-w-2xl";
        sub.textContent =
          "Click Start to continuously ping real runtimes inside one 64 MiB Durable Object and plot live kernel execMs + browser round-trip latency as each response returns.";
        titleWrap.append(kicker, sub);

        const actions = document.createElement("div");
        actions.className = "flex flex-wrap items-center gap-2";

        const startBtn = document.createElement("button");
        startBtn.type = "button";
        startBtn.id = "btn-polyglot-live-toggle";
        startBtn.className = running
          ? "sp-btn sp-btn-sm border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 font-semibold"
          : "sp-btn sp-btn-primary sp-btn-sm font-semibold";
        startBtn.textContent = running ? "Stop live test" : "Start live test";
        startBtn.addEventListener("click", () => {
          if (running) {
            stopLoop();
          } else {
            startLoop(false);
          }
        });

        const sweepBtn = document.createElement("button");
        sweepBtn.type = "button";
        sweepBtn.id = "btn-polyglot-sweep";
        sweepBtn.className = "sp-btn sp-btn-secondary sp-btn-sm";
        sweepBtn.disabled = running;
        sweepBtn.textContent = "Run 1× sweep";
        sweepBtn.addEventListener("click", () => {
          if (!running) {startLoop(true);}
        });

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.id = "btn-polyglot-clear";
        clearBtn.className = "sp-btn sp-btn-ghost sp-btn-sm";
        clearBtn.disabled = samples.length === 0;
        clearBtn.textContent = "Clear";
        clearBtn.addEventListener("click", () => {
          samples.length = 0;
          latestByLang.clear();
          selectedSample = null;
          seq = 0;
          cursor = 0;
          render();
        });

        actions.append(startBtn, sweepBtn, clearBtn);
        header.append(titleWrap, actions);
        wrap.append(header);

        const chipsRow = document.createElement("div");
        chipsRow.className = "flex flex-wrap items-center gap-1.5";

        const makeChip = (id: string, label: string, color?: string) => {
          const active = scope === id;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.polyglotChip = id;
          btn.className = active
            ? "inline-flex items-center gap-1.5 min-h-7 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer transition-colors"
            : "inline-flex items-center gap-1.5 min-h-7 px-2.5 py-1 rounded-full text-[11px] font-mono border border-[var(--sp-hairline)] bg-[var(--sp-base)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:border-[var(--sp-control-hover)] cursor-pointer transition-colors";
          if (color) {
            const dot = document.createElement("span");
            dot.className = "w-2 h-2 rounded-full shrink-0";
            dot.style.backgroundColor = color;
            btn.append(dot);
          }
          const txt = document.createElement("span");
          txt.textContent = label;
          btn.append(txt);
          const hit = latestByLang.get(id);
          if (hit) {
            const ms = document.createElement("span");
            ms.className = hit.ok
              ? "text-[10px] opacity-80 tabular-nums"
              : "text-[10px] text-red-500 tabular-nums";
            ms.textContent = hit.ok ? `${hit.execMs}ms` : "err";
            btn.append(ms);
          }
          btn.addEventListener("click", () => {
            scope = id;
            selectedSample = null;
            cursor = 0;
            render();
          });
          return btn;
        };

        chipsRow.append(makeChip("h2h", "Head-to-head: libcf C++23 vs Spore DO"));
        chipsRow.append(makeChip("fast", "Fast 4 (libcf · sh · js · sqlite)"));
        chipsRow.append(makeChip("all", `All ${LIVE_LANGS.filter(l=>l.id!=="zero").length} runtimes`));
        for (const lang of LIVE_LANGS) {
          chipsRow.append(makeChip(lang.id, lang.label, lang.color));
        }
        wrap.append(chipsRow);
        const panel=document.createElement("section");
        panel.className="grid gap-2 sm:grid-cols-2";
        panel.setAttribute("aria-label","Experimental language capabilities");
        for(const lang of languages){
          const card=document.createElement("div");
          card.className="rounded-lg border border-[var(--sp-hairline)] p-3 text-xs";
          const title=document.createElement("strong");
          title.textContent=`${lang.name} · .${lang.extension} · ${lang.target}`;
          const detail=document.createElement("p");
          detail.className="mt-1 text-[var(--sp-text-muted)]";
          detail.textContent=lang.detail;
          card.append(title,detail);
          panel.append(card);
        }
        wrap.append(panel);

        const kpiGrid = document.createElement("div");
        kpiGrid.className = "grid grid-cols-2 sm:grid-cols-5 gap-2.5";
        const kpis: ReadonlyArray<{ label: string; value: string; hint: string }> = [
          { label: "Pings", value: String(phaseSamples.length), hint: inFlight ? "pinging DO…" : running ? "live" : "ready" },
          { label: verifying ? "Last verification" : "Last exec", value: last ? `${last.execMs} ms` : "—", hint: last ? last.name : "waiting" },
          { label: "Median p50", value: okSamples.length ? `${p50Exec} ms` : "—", hint: okSamples.length ? `RTT ${p50Rtt} ms` : "execMs" },
          { label: "Fastest", value: okSamples.length ? `${minExec} ms` : "—", hint: "kernel exec" },
          { label: "Pass rate", value: phaseSamples.length ? `${passPct}%` : "—", hint: `${okSamples.length}/${phaseSamples.length} ok` },
        ];
        for (const item of kpis) {
          const card = document.createElement("div");
          card.className = "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)] px-3 py-2 flex flex-col gap-0.5";
          const lbl = document.createElement("span");
          lbl.className = "text-[10px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)]";
          lbl.textContent = item.label;
          const val = document.createElement("span");
          val.className = "text-base font-mono font-semibold text-[var(--sp-text)] tabular-nums";
          val.textContent = item.value;
          const hint = document.createElement("span");
          hint.className = "text-[10.5px] font-mono text-[var(--sp-text-muted)] truncate";
          hint.textContent = item.hint;
          card.append(lbl, val, hint);
          kpiGrid.append(card);
        }
        wrap.append(kpiGrid);

        const chartCard = document.createElement("div");
        chartCard.className = "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] overflow-hidden";

        const chartHeader = document.createElement("div");
        chartHeader.className = "px-3.5 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono";
        const legend = document.createElement("div");
        legend.className = "flex items-center gap-3.5 text-[var(--sp-text-subtle)]";

        const l1 = document.createElement("span");
        l1.className = "inline-flex items-center gap-1.5";
        const l1Sw = document.createElement("span");
        l1Sw.className = "w-3 h-0.5 rounded bg-[var(--sp-accent)]";
        l1.append(l1Sw, document.createTextNode(verifying ? "Verifier ms" : "DO execMs"));

        const l2 = document.createElement("span");
        l2.className = "inline-flex items-center gap-1.5";
        const l2Sw = document.createElement("span");
        l2Sw.className = "w-3 h-0.5 border-t border-dashed border-[var(--sp-text-muted)]";
        l2.append(l2Sw, document.createTextNode("Browser RTT"));

        legend.append(l1, l2);

        const readout = document.createElement("span");
        readout.className = "text-[var(--sp-text-muted)] truncate max-w-[420px] tabular-nums";
        readout.textContent = inspected
          ? `#${inspected.seq} ${inspected.name} · exec ${inspected.execMs}ms · rtt ${inspected.rttMs}ms · ${inspected.syscalls} syscalls`
          : "Press Start live test to plot real Durable Object pings";

        chartHeader.append(legend, readout);
        chartCard.append(chartHeader);

        const chartBody = document.createElement("div");
        chartBody.className = "p-3 sm:p-4";

        const W = 760;
        const H = 220;
        const padL = 44;
        const padR = 16;
        const padT = 14;
        const padB = 26;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;

        const svg = svgEl("svg", {
          viewBox: `0 0 ${W} ${H}`,
          class: "w-full h-[220px] block select-none",
          role: "img",
          "aria-label": "Live Durable Object polyglot latency line chart",
          id: "polyglot-live-svg",
        });

        const defs = svgEl("defs", {});
        const grad = svgEl("linearGradient", { id: "sp-poly-area", x1: "0", y1: "0", x2: "0", y2: "1" });
        grad.append(
          svgEl("stop", { offset: "0%", "stop-color": "#22c55e", "stop-opacity": "0.24" }),
          svgEl("stop", { offset: "100%", "stop-color": "#22c55e", "stop-opacity": "0.01" })
        );
        defs.append(grad);
        svg.append(defs);

        const windowSamples = phaseSamples.slice(-40);
        const maxVal = Math.max(
          50,
          ...windowSamples.map((s) => Math.max(s.execMs, s.rttMs))
        );
        const yMax = Math.ceil(maxVal / 25) * 25;

        const xAt = (idx: number, count: number) => {
          if (count <= 1) {return padL + plotW * 0.5;}
          return padL + (idx / (count - 1)) * plotW;
        };
        const yAt = (val: number) => padT + plotH - Math.min(1, Math.max(0, val / yMax)) * plotH;

        for (let step = 0; step <= 4; step++) {
          const val = Math.round((yMax * step) / 4);
          const y = yAt(val);
          svg.append(
            svgEl("line", {
              x1: padL,
              y1: y,
              x2: W - padR,
              y2: y,
              stroke: "var(--sp-hairline)",
              "stroke-width": 1,
            })
          );
          const label = svgEl("text", {
            x: padL - 6,
            y: y + 3,
            "text-anchor": "end",
            fill: "var(--sp-text-muted)",
            "font-size": 10,
            "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
          });
          label.textContent = `${val}ms`;
          svg.append(label);
        }

        if (windowSamples.length === 0) {
          const empty = svgEl("text", {
            x: padL + plotW / 2,
            y: padT + plotH / 2,
            "text-anchor": "middle",
            fill: "var(--sp-text-muted)",
            "font-size": 12,
            "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
          });
          empty.textContent = "Ready · click Start live test to stream pings from Linux 7.3 DO";
          svg.append(empty);
        } else {
          if (okSamples.length > 1) {
            const p50Y = yAt(p50Exec);
            svg.append(
              svgEl("line", {
                x1: padL,
                y1: p50Y,
                x2: W - padR,
                y2: p50Y,
                stroke: "#16a34a",
                "stroke-opacity": 0.45,
                "stroke-dasharray": "4 4",
                "stroke-width": 1,
              })
            );
            const p50Txt = svgEl("text", {
              x: W - padR - 2,
              y: Math.max(padT + 10, p50Y - 4),
              "text-anchor": "end",
              fill: "#16a34a",
              "font-size": 10,
              "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
            });
            p50Txt.textContent = `p50 ${p50Exec}ms`;
            svg.append(p50Txt);
          }

          const rttPts = windowSamples.map((s, i) => `${xAt(i, windowSamples.length).toFixed(1)},${yAt(s.rttMs).toFixed(1)}`);
          const execPts = windowSamples.map((s, i) => `${xAt(i, windowSamples.length).toFixed(1)},${yAt(s.execMs).toFixed(1)}`);

          if (windowSamples.length >= 2) {
            svg.append(
              svgEl("polyline", {
                points: rttPts.join(" "),
                fill: "none",
                stroke: "var(--sp-text-muted)",
                "stroke-opacity": 0.5,
                "stroke-width": 1.5,
                "stroke-dasharray": "3 3",
              })
            );

            const firstX = xAt(0, windowSamples.length).toFixed(1);
            const lastX = xAt(windowSamples.length - 1, windowSamples.length).toFixed(1);
            const baseY = (padT + plotH).toFixed(1);
            svg.append(
              svgEl("polygon", {
                points: `${firstX},${baseY} ${execPts.join(" ")} ${lastX},${baseY}`,
                fill: "url(#sp-poly-area)",
              })
            );

            svg.append(
              svgEl("polyline", {
                points: execPts.join(" "),
                fill: "none",
                stroke: "#16a34a",
                "stroke-width": 2.25,
                "stroke-linejoin": "round",
                "stroke-linecap": "round",
              })
            );
          }

          windowSamples.forEach((s, i) => {
            const cx = xAt(i, windowSamples.length);
            const cy = yAt(s.execMs);
            const isLast = i === windowSamples.length - 1;
            const dot = svgEl("circle", {
              cx: cx.toFixed(1),
              cy: cy.toFixed(1),
              r: isLast ? 5 : 3.5,
              fill: s.ok ? s.color : "#ef4444",
              stroke: "var(--sp-base)",
              "stroke-width": 1.5,
              style: "cursor:pointer",
            });
            dot.addEventListener("mouseenter", () => {
              selectedSample = s;
              render();
            });
            dot.addEventListener("click", () => {
              selectedSample = s;
              render();
            });
            svg.append(dot);
            if (isLast || i === 0 || i % 5 === 0) {
              const tick = svgEl("text", {
                x: cx.toFixed(1),
                y: H - 6,
                "text-anchor": "middle",
                fill: "var(--sp-text-muted)",
                "font-size": 9.5,
                "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
              });
              tick.textContent = `#${s.seq}`;
              svg.append(tick);
            }
          });
        }

        chartBody.append(svg);

        if (inspected) {
          const outLine = document.createElement("div");
          outLine.className = "mt-2 px-3 py-2 rounded-lg bg-[var(--sp-surface)] border border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono";
          const left = document.createElement("span");
          left.className = inspected.ok ? "text-[var(--sp-text)] truncate" : "text-red-500 truncate";
          left.textContent = `${inspected.name}: ${inspected.ok ? inspected.stdout || "(ok)" : inspected.stderr || "failed"}`;
          const right = document.createElement("span");
          right.className = "text-[var(--sp-text-muted)] shrink-0 tabular-nums";
          right.textContent = `exec ${inspected.execMs}ms · rtt ${inspected.rttMs}ms · ${inspected.syscalls} syscalls · ${inspected.faults} faults`;
          outLine.append(left, right);
          chartBody.append(outLine);
        }

        chartCard.append(chartBody);
        wrap.append(chartCard);

        const libcfExecs = okSamples.filter((s) => s.id === "libcf" || s.id === "libcf-simd").map((s) => s.execMs);
        const sporeExecs = okSamples.filter((s) => s.id !== "libcf" && s.id !== "libcf-simd").map((s) => s.execMs);
        if (libcfExecs.length > 0 && sporeExecs.length > 0) {
          const libcfP50 = median(libcfExecs);
          const sporeP50 = median(sporeExecs);
          const h2h = document.createElement("div");
          h2h.className = "rounded-xl border border-orange-500/30 bg-orange-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-mono";
          const left = document.createElement("div");
          left.className = "flex flex-wrap items-center gap-2";
          const badge = document.createElement("span");
          badge.className = "px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-600 dark:text-orange-400 font-semibold";
          badge.textContent = "Head-to-Head · leostera/libcf vs Spore Linux DO";
          const detail = document.createElement("span");
          detail.className = "text-[var(--sp-text)] tabular-nums";
          detail.textContent = `libcf C++23 Wasm p50 ${libcfP50}ms (${libcfExecs.length} pings)  vs  Spore ARM64 Linux DO p50 ${sporeP50}ms (${sporeExecs.length} pings)`;
          left.append(badge, detail);
          const note = document.createElement("span");
          note.className = "text-[11px] text-[var(--sp-text-muted)]";
          note.textContent = "Native Wasm SIMD128 (env.LIBCF) vs unmodified static Linux/arm64 ELF";
          h2h.append(left, note);
          wrap.append(h2h);
        }

        if (latestByLang.size > 0) {
          const tblWrap = document.createElement("div");
          tblWrap.className = "overflow-x-auto rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)]";
          const tbl = document.createElement("table");
          tbl.className = "w-full text-left text-xs border-collapse tabular-nums";
          const thead = document.createElement("thead");
          thead.className = "bg-[var(--sp-surface)] border-b border-[var(--sp-hairline)] text-[10px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)]";
          const htr = document.createElement("tr");
          for (const col of ["Runtime", "execMs", "RTT", "Syscalls", "Latest stdout"]) {
            const th = document.createElement("th");
            th.className = col === "execMs" || col === "RTT" || col === "Syscalls" ? "px-3 py-2 text-right" : "px-3 py-2";
            th.textContent = col;
            htr.append(th);
          }
          thead.append(htr);
          const tbody = document.createElement("tbody");
          tbody.className = "divide-y divide-[var(--sp-hairline)]";
          for (const lang of LIVE_LANGS) {
            const hit = latestByLang.get(lang.id);
            if (!hit) {continue;}
            const tr = document.createElement("tr");
            tr.className = hit.ok ? "" : "bg-red-500/5";

            const tdName = document.createElement("td");
            tdName.className = "px-3 py-2 font-medium whitespace-nowrap";
            const dot = document.createElement("span");
            dot.className = "inline-block w-2 h-2 rounded-full mr-2 align-middle";
            dot.style.backgroundColor = lang.color;
            tdName.append(dot, document.createTextNode(hit.name));

            const tdExec = document.createElement("td");
            tdExec.className = "px-3 py-2 text-right font-mono font-semibold text-[var(--sp-accent)]";
            tdExec.textContent = `${hit.execMs}ms`;

            const tdRtt = document.createElement("td");
            tdRtt.className = "px-3 py-2 text-right font-mono text-[var(--sp-text-subtle)]";
            tdRtt.textContent = `${hit.rttMs}ms`;

            const tdSys = document.createElement("td");
            tdSys.className = "px-3 py-2 text-right font-mono text-[var(--sp-text-subtle)]";
            tdSys.textContent = String(hit.syscalls);

            const tdOut = document.createElement("td");
            tdOut.className = hit.ok
              ? "px-3 py-2 font-mono text-[11px] text-[var(--sp-text-subtle)] truncate max-w-[320px]"
              : "px-3 py-2 font-mono text-[11px] text-red-500 truncate max-w-[320px]";
            tdOut.textContent = hit.ok ? hit.stdout : hit.stderr || "non-zero exit";

            tr.append(tdName, tdExec, tdRtt, tdSys, tdOut);
            tbody.append(tr);
          }
          tbl.append(thead, tbody);
          tblWrap.append(tbl);
          wrap.append(tblWrap);
        }

        root.append(wrap);
      };

      const stopLoop = () => {
        running = false;
        sweepMode = false;
        inFlight = false;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (activeAbort) {
          activeAbort.abort();
          activeAbort = null;
        }
        render();
      };

      const stepOnce = async () => {
        if (!alive || !running) {return;}
        const queue = getActiveQueue();
        if (queue.length === 0) {
          stopLoop();
          return;
        }
        const lang = queue[cursor % queue.length];
        cursor += 1;
        inFlight = true;
        render();

        const t0 = performance.now();
        const ctrl = new AbortController();
        activeAbort = ctrl;
        try {
          const res = await fetch("/api/lab/polyglot/ping", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ lang: lang.id }),
            signal: ctrl.signal,
          });
          const data = (await res.json()) as {
            ok?: boolean;
            name?: string;
            execMs?: number;
            syscallsTotal?: number;
            faults?: number;
            stdout?: string;
            stderr?: string;
          };
          const rttMs = Math.max(1, Math.round(performance.now() - t0));
          const sample: PingSample = {
            seq: ++seq,
            id: lang.id,
            name: data.name || lang.label,
            color: lang.color,
            ok: Boolean(data.ok),
            execMs: Number(data.execMs ?? rttMs),
            rttMs,
            syscalls: Number(data.syscallsTotal ?? 0),
            faults: Number(data.faults ?? 0),
            stdout: String(data.stdout || ""),
            stderr: String(data.stderr || ""),
          };
          samples.push(sample);
          if (samples.length > 120) {samples.shift();}
          latestByLang.set(lang.id, sample);
          selectedSample = sample;
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") {return;}
          const rttMs = Math.max(1, Math.round(performance.now() - t0));
          const sample: PingSample = {
            seq: ++seq,
            id: lang.id,
            name: lang.label,
            color: lang.color,
            ok: false,
            execMs: rttMs,
            rttMs,
            syscalls: 0,
            faults: 0,
            stdout: "",
            stderr: String((err as { message?: string })?.message || err),
          };
          samples.push(sample);
          latestByLang.set(lang.id, sample);
          selectedSample = sample;
        } finally {
          inFlight = false;
          if (activeAbort === ctrl) {activeAbort = null;}
        }

        if (!alive || !running) {return;}
        if (sweepMode && cursor >= queue.length) {
          running = false;
          sweepMode = false;
          render();
          return;
        }
        render();
        timerId = window.setTimeout(() => {
          timerId = null;
          void stepOnce();
        }, 180);
      };

      const startLoop = (oneSweep: boolean) => {
        running = true;
        sweepMode = oneSweep;
        if (oneSweep) {cursor = 0;}
        render();
        void stepOnce();
      };

      render();

      return () => {
        alive = false;
        stopLoop();
      };
    }),
    (cleanup) => Effect.sync(cleanup)
  ).pipe(Effect.as(Component.noop))
);

interface BloodBenchRow {
  readonly id: string;
  readonly tool: string;
  readonly baselineTool: string;
  readonly label: string;
  readonly desc: string;
  readonly bloodOk: boolean;
  readonly baseOk: boolean;
  readonly parityOk: boolean;
  readonly checkParity: boolean;
  readonly bloodMs: number;
  readonly baseMs: number;
  readonly speedup: number | null;
  readonly bloodSyscalls: number;
  readonly baseSyscalls: number;
  readonly bloodOut: string;
  readonly baseOut: string;
  readonly bloodErr: string;
  readonly baseErr: string;
}

const BLOOD_TOOL_TABS: ReadonlyArray<{ readonly id: string; readonly label: string; readonly vs: string }> = [
  { id: "all", label: "All 5 tools (17)", vs: "rg · find · du · jq · awk" },
  { id: "bgrep", label: "bgrep", vs: "vs rg" },
  { id: "bfd", label: "bfd", vs: "vs find" },
  { id: "bdu", label: "bdu", vs: "vs du" },
  { id: "bjq", label: "bjq", vs: "vs jq" },
  { id: "bawk", label: "bawk", vs: "vs awk" },
];

const BloodBenchSuiteMount = Mount.make("BloodBenchSuiteMount", { args: {} }, (root: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let alive = true;
      let activeTool = "all";
      let running = false;
      let error: string | null = null;
      let wallMs: number | null = null;
      let rows: ReadonlyArray<BloodBenchRow> = [];

      const runBench = async (tool: string) => {
        if (!alive || running) {return;}
        activeTool = tool;
        running = true;
        error = null;
        render();
        try {
          const res = await fetch("/api/lab/polyglot/blood-bench", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ tool }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            error?: string;
            wallMs?: number;
            results?: ReadonlyArray<BloodBenchRow>;
          };
          if (!alive) {return;}
          wallMs = typeof data.wallMs === "number" ? data.wallMs : null;
          rows = Array.isArray(data.results) ? data.results : [];
          if (!data.ok && data.error) {
            error = data.error;
          }
        } catch (err) {
          if (!alive) {return;}
          error = String((err as { message?: string })?.message || err);
        } finally {
          running = false;
          if (alive) {render();}
        }
      };

      const render = () => {
        if (!alive) {return;}
        root.textContent = "";

        const card = document.createElement("div");
        card.className = "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-4 flex flex-col gap-3";

        const head = document.createElement("div");
        head.className = "flex flex-wrap items-start justify-between gap-3";

        const titleCol = document.createElement("div");
        titleCol.className = "flex flex-col gap-1";
        const badgeRow = document.createElement("div");
        badgeRow.className = "flex items-center gap-2";
        const dot = document.createElement("span");
        dot.className = "w-2 h-2 rounded-full";
        dot.style.background = "#dc1f3a";
        const kicker = document.createElement("span");
        kicker.className = "text-[11px] font-mono uppercase tracking-wider font-semibold";
        kicker.style.color = "#dc1f3a";
        kicker.textContent = "Blood CLI Suite · 5 Tools · 17 Head-to-Head Workloads";
        badgeRow.append(dot, kicker);

        const desc = document.createElement("p");
        desc.className = "m-0 text-xs text-[var(--sp-text-subtle)] max-w-2xl";
        desc.textContent =
          "Run safe Blood binaries (bgrep, bfd, bdu, bjq, bawk — zero unsafe, zero C, R2 lazy glibc 2.36) head-to-head against rg, find, du, jq, and awk inside the same Linux aarch64 runtime with exact output parity checks.";
        titleCol.append(badgeRow, desc);

        const runBtn = document.createElement("button");
        runBtn.type = "button";
        runBtn.id = "btn-run-blood-suite";
        runBtn.disabled = running;
        runBtn.className = "sp-btn sp-btn-primary sp-btn-xs shrink-0";
        runBtn.textContent = running ? `Running ${activeTool}…` : `Run ${activeTool === "all" ? "all 17 benchmarks" : `${activeTool} suite`}`;
        runBtn.addEventListener("click", () => {
          void runBench(activeTool);
        });

        head.append(titleCol, runBtn);
        card.append(head);

        const tabBar = document.createElement("div");
        tabBar.className = "flex flex-wrap items-center gap-1.5";
        for (const tab of BLOOD_TOOL_TABS) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.dataset.bloodTool = tab.id;
          const isActive = activeTool === tab.id;
          btn.className = isActive
            ? "px-2.5 py-1 rounded-md text-xs font-mono font-medium border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] cursor-pointer"
            : "px-2.5 py-1 rounded-md text-xs font-mono text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)] bg-[var(--sp-base)] hover:text-[var(--sp-text)] cursor-pointer";
          btn.textContent = tab.label;
          btn.title = tab.vs;
          btn.addEventListener("click", () => {
            activeTool = tab.id;
            render();
          });
          tabBar.append(btn);
        }
        card.append(tabBar);

        if (error) {
          const errEl = document.createElement("div");
          errEl.className = "text-xs font-mono text-[var(--sp-danger)] px-3 py-2 rounded-md border border-[var(--sp-danger)]/30 bg-[var(--sp-danger-tint)]";
          errEl.textContent = error;
          card.append(errEl);
        }

        if (rows.length > 0) {
          const passed = rows.filter((r) => r.bloodOk && r.parityOk).length;
          const summary = document.createElement("div");
          summary.className = "flex flex-wrap items-center gap-3 text-[11px] font-mono text-[var(--sp-text-muted)]";
          summary.textContent = `${passed}/${rows.length} parity verified${wallMs !== null ? ` · wall ${wallMs} ms` : ""}`;
          card.append(summary);

          const wrap = document.createElement("div");
          wrap.className = "overflow-x-auto rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)]";
          const tbl = document.createElement("table");
          tbl.className = "w-full text-left text-xs font-mono border-collapse";
          const thead = document.createElement("thead");
          thead.className = "border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-[10.5px] uppercase tracking-wider text-[var(--sp-text-muted)]";
          const hr = document.createElement("tr");
          for (const hLabel of ["Tool", "Workload", "Blood", "Baseline", "Ratio", "Syscalls", "Parity"]) {
            const th = document.createElement("th");
            th.className = "py-2 px-2.5 font-medium whitespace-nowrap";
            th.textContent = hLabel;
            hr.append(th);
          }
          thead.append(hr);

          const tbody = document.createElement("tbody");
          for (const row of rows) {
            const tr = document.createElement("tr");
            tr.className = "border-b border-[var(--sp-hairline)] last:border-b-0";

            const tdTool = document.createElement("td");
            tdTool.className = "py-2 px-2.5 whitespace-nowrap font-semibold";
            tdTool.style.color = "#dc1f3a";
            tdTool.textContent = `${row.tool} vs ${row.baselineTool}`;

            const tdWork = document.createElement("td");
            tdWork.className = "py-2 px-2.5 text-[var(--sp-text)]";
            tdWork.textContent = row.label;
            tdWork.title = `${row.desc}${row.bloodOut ? ` · out=${row.bloodOut}` : ""}`;

            const tdBlood = document.createElement("td");
            tdBlood.className = "py-2 px-2.5 tabular-nums whitespace-nowrap text-[var(--sp-text)]";
            tdBlood.textContent = row.bloodOk ? `${row.bloodMs} ms` : "ERR";

            const tdBase = document.createElement("td");
            tdBase.className = "py-2 px-2.5 tabular-nums whitespace-nowrap text-[var(--sp-text-muted)]";
            tdBase.textContent = row.baseOk ? `${row.baseMs} ms` : "ERR";

            const tdRatio = document.createElement("td");
            tdRatio.className = "py-2 px-2.5 tabular-nums whitespace-nowrap font-semibold";
            if (row.speedup !== null) {
              tdRatio.textContent = `${row.speedup.toFixed(2)}×`;
              tdRatio.style.color = row.speedup >= 1 ? "var(--sp-accent)" : "var(--sp-text-muted)";
            } else {
              tdRatio.textContent = "—";
            }

            const tdSys = document.createElement("td");
            tdSys.className = "py-2 px-2.5 tabular-nums whitespace-nowrap text-[var(--sp-text-muted)]";
            tdSys.textContent = `${row.bloodSyscalls} / ${row.baseSyscalls}`;

            const tdParity = document.createElement("td");
            tdParity.className = "py-2 px-2.5 whitespace-nowrap";
            tdParity.textContent = row.parityOk ? "✓ match" : "✗ diff";
            tdParity.style.color = row.parityOk ? "var(--sp-accent)" : "var(--sp-danger)";
            if (!row.parityOk) {
              tdParity.title = `blood=${row.bloodOut || row.bloodErr} | base=${row.baseOut || row.baseErr}`;
            }

            tr.append(tdTool, tdWork, tdBlood, tdBase, tdRatio, tdSys, tdParity);
            tbody.append(tr);
          }
          tbl.append(thead, tbody);
          wrap.append(tbl);
          card.append(wrap);
        }

        root.append(card);
      };

      render();
      return () => {
        alive = false;
      };
    }),
    (cleanup) => Effect.sync(cleanup)
  ).pipe(Effect.as(Component.noop))
);

export const renderPolyglotStage = <M>(
  h: Html.H<M>,
  st: PolyglotState,
  onRun: () => M
) =>
  h.section
    .class("p-5 max-w-[1040px] mx-auto flex flex-col gap-6")
    .children(
      h.div
        .key("polyglot-live-oscilloscope")
        .onMount(PolyglotLiveChartMount({}))
        .children(""),

      h.div
        .key("polyglot-blood-suite")
        .onMount(BloodBenchSuiteMount({}))
        .children(""),

      h.div
        .class("pt-4 border-t border-[var(--sp-hairline)] flex flex-col gap-3")
        .children(
          h.div
            .class("flex flex-wrap items-center justify-between gap-2")
            .children(
              h.span
                .class("text-xs font-mono uppercase tracking-wider text-[var(--sp-text-muted)]")
                .children("Full 11-Runtime Benchmark + 7-Stage POSIX Pipe"),
              h.button
                .attr("type", "button")
                .id("btn-run-polyglot")
                .class("sp-btn sp-btn-secondary sp-btn-xs")
                .on("click", onRun())
                .children(st.loading ? "Running full suite…" : "Run full suite + 7-stage pipe")
            ),
          st.error ? h.div.class("text-xs text-red-600 dark:text-red-400").children(st.error) : h.span.children(""),
          st.results.length > 0
            ? h.div
                .class("flex flex-col gap-3")
                .children(
                  h.div
                    .class("flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sp-text-subtle)] tabular-nums")
                    .children(
                      h.span
                        .class("font-semibold text-[var(--sp-accent)]")
                        .children(`${st.results.filter((r) => r.ok).length}/${st.results.length} languages passed inside one 64 MiB DO`),
                      h.span.children(`total wall ${st.wallMs}ms · 0 bytes added to Worker bundle`)
                    ),
                  h.div
                    .class("overflow-x-auto rounded-lg border border-[var(--sp-hairline)]")
                    .children(
                      h.table
                        .class("w-full text-left text-xs border-collapse tabular-nums")
                        .children(
                          h.thead
                            .class("bg-[var(--sp-surface)] border-b border-[var(--sp-hairline)] text-[10px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)]")
                            .children(
                              h.tr.children(
                                h.th.class("px-3 py-2").children("Language"),
                                h.th.class("px-3 py-2").children("Source"),
                                h.th.class("px-3 py-2 text-right").children("Binary"),
                                h.th.class("px-3 py-2 text-right").children("execMs"),
                                h.th.class("px-3 py-2 text-right").children("Syscalls"),
                                h.th.class("px-3 py-2 text-right").children("Faults"),
                                h.th.class("px-3 py-2").children("Output")
                              )
                            ),
                          h.tbody
                            .class("divide-y divide-[var(--sp-hairline)]")
                            .children(
                              ...st.results.map((r) =>
                                h.tr
                                  .key(r.id)
                                  .class(r.ok ? "" : "bg-red-500/10")
                                  .children(
                                    h.td.class("px-3 py-2 font-semibold whitespace-nowrap").children(r.name),
                                    h.td.class("px-3 py-2 font-mono text-[var(--sp-text-muted)]").children(r.source),
                                    h.td.class("px-3 py-2 text-right font-mono").children(fmtSize(r.binaryBytes)),
                                    h.td.class("px-3 py-2 text-right font-mono text-[var(--sp-accent)]").children(`${r.execMs}ms`),
                                    h.td.class("px-3 py-2 text-right font-mono").children(String(r.syscallsTotal)),
                                    h.td.class("px-3 py-2 text-right font-mono").children(String(r.faults)),
                                    h.td.class("px-3 py-2 font-mono text-[11px] truncate max-w-[260px]").children(r.ok ? r.stdout : r.stderr)
                                  )
                              )
                            )
                        )
                    )
                )
            : h.span.class("hidden").children(""),
          st.pipe
            ? h.div
                .class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-3 flex flex-col gap-2")
                .children(
                  h.div.class("flex flex-wrap items-center justify-between gap-2 text-xs font-mono").children(
                    h.span.class("font-semibold text-[var(--sp-accent)]").children(
                      `7-Stage POSIX Pipe (${st.pipe.stages.join(" | ")})`
                    ),
                    h.span.class("text-[var(--sp-text-muted)] tabular-nums").children(
                      `${st.pipe.execMs}ms · ${st.pipe.syscallsTotal} syscalls · ${st.pipe.execveCount} execve`
                    )
                  ),
                  h.pre.class("m-0 text-[11px] font-mono overflow-x-auto text-[var(--sp-text)]").children(
                    st.pipe.ok ? st.pipe.stdout : st.pipe.stderr
                  )
                )
            : h.span.class("hidden").children("")
        ),

      h.div
        .class("grid grid-cols-1 md:grid-cols-3 gap-3")
        .children(
          ...st.fieldNote.map((item) =>
            h.div
              .key(item.tier)
              .class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-3.5 flex flex-col gap-1.5")
              .children(
                h.span.class("text-xs font-semibold text-[var(--sp-text)]").children(item.tier),
                h.span.class("text-[11px] font-mono text-[var(--sp-accent)]").children(item.langs),
                h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(item.why)
              )
          )
        )
    );
