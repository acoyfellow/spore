import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import { animatedSporeMark } from "./chrome";
import {
  checkIcon,
  codeIcon,
  copyIcon,
  editIcon,
  externalIcon,
  fileIcon,
  forkIcon,
  globeIcon,
  historyIcon,
  lockIcon,
  plusIcon,
  shieldCheckIcon,
  terminalIcon,
} from "./spores/icons";

export type SketchInspectorTab = "snapshots" | "traces" | "history" | "imprint" | "network" | "settings";

export type SketchStage =
  | { readonly kind: "display" }
  | { readonly kind: "file"; readonly path: string; readonly editing: boolean }
  | { readonly kind: "split"; readonly path: string };

export type SketchOverlay =
  | { readonly kind: "none" }
  | { readonly kind: "palette"; readonly query: string }
  | { readonly kind: "inspector"; readonly tab: SketchInspectorTab };

export interface SketchPtyTab {
  readonly id: string;
  readonly title: string;
  readonly lines: ReadonlyArray<string>;
}

export interface SketchTraceRow {
  readonly id: string;
  readonly syscall: string;
  readonly target: string;
  readonly verdict: "ALLOW" | "EPERM";
  readonly ms: number;
}

export interface SketchSnapshotRow {
  readonly gen: number;
  readonly label: string;
  readonly pages: number;
  readonly at: string;
}

export interface SketchState {
  readonly owner: string;
  readonly name: string;
  readonly visibility: "public" | "private";
  readonly stage: SketchStage;
  readonly explorer: "closed" | "tree";
  readonly expandedDirs: ReadonlyArray<string>;
  readonly lastOpenedFile: string;
  readonly files: Readonly<Record<string, string>>;
  readonly draft: string;
  readonly terminal: {
    readonly open: boolean;
    readonly height: "compact" | "tall" | "max";
    readonly tabs: ReadonlyArray<SketchPtyTab>;
    readonly activeTabId: string;
    readonly input: string;
  };
  readonly overlay: SketchOverlay;
  readonly showStatePeek: boolean;
  readonly displayPreset: "policy" | "freeze" | "loop" | "taint";
  readonly displayOutput: string;
  readonly lastRunMs: number;
  readonly bootMs: number;
  readonly step: number;
  readonly tainted: boolean;
  readonly sealedHash: string | null;
  readonly toast: string | null;
  readonly snapshots: ReadonlyArray<SketchSnapshotRow>;
  readonly traces: ReadonlyArray<SketchTraceRow>;
}

const DEFAULT_FILES: Readonly<Record<string, string>> = {
  "README.md": [
    "# spore / mariovm",
    "",
    "Zero-dep gas-metered bytecode VM compiled inside a Linux 7.3 Durable Object.",
    "",
    "- **Display** runs the live bytecode VM on the right.",
    "- **Tree** dives into `src/`, `policy/`, and `tests/` on the left.",
    "- **Terminal** (`Ctrl+\``) opens multi-tab shells at the bottom.",
    "- **Controls** (`Cmd+K`) launches actions or opens Snapshots, Traces, Imprint, and Settings.",
  ].join("\n"),
  "spore.json": JSON.stringify(
    {
      name: "mariovm",
      owner: "spore",
      runtime: "linux-7.3-do+tcc",
      entry: "src/vm.c",
      display: "repl",
      containers: 0,
    },
    null,
    2
  ),
  "src/vm.c": [
    "#include <stdio.h>",
    "#include <stdint.h>",
    "",
    "typedef struct { int32_t regs[16]; int pc; int gas; int tainted; } vm_t;",
    "",
    "int vm_step(vm_t *vm, const uint8_t *code, int len) {",
    "  if (vm->gas <= 0) return -2;",
    "  vm->gas--;",
    "  uint8_t op = code[vm->pc++];",
    "  if (op == 0x05 && vm->tainted) return -1;",
    "  return op == 0x06 ? 0 : 1;",
    "}",
  ].join("\n"),
  "src/opcodes.h": [
    "#define OP_PUSH  0x01",
    "#define OP_SUB   0x02",
    "#define OP_YIELD 0x03",
    "#define OP_ALLOW 0x05",
    "#define OP_HALT  0x06",
  ].join("\n"),
  "policy/budget.mario": "set budget 10;\nset cost 3;\nsub budget cost;\nyield;\nif tainted deny;\nallow;\n",
  "policy/freeze.mario": "set x 10;\nset y 3;\nmul x y;\nyield;\nsub x y;\nallow;\n",
  "tests/gas.test.sh": "#!/bin/sh\nset -eu\n./mariovm --gas 64 policy/budget.mario\necho \"PASS gas-limit\"\n",
};

export const INITIAL_SKETCH_STATE: SketchState = {
  owner: "spore",
  name: "mariovm",
  visibility: "public",
  stage: { kind: "display" },
  explorer: "tree",
  expandedDirs: ["src", "policy"],
  lastOpenedFile: "src/vm.c",
  files: DEFAULT_FILES,
  draft: DEFAULT_FILES["src/vm.c"],
  terminal: {
    open: false,
    height: "compact",
    tabs: [
      {
        id: "t1",
        title: "sh #1",
        lines: [
          "spore:mariovm:/workspace$ ls",
          "README.md  policy/  spore.json  src/  tests/",
          "spore:mariovm:/workspace$ ./mariovm policy/budget.mario",
          "VERDICT ALLOW · remaining_budget=7 · gas_used=6 · 14ms",
        ],
      },
    ],
    activeTabId: "t1",
    input: "",
  },
  overlay: { kind: "none" },
  showStatePeek: false,
  displayPreset: "policy",
  displayOutput: "VERDICT ALLOW\nremaining_budget = 7\ngas_used = 6 / 64\nreceipt = ed25519:7c91e4a0…b21f (verified)",
  lastRunMs: 14,
  bootMs: 26,
  step: 4,
  tainted: false,
  sealedHash: "8c4e91f2a70d5b61c39a00e14d7b2f8c",
  toast: null,
  snapshots: [
    { gen: 3, label: "post-yield checkpoint", pages: 12, at: "2m ago" },
    { gen: 2, label: "compiled src/vm.c", pages: 9, at: "8m ago" },
    { gen: 1, label: "initial seed", pages: 4, at: "14m ago" },
  ],
  traces: [
    { id: "tr-3", syscall: "execve", target: "/workspace/mariovm", verdict: "ALLOW", ms: 4 },
    { id: "tr-2", syscall: "openat", target: "/workspace/policy/budget.mario", verdict: "ALLOW", ms: 1 },
    { id: "tr-1", syscall: "write", target: "/dev/stdout", verdict: "ALLOW", ms: 1 },
  ],
};

export function reduceSketchState(st: SketchState, action: string, arg = ""): SketchState {
  switch (action) {
    case "toggle-explorer":
      return { ...st, explorer: st.explorer === "tree" ? "closed" : "tree" };
    case "toggle-dir": {
      const has = st.expandedDirs.includes(arg);
      return {
        ...st,
        expandedDirs: has ? st.expandedDirs.filter((d) => d !== arg) : [...st.expandedDirs, arg],
      };
    }
    case "open-file": {
      const content = st.files[arg] ?? "";
      return {
        ...st,
        lastOpenedFile: arg,
        draft: content,
        stage: st.stage.kind === "split" ? { kind: "split", path: arg } : { kind: "file", path: arg, editing: false },
        overlay: { kind: "none" },
      };
    }
    case "stage-display":
      return { ...st, stage: { kind: "display" }, overlay: { kind: "none" } };
    case "stage-file": {
      const path = st.stage.kind === "display" ? st.lastOpenedFile : st.stage.path;
      return { ...st, stage: { kind: "file", path, editing: false }, draft: st.files[path] ?? "", overlay: { kind: "none" } };
    }
    case "stage-split": {
      const path = st.stage.kind === "display" ? st.lastOpenedFile : st.stage.path;
      return { ...st, stage: { kind: "split", path }, draft: st.files[path] ?? "", overlay: { kind: "none" } };
    }
    case "toggle-edit": {
      if (st.stage.kind === "file") {
        return { ...st, stage: { ...st.stage, editing: !st.stage.editing }, draft: st.files[st.stage.path] ?? "" };
      }
      if (st.stage.kind === "split") {
        return { ...st, stage: { kind: "file", path: st.stage.path, editing: true }, draft: st.files[st.stage.path] ?? "" };
      }
      return st;
    }
    case "draft-change":
      return { ...st, draft: arg };
    case "save-file": {
      if (st.stage.kind === "display") {return st;}
      const path = st.stage.path;
      return {
        ...st,
        files: { ...st.files, [path]: st.draft },
        stage: st.stage.kind === "file" ? { kind: "file", path, editing: false } : st.stage,
        step: st.step + 1,
        toast: `Saved ${path} (step #${st.step + 1})`,
      };
    }
    case "toggle-terminal":
      return { ...st, terminal: { ...st.terminal, open: !st.terminal.open } };
    case "terminal-height":
      return {
        ...st,
        terminal: {
          ...st.terminal,
          open: true,
          height: arg === "max" ? "max" : arg === "tall" ? "tall" : "compact",
        },
      };
    case "terminal-new-tab": {
      const nextNum = st.terminal.tabs.length + 1;
      const id = `t${Date.now() % 100000}-${nextNum}`;
      const tab: SketchPtyTab = {
        id,
        title: `sh #${nextNum}`,
        lines: [`spore:${st.name}:/workspace$ `],
      };
      return {
        ...st,
        terminal: {
          ...st.terminal,
          open: true,
          tabs: [...st.terminal.tabs, tab],
          activeTabId: id,
        },
        overlay: { kind: "none" },
      };
    }
    case "terminal-select-tab":
      return { ...st, terminal: { ...st.terminal, open: true, activeTabId: arg } };
    case "terminal-close-tab": {
      if (st.terminal.tabs.length <= 1) {
        return { ...st, terminal: { ...st.terminal, open: false } };
      }
      const rest = st.terminal.tabs.filter((t) => t.id !== arg);
      const activeTabId = st.terminal.activeTabId === arg ? rest[0].id : st.terminal.activeTabId;
      return { ...st, terminal: { ...st.terminal, tabs: rest, activeTabId } };
    }
    case "terminal-input":
      return { ...st, terminal: { ...st.terminal, input: arg } };
    case "terminal-run": {
      const cmd = st.terminal.input.trim();
      if (!cmd) {return st;}
      const reply =
        cmd === "ls"
          ? Object.keys(st.files).sort().join("  ")
          : cmd === "clear"
            ? ""
            : cmd.startsWith("cat ")
              ? (st.files[cmd.slice(4).trim()] || `cat: ${cmd.slice(4).trim()}: No such file`)
              : cmd === "help"
                ? "Try: ls | cat README.md | cat src/vm.c | run | clear"
                : cmd === "run"
                  ? "VERDICT ALLOW · gas_used=6/64 · 12ms"
                  : `exec: ${cmd} -> exit 0 (9ms)`;
      const nextTabs = st.terminal.tabs.map((tab) => {
        if (tab.id !== st.terminal.activeTabId) {return tab;}
        if (cmd === "clear") {return { ...tab, lines: [] };}
        return {
          ...tab,
          lines: [...tab.lines, `spore:${st.name}:/workspace$ ${cmd}`, ...reply.split("\n")],
        };
      });
      return {
        ...st,
        lastRunMs: 12,
        terminal: { ...st.terminal, tabs: nextTabs, input: "" },
      };
    }
    case "open-palette":
      return {
        ...st,
        overlay: st.overlay.kind === "palette" ? { kind: "none" } : { kind: "palette", query: "" },
      };
    case "palette-query":
      return { ...st, overlay: { kind: "palette", query: arg } };
    case "open-inspector": {
      const tab = (arg || "snapshots") as SketchInspectorTab;
      if (st.overlay.kind === "inspector" && st.overlay.tab === tab) {
        return { ...st, overlay: { kind: "none" } };
      }
      return { ...st, overlay: { kind: "inspector", tab } };
    }
    case "close-overlay":
      return { ...st, overlay: { kind: "none" } };
    case "toggle-state-peek":
      return { ...st, showStatePeek: !st.showStatePeek };
    case "run-preset": {
      const preset = (arg || "policy") as SketchState["displayPreset"];
      if (preset === "taint") {
        return {
          ...st,
          displayPreset: "taint",
          tainted: true,
          lastRunMs: 18,
          step: st.step + 1,
          displayOutput:
            "BLOCKED (-EPERM) by kw_warden\nread /workspace/.env -> taint SECRET_ENV\nconnect 198.51.100.9:443 -> DENIED before socket open\nreceipt = ed25519:f02a8c11…99d1 (verified)",
          traces: [
            { id: `tr-${Date.now()}`, syscall: "connect", target: "198.51.100.9:443", verdict: "EPERM", ms: 1 },
            { id: `tr-${Date.now()}-a`, syscall: "openat", target: "/workspace/.env", verdict: "ALLOW", ms: 1 },
            ...st.traces.slice(0, 8),
          ],
          toast: "Taint detected — click 'tainted' pill or ⌘K → Traces",
        };
      }
      if (preset === "freeze") {
        return {
          ...st,
          displayPreset: "freeze",
          tainted: false,
          lastRunMs: 21,
          step: st.step + 1,
          displayOutput:
            "YIELD at pc=4 -> serialized 48 B VM state\nresumed on sibling DO -> VERDICT ALLOW\nresult = 27 · gas_used = 9 / 64",
          toast: "Frozen mid-YIELD and resumed cleanly",
        };
      }
      if (preset === "loop") {
        return {
          ...st,
          displayPreset: "loop",
          tainted: false,
          lastRunMs: 8,
          step: st.step + 1,
          displayOutput: "TRAP OUT_OF_GAS at exact gas_limit=64\n0 runaway cycles · state preserved",
          toast: "Trapped infinite loop at gas=64",
        };
      }
      return {
        ...st,
        displayPreset: "policy",
        tainted: false,
        lastRunMs: 14,
        step: st.step + 1,
        displayOutput: "VERDICT ALLOW\nremaining_budget = 7\ngas_used = 6 / 64\nreceipt = ed25519:7c91e4a0…b21f (verified)",
        toast: "Executed policy/budget.mario in 14ms",
      };
    }
    case "take-snapshot": {
      const nextGen = (st.snapshots[0]?.gen ?? 0) + 1;
      return {
        ...st,
        snapshots: [{ gen: nextGen, label: `manual snap #${nextGen}`, pages: 14, at: "just now" }, ...st.snapshots],
        overlay: { kind: "inspector", tab: "snapshots" },
        toast: `Saved RAM snapshot gen #${nextGen}`,
      };
    }
    case "restore-snapshot":
      return {
        ...st,
        tainted: false,
        step: st.step + 1,
        toast: `Restored RAM snapshot gen #${arg}`,
      };
    case "seal-imprint":
      return {
        ...st,
        sealedHash: `d41f${String(st.step).padStart(2, "0")}9b3a7e1c8804f2a6e910c3b712`,
        toast: "Sealed SHA-256 commit imprint",
      };
    case "toggle-visibility":
      return {
        ...st,
        visibility: st.visibility === "public" ? "private" : "public",
        toast: `Visibility set to ${st.visibility === "public" ? "private" : "public"}`,
      };
    case "toast":
      return { ...st, toast: arg || null, overlay: { kind: "none" } };
    default:
      return st;
  }
}

interface TreeDirNode {
  readonly kind: "dir";
  readonly path: string;
  readonly name: string;
  readonly children: ReadonlyArray<TreeNode>;
}

interface TreeFileNode {
  readonly kind: "file";
  readonly path: string;
  readonly name: string;
}

type TreeNode = TreeDirNode | TreeFileNode;

function buildFileTree(paths: ReadonlyArray<string>): ReadonlyArray<TreeNode> {
  const dirs = new Map<string, Array<TreeFileNode>>();
  const rootFiles: Array<TreeFileNode> = [];
  for (const full of [...paths].sort()) {
    const slash = full.indexOf("/");
    if (slash > 0) {
      const dir = full.slice(0, slash);
      const name = full.slice(slash + 1);
      const list = dirs.get(dir) || [];
      list.push({ kind: "file", path: full, name });
      dirs.set(dir, list);
    } else {
      rootFiles.push({ kind: "file", path: full, name: full });
    }
  }
  const dirNodes: Array<TreeDirNode> = [...dirs.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dir, children]) => ({ kind: "dir", path: dir, name: dir, children }));
  return [...dirNodes, ...rootFiles];
}

function chevronIcon<M>(h: Html.H<M>, open: boolean) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: open ? "w-3 h-3 shrink-0 rotate-90 transition-transform text-[var(--sp-text-muted)]" : "w-3 h-3 shrink-0 transition-transform text-[var(--sp-text-muted)]",
      "aria-hidden": "true",
    })
    .children(h.path.attrs({ d: "M6 4l4 4-4 4" }));
}

function folderIcon<M>(h: Html.H<M>) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]",
      "aria-hidden": "true",
    })
    .children(h.path.attrs({ d: "M2 4.25A1.25 1.25 0 0 1 3.25 3h3l1.3 1.5h5.2A1.25 1.25 0 0 1 14 5.75v6A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z" }));
}

function sidebarIcon<M>(h: Html.H<M>) {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: "w-3.5 h-3.5 shrink-0",
      "aria-hidden": "true",
    })
    .children(
      h.rect.attrs({ x: "2", y: "2.5", width: "12", height: "11", rx: "1.5" }),
      h.path.attrs({ d: "M6 2.5v11" })
    );
}

const SketchHotkeysMount = Mount.make("SketchHotkeysMount", {}, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      node.style.setProperty("--sk-explorer-w", "252px");
      node.style.setProperty("--sk-split-pct", "50%");
      node.style.setProperty("--sk-term-h", "210px");

      const onKey = (ev: KeyboardEvent) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-sketch-palette")?.click();
          return;
        }
        if (ev.ctrlKey && ev.key === "`") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-sketch-terminal-toggle")?.click();
          return;
        }
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "b") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-sketch-explorer-toggle")?.click();
          return;
        }
        if (ev.key === "Escape") {
          node.querySelector<HTMLButtonElement>("#btn-sketch-close-overlay")?.click();
        }
      };

      let activeHandle: {
        kind: "explorer" | "split" | "terminal";
        el: HTMLElement;
        pointerId: number;
      } | null = null;

      const stopDrag = () => {
        if (!activeHandle) {return;}
        activeHandle.el.removeAttribute("data-dragging");
        try {
          activeHandle.el.releasePointerCapture(activeHandle.pointerId);
        } catch {
          void 0;
        }
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        activeHandle = null;
      };

      const onPointerDown = (ev: PointerEvent) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-resize-handle]");
        if (!target) {return;}
        const kind = target.dataset.resizeHandle as "explorer" | "split" | "terminal" | undefined;
        if (!kind) {return;}
        ev.preventDefault();
        activeHandle = { kind, el: target, pointerId: ev.pointerId };
        target.setAttribute("data-dragging", "true");
        try {
          target.setPointerCapture(ev.pointerId);
        } catch {
          void 0;
        }
        document.body.style.userSelect = "none";
        document.body.style.cursor = kind === "terminal" ? "row-resize" : "col-resize";
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (!activeHandle) {return;}
        if (activeHandle.kind === "explorer") {
          const rect = node.getBoundingClientRect();
          const maxW = Math.min(480, Math.max(240, rect.width - 320));
          const next = Math.round(Math.max(168, Math.min(maxW, ev.clientX - rect.left)));
          node.style.setProperty("--sk-explorer-w", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
          return;
        }
        if (activeHandle.kind === "split") {
          const splitEl = node.querySelector<HTMLElement>("[data-sketch-split]");
          if (!splitEl) {return;}
          const rect = splitEl.getBoundingClientRect();
          if (rect.width <= 0) {return;}
          const pct = Math.round(Math.max(22, Math.min(78, ((ev.clientX - rect.left) / rect.width) * 100)));
          node.style.setProperty("--sk-split-pct", `${pct}%`);
          activeHandle.el.setAttribute("aria-valuenow", String(pct));
          return;
        }
        if (activeHandle.kind === "terminal") {
          const rect = node.getBoundingClientRect();
          const maxH = Math.max(180, Math.round(rect.height * 0.72));
          const next = Math.round(Math.max(110, Math.min(maxH, rect.bottom - 28 - ev.clientY)));
          node.style.setProperty("--sk-term-h", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
        }
      };

      const onDoubleClick = (ev: MouseEvent) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-resize-handle]");
        if (!target) {return;}
        const kind = target.dataset.resizeHandle;
        if (kind === "explorer") {node.style.setProperty("--sk-explorer-w", "252px");}
        if (kind === "split") {node.style.setProperty("--sk-split-pct", "50%");}
        if (kind === "terminal") {node.style.setProperty("--sk-term-h", "210px");}
      };

      const onClickPreset = (ev: MouseEvent) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-term-preset]");
        if (!btn) {return;}
        const preset = btn.dataset.termPreset;
        if (preset === "tall") {node.style.setProperty("--sk-term-h", "360px");}
        else if (preset === "compact") {node.style.setProperty("--sk-term-h", "210px");}
      };

      window.addEventListener("keydown", onKey);
      node.addEventListener("pointerdown", onPointerDown);
      node.addEventListener("click", onClickPreset);
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", stopDrag);
      window.addEventListener("pointercancel", stopDrag);
      node.addEventListener("dblclick", onDoubleClick);

      return () => {
        stopDrag();
        window.removeEventListener("keydown", onKey);
        node.removeEventListener("pointerdown", onPointerDown);
        node.removeEventListener("click", onClickPreset);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", stopDrag);
        window.removeEventListener("pointercancel", stopDrag);
        node.removeEventListener("dblclick", onDoubleClick);
      };
    }),
    (stop) => Effect.sync(stop)
  ).pipe(Effect.as(Component.noop))
);

export function renderSketchPage<M>(
  h: Html.H<M>,
  st: SketchState,
  opts: {
    readonly onAction: (action: string, arg?: string) => M;
    readonly onHome: () => M;
    readonly onToggleTheme: () => M;
  }
) {
  const tree = buildFileTree(Object.keys(st.files));
  const activeFile = st.stage.kind === "display" ? null : st.stage.path;
  const activeTermTab = st.terminal.tabs.find((t) => t.id === st.terminal.activeTabId) || st.terminal.tabs[0];

  const renderDisplayCanvas = () =>
    h.div.class("h-full flex flex-col p-5 sm:p-7 gap-5 overflow-y-auto").children(
      h.div.class("flex flex-wrap items-center justify-between gap-3").children(
        h.div.class("flex flex-col gap-0.5").children(
          h.div.class("flex items-center gap-2").children(
            h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]").children(""),
            h.span.class("text-xs font-mono uppercase tracking-wider text-[var(--sp-text-muted)]").children("Display · Primary hot path")
          ),
          h.h2.class("m-0 text-lg font-semibold tracking-tight text-[var(--sp-text)]").children("Mario Zero-Dep Bytecode VM")
        ),
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...(
            [
              { id: "policy", label: "Run policy" },
              { id: "freeze", label: "Freeze / Resume" },
              { id: "loop", label: "Gas trap" },
              { id: "taint", label: "Simulate taint" },
            ] as const
          ).map((btn) =>
            h.button
              .key(`preset-${btn.id}`)
              .attr("type", "button")
              .class(
                st.displayPreset === btn.id
                  ? "sp-btn sp-btn-primary sp-btn-xs"
                  : "sp-btn sp-btn-secondary sp-btn-xs"
              )
              .on("click", opts.onAction("run-preset", btn.id))
              .children(btn.label)
          )
        )
      ),

      h.div
        .class(
          st.tainted
            ? "rounded-xl border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] p-5 font-mono text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--sp-danger)]"
            : "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-5 font-mono text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--sp-text)]"
        )
        .children(st.displayOutput),

      h.div.class("rounded-xl border border-dashed border-[var(--sp-control)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--sp-text-subtle)]").children(
        h.span.children("Click any file in the left tree to inspect code, hit Ctrl+` for Terminal, or press ⌘K for Controls / Inspector."),
        h.div.class("flex items-center gap-2").children(
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-ghost sp-btn-xs")
            .on("click", opts.onAction("stage-split"))
            .children("Split with src/vm.c"),
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-ghost sp-btn-xs")
            .on("click", opts.onAction("open-palette"))
            .children("Open ⌘K")
        )
      )
    );

  const renderCodeCanvas = (path: string, editing: boolean) => {
    const content = st.files[path] ?? "";
    const lines = content.split("\n");
    return h.div.class("h-full flex flex-col bg-[var(--sp-base)] overflow-hidden").children(
      h.div.class("px-4 py-2 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2 shrink-0").children(
        h.div.class("flex items-center gap-2 min-w-0 font-mono text-xs text-[var(--sp-text)]").children(
          fileIcon(h),
          h.span.class("truncate").children(path)
        ),
        h.div.class("flex items-center gap-1.5 shrink-0").children(
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-ghost sp-btn-xs")
            .on("click", opts.onAction("stage-display"))
            .children("← Display"),
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
            .on("click", opts.onAction("toggle-edit"))
            .children(editing ? h.span.class("hidden").children("") : editIcon(h, "w-3 h-3"), h.span.children(editing ? "Cancel" : "Edit")),
          editing
            ? h.button
                .attr("type", "button")
                .class("sp-btn sp-btn-primary sp-btn-xs")
                .on("click", opts.onAction("save-file"))
                .children("Save")
            : h.span.class("hidden").children("")
        )
      ),
      editing
        ? h.textarea
            .attr("aria-label", "Code or script editor")
            .prop("value", st.draft)
            .on("input", (ev) => opts.onAction("draft-change", ev.value))
            .class("flex-1 w-full p-4 font-mono text-xs leading-6 bg-[var(--sp-subtle)] text-[var(--sp-text)] border-0 focus:outline-none")
        : h.div.class("flex-1 overflow-auto p-4 font-mono text-xs leading-6").children(
            ...lines.map((line, idx) =>
              h.div.key(`sk-ln-${idx}`).class("grid grid-cols-[2rem_1fr] gap-3").children(
                h.span.class("text-right select-none text-[var(--sp-text-muted)] tabular-nums").children(String(idx + 1)),
                h.span.class("whitespace-pre text-[var(--sp-text)]").children(line || " ")
              )
            )
          )
    );
  };

  const paletteItems: ReadonlyArray<{
    readonly group: string;
    readonly label: string;
    readonly hint: string;
    readonly action: () => M;
  }> = [
    ...Object.keys(st.files).map((path) => ({
      group: "Files",
      label: path,
      hint: "Open file",
      action: () => opts.onAction("open-file", path),
    })),
    { group: "Stage", label: "Show Display (running app)", hint: "Hot path", action: () => opts.onAction("stage-display") },
    { group: "Stage", label: "Split Code + Display", hint: "Side by side", action: () => opts.onAction("stage-split") },
    { group: "Stage", label: "Toggle File Tree", hint: "⌘B", action: () => opts.onAction("toggle-explorer") },
    { group: "Terminal", label: "Toggle Terminal Dock", hint: "Ctrl+`", action: () => opts.onAction("toggle-terminal") },
    { group: "Terminal", label: "New Terminal Tab", hint: "+ PTY", action: () => opts.onAction("terminal-new-tab") },
    { group: "Controls", label: "Snapshot RAM now", hint: "Instant", action: () => opts.onAction("take-snapshot") },
    { group: "Controls", label: "Inspect: Snapshots & Rewind", hint: "Drawer", action: () => opts.onAction("open-inspector", "snapshots") },
    { group: "Controls", label: "Inspect: Traces & Warden", hint: "Drawer", action: () => opts.onAction("open-inspector", "traces") },
    { group: "Controls", label: "Inspect: Git History", hint: "Drawer", action: () => opts.onAction("open-inspector", "history") },
    { group: "Controls", label: "Inspect: Commit Imprint", hint: "Drawer", action: () => opts.onAction("open-inspector", "imprint") },
    { group: "Controls", label: "Inspect: Network & Access", hint: "Drawer", action: () => opts.onAction("open-inspector", "network") },
    { group: "Controls", label: "Inspect: Settings & Visibility", hint: "Drawer", action: () => opts.onAction("open-inspector", "settings") },
    { group: "Repo", label: "Fork Spore", hint: "Clone to account", action: () => opts.onAction("toast", "Forked spore/mariovm -> @jordan/mariovm") },
    { group: "Repo", label: "Copy git clone URL", hint: "Git Smart HTTP", action: () => opts.onAction("toast", "Copied git clone https://spore.customer0.dev/git/spore/mariovm.git") },
    { group: "Appearance", label: "Toggle Light / Dark Theme", hint: "Theme", action: () => opts.onToggleTheme() },
  ];

  const filteredPalette =
    st.overlay.kind === "palette"
      ? paletteItems.filter((item) => {
          const q = st.overlay.kind === "palette" ? st.overlay.query.trim().toLowerCase() : "";
          if (!q) {return true;}
          return `${item.group} ${item.label} ${item.hint}`.toLowerCase().includes(q);
        })
      : [];

  const termHeightStyle = "height: var(--sk-term-h, 210px)";

  const inspectorTabs: ReadonlyArray<{ readonly id: SketchInspectorTab; readonly label: string }> = [
    { id: "snapshots", label: "Snapshots" },
    { id: "traces", label: "Traces" },
    { id: "history", label: "History" },
    { id: "imprint", label: "Imprint" },
    { id: "network", label: "Network" },
    { id: "settings", label: "Settings" },
  ];

  return h.div
    .class("h-screen w-screen flex flex-col overflow-hidden bg-[var(--sp-canvas)] text-[var(--sp-text)] relative")
    .onMount(SketchHotkeysMount({}))
    .children(
      h.header
        .class("h-11 shrink-0 border-b border-[var(--sp-hairline)] bg-[var(--sp-canvas)] px-3 flex items-center justify-between gap-3")
        .children(
          h.div.class("flex items-center gap-1.5 min-w-0").children(
            h.button
              .attr("type", "button")
              .id("btn-sketch-explorer-toggle")
              .attr("title", "Toggle file tree (⌘B)")
              .attr("aria-label", "Toggle file tree")
              .class(
                st.explorer === "tree"
                  ? "inline-flex items-center justify-center w-7 h-7 rounded-md bg-[var(--sp-subtle)] text-[var(--sp-text)] cursor-pointer shrink-0"
                  : "inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer shrink-0"
              )
              .on("click", opts.onAction("toggle-explorer"))
              .children(sidebarIcon(h)),
            h.a
              .attr("href", "/")
              .attr("title", "Back to Spore")
              .class("inline-flex items-center gap-1.5 no-underline text-[var(--sp-text)] shrink-0 ml-1")
              .on(
                "click",
                (ev) => {
                  if (ev.meta || ev.ctrl || ev.shift || ev.alt || ev.button !== 0) {return undefined;}
                  return opts.onHome();
                },
                { preventDefault: true }
              )
              .children(animatedSporeMark(h, 20, "sketch-mark")),
            h.span.class("text-[var(--sp-control)] text-xs shrink-0").children("/"),
            h.span.class("text-xs font-mono text-[var(--sp-text-subtle)] truncate shrink-0").children(st.owner),
            h.span.class("text-[var(--sp-control)] text-xs shrink-0").children("/"),
            h.span.class("text-xs font-mono font-semibold text-[var(--sp-text)] truncate").children(st.name),
            h.span.class("hidden md:inline-flex ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]").children(
              "SKETCH"
            )
          ),

          h.div.class("hidden sm:flex items-center p-0.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] text-xs").children(
            h.button
              .attr("type", "button")
              .class(
                st.stage.kind === "display"
                  ? "px-2.5 py-1 rounded-md font-medium bg-[var(--sp-base)] text-[var(--sp-text)] shadow-xs cursor-pointer"
                  : "px-2.5 py-1 rounded-md text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onAction("stage-display"))
              .children("Display"),
            h.button
              .attr("type", "button")
              .class(
                st.stage.kind === "file"
                  ? "px-2.5 py-1 rounded-md font-medium bg-[var(--sp-base)] text-[var(--sp-text)] shadow-xs cursor-pointer"
                  : "px-2.5 py-1 rounded-md text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onAction("stage-file"))
              .children("Code"),
            h.button
              .attr("type", "button")
              .class(
                st.stage.kind === "split"
                  ? "px-2.5 py-1 rounded-md font-medium bg-[var(--sp-base)] text-[var(--sp-text)] shadow-xs cursor-pointer"
                  : "px-2.5 py-1 rounded-md text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onAction("stage-split"))
              .children("Split")
          ),

          h.div.class("flex items-center gap-1.5 shrink-0").children(
            h.button
              .attr("type", "button")
              .id("btn-sketch-palette")
              .class("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-surface)] hover:border-[var(--sp-control-hover)] text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer")
              .on("click", opts.onAction("open-palette"))
              .children(
                h.span.class("hidden sm:inline").children("Controls"),
                h.kbd.class("font-mono text-[10.5px] px-1 rounded bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]").children("⌘K")
              ),
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-ghost sp-btn-xs hidden md:inline-flex items-center gap-1")
              .on("click", opts.onAction("toast", "Opened standalone /preview/spore/mariovm"))
              .children(externalIcon(h, "w-3 h-3"), h.span.children("Preview")),
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1")
              .on("click", opts.onAction("toast", "Forked spore/mariovm into your account"))
              .children(forkIcon(h, "w-3 h-3"), h.span.children("Fork"))
          )
        ),

      h.div.class("flex-1 min-h-0 flex overflow-hidden").children(
        st.explorer === "tree"
          ? h.aside
              .attr("aria-label", "Repository file tree")
              .attr("data-sketch-explorer", "true")
              .attr("style", "width: var(--sk-explorer-w, 252px)")
              .class("shrink-0 bg-[var(--sp-canvas)] flex flex-col min-h-0 overflow-hidden")
              .children(
                h.div.class("px-3 py-2 border-b border-[var(--sp-hairline)] flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)] shrink-0").children(
                  h.span.children("Files"),
                  h.span.class("tabular-nums").children(String(Object.keys(st.files).length))
                ),
                h.div.class("flex-1 overflow-y-auto p-2 flex flex-col gap-0.5").children(
                  ...tree.map((node) => {
                    if (node.kind === "dir") {
                      const open = st.expandedDirs.includes(node.path);
                      return h.div.key(`dir-${node.path}`).class("flex flex-col").children(
                        h.button
                          .attr("type", "button")
                          .class("w-full text-left px-2 py-1.5 rounded-md flex items-center gap-1.5 text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer")
                          .on("click", opts.onAction("toggle-dir", node.path))
                          .children(chevronIcon(h, open), folderIcon(h), h.span.class("truncate").children(node.name)),
                        open
                          ? h.div.class("pl-4 flex flex-col gap-0.5").children(
                              ...node.children.map((child) => {
                                const isActive = activeFile === child.path;
                                return h.button
                                  .key(`file-${child.path}`)
                                  .attr("type", "button")
                                  .class(
                                    isActive
                                      ? "w-full text-left px-2 py-1.5 rounded-md flex items-center gap-1.5 text-xs font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-text)] font-medium cursor-pointer"
                                      : "w-full text-left px-2 py-1.5 rounded-md flex items-center gap-1.5 text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer"
                                  )
                                  .on("click", opts.onAction("open-file", child.path))
                                  .children(fileIcon(h), h.span.class("truncate").children(child.name));
                              })
                            )
                          : h.span.class("hidden").children("")
                      );
                    }
                    const isActive = activeFile === node.path;
                    return h.button
                      .key(`file-${node.path}`)
                      .attr("type", "button")
                      .class(
                        isActive
                          ? "w-full text-left px-2 py-1.5 rounded-md flex items-center gap-1.5 text-xs font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-text)] font-medium cursor-pointer"
                          : "w-full text-left px-2 py-1.5 rounded-md flex items-center gap-1.5 text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer"
                      )
                      .on("click", opts.onAction("open-file", node.path))
                      .children(fileIcon(h), h.span.class("truncate").children(node.name));
                  })
                ),
                h.div.class("p-3 border-t border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/40 flex flex-col gap-1.5 shrink-0").children(
                  h.div.class("flex items-center justify-between text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                    h.span.children("README"),
                    h.button
                      .attr("type", "button")
                      .class("text-[var(--sp-accent)] hover:underline cursor-pointer")
                      .on("click", opts.onAction("open-file", "README.md"))
                      .children("Open →")
                  ),
                  h.p.class("m-0 text-[11.5px] text-[var(--sp-text-subtle)] leading-relaxed line-clamp-3").children(
                    "Zero-dep gas-metered bytecode VM compiled inside a Linux 7.3 Durable Object."
                  )
                )
              )
          : h.span.class("hidden").children(""),

        st.explorer === "tree"
          ? h.div
              .attr("role", "separator")
              .attr("aria-orientation", "vertical")
              .attr("aria-label", "Resize file tree")
              .attr("aria-valuemin", "168")
              .attr("aria-valuemax", "480")
              .attr("aria-valuenow", "252")
              .attr("data-resize-handle", "explorer")
              .attr("title", "Drag to resize · Double-click to reset")
              .class("w-[5px] -mx-[2px] shrink-0 cursor-col-resize relative z-10 group flex items-center justify-center touch-none")
              .children(
                h.span
                  .class("w-px h-full bg-[var(--sp-hairline)] group-hover:w-[3px] group-hover:bg-[var(--sp-accent)] group-data-[dragging=true]:w-[3px] group-data-[dragging=true]:bg-[var(--sp-accent)] transition-all")
                  .children("")
              )
          : h.span.class("hidden").children(""),

        h.div.class("flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden").children(
          h.main.class("flex-1 min-h-0 bg-[var(--sp-subtle)]/35 overflow-hidden").children(
            st.stage.kind === "display"
              ? renderDisplayCanvas()
              : st.stage.kind === "file"
                ? renderCodeCanvas(st.stage.path, st.stage.editing)
                : h.div
                    .attr("data-sketch-split", "true")
                    .class("h-full flex flex-col lg:flex-row overflow-hidden")
                    .children(
                      h.div
                        .attr("data-sketch-split-left", "true")
                        .attr("style", "flex-basis: var(--sk-split-pct, 50%)")
                        .class("min-w-0 min-h-0 flex-1 lg:flex-none lg:shrink-0 overflow-hidden")
                        .children(renderCodeCanvas(st.stage.path, false)),
                      h.div
                        .attr("role", "separator")
                        .attr("aria-orientation", "vertical")
                        .attr("aria-label", "Resize code and display split")
                        .attr("aria-valuemin", "22")
                        .attr("aria-valuemax", "78")
                        .attr("aria-valuenow", "50")
                        .attr("data-resize-handle", "split")
                        .attr("title", "Drag to resize · Double-click to reset")
                        .class("hidden lg:flex w-[5px] -mx-[2px] shrink-0 cursor-col-resize relative z-10 group items-center justify-center touch-none")
                        .children(
                          h.span
                            .class("w-px h-full bg-[var(--sp-hairline)] group-hover:w-[3px] group-hover:bg-[var(--sp-accent)] group-data-[dragging=true]:w-[3px] group-data-[dragging=true]:bg-[var(--sp-accent)] transition-all")
                            .children("")
                        ),
                      h.div
                        .class("min-w-0 min-h-0 flex-1 border-t lg:border-t-0 border-[var(--sp-hairline)] overflow-hidden")
                        .children(renderDisplayCanvas())
                    )
          ),

          st.terminal.open
            ? h.div
                .attr("role", "separator")
                .attr("aria-orientation", "horizontal")
                .attr("aria-label", "Resize terminal dock")
                .attr("aria-valuemin", "110")
                .attr("aria-valuemax", "600")
                .attr("aria-valuenow", "210")
                .attr("data-resize-handle", "terminal")
                .attr("title", "Drag to resize · Double-click to reset")
                .class("h-[5px] -my-[2px] shrink-0 cursor-row-resize relative z-10 group flex items-center justify-center touch-none")
                .children(
                  h.span
                    .class("h-px w-full bg-[var(--sp-hairline)] group-hover:h-[3px] group-hover:bg-[var(--sp-accent)] group-data-[dragging=true]:h-[3px] group-data-[dragging=true]:bg-[var(--sp-accent)] transition-all")
                    .children("")
                )
            : h.span.class("hidden").children(""),

          st.terminal.open
            ? h.section
                .attr("aria-label", "Terminal dock")
                .attr("data-sketch-terminal", "true")
                .attr("style", termHeightStyle)
                .class("shrink-0 bg-[var(--sp-canvas)] flex flex-col overflow-hidden")
                .children(
                  h.div.class("h-9 px-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2 shrink-0").children(
                    h.div.class("flex items-center gap-1 overflow-x-auto").children(
                      ...st.terminal.tabs.map((tab) => {
                        const isActive = tab.id === st.terminal.activeTabId;
                        return h.div
                          .key(tab.id)
                          .class(
                            isActive
                              ? "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono bg-[var(--sp-base)] border border-[var(--sp-hairline)] text-[var(--sp-text)]"
                              : "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)]"
                          )
                          .children(
                            h.button
                              .attr("type", "button")
                              .class("cursor-pointer inline-flex items-center gap-1")
                              .on("click", opts.onAction("terminal-select-tab", tab.id))
                              .children(terminalIcon(h, "w-3 h-3"), h.span.children(tab.title)),
                            h.button
                              .attr("type", "button")
                              .attr("aria-label", `Close ${tab.title}`)
                              .class("text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer text-[11px] leading-none")
                              .on("click", opts.onAction("terminal-close-tab", tab.id))
                              .children("×")
                          );
                      }),
                      h.button
                        .attr("type", "button")
                        .attr("title", "New terminal tab")
                        .class("inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onAction("terminal-new-tab"))
                        .children(plusIcon(h, "w-3 h-3"))
                    ),
                    h.div.class("flex items-center gap-1 text-[11px] font-mono text-[var(--sp-text-muted)] shrink-0").children(
                      h.button
                        .attr("type", "button")
                        .attr("data-term-preset", st.terminal.height === "tall" ? "compact" : "tall")
                        .class("px-1.5 py-0.5 rounded hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onAction("terminal-height", st.terminal.height === "tall" ? "compact" : "tall"))
                        .children(st.terminal.height === "tall" ? "Compact" : "Expand"),
                      h.button
                        .attr("type", "button")
                        .class("px-1.5 py-0.5 rounded hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onAction("toggle-terminal"))
                        .children("Hide")
                    )
                  ),
                  h.div.class("flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-xs leading-6 bg-[#070b08] text-[#d7f5dc]").children(
                    ...(activeTermTab?.lines || []).map((line, i) =>
                      h.div.key(`tl-${i}`).class("whitespace-pre-wrap").children(line)
                    )
                  ),
                  h.form
                    .class("px-3 py-1.5 border-t border-[#1c2c21] bg-[#070b08] flex items-center gap-2 shrink-0")
                    .on(
                      "submit",
                      () => opts.onAction("terminal-run"),
                      { preventDefault: true }
                    )
                    .children(
                      h.span.class("font-mono text-xs text-[#4ade80] shrink-0").children("$"),
                      h.input
                        .attr("aria-label", "Type ls, cat src/vm.c, run, help")
                        .attr("type", "text")
                        .attr("placeholder", "Type ls, cat src/vm.c, run, help…")
                        .prop("value", st.terminal.input)
                        .on("input", (ev) => opts.onAction("terminal-input", ev.value))
                        .class("flex-1 bg-transparent border-0 text-xs font-mono text-[#e8f8ec] placeholder:text-[#55705c] focus:outline-none")
                    )
                )
            : h.span.class("hidden").children("")
        )
      ),

      h.footer
        .class("h-7 shrink-0 border-t border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-3 flex items-center justify-between gap-3 text-[11px] font-mono text-[var(--sp-text-muted)]")
        .children(
          h.div.class("flex items-center gap-3 min-w-0").children(
            h.button
              .attr("type", "button")
              .id("btn-sketch-terminal-toggle")
              .class(
                st.terminal.open
                  ? "inline-flex items-center gap-1.5 text-[var(--sp-text)] font-medium cursor-pointer"
                  : "inline-flex items-center gap-1.5 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onAction("toggle-terminal"))
              .children(
                terminalIcon(h, "w-3 h-3"),
                h.span.children(`Terminal (${st.terminal.tabs.length})`),
                h.span.class("hidden sm:inline opacity-60").children("⌃`")
              ),
            st.toast
              ? h.span.class("hidden md:inline text-[var(--sp-accent)] truncate").children(st.toast)
              : h.span.class("hidden").children("")
          ),
          h.div.class("flex items-center gap-3 shrink-0 tabular-nums").children(
            h.span.children(`${st.bootMs}ms · ${st.lastRunMs}ms`),
            h.button
              .attr("type", "button")
              .class("hover:text-[var(--sp-text)] cursor-pointer")
              .on("click", opts.onAction("open-inspector", "snapshots"))
              .children(`step #${st.step}`),
            h.button
              .attr("type", "button")
              .class(
                st.tainted
                  ? "inline-flex items-center gap-1 text-[var(--sp-danger)] font-medium cursor-pointer"
                  : "inline-flex items-center gap-1 text-[var(--sp-accent)] cursor-pointer"
              )
              .on("click", opts.onAction("open-inspector", "traces"))
              .children(
                h.span.class(st.tainted ? "w-1.5 h-1.5 rounded-full bg-[var(--sp-danger)]" : "w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                h.span.children(st.tainted ? "tainted" : "clean")
              ),
            h.button
              .attr("type", "button")
              .class("hidden sm:inline hover:text-[var(--sp-text)] cursor-pointer")
              .on("click", opts.onAction("toggle-state-peek"))
              .children(st.showStatePeek ? "state ✓" : "state")
          )
        ),

      st.showStatePeek
        ? h.div.class("fixed bottom-9 right-3 z-40 w-[340px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--sp-control)] bg-[var(--sp-base)] shadow-xl p-3 font-mono text-[11px]").children(
            h.div.class("flex items-center justify-between mb-1.5 text-[var(--sp-text-muted)]").children(
              h.span.children("Outer State Machine"),
              h.button.attr("type", "button").class("cursor-pointer hover:text-[var(--sp-text)]").on("click", opts.onAction("toggle-state-peek")).children("×")
            ),
            h.pre.class("m-0 whitespace-pre-wrap text-[var(--sp-text)] leading-relaxed").children(
              JSON.stringify(
                {
                  stage: st.stage,
                  explorer: st.explorer,
                  terminal: { open: st.terminal.open, height: st.terminal.height, tabs: st.terminal.tabs.length },
                  overlay: st.overlay,
                },
                null,
                2
              )
            )
          )
        : h.span.class("hidden").children(""),

      st.overlay.kind === "palette"
        ? h.div
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", "Command palette")
            .class("fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4")
            .children(
            h.div.class("fixed inset-0").on("click", opts.onAction("close-overlay")).children(""),
            h.div.class("relative z-10 w-full max-w-lg rounded-xl border border-[var(--sp-control)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col").children(
              h.div.class("px-3.5 py-2.5 border-b border-[var(--sp-hairline)] flex items-center gap-2").children(
                codeIcon(h, "w-4 h-4 text-[var(--sp-text-muted)]"),
                h.input
                  .attr("aria-label", "Jump to file, run control, or open inspector")
                  .attr("type", "search")
                  .attr("autofocus", "true")
                  .attr("placeholder", "Jump to file, run control, or open inspector…")
                  .prop("value", st.overlay.query)
                  .on("input", (ev) => opts.onAction("palette-query", ev.value))
                  .class("flex-1 bg-transparent border-0 text-sm text-[var(--sp-text)] focus:outline-none"),
                h.button
                  .attr("type", "button")
                  .id("btn-sketch-close-overlay")
                  .class("text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] cursor-pointer")
                  .on("click", opts.onAction("close-overlay"))
                  .children("ESC")
              ),
              h.div.class("max-h-[340px] overflow-y-auto py-1.5").children(
                filteredPalette.length === 0
                  ? h.div.class("px-4 py-8 text-center text-xs text-[var(--sp-text-muted)]").children("No matching files or controls.")
                  : h.div.class("flex flex-col").children(
                      ...filteredPalette.map((item, idx) =>
                        h.button
                          .key(`pal-${idx}`)
                          .attr("type", "button")
                          .class("w-full text-left px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-[var(--sp-hover)] cursor-pointer text-xs")
                          .on("click", item.action())
                          .children(
                            h.div.class("flex items-center gap-2 min-w-0").children(
                              h.span.class("text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] shrink-0").children(item.group),
                              h.span.class("font-mono text-[var(--sp-text)] truncate").children(item.label)
                            ),
                            h.span.class("text-[11px] text-[var(--sp-text-muted)] shrink-0").children(item.hint)
                          )
                      )
                    )
              )
            )
          )
        : st.overlay.kind === "inspector"
          ? h.div
              .attr("role", "dialog")
              .attr("aria-modal", "true")
              .attr("aria-label", "Controls and Inspector")
              .class("fixed inset-0 z-50 flex justify-end")
              .children(
              h.div.class("fixed inset-0 bg-black/25").on("click", opts.onAction("close-overlay")).children(""),
              h.aside
                .attr("aria-label", "Controls inspector")
                .class("relative z-10 w-full max-w-[400px] h-full border-l border-[var(--sp-hairline)] bg-[var(--sp-canvas)] shadow-2xl flex flex-col overflow-hidden")
                .children(
                  h.div.class("px-4 py-3 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2 shrink-0").children(
                    h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("Controls & Inspector"),
                    h.button
                      .attr("type", "button")
                      .id("btn-sketch-close-overlay")
                      .class("text-xs font-mono px-2 py-0.5 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] cursor-pointer")
                      .on("click", opts.onAction("close-overlay"))
                      .children("Esc ×")
                  ),
                  h.div.class("px-2 border-b border-[var(--sp-hairline)] flex items-center gap-0.5 overflow-x-auto shrink-0").children(
                    ...inspectorTabs.map((t) =>
                      h.button
                        .key(`ins-${t.id}`)
                        .attr("type", "button")
                        .class(
                          st.overlay.kind === "inspector" && st.overlay.tab === t.id
                            ? "px-2 py-2 text-[11.5px] font-medium text-[var(--sp-text)] border-b-2 border-[var(--sp-accent)] cursor-pointer whitespace-nowrap"
                            : "px-2 py-2 text-[11.5px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] border-b-2 border-transparent cursor-pointer whitespace-nowrap"
                        )
                        .on("click", opts.onAction("open-inspector", t.id))
                        .children(t.label)
                    )
                  ),
                  h.div.class("flex-1 overflow-y-auto p-4 flex flex-col gap-3 text-xs").children(
                    st.overlay.tab === "snapshots"
                      ? h.div.class("flex flex-col gap-3").children(
                          h.button
                            .attr("type", "button")
                            .class("sp-btn sp-btn-primary sp-btn-sm self-start")
                            .on("click", opts.onAction("take-snapshot"))
                            .children("+ Snapshot RAM now"),
                          ...st.snapshots.map((s) =>
                            h.div.key(`snap-${s.gen}`).class("sp-surface p-3 flex items-center justify-between gap-2").children(
                              h.div.class("flex flex-col gap-0.5").children(
                                h.span.class("font-mono font-medium text-[var(--sp-text)]").children(`gen #${s.gen} · ${s.label}`),
                                h.span.class("text-[11px] text-[var(--sp-text-muted)]").children(`${s.pages} dirty pages · ${s.at}`)
                              ),
                              h.button
                                .attr("type", "button")
                                .class("sp-btn sp-btn-secondary sp-btn-xs")
                                .on("click", opts.onAction("restore-snapshot", String(s.gen)))
                                .children("Restore")
                            )
                          )
                        )
                      : st.overlay.tab === "traces"
                        ? h.div.class("flex flex-col gap-2").children(
                            h.div.class("flex items-center justify-between text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                              h.span.children("kw_warden live syscall ring"),
                              h.span.class(st.tainted ? "text-[var(--sp-danger)]" : "text-[var(--sp-accent)]").children(
                                st.tainted ? "TAINTED" : "CLEAN"
                              )
                            ),
                            ...st.traces.map((tr) =>
                              h.div.key(tr.id).class("sp-surface p-2.5 flex items-center justify-between gap-2 font-mono").children(
                                h.div.class("min-w-0").children(
                                  h.div.class("text-[var(--sp-text)] truncate").children(`${tr.syscall} ${tr.target}`),
                                  h.div.class("text-[10.5px] text-[var(--sp-text-muted)]").children(`${tr.ms}ms`)
                                ),
                                h.span
                                  .class(
                                    tr.verdict === "EPERM"
                                      ? "px-1.5 py-0.5 rounded text-[10.5px] bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] shrink-0"
                                      : "px-1.5 py-0.5 rounded text-[10.5px] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] shrink-0"
                                  )
                                  .children(tr.verdict)
                              )
                            )
                          )
                        : st.overlay.tab === "history"
                          ? h.div.class("flex flex-col gap-2").children(
                              h.div.class("sp-surface p-3 flex items-center justify-between").children(
                                h.span.class("font-mono text-[var(--sp-text)]").children(`step #${st.step} · HEAD`),
                                h.span.class("sp-badge sp-badge-live").children("active")
                              ),
                              h.div.class("sp-surface p-3 flex items-center justify-between").children(
                                h.span.class("font-mono text-[var(--sp-text-subtle)]").children(`step #${Math.max(1, st.step - 1)} · seed repo`),
                                h.button
                                  .attr("type", "button")
                                  .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
                                  .on("click", opts.onAction("toast", `Rewound to step #${Math.max(1, st.step - 1)}`))
                                  .children(historyIcon(h, "w-3 h-3"), h.span.children("Rewind"))
                              )
                            )
                          : st.overlay.tab === "imprint"
                            ? h.div.class("flex flex-col gap-3").children(
                                h.div.class("sp-surface p-3 flex flex-col gap-2").children(
                                  h.span.class("inline-flex items-center gap-1.5 font-semibold text-[var(--sp-text)]").children(
                                    shieldCheckIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
                                    h.span.children("Deterministic SHA-256 imprint")
                                  ),
                                  h.code.class("font-mono text-[11px] text-[var(--sp-text-muted)] break-all").children(
                                    st.sealedHash || "unsealed"
                                  ),
                                  h.button
                                    .attr("type", "button")
                                    .class("sp-btn sp-btn-primary sp-btn-xs self-start")
                                    .on("click", opts.onAction("seal-imprint"))
                                    .children("Seal now")
                                )
                              )
                            : st.overlay.tab === "network"
                              ? h.div.class("flex flex-col gap-3").children(
                                  h.div.class("sp-surface p-3 flex flex-col gap-1.5").children(
                                    h.span.class("font-medium text-[var(--sp-text)]").children("Outbound egress"),
                                    h.span.class("text-[var(--sp-text-muted)]").children("Default deny · host-injected secrets only · automatic cutoff on taint.")
                                  ),
                                  h.button
                                    .attr("type", "button")
                                    .class("sp-btn sp-btn-secondary sp-btn-xs self-start inline-flex items-center gap-1")
                                    .on("click", opts.onAction("toast", "Copied git clone URL"))
                                    .children(copyIcon(h, "w-3 h-3"), h.span.children("Copy git remote"))
                                )
                              : h.div.class("flex flex-col gap-3").children(
                                  h.div.class("sp-surface p-3 flex items-center justify-between gap-2").children(
                                    h.div.class("flex items-center gap-2").children(
                                      st.visibility === "public" ? globeIcon(h) : lockIcon(h),
                                      h.span.class("font-medium text-[var(--sp-text)]").children(`Visibility: ${st.visibility}`)
                                    ),
                                    h.button
                                      .attr("type", "button")
                                      .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
                                      .on("click", opts.onAction("toggle-visibility"))
                                      .children(checkIcon(h, "w-3 h-3"), h.span.children("Toggle"))
                                  )
                                )
                  )
                )
            )
          : h.span.class("hidden").children("")
    );
}
