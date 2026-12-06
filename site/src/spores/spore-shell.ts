import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import type { View } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import { animatedSporeMark } from "../chrome";
import { attachEmbeddedPty } from "../pty-embed";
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
  panelRightIcon,
  plusIcon,
  refreshIcon,
  shieldCheckIcon,
  terminalIcon,
} from "./icons";
import type { RepoActions, RepoBrowserState, SporeWorkbenchMeta } from "./stage-repo";

export type SporeShellInspectorTab = "history" | "imprint" | "snapshots" | "traces" | "network" | "settings";

export type SporeShellStage =
  | { readonly kind: "display" }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "split"; readonly path: string };

export type SporeShellOverlay =
  | { readonly kind: "none" }
  | { readonly kind: "palette"; readonly query: string }
  | { readonly kind: "inspector"; readonly tab: SporeShellInspectorTab };

export interface SporeShellPtyTab {
  readonly id: string;
  readonly title: string;
}

export interface SporeShellState {
  readonly activeBox: string;
  readonly stage: SporeShellStage;
  readonly explorer: "closed" | "tree";
  readonly collapsedDirs: ReadonlyArray<string>;
  readonly terminal: {
    readonly open: boolean;
    readonly height: "compact" | "tall";
    readonly tabs: ReadonlyArray<SporeShellPtyTab>;
    readonly activeTabId: string;
    readonly nextId: number;
  };
  readonly overlay: SporeShellOverlay;
  readonly copiedKey: string | null;
}

export const INITIAL_SPORE_SHELL_STATE: SporeShellState = {
  activeBox: "",
  stage: { kind: "display" },
  explorer: "closed",
  collapsedDirs: [],
  terminal: {
    open: false,
    height: "compact",
    tabs: [{ id: "sh-1", title: "sh-1" }],
    activeTabId: "sh-1",
    nextId: 2,
  },
  overlay: { kind: "none" },
  copiedKey: null,
};

export function resetSporeShellForBox(box: string, prev?: SporeShellState): SporeShellState {
  if (prev && prev.activeBox === box) {return prev;}
  return {
    ...INITIAL_SPORE_SHELL_STATE,
    activeBox: box,
    explorer: prev?.explorer ?? "closed",
  };
}

export function reduceSporeShellState(
  st: SporeShellState,
  action: string,
  arg = "",
  fallbackFile = "README.md"
): SporeShellState {
  if (action === "stage-display") {
    return { ...st, stage: { kind: "display" } };
  }
  if (action === "stage-file") {
    const path = arg || (st.stage.kind === "display" ? fallbackFile : st.stage.path);
    return { ...st, stage: { kind: "file", path }, overlay: { kind: "none" } };
  }
  if (action === "stage-split") {
    const path = arg || (st.stage.kind === "display" ? fallbackFile : st.stage.path);
    return { ...st, stage: { kind: "split", path }, overlay: { kind: "none" } };
  }
  if (action === "select-file") {
    const path = arg || fallbackFile;
    if (st.stage.kind === "split") {
      return { ...st, stage: { kind: "split", path }, overlay: { kind: "none" } };
    }
    return { ...st, stage: { kind: "file", path }, overlay: { kind: "none" } };
  }
  if (action === "toggle-explorer") {
    return { ...st, explorer: st.explorer === "tree" ? "closed" : "tree" };
  }
  if (action === "toggle-dir") {
    const exists = st.collapsedDirs.includes(arg);
    return {
      ...st,
      collapsedDirs: exists ? st.collapsedDirs.filter((d) => d !== arg) : [...st.collapsedDirs, arg],
    };
  }
  if (action === "toggle-terminal") {
    return { ...st, terminal: { ...st.terminal, open: !st.terminal.open } };
  }
  if (action === "terminal-height") {
    const height = arg === "tall" ? "tall" : "compact";
    return { ...st, terminal: { ...st.terminal, open: true, height } };
  }
  if (action === "terminal-new-tab") {
    const id = `sh-${st.terminal.nextId}`;
    return {
      ...st,
      terminal: {
        ...st.terminal,
        open: true,
        tabs: [...st.terminal.tabs, { id, title: id }],
        activeTabId: id,
        nextId: st.terminal.nextId + 1,
      },
    };
  }
  if (action === "terminal-select-tab") {
    return { ...st, terminal: { ...st.terminal, open: true, activeTabId: arg } };
  }
  if (action === "terminal-close-tab") {
    if (st.terminal.tabs.length <= 1) {
      return { ...st, terminal: { ...st.terminal, open: false } };
    }
    const remaining = st.terminal.tabs.filter((t) => t.id !== arg);
    const activeTabId = st.terminal.activeTabId === arg ? remaining[remaining.length - 1].id : st.terminal.activeTabId;
    return { ...st, terminal: { ...st.terminal, tabs: remaining, activeTabId } };
  }
  if (action === "toggle-palette") {
    return {
      ...st,
      overlay: st.overlay.kind === "palette" ? { kind: "none" } : { kind: "palette", query: "" },
    };
  }
  if (action === "palette-query") {
    return { ...st, overlay: { kind: "palette", query: arg } };
  }
  if (action === "open-inspector") {
    const valid: ReadonlyArray<SporeShellInspectorTab> = [
      "history",
      "imprint",
      "snapshots",
      "traces",
      "network",
      "settings",
    ];
    const tab = valid.includes(arg as SporeShellInspectorTab) ? (arg as SporeShellInspectorTab) : "history";
    return { ...st, overlay: { kind: "inspector", tab } };
  }
  if (action === "toggle-inspector") {
    if (st.overlay.kind === "inspector") {
      return { ...st, overlay: { kind: "none" } };
    }
    return { ...st, overlay: { kind: "inspector", tab: "history" } };
  }
  if (action === "close-overlay") {
    return { ...st, overlay: { kind: "none" } };
  }
  if (action === "copied") {
    return { ...st, copiedKey: arg || null };
  }
  return st;
}

interface TreeNode {
  readonly name: string;
  readonly path: string;
  readonly kind: "dir" | "file";
  readonly size?: number;
  readonly children?: ReadonlyArray<TreeNode>;
}

function buildNestedTree(files: ReadonlyArray<{ readonly path: string; readonly size: number }>): ReadonlyArray<TreeNode> {
  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    files: Array<{ name: string; path: string; size: number }>;
  }
  const root: MutableDir = { name: "", path: "", dirs: new Map(), files: [] };
  for (const entry of files) {
    const clean = entry.path.replace(/^\/+/, "");
    if (!clean) {continue;}
    const parts = clean.split("/");
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const nextPath = cur.path ? `${cur.path}/${seg}` : seg;
      let next = cur.dirs.get(seg);
      if (!next) {
        next = { name: seg, path: nextPath, dirs: new Map(), files: [] };
        cur.dirs.set(seg, next);
      }
      cur = next;
    }
    cur.files.push({ name: parts[parts.length - 1], path: clean, size: entry.size });
  }
  const toNodes = (dir: MutableDir): ReadonlyArray<TreeNode> => {
    const dirs = [...dir.dirs.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (d): TreeNode => ({
          name: d.name,
          path: d.path,
          kind: "dir",
          children: toNodes(d),
        })
      );
    const leafFiles = [...dir.files]
      .sort((a, b) => {
        if (a.name.toLowerCase() === "readme.md") {return -1;}
        if (b.name.toLowerCase() === "readme.md") {return 1;}
        return a.name.localeCompare(b.name);
      })
      .map(
        (f): TreeNode => ({
          name: f.name,
          path: f.path,
          kind: "file",
          size: f.size,
        })
      );
    return [...dirs, ...leafFiles];
  };
  return toNodes(root);
}

function formatBytes(n: number): string {
  if (n < 1024) {return `${n} B`;}
  if (n < 1024 * 1024) {return `${(n / 1024).toFixed(1)} KB`;}
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const SporeShellInteractionMount = Mount.make("SporeShellInteractionMount", { args: {} }, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const setIframePointerEvents = (val: string) => {
        for (const frame of node.querySelectorAll<HTMLIFrameElement>("iframe")) {
          frame.style.pointerEvents = val;
        }
      };

      const onKey = (ev: KeyboardEvent) => {
        const key = ev.key.toLowerCase();
        if ((ev.metaKey || ev.ctrlKey) && key === "k") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-shell-palette")?.click();
          return;
        }
        if (ev.ctrlKey && (ev.key === "`" || ev.code === "Backquote")) {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-shell-terminal-toggle")?.click();
          return;
        }
        if ((ev.metaKey || ev.ctrlKey) && key === "b") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-shell-explorer-toggle")?.click();
          return;
        }
        if (ev.key === "Escape") {
          node.querySelector<HTMLButtonElement>("#btn-shell-close-overlay")?.click();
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
        setIframePointerEvents("");
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        activeHandle = null;
      };

      const onPointerDown = (ev: PointerEvent) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-shell-resize]");
        if (!target) {return;}
        const kind = target.dataset.shellResize as "explorer" | "split" | "terminal" | undefined;
        if (!kind) {return;}
        ev.preventDefault();
        activeHandle = { kind, el: target, pointerId: ev.pointerId };
        target.setAttribute("data-dragging", "true");
        try {
          target.setPointerCapture(ev.pointerId);
        } catch {
          void 0;
        }
        setIframePointerEvents("none");
        document.body.style.userSelect = "none";
        document.body.style.cursor = kind === "terminal" ? "row-resize" : "col-resize";
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (!activeHandle) {return;}
        if (activeHandle.kind === "explorer") {
          const rect = node.getBoundingClientRect();
          const maxW = Math.min(480, Math.max(240, rect.width - 320));
          const next = Math.round(Math.max(168, Math.min(maxW, ev.clientX - rect.left)));
          node.style.setProperty("--sh-explorer-w", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
          return;
        }
        if (activeHandle.kind === "split") {
          const splitEl = node.querySelector<HTMLElement>("[data-shell-split]");
          if (!splitEl) {return;}
          const rect = splitEl.getBoundingClientRect();
          if (rect.width <= 0) {return;}
          const pct = Math.round(Math.max(22, Math.min(78, ((ev.clientX - rect.left) / rect.width) * 100)));
          node.style.setProperty("--sh-split-pct", `${pct}%`);
          activeHandle.el.setAttribute("aria-valuenow", String(pct));
          return;
        }
        if (activeHandle.kind === "terminal") {
          const rect = node.getBoundingClientRect();
          const maxH = Math.max(180, Math.round(rect.height * 0.72));
          const next = Math.round(Math.max(120, Math.min(maxH, rect.bottom - 28 - ev.clientY)));
          node.style.setProperty("--sh-term-h", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
        }
      };

      const onDoubleClick = (ev: MouseEvent) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-shell-resize]");
        if (!target) {return;}
        const kind = target.dataset.shellResize;
        if (kind === "explorer") {node.style.setProperty("--sh-explorer-w", "252px");}
        if (kind === "split") {node.style.setProperty("--sh-split-pct", "50%");}
        if (kind === "terminal") {node.style.setProperty("--sh-term-h", "220px");}
      };

      const onClickPreset = (ev: MouseEvent) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-shell-term-preset]");
        if (!btn) {return;}
        const preset = btn.dataset.shellTermPreset;
        if (preset === "tall") {node.style.setProperty("--sh-term-h", "360px");}
        else if (preset === "compact") {node.style.setProperty("--sh-term-h", "220px");}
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

const SporeShellPtyMount = Mount.make(
  "SporeShellPtyMount",
  { args: { box: Schema.String, tabId: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        attachEmbeddedPty(node, {
          id: `shell-pty-${args.box}-${args.tabId}`,
          box: args.box,
          session: `${args.box}-${args.tabId}`,
          initialCmd: null,
          restoreSnapshot: null,
        })
      ),
      (detach) => Effect.sync(detach)
    ).pipe(Effect.as(Component.noop))
);

export function renderSporeShellView<M>(
  h: Html.H<M>,
  opts: {
    readonly meta: SporeWorkbenchMeta;
    readonly shell: SporeShellState;
    readonly repo: RepoBrowserState;
    readonly repoActions: RepoActions<M>;
    readonly displayNode: View.Input<M, never>;
    readonly onShellAction: (action: string, arg?: string) => M;
    readonly onHome: () => M;
    readonly onOpenOwner: (handle: string) => M;
    readonly onOpenBox: (boxName: string) => M;
    readonly onCopyText: (key: string, text: string) => M;
  }
) {
  const { meta, shell, repo, repoActions } = opts;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://spore.customer0.dev";
  const cloneUrl = `${origin}/git/${encodeURIComponent(meta.boxName)}.git`;
  const liveUrl = `${origin}/live/${encodeURIComponent(meta.boxName)}/`;
  const mcpUrl = `${origin}/mcp`;
  const canonicalPath = `/${meta.ownerHandle}/${meta.displayName}`;
  const tree = buildNestedTree(repo.files);
  const firstFile =
    repo.selectedPath ||
    repo.files.find((f) => f.path.toLowerCase() === "readme.md")?.path ||
    repo.files[0]?.path ||
    "README.md";
  const activeFilePath = shell.stage.kind === "display" ? repo.selectedPath : shell.stage.path || firstFile;
  const activeTermTab = shell.terminal.tabs.find((t) => t.id === shell.terminal.activeTabId) || shell.terminal.tabs[0];

  const renderTreeNodes = (nodes: ReadonlyArray<TreeNode>, depth: number): ReadonlyArray<View.Input<M, never>> => {
    const out: Array<View.Input<M, never>> = [];
    for (const node of nodes) {
      if (node.kind === "dir") {
        const collapsed = shell.collapsedDirs.includes(node.path);
        out.push(
          h.button
            .key(`dir-${node.path}`)
            .attr("type", "button")
            .attr("style", `padding-left: ${10 + depth * 12}px`)
            .class("w-full pr-2.5 py-1 text-left flex items-center gap-1.5 text-xs font-mono text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer")
            .on("click", opts.onShellAction("toggle-dir", node.path))
            .children(
              h.span.class("w-3 text-center text-[10px] opacity-70").children(collapsed ? "▸" : "▾"),
              h.span.class("truncate font-medium").children(`${node.name}/`)
            )
        );
        if (!collapsed && node.children) {
          out.push(...renderTreeNodes(node.children, depth + 1));
        }
      } else {
        const selected = shell.stage.kind !== "display" && activeFilePath === node.path;
        out.push(
          h.button
            .key(`file-${node.path}`)
            .attr("type", "button")
            .attr("style", `padding-left: ${22 + depth * 12}px`)
            .class(
              selected
                ? "w-full pr-2.5 py-1 text-left flex items-center justify-between gap-2 text-xs font-mono bg-[var(--sp-accent-bg)] text-[var(--sp-accent)] font-medium cursor-pointer"
                : "w-full pr-2.5 py-1 text-left flex items-center justify-between gap-2 text-xs font-mono text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer"
            )
            .on("click", opts.onShellAction("select-file", node.path))
            .children(
              h.span.class("inline-flex items-center gap-1.5 min-w-0").children(
                fileIcon(h, "w-3.5 h-3.5 shrink-0 opacity-70"),
                h.span.class("truncate").children(node.name)
              ),
              node.size !== undefined
                ? h.span.class("text-[10px] text-[var(--sp-text-muted)] tabular-nums shrink-0").children(formatBytes(node.size))
                : h.span.class("hidden").children("")
            )
        );
      }
    }
    return out;
  };

  const renderCodePane = (path: string) => {
    const content = repo.fileContent ?? "";
    const lines = content.split("\n");
    return h.div.class("h-full flex flex-col min-h-0 bg-[var(--sp-base)]").children(
      h.div.class("h-9 shrink-0 px-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
        h.div.class("flex items-center gap-2 min-w-0").children(
          fileIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
          h.span.class("text-xs font-mono text-[var(--sp-text)] truncate").children(path),
          repo.fileLoading
            ? h.span.class("text-[11px] text-[var(--sp-text-muted)]").children("loading…")
            : h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] hidden sm:inline tabular-nums").children(`${lines.length} lines`)
        ),
        h.div.class("flex items-center gap-1.5 shrink-0").children(
          repo.editing
            ? h.button
                .attr("type", "button")
                .attr("disabled", repo.saving ? "true" : undefined)
                .class("sp-btn sp-btn-primary sp-btn-xs")
                .on("click", repoActions.onSaveFile())
                .children(repo.saving ? "Saving…" : "Save")
            : h.span.class("hidden").children(""),
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-secondary sp-btn-xs")
            .on("click", repoActions.onToggleEdit())
            .children(editIcon(h, "w-3 h-3"), h.span.children(repo.editing ? "Cancel" : "Edit")),
          shell.stage.kind === "file"
            ? h.button
                .attr("type", "button")
                .attr("title", "Show alongside Display")
                .attr("aria-label", "Show alongside Display")
                .class("sp-btn sp-btn-ghost sp-btn-xs hidden lg:inline-flex")
                .on("click", opts.onShellAction("stage-split", path))
                .children("◫")
            : h.button
                .attr("type", "button")
                .attr("title", "Expand file")
                .attr("aria-label", "Expand file")
                .class("sp-btn sp-btn-ghost sp-btn-xs hidden lg:inline-flex")
                .on("click", opts.onShellAction("stage-file", path))
                .children("▢"),
          h.button
            .attr("type", "button")
            .attr("title", "Back to Display")
            .attr("aria-label", "Close file")
            .class("sp-btn sp-btn-ghost sp-btn-xs")
            .on("click", opts.onShellAction("stage-display"))
            .children("×")
        )
      ),
      repo.editing
        ? h.textarea
            .prop("value", repo.draftContent)
            .on("input", (ev) => repoActions.onDraftChange(ev.value))
            .attr("spellcheck", "false")
            .class("flex-1 w-full p-4 bg-[var(--sp-base)] text-[var(--sp-text)] font-mono text-xs leading-6 resize-none focus:outline-none")
        : h.div.class("flex-1 overflow-auto p-3 sm:p-4 font-mono text-xs leading-6").children(
            repo.fileLoading
              ? h.div.class("py-10 text-center text-[var(--sp-text-muted)]").children(`Reading ${path} from ${meta.boxName}…`)
              : repo.fileContent === null
                ? h.div.class("py-10 text-center text-[var(--sp-text-muted)]").children("Select a file from Explorer to inspect or edit it.")
                : h.div.class("flex flex-col").children(
                    ...lines.map((line, i) =>
                      h.div.key(`ln-${i}`).class("flex gap-3 hover:bg-[var(--sp-hover)] rounded px-1").children(
                        h.span.class("w-8 text-right select-none text-[var(--sp-text-muted)] shrink-0 tabular-nums").children(String(i + 1)),
                        h.span.class("whitespace-pre-wrap break-all text-[var(--sp-text)]").children(line || " ")
                      )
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
    ...repo.files.slice(0, 24).map((f) => ({
      group: "File",
      label: f.path,
      hint: formatBytes(f.size),
      action: () => opts.onShellAction("select-file", f.path),
    })),
    { group: "View", label: "Show Display", hint: "Default", action: () => opts.onShellAction("stage-display") },
    { group: "View", label: `Side-by-side with ${activeFilePath || firstFile}`, hint: "Desktop", action: () => opts.onShellAction("stage-split", activeFilePath || firstFile) },
    { group: "Layout", label: shell.explorer === "tree" ? "Hide Explorer" : "Show Explorer", hint: "⌘B", action: () => opts.onShellAction("toggle-explorer") },
    { group: "Layout", label: shell.terminal.open ? "Hide Terminal dock" : "Open Terminal dock", hint: "⌃`", action: () => opts.onShellAction("toggle-terminal") },
    { group: "Panel", label: "History & Rewind", hint: `step #${repo.currentStep}`, action: () => opts.onShellAction("open-inspector", "history") },
    { group: "Panel", label: "Imprint & Grounded Ask", hint: repo.sealHash ? "sealed" : "unsealed", action: () => opts.onShellAction("open-inspector", "imprint") },
    { group: "Panel", label: "Snapshots & State", hint: "DO SQLite", action: () => opts.onShellAction("open-inspector", "snapshots") },
    { group: "Panel", label: "Traces & Warden", hint: "kwtel", action: () => opts.onShellAction("open-inspector", "traces") },
    { group: "Panel", label: "Network & Endpoints", hint: "Git / MCP", action: () => opts.onShellAction("open-inspector", "network") },
    { group: "Panel", label: "Settings & Full Console", hint: meta.boxName, action: () => opts.onShellAction("open-inspector", "settings") },
    { group: "Action", label: `Fork ${meta.displayName}`, hint: "Clone DO", action: () => repoActions.onForkBox(meta.boxName) },
    { group: "Action", label: "Copy git clone command", hint: "Git HTTP", action: () => repoActions.onCopyClone(`git clone ${cloneUrl}`) },
    { group: "Action", label: "Open dedicated full console", hint: `/box/${meta.boxName}`, action: () => opts.onOpenBox(meta.boxName) },
  ];

  const paletteQuery = shell.overlay.kind === "palette" ? shell.overlay.query.trim().toLowerCase() : "";
  const filteredPalette = paletteQuery
    ? paletteItems.filter((it) => `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(paletteQuery))
    : paletteItems;

  return h.div
    .attr("data-spore-shell", meta.boxName)
    .attr("style", "--sh-explorer-w: 252px; --sh-split-pct: 50%; --sh-term-h: 220px;")
    .onMount(SporeShellInteractionMount({}))
    .class("h-screen w-screen flex flex-col overflow-hidden bg-[var(--sp-canvas)] text-[var(--sp-text)]")
    .children(
      h.header
        .class("h-11 shrink-0 border-b border-[var(--sp-hairline)] bg-[var(--sp-base)] px-3 flex items-center justify-between gap-2")
        .children(
          h.div.class("flex items-center gap-1.5 min-w-0").children(
            h.button
              .attr("type", "button")
              .attr("title", "Spore home")
              .class("inline-flex items-center gap-1.5 text-sm font-semibold tracking-tight text-[var(--sp-text)] hover:opacity-80 cursor-pointer shrink-0")
              .on("click", opts.onHome())
              .children(animatedSporeMark(h, 20)),
            h.span.class("text-[var(--sp-text-muted)] text-xs hidden sm:inline").children("/"),
            h.button
              .attr("type", "button")
              .class("hidden sm:inline text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer truncate")
              .on("click", opts.onOpenOwner(meta.ownerHandle))
              .children(meta.ownerHandle),
            h.span.class("text-[var(--sp-text-muted)] text-xs").children("/"),
            h.button
              .attr("type", "button")
              .id("btn-shell-explorer-toggle")
              .attr("title", "Toggle file explorer (⌘B)")
              .attr("aria-pressed", shell.explorer === "tree" ? "true" : "false")
              .class(
                shell.explorer === "tree"
                  ? "inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--sp-accent-border)] bg-[var(--sp-accent-bg)] text-xs font-mono font-semibold text-[var(--sp-accent)] cursor-pointer truncate max-w-[180px] sm:max-w-[240px]"
                  : "inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-transparent hover:border-[var(--sp-hairline)] hover:bg-[var(--sp-hover)] text-xs font-mono font-semibold text-[var(--sp-text)] cursor-pointer truncate max-w-[180px] sm:max-w-[240px]"
              )
              .on("click", opts.onShellAction("toggle-explorer"))
              .children(
                fileIcon(h, "w-3.5 h-3.5 shrink-0 opacity-75"),
                h.span.class("truncate").children(meta.displayName)
              ),
            meta.badge
              ? h.span.class("hidden xl:inline-flex items-center px-1.5 py-0.5 rounded-md border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] text-[10px] font-mono text-[var(--sp-text-muted)] shrink-0").children(meta.badge)
              : h.span.class("hidden").children("")
          ),

          h.div.class("flex items-center gap-1.5 shrink-0").children(
            h.button
              .attr("type", "button")
              .class("sp-btn sp-btn-ghost sp-btn-xs hidden lg:inline-flex")
              .on("click", repoActions.onForkBox(meta.boxName))
              .children(forkIcon(h, "w-3.5 h-3.5"), h.span.children("Fork")),
            h.button
              .attr("type", "button")
              .id("btn-shell-palette")
              .attr("title", "Command palette (⌘K)")
              .class("sp-btn sp-btn-secondary sp-btn-xs font-mono")
              .on("click", opts.onShellAction("toggle-palette"))
              .children("⌘K"),
            h.button
              .attr("type", "button")
              .id("btn-shell-drawer-toggle")
              .attr("title", "Toggle side panel")
              .attr("aria-label", "Toggle side panel")
              .attr("aria-pressed", shell.overlay.kind === "inspector" ? "true" : "false")
              .class(
                shell.overlay.kind === "inspector"
                  ? "sp-btn sp-btn-secondary sp-btn-xs border-[var(--sp-accent-border)] text-[var(--sp-accent)]"
                  : "sp-btn sp-btn-ghost sp-btn-xs"
              )
              .on("click", opts.onShellAction("toggle-inspector"))
              .children(panelRightIcon(h, "w-4 h-4"))
          )
        ),

      h.div.class("flex-1 min-h-0 flex overflow-hidden").children(
        shell.explorer === "tree"
          ? h.aside
              .attr("style", "width: var(--sh-explorer-w)")
              .class("shrink-0 border-r border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col min-h-0 overflow-hidden")
              .children(
                h.div.class("h-9 shrink-0 px-3 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2").children(
                  h.span.class("text-[11px] font-mono uppercase tracking-wider text-[var(--sp-text-muted)]").children(
                    repo.loading ? "Files…" : `Files (${repo.files.length})`
                  ),
                  h.div.class("flex items-center gap-1").children(
                    h.button
                      .attr("type", "button")
                      .attr("title", "Refresh workspace files")
                      .class("p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", repoActions.onRefresh(meta.boxName))
                      .children(refreshIcon(h, "w-3 h-3")),
                    h.button
                      .attr("type", "button")
                      .attr("title", "Hide explorer")
                      .class("px-1.5 py-0.5 rounded hover:bg-[var(--sp-hover)] text-[11px] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", opts.onShellAction("toggle-explorer"))
                      .children("×")
                  )
                ),
                h.div.class("flex-1 overflow-y-auto py-1.5").children(
                  tree.length === 0
                    ? h.div.class("px-3 py-6 text-xs text-[var(--sp-text-muted)]").children(
                        repo.loading ? "Loading workspace files…" : "No files yet. Create one below or run a command."
                      )
                    : h.div.class("flex flex-col").children(...renderTreeNodes(tree, 0))
                ),
                h.form
                  .class("p-2 border-t border-[var(--sp-hairline)] flex items-center gap-1.5 shrink-0")
                  .on("submit", () => repoActions.onCreateFile(), { preventDefault: true })
                  .children(
                    h.input
                      .attr("type", "text")
                      .attr("placeholder", "new/file.txt")
                      .prop("value", repo.newFilePath)
                      .on("input", (ev) => repoActions.onNewFilePath(ev.value))
                      .class("sp-input sp-input-sm flex-1 min-w-0 font-mono text-[11px]"),
                    h.button
                      .attr("type", "submit")
                      .attr("aria-label", "Create file")
                      .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                      .children(plusIcon(h, "w-3 h-3"))
                  )
              )
          : h.span.class("hidden").children(""),

        shell.explorer === "tree"
          ? h.div
              .attr("role", "separator")
              .attr("aria-orientation", "vertical")
              .attr("aria-label", "Resize explorer")
              .attr("aria-valuemin", "168")
              .attr("aria-valuemax", "480")
              .attr("aria-valuenow", "252")
              .attr("data-shell-resize", "explorer")
              .attr("title", "Drag to resize · double-click to reset")
              .class("w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-[var(--sp-accent-border)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors hidden sm:block")
              .children("")
          : h.span.class("hidden").children(""),

        h.div.class("flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden").children(
          h.main.class("flex-1 min-h-0 overflow-hidden bg-[var(--sp-canvas)]").children(
            shell.stage.kind === "display"
              ? h.div.class("h-full w-full overflow-y-auto").children(opts.displayNode)
              : shell.stage.kind === "file"
                ? renderCodePane(shell.stage.path || firstFile)
                : h.div
                    .attr("data-shell-split", "1")
                    .class("h-full w-full flex flex-col lg:flex-row overflow-hidden")
                    .children(
                      h.div
                        .attr("style", "flex-basis: var(--sh-split-pct)")
                        .class("min-w-0 min-h-0 flex-1 lg:flex-none overflow-y-auto border-b lg:border-b-0 border-[var(--sp-hairline)]")
                        .children(opts.displayNode),
                      h.div
                        .attr("role", "separator")
                        .attr("aria-orientation", "vertical")
                        .attr("aria-label", "Resize split panes")
                        .attr("aria-valuemin", "22")
                        .attr("aria-valuemax", "78")
                        .attr("aria-valuenow", "50")
                        .attr("data-shell-resize", "split")
                        .attr("title", "Drag to resize · double-click to reset")
                        .class("hidden lg:block w-1.5 shrink-0 cursor-col-resize bg-[var(--sp-hairline)] hover:bg-[var(--sp-accent-border)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors")
                        .children(""),
                      h.div.class("flex-1 min-w-0 min-h-0 overflow-hidden").children(
                        renderCodePane(shell.stage.path || firstFile)
                      )
                    )
          ),

          shell.terminal.open
            ? h.div
                .attr("role", "separator")
                .attr("aria-orientation", "horizontal")
                .attr("aria-label", "Resize terminal")
                .attr("aria-valuemin", "120")
                .attr("aria-valuemax", "520")
                .attr("aria-valuenow", "220")
                .attr("data-shell-resize", "terminal")
                .attr("title", "Drag to resize · double-click to reset")
                .class("h-1.5 shrink-0 cursor-row-resize bg-[var(--sp-hairline)] hover:bg-[var(--sp-accent-border)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors")
                .children("")
            : h.span.class("hidden").children(""),

          shell.terminal.open
            ? h.section
                .attr("aria-label", "Terminal dock")
                .attr("style", "height: var(--sh-term-h)")
                .class("shrink-0 flex flex-col bg-[var(--sp-base)] overflow-hidden")
                .children(
                  h.div.class("h-8 shrink-0 px-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-1 overflow-x-auto min-w-0").children(
                      ...shell.terminal.tabs.map((tab) => {
                        const active = tab.id === activeTermTab.id;
                        return h.div
                          .key(`sh-term-tab-${tab.id}`)
                          .class(
                            active
                              ? "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--sp-base)] border border-[var(--sp-hairline)] text-[11px] font-mono text-[var(--sp-text)]"
                              : "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono text-[var(--sp-text-muted)] hover:text-[var(--sp-text)]"
                          )
                          .children(
                            h.button
                              .attr("type", "button")
                              .class("inline-flex items-center gap-1 cursor-pointer")
                              .on("click", opts.onShellAction("terminal-select-tab", tab.id))
                              .children(terminalIcon(h, "w-3 h-3"), h.span.children(tab.title)),
                            h.button
                              .attr("type", "button")
                              .attr("aria-label", `Close ${tab.title}`)
                              .class("text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer leading-none")
                              .on("click", opts.onShellAction("terminal-close-tab", tab.id))
                              .children("×")
                          );
                      }),
                      h.button
                        .attr("type", "button")
                        .attr("title", "New terminal tab")
                        .class("inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onShellAction("terminal-new-tab"))
                        .children(plusIcon(h, "w-3 h-3"))
                    ),
                    h.div.class("flex items-center gap-1 text-[11px] font-mono text-[var(--sp-text-muted)] shrink-0").children(
                      h.button
                        .attr("type", "button")
                        .attr("data-shell-term-preset", shell.terminal.height === "tall" ? "compact" : "tall")
                        .class("px-1.5 py-0.5 rounded hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onShellAction("terminal-height", shell.terminal.height === "tall" ? "compact" : "tall"))
                        .children(shell.terminal.height === "tall" ? "Compact" : "Expand"),
                      h.button
                        .attr("type", "button")
                        .class("px-1.5 py-0.5 rounded hover:bg-[var(--sp-hover)] cursor-pointer")
                        .on("click", opts.onShellAction("toggle-terminal"))
                        .children("Hide")
                    )
                  ),
                  h.div
                    .key(`sh-pty-host-${meta.boxName}-${activeTermTab.id}`)
                    .class("flex-1 min-h-0 w-full overflow-hidden bg-[var(--sp-base)]")
                    .onMount(SporeShellPtyMount({ box: meta.boxName, tabId: activeTermTab.id }))
                    .children("")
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
              .id("btn-shell-terminal-toggle")
              .class(
                shell.terminal.open
                  ? "inline-flex items-center gap-1.5 text-[var(--sp-text)] font-medium cursor-pointer"
                  : "inline-flex items-center gap-1.5 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
              )
              .on("click", opts.onShellAction("toggle-terminal"))
              .children(
                terminalIcon(h, "w-3 h-3"),
                h.span.children(`Terminal (${shell.terminal.tabs.length})`),
                h.span.class("hidden sm:inline opacity-60").children("⌃`")
              ),
            repo.notice
              ? h.span.class("hidden md:inline text-[var(--sp-accent)] truncate").children(repo.notice)
              : repo.error
                ? h.span.class("hidden md:inline text-[var(--sp-danger)] truncate").children(repo.error)
                : h.span.class("hidden").children("")
          ),
          h.div.class("flex items-center gap-3 shrink-0 tabular-nums").children(
            h.button
              .attr("type", "button")
              .class("hover:text-[var(--sp-text)] cursor-pointer")
              .on("click", opts.onShellAction("toggle-explorer"))
              .children(`${repo.files.length} files`),
            h.button
              .attr("type", "button")
              .class("hover:text-[var(--sp-text)] cursor-pointer")
              .on("click", opts.onShellAction("open-inspector", "history"))
              .children(`step #${repo.currentStep}`),
            h.button
              .attr("type", "button")
              .class("inline-flex items-center gap-1 text-[var(--sp-accent)] cursor-pointer")
              .on("click", opts.onShellAction("open-inspector", "traces"))
              .children(
                h.span.class("w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                h.span.children("Warden")
              )
          )
        ),

      shell.overlay.kind === "palette"
        ? h.div
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", "Command palette")
            .class("fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4")
            .children(
              h.div.class("fixed inset-0").on("click", opts.onShellAction("close-overlay")).children(""),
              h.div.class("relative z-10 w-full max-w-lg rounded-xl border border-[var(--sp-control)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col").children(
                h.div.class("px-3.5 py-2.5 border-b border-[var(--sp-hairline)] flex items-center gap-2").children(
                  codeIcon(h, "w-4 h-4 text-[var(--sp-text-muted)]"),
                  h.input
                    .attr("type", "search")
                    .attr("autofocus", "true")
                    .attr("placeholder", "Jump to file, open panel, or run action…")
                    .prop("value", shell.overlay.query)
                    .on("input", (ev) => opts.onShellAction("palette-query", ev.value))
                    .class("flex-1 bg-transparent border-0 text-sm text-[var(--sp-text)] focus:outline-none"),
                  h.button
                    .attr("type", "button")
                    .id("btn-shell-close-overlay")
                    .class("text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] cursor-pointer")
                    .on("click", opts.onShellAction("close-overlay"))
                    .children("ESC")
                ),
                h.div.class("max-h-[340px] overflow-y-auto py-1.5").children(
                  filteredPalette.length === 0
                    ? h.div.class("px-4 py-8 text-center text-xs text-[var(--sp-text-muted)]").children("No matching files or actions.")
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
        : shell.overlay.kind === "inspector"
          ? h.div
              .attr("role", "dialog")
              .attr("aria-modal", "true")
              .attr("aria-label", "Details panel")
              .class("fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex justify-end")
              .children(
                h.div.class("flex-1").on("click", opts.onShellAction("close-overlay")).children(""),
                h.aside.class("relative z-10 w-full max-w-[440px] h-full bg-[var(--sp-base)] border-l border-[var(--sp-control)] shadow-2xl flex flex-col overflow-hidden").children(
                  h.div.class("h-11 shrink-0 px-4 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-2 min-w-0").children(
                      panelRightIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
                      h.span.class("text-xs font-mono font-medium text-[var(--sp-text)] truncate").children(canonicalPath)
                    ),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-close-overlay")
                      .attr("aria-label", "Close panel")
                      .class("text-sm leading-none px-2 py-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", opts.onShellAction("close-overlay"))
                      .children("×")
                  ),
                  h.div.class("shrink-0 px-3 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center gap-1 overflow-x-auto").children(
                    ...(
                      [
                        { id: "history", label: "History" },
                        { id: "imprint", label: "Imprint" },
                        { id: "snapshots", label: "Snapshots" },
                        { id: "traces", label: "Traces" },
                        { id: "network", label: "Network" },
                        { id: "settings", label: "Settings" },
                      ] as const
                    ).map((t) => {
                      const active = shell.overlay.kind === "inspector" && shell.overlay.tab === t.id;
                      return h.button
                        .key(`insp-${t.id}`)
                        .attr("type", "button")
                        .class(
                          active
                            ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-base)] text-[var(--sp-text)] border border-[var(--sp-hairline)] cursor-pointer shrink-0"
                            : "px-2.5 py-1 rounded-md text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer shrink-0"
                        )
                        .on("click", opts.onShellAction("open-inspector", t.id))
                        .children(t.label);
                    })
                  ),
                  h.div.class("flex-1 overflow-y-auto p-4 flex flex-col gap-3").children(
                    shell.overlay.tab === "history"
                      ? h.div.class("flex flex-col gap-2.5").children(
                          h.div.class("flex items-center justify-between").children(
                            h.span.class("text-xs font-medium text-[var(--sp-text)]").children("Workspace commits"),
                            h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(`step #${repo.currentStep}`)
                          ),
                          repo.history.length === 0
                            ? h.div.class("p-4 rounded-xl border border-dashed border-[var(--sp-hairline)] text-xs text-[var(--sp-text-muted)]").children(
                                "No commits recorded yet. Edit a file or run a command to create step #1."
                              )
                            : h.div.class("flex flex-col gap-2").children(
                                ...repo.history.map((step) =>
                                  h.div
                                    .key(`hist-${step.step}`)
                                    .class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2")
                                    .children(
                                      h.div.class("min-w-0").children(
                                        h.div.class("flex items-center gap-1.5 text-xs font-mono text-[var(--sp-text)]").children(
                                          historyIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
                                          h.span.class("font-semibold").children(`#${step.step}`),
                                          h.span.class("truncate text-[var(--sp-text-subtle)]").children(step.summary || step.kind || "commit")
                                        )
                                      ),
                                      h.button
                                        .attr("type", "button")
                                        .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                                        .on("click", repoActions.onRewindStep(step.step))
                                        .children("Rewind")
                                    )
                                )
                              )
                        )
                      : shell.overlay.tab === "imprint"
                        ? h.div.class("flex flex-col gap-3").children(
                            h.div.class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                              h.div.class("min-w-0").children(
                                h.div.class("flex items-center gap-1.5 text-xs font-semibold text-[var(--sp-text)]").children(
                                  shieldCheckIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
                                  h.span.children(repo.sealHash ? "Sealed commit imprint" : "Not sealed yet")
                                ),
                                h.div.class("text-[11px] font-mono text-[var(--sp-text-muted)] truncate mt-0.5").children(
                                  repo.sealHash ? `${repo.sealHash.slice(0, 24)}… · ${repo.sealFileCount} files` : "Generate a SHA-256 content-addressed seal"
                                )
                              ),
                              h.button
                                .attr("type", "button")
                                .class("sp-btn sp-btn-primary sp-btn-xs shrink-0")
                                .on("click", repoActions.onSealRepo())
                                .children("Seal")
                            ),
                            h.form
                              .class("flex flex-col gap-2")
                              .on("submit", () => repoActions.onAskSubmit(), { preventDefault: true })
                              .children(
                                h.label.class("text-xs font-medium text-[var(--sp-text)]").children("Ask grounded question"),
                                h.div.class("flex gap-1.5").children(
                                  h.input
                                    .attr("type", "text")
                                    .attr("placeholder", "What does this workspace compute?")
                                    .prop("value", repo.askQuestion)
                                    .on("input", (ev) => repoActions.onAskQuestionChange(ev.value))
                                    .class("sp-input sp-input-sm flex-1 text-xs"),
                                  h.button.attr("type", "submit").class("sp-btn sp-btn-secondary sp-btn-xs shrink-0").children("Ask")
                                )
                              ),
                            repo.askAnswer
                              ? h.div.class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2 text-xs").children(
                                  h.div.class("text-[var(--sp-text)] leading-relaxed").children(repo.askAnswer),
                                  ...repo.askCitations.map((c, idx) =>
                                    h.button
                                      .key(`cit-${idx}`)
                                      .attr("type", "button")
                                      .class("text-left font-mono text-[11px] text-[var(--sp-accent)] hover:underline cursor-pointer truncate")
                                      .on("click", opts.onShellAction("select-file", c.path))
                                      .children(`${c.path}:${c.line} — ${c.text}`)
                                  )
                                )
                              : h.span.class("hidden").children("")
                          )
                        : shell.overlay.tab === "snapshots"
                          ? h.div.class("flex flex-col gap-3").children(
                              h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2").children(
                                h.div.class("text-xs font-semibold text-[var(--sp-text)]").children("Durable Object State"),
                                h.div.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                                  `Every edit and shell command in ${meta.boxName} checkpoints /workspace into DO SQLite. Use History to rewind files or open the full console for dirty-page RAM snapshots.`
                                ),
                                h.div.class("flex flex-wrap gap-2 pt-1").children(
                                  h.button
                                    .attr("type", "button")
                                    .class("sp-btn sp-btn-primary sp-btn-xs")
                                    .on("click", opts.onOpenBox(meta.boxName))
                                    .children(terminalIcon(h, "w-3.5 h-3.5"), h.span.children("Open full console")),
                                  h.button
                                    .attr("type", "button")
                                    .class("sp-btn sp-btn-secondary sp-btn-xs")
                                    .on("click", repoActions.onForkBox(meta.boxName))
                                    .children(forkIcon(h, "w-3.5 h-3.5"), h.span.children("Fork box"))
                                )
                              )
                            )
                          : shell.overlay.tab === "traces"
                            ? h.div.class("flex flex-col gap-3").children(
                                h.div.class("p-3.5 rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-bg)] flex items-center gap-2 text-xs text-[var(--sp-accent)]").children(
                                  lockIcon(h, "w-4 h-4 shrink-0"),
                                  h.span.children("Sundog Warden active · default-deny outbound network · zero containers")
                                ),
                                h.div.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                                  "Syscall telemetry, taint heatmaps, and kwtel receipts are recorded per execution inside the Durable Object."
                                ),
                                h.button
                                  .attr("type", "button")
                                  .class("sp-btn sp-btn-secondary sp-btn-xs self-start")
                                  .on("click", opts.onOpenBox(meta.boxName))
                                  .children("Inspect live traces in full console")
                              )
                            : shell.overlay.tab === "network"
                              ? h.div.class("flex flex-col gap-3").children(
                                  ...(
                                    [
                                      { key: "git", label: "Git Smart HTTP", value: `git clone ${cloneUrl}` },
                                      { key: "live", label: "Live Preview URL", value: liveUrl },
                                      { key: "mcp", label: "MCP Endpoint", value: mcpUrl },
                                      { key: "canon", label: "Canonical Spore URL", value: `${origin}${canonicalPath}` },
                                    ] as const
                                  ).map((row) =>
                                    h.div
                                      .key(`net-${row.key}`)
                                      .class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-1.5")
                                      .children(
                                        h.div.class("flex items-center justify-between gap-2").children(
                                          h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(row.label),
                                          h.button
                                            .attr("type", "button")
                                            .class("sp-btn sp-btn-ghost sp-btn-xs")
                                            .on("click", opts.onCopyText(row.key, row.value))
                                            .children(
                                              shell.copiedKey === row.key ? checkIcon(h, "w-3 h-3 text-[var(--sp-accent)]") : copyIcon(h, "w-3 h-3"),
                                              h.span.children(shell.copiedKey === row.key ? "Copied" : "Copy")
                                            )
                                        ),
                                        h.code.class("text-[11px] font-mono text-[var(--sp-text)] break-all").children(row.value)
                                      )
                                  )
                                )
                              : h.div.class("flex flex-col gap-3").children(
                                  h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2 text-xs").children(
                                    h.div.class("font-semibold text-[var(--sp-text)]").children(meta.title),
                                    h.div.class("text-[var(--sp-text-subtle)] leading-relaxed").children(meta.summary),
                                    h.div.class("grid grid-cols-2 gap-2 pt-2 font-mono text-[11px]").children(
                                      h.span.class("text-[var(--sp-text-muted)]").children("Box ID"),
                                      h.span.class("text-[var(--sp-text)] truncate").children(meta.boxName),
                                      h.span.class("text-[var(--sp-text-muted)]").children("Canonical URL"),
                                      h.span.class("text-[var(--sp-text)] truncate").children(canonicalPath)
                                    )
                                  ),
                                  h.div.class("flex flex-wrap gap-2").children(
                                    h.a
                                      .attr("href", liveUrl)
                                      .attr("target", "_blank")
                                      .attr("rel", "noreferrer")
                                      .class("sp-btn sp-btn-secondary sp-btn-xs")
                                      .children(globeIcon(h, "w-3.5 h-3.5"), h.span.children("Open /live preview"), externalIcon(h, "w-3 h-3")),
                                    h.button
                                      .attr("type", "button")
                                      .class("sp-btn sp-btn-secondary sp-btn-xs")
                                      .on("click", opts.onOpenBox(meta.boxName))
                                      .children(terminalIcon(h, "w-3.5 h-3.5"), h.span.children("Open full console"))
                                  )
                                )
                  )
                )
              )
          : h.span.class("hidden").children("")
    );
}
