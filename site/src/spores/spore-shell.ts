import { branchPath, previewPath, mountPath, workspacePath } from "../../../shared/canonical-route.mjs";
import { Effect, Schema } from "effect";
import type { Scope } from "effect/Scope";
import { Component, Mount } from "effect/ui";
import type { View } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import { animatedSporeMark } from "../chrome";
import type { SavedBox } from "../chrome";
import { ArtifactsGitPanelMount } from "./artifacts-git-ui";
import { GitHubSyncMount, TrunkMirrorMount } from "./github-sync-ui";
import { RepoMarkdownMount, renderEffectMarkdown } from "./markdown-view";
import { renderRichFileView, richFileKind } from "./rich-file-view";
import { LatestCommitBarMount, RepoMetaRailMount, StarButtonMount } from "./repo-meta-rail";
import { ConnectPopoverMount, WatchPopoverMount } from "./connect-and-claim";
import { attachEmbeddedPty } from "../pty-embed";
import {
  arrowLeftIcon,
  checkIcon,
  chevronRightIcon,
  closeIcon,
  collapseFoldersIcon,
  copyIcon,
  expandFoldersIcon,
  externalIcon,
  fileIcon,
  folderIcon,
  folderOpenIcon,
  forkIcon,
  gitBranchIcon,
  globeIcon,
  historyIcon,
  lockIcon,
  moreHorizontalIcon,
  plusIcon,
  settingsIcon,
  shieldCheckIcon,
  splitBottomIcon,
  splitRightIcon,
  terminalIcon,
  trashIcon,
} from "./icons";
import type { RepoActions, RepoBrowserState, SporeWorkbenchMeta } from "./stage-repo";
import { BranchesPageMount } from "./branches-page";
import { SplitDiffMount } from "./split-diff-view";
import { SporeScoutMount } from "./scout-sensor";
import { detectLanguage, tokenizeSource } from "./syntax";
import { formatSourceForReadability } from "./code-format";

export type SporeSettingsSection =
  | "commands"
  | "general"
  | "doors"
  | "collaborators"
  | "history"
  | "snapshots"
  | "traces";

export type SporeShellStage =
  | { readonly kind: "branches" }
  | { readonly kind: "files"; readonly dir: string }
  | { readonly kind: "display" }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "split"; readonly path: string }
  | { readonly kind: "diff"; readonly baseBox: string };

export type SporeShellOverlay =
  | { readonly kind: "none" }
  | { readonly kind: "new-file" }
  | { readonly kind: "fork"; readonly targetName: string }
  | { readonly kind: "file-menu"; readonly path: string; readonly draftName: string }
  | { readonly kind: "modal"; readonly section: SporeSettingsSection; readonly query: string };

export interface SporeShellPtyTab {
  readonly id: string;
  readonly title: string;
}

export interface SporeShellState {
  readonly activeBox: string;
  readonly stage: SporeShellStage;
  readonly explorer: "closed" | "tree";
  readonly explorerDrawerOpen: boolean;
  readonly collapsedDirs: ReadonlyArray<string>;
  readonly wsConnected: boolean;
  readonly previewMounted?: boolean;
  readonly filesStage?: {readonly kind:"file";readonly path:string} | {readonly kind:"files";readonly dir:string} | null;
  readonly displayRev: number;
  readonly terminal: {
    readonly mounted?: boolean;
    readonly open: boolean;
    readonly height: "compact" | "tall";
    readonly tabs: ReadonlyArray<SporeShellPtyTab>;
    readonly activeTabId: string;
    readonly nextId: number;
  };
  readonly overlay: SporeShellOverlay;
  readonly copiedKey: string | null;
  readonly codeWordWrap: boolean;
  readonly codeMenuOpen: boolean;
}

export const INITIAL_SPORE_SHELL_STATE: SporeShellState = {
  activeBox: "",
  stage: { kind: "display" },
  explorer: "closed",
  explorerDrawerOpen: false,
  collapsedDirs: [],
  wsConnected: false,
  displayRev: 0,
  terminal: {
    open: false,
    height: "compact",
    tabs: [{ id: "sh-1", title: "sh-1" }],
    activeTabId: "sh-1",
    nextId: 2,
  },
  overlay: { kind: "none" },
  copiedKey: null,
  codeWordWrap: false,
  codeMenuOpen: false,
};

function parentDirsOf(filePath: string): ReadonlyArray<string> {
  const parts = String(filePath || "")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);
  const dirs: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) {
    dirs.push(parts.slice(0, i + 1).join("/"));
  }
  return dirs;
}

function dirnameOf(filePath: string): string {
  const parts = String(filePath || "")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join("/") : "";
}

function describeFilePath(filePath: string) {
  const clean = String(filePath || "").replace(/^\/+/, "");
  const slash = clean.lastIndexOf("/");
  const parent = slash >= 0 ? clean.slice(0, slash + 1) : "";
  const filename = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = filename.lastIndexOf(".");
  const hasExtension = dot > 0 && dot < filename.length - 1 && filename.length - dot <= 12;
  return {
    full: clean,
    parent,
    filename,
    stem: hasExtension ? filename.slice(0, dot) : filename,
    extension: hasExtension ? filename.slice(dot) : "",
  };
}

function isMobileShellViewport(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
}

export function resetSporeShellForBox(box: string, prev?: SporeShellState): SporeShellState {
  if (prev && prev.activeBox === box) {return prev;}
  const isLab = !box || box.startsWith("lab-");
  return {
    ...INITIAL_SPORE_SHELL_STATE,
    activeBox: box,
    stage: isLab ? { kind: "display" } : { kind: "files", dir: "" },
    explorer: "closed",
  };
}

const VALID_SECTIONS = new Set<SporeSettingsSection>([
  "commands",
  "general",
  "doors",
  "collaborators",
  "history",
  "snapshots",
  "traces",
]);

function toSection(raw: string, fallback: SporeSettingsSection = "commands"): SporeSettingsSection {
  if (raw === "settings") {return "general";}
  if (raw === "network") {return "doors";}
  return VALID_SECTIONS.has(raw as SporeSettingsSection) ? (raw as SporeSettingsSection) : fallback;
}

export function reduceSporeShellState(
  st: SporeShellState,
  action: string,
  arg = "",
  fallbackFile = "README.md"
): SporeShellState {
  if (action === "workspace" || action === "initial-workspace") {
    const terminal = { ...st.terminal, open: arg === "terminal", mounted: st.terminal.mounted || arg === "terminal" };
    const filesStage = action === "initial-workspace" ? null : st.stage.kind === "file" || st.stage.kind === "files" ? st.stage
      : st.stage.kind === "split" ? {kind:"file" as const,path:st.stage.path} : st.filesStage ?? null;
    const stage: SporeShellStage = arg === "branches" ? { kind: "branches" }
      : arg === "preview" || (!arg && st.activeBox.startsWith("lab-")) ? { kind: "display" } : filesStage ?? { kind: "files", dir: "" };
    return { ...st, terminal, stage, filesStage, previewMounted: st.previewMounted || stage.kind === "display" || st.stage.kind === "display", explorerDrawerOpen: false,
      overlay: arg === "settings" ? {kind: "modal", section: "general", query: ""} : {kind: "none"} };
  }
  if (action === "stage-display") {
    return { ...st, previewMounted: true, stage: { kind: "display" } };
  }
  if (action === "stage-files" || action === "browse-dir") {
    const cleanDir = String(arg || "").replace(/^\/+|\/+$/g, "");
    return { ...st, stage: { kind: "files", dir: cleanDir }, explorer: "closed", explorerDrawerOpen: false, overlay: { kind: "none" } };
  }
  if (action === "stage-file") {
    const path = arg || (st.stage.kind === "file" || st.stage.kind === "split" ? st.stage.path : fallbackFile);
    const ancestors = new Set(parentDirsOf(path));
    return {
      ...st,
      stage: { kind: "file", path },
      explorer: "tree",
      explorerDrawerOpen: false,
      collapsedDirs: st.collapsedDirs.filter((d) => !ancestors.has(d)),
      overlay: { kind: "none" },
    };
  }
  if (action === "stage-split") {
    const path = arg || (st.stage.kind === "file" || st.stage.kind === "split" ? st.stage.path : fallbackFile);
    const ancestors = new Set(parentDirsOf(path));
    return {
      ...st,
      stage: { kind: "split", path },
      explorerDrawerOpen: false,
      collapsedDirs: st.collapsedDirs.filter((d) => !ancestors.has(d)),
      overlay: { kind: "none" },
    };
  }
  if (action === "stage-diff") {
    return {
      ...st,
      stage: { kind: "diff", baseBox: arg || "lab-kitchen-sink" },
      explorer: "closed",
      explorerDrawerOpen: false,
      overlay: { kind: "none" },
    };
  }
  if (action === "select-file") {
    const path = arg || fallbackFile;
    const ancestors = new Set(parentDirsOf(path));
    const nextCollapsed = st.collapsedDirs.filter((d) => !ancestors.has(d));
    if (st.stage.kind === "split") {
      return {
        ...st,
        stage: { kind: "split", path },
        explorer: "tree",
        explorerDrawerOpen: false,
        collapsedDirs: nextCollapsed,
        overlay: { kind: "none" },
      };
    }
    return {
      ...st,
      stage: { kind: "file", path },
      explorer: "tree",
      explorerDrawerOpen: false,
      collapsedDirs: nextCollapsed,
      overlay: { kind: "none" },
    };
  }
  if (action === "toggle-explorer") {
    if (isMobileShellViewport()) {
      return { ...st, explorerDrawerOpen: !st.explorerDrawerOpen };
    }
    return { ...st, explorer: st.explorer === "tree" ? "closed" : "tree" };
  }
  if (action === "close-explorer-drawer") {
    return { ...st, explorerDrawerOpen: false };
  }
  if (action === "toggle-code-menu") {
    return { ...st, codeMenuOpen: !st.codeMenuOpen };
  }
  if (action === "close-code-menu") {
    return { ...st, codeMenuOpen: false };
  }
  if (action === "toggle-word-wrap") {
    return { ...st, codeWordWrap: !st.codeWordWrap, codeMenuOpen: false };
  }
  if (action === "toggle-dir") {
    const exists = st.collapsedDirs.includes(arg);
    return {
      ...st,
      collapsedDirs: exists ? st.collapsedDirs.filter((d) => d !== arg) : [...st.collapsedDirs, arg],
    };
  }
  if (action === "collapse-all-dirs") {
    const dirs = arg
      .split("\n")
      .map((d) => d.trim())
      .filter(Boolean);
    return { ...st, collapsedDirs: dirs };
  }
  if (action === "expand-all-dirs") {
    return { ...st, collapsedDirs: [] };
  }
  if (action === "toggle-terminal") {
    return { ...st, terminal: { ...st.terminal, mounted: true, open: !st.terminal.open } };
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
  if (action === "toggle-palette" || action === "toggle-settings" || action === "toggle-inspector") {
    if (st.overlay.kind === "modal") {
      return { ...st, overlay: { kind: "none" } };
    }
    const sec = arg ? toSection(arg, "commands") : action === "toggle-settings" ? "general" : "commands";
    return { ...st, overlay: { kind: "modal", section: sec, query: "" } };
  }
  if (action === "open-modal" || action === "open-inspector") {
    return {
      ...st,
      overlay: {
        kind: "modal",
        section: toSection(arg, "general"),
        query: st.overlay.kind === "modal" ? st.overlay.query : "",
      },
    };
  }
  if (action === "palette-query") {
    return {
      ...st,
      overlay: {
        kind: "modal",
        section: arg.trim() ? "commands" : st.overlay.kind === "modal" ? st.overlay.section : "commands",
        query: arg,
      },
    };
  }
  if (action === "open-new-file") {
    return { ...st, overlay: { kind: "new-file" } };
  }
  if (action === "open-fork") {
    const clean = (arg || st.activeBox || "spore")
      .toLowerCase()
      .replace(/^lab-/, "")
      .replaceAll(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36);
    const suffix = Math.random().toString(36).slice(2, 6);
    return { ...st, overlay: { kind: "fork", targetName: `${clean || "spore"}-fork-${suffix}` } };
  }
  if (action === "fork-draft") {
    if (st.overlay.kind !== "fork") {return st;}
    return { ...st, overlay: { ...st.overlay, targetName: arg } };
  }
  if (action === "open-file-menu") {
    const clean = arg.replace(/^\/+/, "");
    return { ...st, overlay: { kind: "file-menu", path: clean, draftName: clean } };
  }
  if (action === "file-menu-draft") {
    if (st.overlay.kind !== "file-menu") {return st;}
    return { ...st, overlay: { ...st.overlay, draftName: arg } };
  }
  if (action === "close-overlay") {
    return { ...st, overlay: { kind: "none" } };
  }
  if (action === "copied") {
    return { ...st, copiedKey: arg || null };
  }
  if (action === "ws-connected") {
    return { ...st, wsConnected: true };
  }
  if (action === "ws-disconnected") {
    return { ...st, wsConnected: false };
  }
  if (action === "display-bump") {
    return { ...st, displayRev: st.displayRev + 1 };
  }
  return st;
}

interface TreeNode {
  readonly name: string;
  readonly path: string;
  readonly kind: "dir" | "file";
  readonly size?: number;
  readonly updatedAt?: number;
  readonly children?: ReadonlyArray<TreeNode>;
}

function parseUpdatedMs(value: number | string | undefined): number {
  if (typeof value === "number") {return Number.isFinite(value) && value > 0 ? value : 0;}
  if (typeof value === "string" && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 0) {return num;}
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

function formatUpdatedAt(value: number | string | undefined): string {
  const ms = parseUpdatedMs(value);
  if (!ms) {return "";}
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) {return "just now";}
  if (diffSec < 3600) {return `${Math.floor(diffSec / 60)}m ago`;}
  if (diffSec < 86400) {return `${Math.floor(diffSec / 3600)}h ago`;}
  const days = Math.floor(diffSec / 86400);
  if (days < 30) {return `${days}d ago`;}
  if (days < 365) {return `${Math.floor(days / 30)}mo ago`;}
  return `${Math.floor(days / 365)}y ago`;
}

function buildNestedTree(
  files: ReadonlyArray<{
    readonly path: string;
    readonly size: number;
    readonly kind?: string;
    readonly updatedAt?: number | string;
    readonly mtime?: number;
  }>
): ReadonlyArray<TreeNode> {
  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    files: Array<{ name: string; path: string; size: number; updatedAt: number }>;
  }
  const root: MutableDir = { name: "", path: "", dirs: new Map(), files: [] };
  for (const entry of files) {
    if (entry.kind === "dir") {continue;}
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
    cur.files.push({
      name: parts[parts.length - 1],
      path: clean,
      size: entry.size,
      updatedAt: parseUpdatedMs(entry.updatedAt ?? entry.mtime),
    });
  }
  const toNodes = (dir: MutableDir): ReadonlyArray<TreeNode> => {
    const dirs = [...dir.dirs.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d): TreeNode => {
        const children = toNodes(d);
        let latest = 0;
        for (const c of children) {
          if (c.updatedAt && c.updatedAt > latest) {latest = c.updatedAt;}
        }
        return {
          name: d.name,
          path: d.path,
          kind: "dir",
          updatedAt: latest || undefined,
          children,
        };
      });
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
          updatedAt: f.updatedAt || undefined,
        })
      );
    return [...dirs, ...leafFiles];
  };
  return toNodes(root);
}

const RepoOverflowMount = Mount.make("RepoOverflowMount", { args: {} }, (btn: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      let open = false;
      const getGroup = () => document.getElementById("repo-actions-overflow");

      const positionGroup = () => {
        const group = getGroup();
        if (!group || !open || window.innerWidth >= 640) {return;}
        const inset = 12;
        const rect = btn.getBoundingClientRect();
        const w = Math.min(216, window.innerWidth - inset * 2);
        const left = Math.max(inset, Math.min(rect.right - w, window.innerWidth - inset - w));
        group.style.left = `${Math.round(left)}px`;
        group.style.top = `${Math.round(Math.max(inset, rect.bottom + 8))}px`;
      };

      const setOpen = (next: boolean) => {
        open = next;
        btn.setAttribute("aria-expanded", next ? "true" : "false");
        const group = getGroup();
        if (group) {
          group.dataset.overflowOpen = next ? "true" : "false";
          if (!next) {
            group.style.left = "";
            group.style.top = "";
          } else {
            positionGroup();
          }
        }
      };

      const onClick = (ev: MouseEvent) => {
        ev.stopPropagation();
        if (!open) {
          window.dispatchEvent(new CustomEvent("spore:close-popovers", { detail: { source: "overflow" } }));
        }
        setOpen(!open);
      };

      const onOutside = (ev: MouseEvent) => {
        if ((ev.target as Element)?.closest?.("#btn-shell-fork")) {setOpen(false);return;}
        if (!open) {return;}
        const group = getGroup();
        if (!btn.contains(ev.target as Node) && !(group && group.contains(ev.target as Node))) {
          setOpen(false);
        }
      };

      const onKey = (ev: KeyboardEvent) => {
        if (open && ev.key === "Escape") {
          setOpen(false);
          btn.focus();
        }
      };

      const onCloseOthers = (ev: Event) => {
        const detail = (ev as CustomEvent<{ source?: string }>).detail;
        if (detail?.source !== "overflow" && open) {
          setOpen(false);
        }
      };

      const onResize = () => {
        if (window.innerWidth >= 640 && open) {
          setOpen(false);
        } else {
          positionGroup();
        }
      };

      btn.addEventListener("click", onClick);
      document.addEventListener("click", onOutside);
      window.addEventListener("keydown", onKey);
      window.addEventListener("resize", onResize);
      window.addEventListener("spore:close-popovers", onCloseOthers);

      return () => {
        btn.removeEventListener("click", onClick);
        document.removeEventListener("click", onOutside);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("spore:close-popovers", onCloseOthers);
      };
    }),
    (cleanup) => Effect.sync(cleanup)
  ).pipe(Effect.as(Component.noop))
);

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
        if ((ev.metaKey || ev.ctrlKey) && key === "s") {
          const saveBtn = node.querySelector<HTMLButtonElement>("#btn-shell-save-file");
          if (saveBtn) {
            ev.preventDefault();
            if (!saveBtn.disabled) {saveBtn.click();}
            return;
          }
        }
        if (ev.key === "Tab" && (ev.target as HTMLElement | null)?.id === "spore-code-editor") {
          ev.preventDefault();
          const ta = ev.target as HTMLTextAreaElement;
          if (ta.readOnly) {return;}
          const start = ta.selectionStart ?? 0;
          const end = ta.selectionEnd ?? start;
          const next = `${ta.value.slice(0, start)}  ${ta.value.slice(end)}`;
          ta.value = next;
          ta.selectionStart = ta.selectionEnd = start + 2;
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          return;
        }
        if ((ev.metaKey || ev.ctrlKey) && key === "k") {
          ev.preventDefault();
          node.querySelector<HTMLButtonElement>("#btn-shell-settings")?.click();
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
          const backdrop = node.querySelector<HTMLButtonElement>(".sh-explorer-backdrop");
          if (backdrop) {
            backdrop.click();
            return;
          }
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
        if (kind === "split") {
          const splitEl = node.querySelector<HTMLElement>("[data-shell-split]");
          const isRow = splitEl ? getComputedStyle(splitEl).flexDirection === "row" : true;
          document.body.style.cursor = isRow ? "col-resize" : "row-resize";
        } else {
          document.body.style.cursor = kind === "terminal" ? "row-resize" : "col-resize";
        }
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (!activeHandle) {return;}
        if (activeHandle.kind === "explorer") {
          const rect = node.getBoundingClientRect();
          const maxW = Math.min(480, Math.max(260, rect.width - 320));
          const next = Math.round(Math.max(168, Math.min(maxW, ev.clientX - rect.left)));
          node.style.setProperty("--sh-explorer-w", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
          return;
        }
        if (activeHandle.kind === "split") {
          const splitEl = node.querySelector<HTMLElement>("[data-shell-split]");
          if (!splitEl) {return;}
          const rect = splitEl.getBoundingClientRect();
          const isRow = getComputedStyle(splitEl).flexDirection === "row";
          const span = isRow ? rect.width : rect.height;
          if (span <= 0) {return;}
          const offset = isRow ? ev.clientX - rect.left : ev.clientY - rect.top;
          const pct = Math.round(Math.max(22, Math.min(78, (offset / span) * 100)));
          node.style.setProperty("--sh-split-pct", `${pct}%`);
          activeHandle.el.setAttribute("aria-valuenow", String(pct));
          return;
        }
        if (activeHandle.kind === "terminal") {
          const rect = node.getBoundingClientRect();
          const maxH = Math.max(180, Math.round(rect.height * 0.78));
          const next = Math.round(Math.max(120, Math.min(maxH, rect.bottom - 32 - ev.clientY)));
          node.style.setProperty("--sh-term-h", `${next}px`);
          activeHandle.el.setAttribute("aria-valuenow", String(next));
          window.dispatchEvent(new Event("resize"));
        }
      };

      const onDoubleClick = (ev: MouseEvent) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-shell-resize]");
        if (!target) {return;}
        const kind = target.dataset.shellResize;
        if (kind === "explorer") {node.style.setProperty("--sh-explorer-w", "272px");}
        if (kind === "split") {node.style.setProperty("--sh-split-pct", "50%");}
        if (kind === "terminal") {node.style.setProperty("--sh-term-h", "220px");}
      };

      const onClickPreset = (ev: MouseEvent) => {
        const branchTrigger = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-open-branches]");
        if (branchTrigger) {
          node.querySelector<HTMLButtonElement>("#btn-shell-branches")?.click();
          return;
        }
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-shell-term-preset]");
        if (!btn) {return;}
        const preset = btn.dataset.shellTermPreset;
        if (preset === "tall") {node.style.setProperty("--sh-term-h", "360px");}
        else if (preset === "compact") {node.style.setProperty("--sh-term-h", "220px");}
      };

      const onMessage = (ev: MessageEvent) => {
        if (ev.origin !== window.location.origin) {return;}
        const data = ev.data as { type?: string; path?: string } | null;
        if (!data || typeof data.type !== "string") {return;}
        if (data.type === "spore:open-explorer") {
          const btn = node.querySelector<HTMLButtonElement>("#btn-shell-explorer-toggle");
          if (btn && btn.getAttribute("aria-pressed") !== "true") {btn.click();}
          return;
        }
        if (data.type === "spore:open-terminal") {
          const btn = node.querySelector<HTMLButtonElement>("#btn-shell-terminal-toggle");
          if (btn && btn.getAttribute("aria-pressed") !== "true") {btn.click();}
          return;
        }
        if (data.type === "spore:open-file" && typeof data.path === "string" && data.path.trim()) {
          const explorerBtn = node.querySelector<HTMLButtonElement>("#btn-shell-explorer-toggle");
          if (explorerBtn && explorerBtn.getAttribute("aria-pressed") !== "true") {explorerBtn.click();}
          const bridge = node.querySelector<HTMLInputElement>("#shell-open-file-bridge");
          if (bridge) {
            bridge.value = data.path.trim();
            bridge.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }
      };

      window.addEventListener("keydown", onKey);
      window.addEventListener("message", onMessage);
      node.addEventListener("pointerdown", onPointerDown);
      node.addEventListener("click", onClickPreset);
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", stopDrag);
      window.addEventListener("pointercancel", stopDrag);
      node.addEventListener("dblclick", onDoubleClick);

      return () => {
        stopDrag();
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("message", onMessage);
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
  { args: { box: Schema.String, owner: Schema.String, tabId: Schema.String } },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        attachEmbeddedPty(node, {
          id: `shell-pty-${args.box}-${args.tabId}`,
          box: args.box, owner: args.owner,
          session: `${args.box}-${args.tabId}`,
          initialCmd: null,
          restoreSnapshot: null,
        })
      ),
      (detach) => Effect.sync(detach)
    ).pipe(Effect.as(Component.noop))
);

export interface SporeSettingsHandlers<M> {
  readonly boxMeta: SavedBox | null;
  readonly shareEmailInput: string;
  readonly shareBusy: boolean;
  readonly shareError: string | null;
  readonly onToggleVisibility?: (next: "private" | "public") => M;
  readonly onShareEmailChange?: (email: string) => M;
  readonly onInviteCollaborator?: () => M;
  readonly onRemoveCollaborator?: (email: string) => M;
  readonly onTakeSnapshot?: () => M;
  readonly onDeleteSpore?: () => M;
}

const MODAL_NAV_ITEMS: ReadonlyArray<{ readonly id: SporeSettingsSection; readonly label: string }> = [
  { id: "commands", label: "Commands" },
  { id: "general", label: "General" },
  { id: "doors", label: "Git & Doors" },
  { id: "collaborators", label: "Collaborators" },
  { id: "history", label: "History" },
  { id: "snapshots", label: "Snapshots" },
  { id: "traces", label: "Live Traces" },
];

function parseBranchTrail(rawName: string): { parentName: string | null; leafName: string } {
  const clean = String(rawName || "").trim();
  const m = clean.match(/^(.+?)--((?:pr|issue|br|branch)-.+)$/);
  if (!m) {
    return { parentName: null, leafName: clean };
  }
  const leaf = m[2].replace(/^(?:branch|br)-/, "");
  return { parentName: m[1], leafName: leaf || m[2] };
}

export function renderSporeShellView<M>(
  h: Html.H<M>,
  opts: {
    readonly branchParent?: string;
    readonly meta: SporeWorkbenchMeta;
    readonly shell: SporeShellState;
    readonly repo: RepoBrowserState;
    readonly repoActions: RepoActions<M>;
    readonly displayNode: View.Input<M, Scope>;
    readonly eventsMount?: View.Input<M, never>;
    readonly externalBanner?: View.Input<M, Scope>;
    readonly connectMeta?: {
      readonly readOnly: boolean;
      readonly sourceCloneUrl: string;
      readonly canonicalPath: string;
    };
    readonly settings?: SporeSettingsHandlers<M>;
    readonly forking?: boolean;
    readonly forkError?: string | null;
    readonly onShellAction: (action: string, arg?: string) => M;
    readonly onHome: () => M;
    readonly onOpenOwner: (handle: string) => M;
    readonly onCopyText: (key: string, text: string) => M;
  }
) {
  const { meta, shell, repo, repoActions, settings } = opts;
  const branchTrail = parseBranchTrail(meta.displayName);
  const effectiveParent = opts.branchParent || branchTrail.parentName;
  const appHref = opts.branchParent ? previewPath(meta.ownerHandle, opts.branchParent, meta.boxName) : mountPath(meta.ownerHandle, meta.displayName);
  const stageHref = (view: "files" | "preview") => opts.branchParent
    ? branchPath(meta.ownerHandle, opts.branchParent, meta.boxName, view)
    : workspacePath(meta.ownerHandle, meta.displayName, view);
  const effectiveLeaf = branchTrail.leafName;
  const parentHref = effectiveParent
    ? `/${encodeURIComponent(meta.ownerHandle)}/${encodeURIComponent(effectiveParent)}`
    : "/";
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";
  const cloneUrl = `${origin}/${encodeURIComponent(meta.ownerHandle)}/${encodeURIComponent(meta.displayName)}.git`;
  const liveUrl = `${origin}${mountPath(meta.ownerHandle, meta.displayName, "live")}`;
  const mcpUrl = `${origin}/mcp?box=${encodeURIComponent(meta.boxName)}`;
  const canonicalPath = `/${meta.ownerHandle}/${meta.displayName}`;
  const tree = buildNestedTree(repo.files);
  const firstFile =
    repo.selectedPath ||
    repo.files.find((f) => f.path.toLowerCase() === "readme.md")?.path ||
    repo.files[0]?.path ||
    "README.md";
  const activeFilePath = shell.stage.kind === "file" || shell.stage.kind === "split" ? shell.stage.path || firstFile : repo.selectedPath;
  const filesPane = shell.stage.kind === "file" || shell.stage.kind === "files" ? shell.stage : shell.filesStage;
  const workspaceKey = (path:string) => JSON.stringify([meta.ownerHandle,meta.boxName,path]);
  const activeTermTab = shell.terminal.tabs.find((t) => t.id === shell.terminal.activeTabId) || shell.terminal.tabs[0];
  const canManage = Boolean(settings?.boxMeta?.canManage);
  const currentVis = settings?.boxMeta?.visibility || "public";

  const countFilesInTree = (nodes: ReadonlyArray<TreeNode>): number => {
    let total = 0;
    for (const n of nodes) {
      if (n.kind === "dir") {total += countFilesInTree(n.children || []);}
      else {total += 1;}
    }
    return total;
  };

  const collectAllDirPaths = (nodes: ReadonlyArray<TreeNode>): Array<string> => {
    const dirs: Array<string> = [];
    for (const n of nodes) {
      if (n.kind === "dir") {
        dirs.push(n.path);
        if (n.children) {dirs.push(...collectAllDirPaths(n.children));}
      }
    }
    return dirs;
  };

  const allDirPaths = collectAllDirPaths(tree);
  const allDirsCollapsed = allDirPaths.length > 0 && allDirPaths.every((p) => shell.collapsedDirs.includes(p));

  const fileIconTone = (name: string, selected: boolean): string => {
    if (selected) {return "w-4 h-4 shrink-0 text-[var(--sp-accent)]";}
    const lower = name.toLowerCase();
    if (lower.endsWith(".mjs") || lower.endsWith(".js") || lower.endsWith(".ts") || lower.endsWith(".tsx")) {
      return "w-4 h-4 shrink-0 text-amber-600/80 dark:text-amber-400/80";
    }
    if (lower.endsWith(".json")) {
      return "w-4 h-4 shrink-0 text-emerald-600/80 dark:text-emerald-400/80";
    }
    if (lower.endsWith(".c") || lower.endsWith(".h") || lower.endsWith(".rs") || lower.endsWith(".go")) {
      return "w-4 h-4 shrink-0 text-sky-600/80 dark:text-sky-400/80";
    }
    if (lower.endsWith(".sh")) {
      return "w-4 h-4 shrink-0 text-teal-600/80 dark:text-teal-400/80";
    }
    if (lower.endsWith(".html") || lower.endsWith(".css")) {
      return "w-4 h-4 shrink-0 text-rose-600/75 dark:text-rose-400/80";
    }
    return "w-4 h-4 shrink-0 text-[var(--sp-text-muted)]";
  };

  const renderIndentGuides = (depth: number): ReadonlyArray<View.Input<M, never>> => {
    const guides: Array<View.Input<M, never>> = [];
    for (let i = 0; i < depth; i += 1) {
      guides.push(
        h.span
          .key(`guide-${i}`)
          .attr("aria-hidden", "true")
          .attr("style", `left: ${16 + i * 18}px`)
          .class("absolute top-0 bottom-0 w-px bg-[var(--sp-hairline)] pointer-events-none")
          .children("")
      );
    }
    return guides;
  };

  const largeTreeDefaultCollapsed = repo.files.length > 40;
  const renderTreeNodes = (nodes: ReadonlyArray<TreeNode>, depth: number): ReadonlyArray<View.Input<M, never>> => {
    const out: Array<View.Input<M, never>> = [];
    for (const node of nodes) {
      if (node.kind === "dir") {
        const toggled = shell.collapsedDirs.includes(node.path);
        const collapsed = largeTreeDefaultCollapsed ? !toggled : toggled;
        const childCount = countFilesInTree(node.children || []);
        out.push(
          h.div
            .key(`dir-${node.path}`)
            .class(
              "group relative flex items-center rounded-lg transition-colors text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)]"
            )
            .children(
              ...renderIndentGuides(depth),
              h.button
                .attr("type", "button")
                .attr("data-tree-dir", node.path)
                .attr("aria-expanded", collapsed ? "false" : "true")
                .attr("style", `padding-left: ${10 + depth * 18}px`)
                .class(
                  "flex-1 min-w-0 min-h-[34px] pr-1.5 py-1.5 text-left flex items-center gap-2 text-[13px] font-mono font-medium cursor-pointer"
                )
                .on("click", opts.onShellAction("toggle-dir", node.path))
                .children(
                  chevronRightIcon(
                    h,
                    collapsed
                      ? "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)] transition-transform duration-150"
                      : "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)] rotate-90 transition-transform duration-150"
                  ),
                  collapsed
                    ? folderIcon(h, "w-4 h-4 shrink-0 text-[var(--sp-text-muted)] group-hover:text-[var(--sp-text-subtle)]")
                    : folderOpenIcon(h, "w-4 h-4 shrink-0 text-[var(--sp-accent)]"),
                  h.span
                    .class(collapsed ? "truncate" : "truncate text-[var(--sp-text)]")
                    .children(node.name)
                ),
              collapsed
                ? h.span
                    .class(
                      "px-1.5 py-0.5 mr-1.5 rounded-md bg-[var(--sp-recessed)] text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums shrink-0 group-hover:hidden"
                    )
                    .children(childCount.toLocaleString("en-US"))
                : h.span.class("hidden").children(""),
              h.button
                .attr("type", "button")
                .attr("data-dir-new-file", node.path)
                .attr("title", `New file in ${node.path}/`)
                .attr("aria-label", `New file in ${node.path}`)
                .class(
                  "w-7 h-7 mr-1 rounded-md inline-flex items-center justify-center hover:bg-[var(--sp-recessed)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                )
                .on("click", opts.onShellAction("open-new-file", node.path))
                .children(plusIcon(h, "w-3.5 h-3.5"))
            )
        );
        if (!collapsed && node.children) {
          out.push(...renderTreeNodes(node.children, depth + 1));
        }
      } else {
        const cleanActive = (activeFilePath || "").replace(/^\/+/, "");
        const cleanNode = node.path.replace(/^\/+/, "");
        const selected = shell.stage.kind !== "display" && cleanActive === cleanNode;
        out.push(
          h.div
            .key(`file-${node.path}`)
            .class(
              selected
                ? "group relative flex items-center rounded-lg bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] transition-colors"
                : "group relative flex items-center rounded-lg text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] transition-colors"
            )
            .children(
              ...renderIndentGuides(depth),
              selected
                ? h.span
                    .attr("aria-hidden", "true")
                    .class("absolute left-0.5 top-2 bottom-2 w-[3px] rounded-full bg-[var(--sp-accent)] pointer-events-none")
                    .children("")
                : h.span.class("hidden").children(""),
              h.button
                .attr("type", "button")
                .attr("data-scout-action", `file:${node.name}`)
                .attr("aria-current", selected ? "true" : undefined)
                .attr("style", `padding-left: ${28 + depth * 18}px`)
                .class(
                  "flex-1 min-w-0 min-h-[34px] pr-1.5 py-1.5 text-left flex items-center justify-between gap-2 text-[13px] font-mono font-medium cursor-pointer"
                )
                .on("click", opts.onShellAction("select-file", node.path))
                .children(
                  h.span.class("inline-flex items-center gap-2 min-w-0").children(
                    fileIcon(h, fileIconTone(node.name, selected)),
                    h.span.class("truncate").children(node.name)
                  ),
                  node.updatedAt
                    ? h.span
                        .attr("title", new Date(node.updatedAt).toISOString())
                        .class(
                          "text-[11px] text-[var(--sp-text-muted)] tabular-nums shrink-0 group-hover:hidden"
                        )
                        .children(formatUpdatedAt(node.updatedAt))
                    : h.span.class("hidden").children("")
                ),
              h.button
                .attr("type", "button")
                .attr("data-file-menu", node.path)
                .attr("title", `File actions for ${node.name}`)
                .attr("aria-label", `Actions for ${node.name}`)
                .class(
                  selected
                    ? "w-7 h-7 mr-1 rounded-md inline-flex items-center justify-center hover:bg-[var(--sp-hover)] text-[var(--sp-accent)] opacity-85 hover:opacity-100 cursor-pointer shrink-0"
                    : "w-7 h-7 mr-1 rounded-md inline-flex items-center justify-center hover:bg-[var(--sp-recessed)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                )
                .on("click", opts.onShellAction("open-file-menu", node.path))
                .children(moreHorizontalIcon(h, "w-4 h-4"))
            )
        );
      }
    }
    return out;
  };

  const isMobileViewport = isMobileShellViewport();
  const explorerVisible = isMobileViewport ? shell.explorerDrawerOpen : shell.explorer === "tree";

  const renderExplorerToggle = () =>
    h.button
      .attr("type", "button")
      .id("btn-shell-explorer-toggle")
      .attr("title", explorerVisible ? "Hide file explorer (⌘B)" : "Show file explorer (⌘B)")
      .attr("aria-label", explorerVisible ? "Hide file explorer" : "Show file explorer")
      .attr("aria-expanded", explorerVisible ? "true" : "false")
      .attr("aria-pressed", explorerVisible ? "true" : "false")
      .attr("aria-controls", "shell-explorer-tree")
      .class("sh-icon-button sh-explorer-toggle")
      .on("click", opts.onShellAction("toggle-explorer"))
      .children(fileIcon(h, "w-4 h-4"));

  const findTreeChildrenAt = (nodes: ReadonlyArray<TreeNode>, dir: string): ReadonlyArray<TreeNode> => {
    const clean = dir.replace(/^\/+|\/+$/g, "");
    if (!clean) {return nodes;}
    const parts = clean.split("/").filter(Boolean);
    let cursor: ReadonlyArray<TreeNode> = nodes;
    for (const seg of parts) {
      const hit = cursor.find((n) => n.kind === "dir" && n.name === seg);
      if (!hit || hit.kind !== "dir") {return [];}
      cursor = hit.children || [];
    }
    return cursor;
  };

  const computeLanguageBreakdown = () => {
    const extMap: Record<string, { label: string; color: string }> = {
      ts: { label: "TypeScript", color: "#3178c6" },
      tsx: { label: "TypeScript", color: "#3178c6" },
      mts: { label: "TypeScript", color: "#3178c6" },
      js: { label: "JavaScript", color: "#f1e05a" },
      mjs: { label: "JavaScript", color: "#f1e05a" },
      jsx: { label: "JavaScript", color: "#f1e05a" },
      rs: { label: "Rust", color: "#dea584" },
      go: { label: "Go", color: "#00add8" },
      c: { label: "C", color: "#555555" },
      h: { label: "C", color: "#555555" },
      py: { label: "Python", color: "#3572a5" },
      html: { label: "HTML", color: "#e34c26" },
      css: { label: "CSS", color: "#563d7c" },
      sh: { label: "Shell", color: "#89e051" },
      json: { label: "JSON", color: "#6b7280" },
      jsonc: { label: "JSON", color: "#6b7280" },
      md: { label: "Markdown", color: "#083fa1" },
    };
    const totals = new Map<string, { label: string; color: string; weight: number }>();
    let grand = 0;
    for (const f of repo.files) {
      if (f.kind === "dir") {continue;}
      const dot = f.path.lastIndexOf(".");
      const ext = dot >= 0 ? f.path.slice(dot + 1).toLowerCase() : "";
      const hit = extMap[ext];
      if (!hit) {continue;}
      const w = Math.max(1, Number(f.size || 120));
      const cur = totals.get(hit.label) || { label: hit.label, color: hit.color, weight: 0 };
      cur.weight += w;
      totals.set(hit.label, cur);
      grand += w;
    }
    if (grand <= 0) {return [];}
    return Array.from(totals.values())
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5)
      .map((item) => ({
        label: item.label,
        color: item.color,
        pct: Math.max(0.1, Math.round((item.weight / grand) * 1000) / 10),
      }));
  };

  const renderFilesHomePane = (dir: string) => {
    const cleanDir = dir.replace(/^\/+|\/+$/g, "");
    const dirSegments = cleanDir ? cleanDir.split("/").filter(Boolean) : [];
    const parentDir = dirSegments.length > 1 ? dirSegments.slice(0, -1).join("/") : "";
    const entries = findTreeChildrenAt(tree, cleanDir);
    const readmeEntry =
      entries.find((e) => e.kind === "file" && e.name.toLowerCase() === "triage.md") ||
      entries.find((e) => e.kind === "file" && e.name.toLowerCase() === "readme.md") ||
      null;
    const totalFiles = repo.files.filter((f) => f.kind !== "dir").length;
    const langsJson = JSON.stringify(computeLanguageBreakdown());

    return h.div.class("h-full w-full flex flex-col min-h-0 bg-[var(--sp-base)]").children(
      h.div.class("flex-1 min-h-0 overflow-y-auto").children(
        h.div.class("max-w-[1260px] w-full mx-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-5 flex flex-col gap-4 sm:gap-5").children(
          h.div.class("flex flex-col lg:flex-row items-start gap-6").children(
            h.div.class("flex-1 min-w-0 w-full flex flex-col gap-4").children(
              h.div.class("flex flex-wrap items-center justify-between gap-2.5").children(
                h.div.class("flex items-center gap-2 min-w-0 flex-wrap").children(
                  h.button
                    .attr("type", "button")
                    .attr("data-open-branches", "1")
                    .class("inline-flex items-center gap-1.5 min-h-8 px-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] hover:bg-[var(--sp-hover)] text-xs font-mono font-medium text-[var(--sp-text)] cursor-pointer transition-colors shrink-0")
                    .children(
                      gitBranchIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-subtle)]"),
                      h.span.children(effectiveParent ? effectiveLeaf : "main")
                    ),
                  h.button
                    .attr("type", "button")
                    .id("btn-shell-split-diff")
                    .class("inline-flex items-center gap-1.5 min-h-8 px-2.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] hover:bg-[var(--sp-hover)] text-xs font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer transition-colors shrink-0")
                    .on("click", opts.onShellAction("stage-diff", effectiveParent || meta.boxName))
                    .children("Split diff"),
                  dirSegments.length > 0
                    ? h.div.class("flex items-center gap-1 text-xs font-mono min-w-0").children(
                        h.button
                          .attr("type", "button")
                          .class("inline-flex items-center min-h-6 px-1 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer")
                          .on("click", opts.onShellAction("browse-dir", ""))
                          .children(effectiveLeaf),
                        ...dirSegments.flatMap((seg, idx) => {
                          const target = dirSegments.slice(0, idx + 1).join("/");
                          const isLast = idx === dirSegments.length - 1;
                          return [
                            h.span.key(`fsep-${idx}`).class("text-[var(--sp-text-muted)] opacity-60").children("/"),
                            h.button
                              .key(`fseg-${idx}`)
                              .attr("type", "button")
                              .class(
                                isLast
                                  ? "inline-flex items-center min-h-6 px-1 font-semibold text-[var(--sp-text)] cursor-default"
                                  : "inline-flex items-center min-h-6 px-1 text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer"
                              )
                              .on("click", opts.onShellAction("browse-dir", target))
                              .children(seg),
                          ];
                        })
                      )
                    : h.span.class("hidden").children("")
                ),
                h.button
                  .attr("type", "button")
                  .id("btn-shell-files-new")
                  .class("inline-flex items-center gap-1.5 min-h-8 px-3.5 rounded-lg bg-[#15803d] hover:bg-[#166534] dark:bg-[#22c55e] dark:hover:bg-[#16a34a] text-white dark:text-[#052e16] text-xs font-semibold cursor-pointer transition-colors shadow-2xs shrink-0")
                  .on("click", opts.onShellAction("open-new-file"))
                  .children(plusIcon(h, "w-4 h-4"), h.span.children("New file"))
              ),
          h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] overflow-hidden").children(
            h.div
              .key(`commit-bar-${meta.boxName}-${repo.currentStep}-${entries.length}`)
              .class("px-3.5 py-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-3 text-xs")
              .onMount(
                LatestCommitBarMount({
                  boxName: meta.boxName,
                  ownerHandle: meta.ownerHandle,
                  stepCount: repo.currentStep,
                  itemCount: entries.length,
                })
              )
              .children(""),
            repo.loading
              ? h.div.class("px-4 py-8 text-center text-xs font-mono text-[var(--sp-text-muted)]").children("Loading repository files…")
              : entries.length === 0
                ? h.div.class("px-4 py-8 text-center text-xs text-[var(--sp-text-muted)]").children("This directory is empty.")
                : h.div.class("divide-y divide-[var(--sp-hairline)]").children(
                    cleanDir
                      ? h.button
                          .key("dir-up")
                          .attr("type", "button")
                          .class("w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[13px] font-mono text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer transition-colors")
                          .on("click", opts.onShellAction("browse-dir", parentDir))
                          .children(
                            folderIcon(h, "w-4 h-4 text-[var(--sp-text-muted)] shrink-0"),
                            h.span.children("..")
                          )
                      : h.span.class("hidden").children(""),
                    ...entries.map((node) =>
                      node.kind === "dir"
                        ? h.button
                            .key(`gh-dir-${node.path}`)
                            .attr("type", "button")
                            .class("w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sp-hover)] cursor-pointer transition-colors group")
                            .on("click", opts.onShellAction("browse-dir", node.path))
                            .children(
                              h.span.class("inline-flex items-center gap-2.5 min-w-0").children(
                                folderIcon(h, "w-4 h-4 text-[var(--sp-accent)] shrink-0"),
                                h.span.class("text-[13px] font-mono font-medium text-[var(--sp-text)] group-hover:underline truncate").children(node.name)
                              ),
                              node.updatedAt
                                ? h.span
                                    .attr("title", new Date(node.updatedAt).toISOString())
                                    .class("text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums shrink-0")
                                    .children(formatUpdatedAt(node.updatedAt))
                                : h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums shrink-0").children(
                                    `${countFilesInTree(node.children || []).toLocaleString("en-US")} files`
                                  )
                            )
                        : h.button
                            .key(`gh-file-${node.path}`)
                            .attr("type", "button")
                            .class("w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sp-hover)] cursor-pointer transition-colors group")
                            .on("click", opts.onShellAction("select-file", node.path))
                            .children(
                              h.span.class("inline-flex items-center gap-2.5 min-w-0").children(
                                fileIcon(h, fileIconTone(node.name, false)),
                                h.span.class("text-[13px] font-mono text-[var(--sp-text)] group-hover:underline truncate").children(node.name)
                              ),
                              node.updatedAt
                                ? h.span
                                    .attr("title", new Date(node.updatedAt).toISOString())
                                    .class("text-[11px] font-mono text-[var(--sp-text-muted)] tabular-nums shrink-0")
                                    .children(formatUpdatedAt(node.updatedAt))
                                : h.span.class("hidden").children("")
                            )
                    )
                  )
          ),
          readmeEntry && readmeEntry.kind === "file"
            ? h.section
                .id("shell-readme-card")
                .key(`readme-card-${meta.boxName}-${readmeEntry.path}`)
                .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] overflow-hidden")
                .children(
                  h.div.class("px-3.5 py-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                    h.span.class("inline-flex items-center gap-2 text-xs font-mono font-medium text-[var(--sp-text)]").children(
                      fileIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
                      h.span.children(readmeEntry.name)
                    ),
                    h.button
                      .attr("type", "button")
                      .class("sp-btn sp-btn-ghost sp-btn-xs")
                      .on("click", opts.onShellAction("select-file", readmeEntry.path))
                      .children("Edit")
                  ),
                  (() => {
                    const cleanSelected = String(repo.selectedPath || "").replace(/^\/+/, "");
                    const cleanReadme = String(readmeEntry.path || "").replace(/^\/+/, "");
                    if (cleanSelected === cleanReadme && typeof repo.fileContent === "string") {
                      return renderEffectMarkdown(h, repo.fileContent, meta.boxName, meta.ownerHandle, readmeEntry.path);
                    }
                    return h.div
                      .key(`md-body-${meta.ownerHandle || "acoyfellow"}-${meta.boxName}-${readmeEntry.path}`)
                      .class("p-5 sm:p-6 flex flex-col gap-3")
                      .onMount(RepoMarkdownMount({ boxName: meta.boxName, ownerHandle: meta.ownerHandle, docPath: readmeEntry.path }))
                      .children("");
                  })()
                )
            : h.span.class("hidden").children("")
          ),
          h.div
            .key(`meta-rail-${meta.boxName}-${totalFiles}`)
            .attr("aria-label", "Repository metadata")
            .class("w-full lg:w-[296px] shrink-0 flex flex-col")
            .onMount(
              RepoMetaRailMount({
                boxName: meta.boxName,
                ownerHandle: meta.ownerHandle,
                parentRepo: effectiveParent || "",
                displayName: meta.displayName,
                description: meta.summary || "",
                runtime: settings?.boxMeta?.image || "linux-do",
                visibility: currentVis,
                fileCount: totalFiles,
                readmeName: readmeEntry && readmeEntry.kind === "file" ? readmeEntry.name : "",
                langsJson,
                previewMode: (() => {
                  const filePaths = new Set(
                    (repo.files || []).map((f) => String(f.path || "").replace(/^\/+/, "").toLowerCase())
                  );
                  const workerEntry = ["worker.mjs", "src/worker.mjs", "src/index.mjs", "index.mjs"].find((c) =>
                    filePaths.has(c)
                  );
                  if (workerEntry) {return `Backend · ${workerEntry}`;}
                  if (filePaths.has("index.html") || filePaths.has("public/index.html")) {
                    return "Static HTML · shared /api/*";
                  }
                  return "";
                })(),
              })
            )
            .children("")
          )
        )
      )
    );
  };

  const renderCodePane = (path: string) => {
    const savedContent = repo.fileContent ?? "";
    const activeText = repo.fileContent === null ? "" : repo.draftContent;
    const isDirty = repo.fileContent !== null && repo.draftContent !== savedContent;
    const lines = activeText.split("\n");
    const lineCount = lines.length;
    const lineLabel = `${lineCount.toLocaleString("en-US")} ${lineCount === 1 ? "line" : "lines"}`;
    const lang = detectLanguage(path);
    const metaLabel = lang.id !== "plain" ? `${lineLabel} · ${lang.label}` : lineLabel;
    const menuMetaDetail = lang.id !== "plain" ? `${lang.label} · ${lineLabel}` : lineLabel;
    const tokens = repo.fileLoading || repo.fileContent === null ? [] : tokenizeSource(path, activeText);
    const fileDir = dirnameOf(path);
    const pathParts = describeFilePath(path);
    return h.div.class("sh-editor-pane").children(
      h.div.class("sh-toolbar sh-editor-header").children(
        h.div.class("sh-toolbar-navigation").children(
          !explorerVisible ? renderExplorerToggle() : h.span.class("hidden").children(""),
          h.button
            .attr("type", "button")
            .attr("title", "Back to files")
            .attr("aria-label", "Back to files")
            .class("sh-icon-button sh-files-back")
            .on("click", opts.onShellAction("stage-files", fileDir))
            .children(
              arrowLeftIcon(h, "w-4 h-4"),
              h.span.class("sh-files-label").children("Files")
            )
        ),
        h.div
          .class("sh-file-identity")
          .attr("title", pathParts.full)
          .attr("aria-label", pathParts.full)
          .children(
            pathParts.parent
              ? h.span.class("sh-file-parent").children(pathParts.parent)
              : h.span.class("hidden").children(""),
            h.span.class("sh-file-name").children(
              h.span.class("sh-file-stem").children(pathParts.stem),
              pathParts.extension
                ? h.span.class("sh-file-extension").children(pathParts.extension)
                : h.span.class("hidden").children("")
            ),
            isDirty
              ? h.span
                  .attr("title", "Unsaved changes")
                  .attr("aria-label", "Unsaved changes")
                  .class("sh-dirty-dot")
                  .children("")
              : h.span.class("hidden").children("")
          ),
        repo.fileLoading
          ? h.span.class("sh-file-meta").children("Loading…")
          : h.span.class("sh-file-meta").children(metaLabel),
        h.div.class("sh-toolbar-actions").children(
          isDirty
            ? h.button
                .attr("type", "button")
                .id("btn-shell-revert-file")
                .attr("title", "Discard unsaved edits")
                .class("sh-text-button sh-revert-button")
                .on("click", repoActions.onDraftChange(savedContent))
                .children("Revert")
            : h.span.class("hidden").children(""),
          isDirty || repo.saving
            ? h.button
                .attr("type", "button")
                .id("btn-shell-save-file")
                .attr("disabled", repo.saving || repo.draftConflict ? "true" : undefined)
                .attr("title", "Save file (⌘S)")
                .class("sh-text-button sh-save-button")
                .on("click", repoActions.onSaveFile())
                .children(
                  repo.saving ? "Saving…" : "Save",
                  !repo.saving
                    ? h.kbd.class("sh-save-shortcut").children("⌘S")
                    : h.span.class("hidden").children("")
                )
            : h.span
                .attr("id", "shell-file-saved-pill")
                .attr("role", "status")
                .attr("aria-live", "polite")
                .class("sh-file-saved")
                .children(checkIcon(h, "w-3.5 h-3.5"), h.span.children("Saved")),
          h.button
            .attr("type", "button")
            .id("btn-shell-live-split")
            .attr("aria-pressed", shell.stage.kind === "split" ? "true" : "false")
            .attr("title", shell.stage.kind === "split" ? "Hide live preview" : "Show live preview")
            .attr("aria-label", shell.stage.kind === "split" ? "Hide live preview" : "Show live preview")
            .class("sh-icon-button sh-live-button")
            .on("click", opts.onShellAction(shell.stage.kind === "split" ? "stage-file" : "stage-split", path))
            .children(
              splitBottomIcon(h, "w-4 h-4 shrink-0 xl:hidden"),
              splitRightIcon(h, "w-4 h-4 shrink-0 hidden xl:inline-block"),
              h.span.class("sh-live-label").children("Live")
            ),
          h.div.class("sh-code-menu-anchor").children(
            h.button
              .attr("type", "button")
              .id("btn-code-view-menu")
              .attr("aria-haspopup", "menu")
              .attr("aria-expanded", shell.codeMenuOpen ? "true" : "false")
              .attr("title", "More file actions")
              .attr("aria-label", "More file actions")
              .class("sh-icon-button sh-more-button")
              .on("click", opts.onShellAction("toggle-code-menu"))
              .children(moreHorizontalIcon(h, "w-4 h-4")),
            shell.codeMenuOpen
              ? h.div
                  .id("code-view-menu")
                  .attr("role", "menu")
                  .class(
                    "absolute right-0 top-full mt-1.5 z-40 w-60 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-lg py-1 flex flex-col"
                  )
                  .children(
                    h.div.class("sh-menu-meta").children(
                      h.span.class("sh-menu-meta-name").children(pathParts.filename),
                      h.span.children(menuMetaDetail),
                      h.span.class("sh-menu-meta-status").children(
                        isDirty
                          ? h.span.class("w-1.5 h-1.5 rounded-full bg-[var(--sp-warn)] shrink-0").children("")
                          : checkIcon(h, "w-3 h-3 text-[var(--sp-text-muted)]"),
                        h.span.children(isDirty ? "Unsaved changes" : "Saved")
                      )
                    ),
                    h.button
                      .attr("type", "button")
                      .id("btn-toggle-word-wrap")
                      .attr("role", "menuitemcheckbox")
                      .attr("aria-checked", shell.codeWordWrap ? "true" : "false")
                      .class(
                        "w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 text-[var(--sp-text)] hover:bg-[var(--sp-surface)] cursor-pointer"
                      )
                      .on("click", opts.onShellAction("toggle-word-wrap"))
                      .children(
                        h.span.children("Word wrap"),
                        h.span.class("inline-flex items-center gap-1 font-mono text-[10px] text-[var(--sp-text-muted)]").children(
                          shell.codeWordWrap ? checkIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]") : h.span.children("Off")
                        )
                      ),
                    h.button
                      .attr("type", "button")
                      .id("btn-format-code")
                      .attr("role", "menuitem")
                      .class(
                        "w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 text-[var(--sp-text)] hover:bg-[var(--sp-surface)] cursor-pointer"
                      )
                      .on("click", () => {
                        const formatted = formatSourceForReadability(path, activeText);
                        return repoActions.onDraftChange(formatted.text);
                      })
                      .children(
                        h.span.children("Format code"),
                        h.span.class("font-mono text-[10px] text-[var(--sp-text-muted)]").children("Pretty")
                      ),
                    h.div.class("my-1 border-t border-[var(--sp-hairline)]").children(),
                    h.button
                      .attr("type", "button")
                      .id("btn-copy-file-content")
                      .attr("role", "menuitem")
                      .class(
                        "w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 text-[var(--sp-text)] hover:bg-[var(--sp-surface)] cursor-pointer"
                      )
                      .on("click", opts.onCopyText(`code:${path}`, activeText))
                      .children(
                        h.span.children(shell.copiedKey === `code:${path}` ? "Copied file" : "Copy file"),
                        shell.copiedKey === `code:${path}`
                          ? checkIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]")
                          : copyIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)]")
                      ),
                    h.button
                      .attr("type", "button")
                      .id("btn-menu-live-split")
                      .attr("role", "menuitem")
                      .class(
                        "sh-menu-live w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 text-[var(--sp-text)] hover:bg-[var(--sp-surface)] cursor-pointer"
                      )
                      .on("click", opts.onShellAction(shell.stage.kind === "split" ? "stage-file" : "stage-split", path))
                      .children(
                        h.span.children(shell.stage.kind === "split" ? "Hide live preview" : "Show live preview")
                      ),
                    isDirty
                      ? h.button
                          .attr("type", "button")
                          .id("btn-menu-revert-file")
                          .attr("role", "menuitem")
                          .class(
                            "sh-menu-revert w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 text-[var(--sp-danger)] hover:bg-[var(--sp-surface)] cursor-pointer"
                          )
                          .on("click", repoActions.onDraftChange(savedContent))
                          .children(h.span.children("Revert changes"))
                      : h.span.class("hidden").children("")
                  )
              : h.span.class("hidden").children("")
          )
        )
      ),
      repo.draftConflict ? h.div.attr("role","alert").class("p-2 text-xs").children(
        "Workspace changed since this draft. Revert to load the workspace version, or ",
        h.button.id("accept-workspace-draft").attr("type","button").class("underline").on("click",opts.onShellAction("accept-draft")).children("Keep my draft")
      ) : repo.error || repo.draftStatus ? h.div.id("workspace-draft-status").attr("role","status").class("px-3 py-1 text-xs").children(repo.error || repo.draftStatus || "") : h.span.class("hidden").children(""),
      repo.fileLoading
        ? h.div.class("flex-1 flex items-center justify-center text-xs font-mono text-[var(--sp-text-muted)]").children(
            `Reading ${path} from ${meta.boxName}…`
          )
        : repo.fileContent === null
          ? h.div.class("flex-1 flex items-center justify-center text-xs text-[var(--sp-text-muted)]").children(
              "Select a file from Explorer to inspect or edit it."
            )
          : (() => {
              const richKind = richFileKind(path, activeText);
              if (richKind) {
                const fileMeta = repo.files.find((f) => String(f.path || "").replace(/^\/+/, "") === String(path || "").replace(/^\/+/, ""));
                return renderRichFileView(h, {
                  kind: richKind,
                  path,
                  boxName: meta.boxName,
                  ownerHandle: meta.ownerHandle,
                  fileContent: activeText,
                  fileSize: typeof fileMeta?.size === "number" ? fileMeta.size : null,
                });
              }
              return h.div.class(shell.codeWordWrap ? "sp-code-scroll sp-code-wrap" : "sp-code-scroll").children(
              h.div.attr("aria-hidden", "true").class("sp-code-gutter tabular-nums").children(
                ...lines.map((_, i) => h.div.key(`ln-${i}`).children(String(i + 1)))
              ),
              h.div.class("sp-code-stage").children(
                h.pre
                  .attr("aria-hidden", "true")
                  .class("sp-code-pre")
                  .children(
                    ...tokens.map((tok, i) =>
                      tok.kind === "plain"
                        ? h.span.key(`t-${i}`).children(tok.text)
                        : h.span.key(`t-${i}`).class(`sp-tok-${tok.kind}`).children(tok.text)
                    ),
                    "\n"
                  ),
                h.textarea
                  .id("spore-code-editor")
                  .attr("readonly",repo.draftConflict ? "true" : undefined)
                  .attr("aria-label", `Code editor for ${path}`)
                  .attr("spellcheck", "false")
                  .attr("autocomplete", "off")
                  .attr("autocorrect", "off")
                  .attr("autocapitalize", "off")
                  .prop("value", activeText)
                  .on("input", (ev) => repoActions.onDraftChange(ev.value))
                  .class("sp-code-ta")
              )
            );
            })()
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
      hint: formatUpdatedAt(f.updatedAt ?? f.mtime),
      action: () => opts.onShellAction("select-file", f.path),
    })),
    { group: "View", label: "Show Display", hint: "Default", action: () => opts.onShellAction("stage-display") },
    { group: "View", label: `Side-by-side with ${activeFilePath || firstFile}`, hint: "Desktop", action: () => opts.onShellAction("stage-split", activeFilePath || firstFile) },
    { group: "View", label: "Side-by-side main vs fork live diff", hint: "Split diff", action: () => opts.onShellAction("stage-diff", effectiveParent || meta.boxName) },
    { group: "Layout", label: shell.explorer === "tree" ? "Hide Explorer" : "Show Explorer", hint: "⌘B", action: () => opts.onShellAction("toggle-explorer") },
    { group: "Layout", label: shell.terminal.open ? "Hide Terminal dock" : "Open Terminal dock", hint: "⌃`", action: () => opts.onShellAction("toggle-terminal") },
    { group: "Settings", label: "General & visibility", hint: currentVis, action: () => opts.onShellAction("open-modal", "general") },
    { group: "Settings", label: "Connect (Git · MCP · WS)", hint: "clone · MCP · WS", action: () => opts.onShellAction("open-modal", "doors") },
    { group: "Settings", label: "Collaborators", hint: "Invite", action: () => opts.onShellAction("open-modal", "collaborators") },
    { group: "Settings", label: "History & Rewind", hint: `step #${repo.currentStep}`, action: () => opts.onShellAction("open-modal", "history") },
    { group: "Settings", label: "Snapshots & RAM", hint: "DO SQLite", action: () => opts.onShellAction("open-modal", "snapshots") },
    { group: "Settings", label: "Live Traces & Warden", hint: "kwtel", action: () => opts.onShellAction("open-modal", "traces") },
    { group: "Action", label: "New file", hint: "Create in /workspace", action: () => opts.onShellAction("open-new-file") },
    { group: "Action", label: `Fork ${meta.displayName}`, hint: "Clone DO", action: () => opts.onShellAction("open-fork", meta.displayName) },
    { group: "Action", label: "Copy git clone command", hint: "Git HTTP", action: () => repoActions.onCopyClone(`git clone ${cloneUrl}`) },
  ];

  const modalOpen = shell.overlay.kind === "modal";
  const newFileModalOpen = shell.overlay.kind === "new-file";
  const forkOverlay = shell.overlay.kind === "fork" ? shell.overlay : null;
  const fileMenuOverlay = shell.overlay.kind === "file-menu" ? shell.overlay : null;
  const visibleFileCount = repo.files.filter((f) => f.kind !== "dir").length;
  const modalSection: SporeSettingsSection = shell.overlay.kind === "modal" ? shell.overlay.section : "commands";
  const modalQuery = shell.overlay.kind === "modal" ? shell.overlay.query : "";
  const trimmedQuery = modalQuery.trim().toLowerCase();
  const filteredCommands = trimmedQuery
    ? paletteItems.filter((it) => `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(trimmedQuery))
    : paletteItems;

  const copyRow = (key: string, label: string, value: string) =>
    h.div
      .key(key)
      .class("p-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2")
      .children(
        h.div.class("flex flex-col gap-0.5 min-w-0").children(
          h.span.class("text-[11px] font-medium text-[var(--sp-text-muted)]").children(label),
          h.code.class("text-xs font-mono text-[var(--sp-text)] truncate").children(value)
        ),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
          .on("click", opts.onCopyText(key, value))
          .children(shell.copiedKey === key ? checkIcon(h, "w-3 h-3 text-[var(--sp-accent)]") : copyIcon(h, "w-3 h-3"), shell.copiedKey === key ? "Copied" : "Copy")
      );

  const renderModalBody = () => {
    if (modalSection === "commands") {
      return h.div.class("flex flex-col gap-0.5").children(
        filteredCommands.length === 0
          ? h.div.class("py-10 text-center text-xs text-[var(--sp-text-muted)]").children(`No commands or files matching "${modalQuery}".`)
          : h.div.class("flex flex-col gap-0.5").children(
              ...filteredCommands.slice(0, 18).map((it, idx) =>
                h.button
                  .key(`cmd-${idx}-${it.label}`)
                  .attr("type", "button")
                  .class("w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-3 hover:bg-[var(--sp-hover)] cursor-pointer")
                  .on("click", it.action())
                  .children(
                    h.div.class("flex items-center gap-2 min-w-0").children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--sp-subtle)] text-[var(--sp-text-muted)] shrink-0").children(it.group),
                      h.span.class("text-xs font-mono text-[var(--sp-text)] truncate").children(it.label)
                    ),
                    h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] shrink-0").children(it.hint)
                  )
              )
            )
      );
    }

    if (modalSection === "general") {
      return h.div.class("flex flex-col gap-4").children(
        h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-1.5").children(
          h.div.class("flex items-center justify-between gap-2").children(
            h.span.class("text-sm font-semibold text-[var(--sp-text)]").children(meta.title),
            h.span.class("px-2 py-0.5 rounded-full text-[10px] font-mono border border-[var(--sp-hairline)] text-[var(--sp-text-muted)]").children(currentVis)
          ),
          h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(meta.summary),
          h.div.class("flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
            h.span.children(canonicalPath),
            h.span.children(`DO: ${meta.boxName}`),
            h.span.children(`${repo.files.length.toLocaleString("en-US")} files`),
            h.span.children(`step #${repo.currentStep}`)
          )
        ),
        canManage && settings?.onToggleVisibility
          ? h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-3").children(
              h.div.class("flex flex-col gap-0.5").children(
                h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("Visibility"),
                h.span.class("text-[11px] text-[var(--sp-text-subtle)]").children(
                  currentVis === "public"
                    ? "Visible on your public profile and /explore."
                    : "Private — only you and invited collaborators can access."
                )
              ),
              h.button
                .attr("type", "button")
                .id("btn-modal-toggle-visibility")
                .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                .on("click", settings.onToggleVisibility(currentVis === "public" ? "private" : "public"))
                .children(currentVis === "public" ? "Make private" : "Make public")
            )
          : h.span.class("hidden").children(""),
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.button
            .attr("type", "button")
            .attr("disabled", opts.forking ? "true" : undefined)
            .class("sp-btn sp-btn-secondary sp-btn-xs")
            .on("click", opts.onShellAction("open-fork", meta.displayName))
            .children(forkIcon(h, "w-3 h-3"), opts.forking ? "Forking…" : "Fork spore"),
          h.a
            .attr("href", liveUrl)
            .attr("target", "_blank")
            .attr("rel", "noreferrer")
            .class("sp-btn sp-btn-secondary sp-btn-xs no-underline")
            .children(externalIcon(h, "w-3 h-3"), "Open live preview"),
          canManage && settings?.onDeleteSpore
            ? h.button
                .attr("type", "button")
                .id("btn-modal-delete-spore")
                .class("sp-btn sp-btn-ghost sp-btn-xs text-[var(--sp-danger)] ml-auto")
                .on("click", settings.onDeleteSpore())
                .children("Delete spore")
            : h.span.class("hidden").children("")
        )
      );
    }

    if (modalSection === "doors") {
      return h.div.class("flex flex-col gap-2.5").children(
        copyRow("git-clone", "Git Smart HTTP (Cloudflare Artifacts · two-way clone & push)", `git clone ${cloneUrl}`),
        h.div
          .key(`artifacts-git-${meta.boxName}`)
          .attr("data-box", meta.boxName)
          .class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2")
          .onMount(ArtifactsGitPanelMount({ boxName: meta.boxName }))
          .children(""),
        copyRow("mcp-url", "MCP Streamable HTTP", mcpUrl),
        copyRow("http-exec", "HTTP Exec API", `curl -sS -X POST "${origin}/api/exec?box=${encodeURIComponent(meta.boxName)}" -H "content-type: application/json" -d '{"cmd":"ls -la /workspace"}'`),
        copyRow("live-url", "Live Rail Preview", liveUrl),
        copyRow("ws-events", "Durable Object Live Events WebSocket", `${origin.replace(/^http/, "ws")}/ws/events?box=${encodeURIComponent(meta.boxName)}&owner=${encodeURIComponent(meta.ownerHandle)}`),
        h.div
          .key(`trunk-mirror-${meta.ownerHandle}/${meta.boxName}`)
          .attr("data-box", meta.boxName)
          .class("mt-2 p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2")
          .onMount(TrunkMirrorMount({ boxName: meta.boxName,ownerHandle:meta.ownerHandle }))
          .children(
            h.div.class("flex items-center justify-between gap-2").children(
              h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("Mirror Trunk to GitHub (Webhook)"),
              h.span.class("text-[10px] font-mono text-[var(--sp-text-muted)]").children("workflow_dispatch · no OAuth")
            ),
            h.p
              .attr("data-trunk-mirror-status", "1")
              .class("m-0 text-[11px] font-mono text-[var(--sp-text-subtle)]")
              .children("Checking trunk mirror…"),
            h.div.class("grid grid-cols-1 sm:grid-cols-3 gap-2").children(
              h.input
                .attrs({
                  type: "text",
                  "data-trunk-mirror-repo": "1",
                  "aria-label": "GitHub repository (owner/repo)",
                  placeholder: `acoyfellow/${meta.boxName}`,
                })
                .class("sp-input font-mono text-xs"),
              h.input
                .attrs({
                  type: "text",
                  "data-trunk-mirror-workflow": "1",
                  "aria-label": "GitHub workflow filename",
                  placeholder: "sync-from-spore.yml",
                  value: "sync-from-spore.yml",
                })
                .class("sp-input font-mono text-xs"),
              h.input
                .attrs({
                  type: "text",
                  "data-trunk-mirror-branch": "1",
                  "aria-label": "Trunk branch to mirror",
                  placeholder: "main",
                  value: "main",
                })
                .class("sp-input font-mono text-xs")
            ),
            h.input
              .attrs({
                type: "password",
                autocomplete: "off",
                "data-trunk-mirror-token": "1",
                "aria-label": "Fine-grained GitHub PAT with Actions write only",
                placeholder: "Fine-grained GitHub PAT (Actions: Read & write only)",
              })
              .class("sp-input font-mono text-xs"),
            h.div.class("flex flex-wrap items-center gap-2").children(
              h.button
                .attrs({ type: "button", "data-trunk-mirror-yaml": "1" })
                .class("sp-btn sp-btn-secondary sp-btn-xs min-h-7")
                .children("Copy Workflow YAML"),
              h.button
                .attrs({ type: "button", "data-trunk-mirror-remove": "1" })
                .class("sp-btn sp-btn-ghost sp-btn-xs min-h-7")
                .children("Disable"),
              h.button
                .attrs({ type: "button", "data-trunk-mirror-trigger": "1" })
                .class("sp-btn sp-btn-secondary sp-btn-xs min-h-7 ml-auto")
                .children("Trigger Sync Now"),
              h.button
                .attrs({ type: "button", "data-trunk-mirror-save": "1" })
                .class("sp-btn sp-btn-primary sp-btn-xs min-h-7")
                .children("Save Mirror")
            ),
            h.pre
              .attr("data-trunk-mirror-output", "1")
              .class("m-0 p-2 rounded-lg bg-[var(--sp-canvas)] border border-[var(--sp-hairline)] text-[11px] font-mono text-[var(--sp-text-subtle)] whitespace-pre-wrap empty:hidden")
              .children("")
          ),
        h.div
          .key(`gh-sync-${meta.boxName}`)
          .attr("data-box", meta.boxName)
          .class("mt-2 p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2")
          .onMount(GitHubSyncMount({ boxName: meta.boxName }))
          .children(
            h.div.class("flex items-center justify-between gap-2").children(
              h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("GitHub Sync (Proof-Gated)"),
              h.span.class("text-[10px] font-mono text-[var(--sp-text-muted)]").children("zero-secret + Scout gate")
            ),
            h.p
              .attr("data-gh-sync-status", "1")
              .class("m-0 text-[11px] font-mono text-[var(--sp-text-subtle)]")
              .children("Checking GitHub origin…"),
            h.div.class("flex flex-col sm:flex-row gap-2").children(
              h.input
                .attrs({
                  type: "text",
                  "data-gh-sync-branch": "1",
                  "aria-label": "Target GitHub branch",
                  placeholder: `spore/${meta.boxName}`,
                })
                .class("sp-input flex-1 font-mono text-xs"),
              h.input
                .attrs({
                  type: "password",
                  autocomplete: "off",
                  "data-gh-sync-token": "1",
                  "aria-label": "Host-side GitHub token for push",
                  placeholder: "GitHub token (for push only)",
                })
                .class("sp-input flex-1 font-mono text-xs")
            ),
            h.div.class("flex flex-wrap items-center gap-2").children(
              h.label.class("inline-flex items-center gap-1.5 text-[11px] text-[var(--sp-text-subtle)] cursor-pointer").children(
                h.input.attrs({ type: "checkbox", "data-gh-sync-pr": "1" }),
                h.span.children("Open Draft PR")
              ),
              h.button
                .attrs({ type: "button", "data-gh-sync-dry": "1" })
                .class("sp-btn sp-btn-secondary sp-btn-xs min-h-7 ml-auto")
                .children("Dry Run Proof & Diff"),
              h.button
                .attrs({ type: "button", "data-gh-sync-push": "1" })
                .class("sp-btn sp-btn-primary sp-btn-xs min-h-7")
                .children("Push to GitHub →")
            ),
            h.pre
              .attr("data-gh-sync-output", "1")
              .class("m-0 p-2 rounded-lg bg-[var(--sp-canvas)] border border-[var(--sp-hairline)] text-[11px] font-mono text-[var(--sp-text-subtle)] whitespace-pre-wrap empty:hidden")
              .children("")
          )
      );
    }

    if (modalSection === "collaborators") {
      const shared = settings?.boxMeta?.sharedWith || [];
      return h.div.class("flex flex-col gap-3").children(
        h.p.class("m-0 text-xs text-[var(--sp-text-subtle)]").children(
          canManage
            ? "Invite teammates by email to access this private spore."
            : "Only the spore owner can manage invited collaborators."
        ),
        canManage && settings?.onShareEmailChange && settings?.onInviteCollaborator
          ? h.form
              .class("flex items-center gap-2")
              .on("submit", () => settings.onInviteCollaborator!(), { preventDefault: true })
              .children(
                h.input
                  .attr("aria-label", "teammate@company.com")
                  .attr("type", "email")
                  .attr("placeholder", "teammate@company.com")
                  .prop("value", settings.shareEmailInput)
                  .on("input", (ev) => settings.onShareEmailChange!(ev.value))
                  .class("sp-input flex-1 text-xs"),
                h.button
                  .attr("type", "submit")
                  .attr("disabled", settings.shareBusy ? "true" : undefined)
                  .class("sp-btn sp-btn-primary sp-btn-xs shrink-0")
                  .children(settings.shareBusy ? "Inviting…" : "Invite")
              )
          : h.span.class("hidden").children(""),
        settings?.shareError
          ? h.p.class("m-0 text-xs text-[var(--sp-danger)]").children(settings.shareError)
          : h.span.class("hidden").children(""),
        shared.length === 0
          ? h.div.class("p-4 rounded-xl border border-dashed border-[var(--sp-hairline)] text-xs text-[var(--sp-text-muted)] text-center").children("No collaborators invited yet.")
          : h.div.class("rounded-xl border border-[var(--sp-hairline)] divide-y divide-[var(--sp-hairline)]").children(
              ...shared.map((email) =>
                h.div.key(email).class("px-3 py-2 flex items-center justify-between gap-2 text-xs").children(
                  h.span.class("font-mono text-[var(--sp-text)] truncate").children(email),
                  canManage && settings?.onRemoveCollaborator
                    ? h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-ghost sp-btn-xs text-[var(--sp-danger)]")
                        .on("click", settings.onRemoveCollaborator(email))
                        .children("Remove")
                    : h.span.class("hidden").children("")
                )
              )
            )
      );
    }

    if (modalSection === "history") {
      return h.div.class("flex flex-col gap-2.5").children(
        h.div.class("flex items-center justify-between text-xs text-[var(--sp-text-muted)]").children(
          h.span.children(`Current step: #${repo.currentStep}`),
          h.span.class("font-mono").children(`${repo.history.length} commits`)
        ),
        repo.history.length === 0
          ? h.div.class("py-8 text-center text-xs text-[var(--sp-text-muted)]").children("No workspace commits yet.")
          : h.div.class("flex flex-col gap-2").children(
              ...repo.history.slice(0, 20).map((step) =>
                h.div
                  .key(`step-${step.step}`)
                  .class("p-3 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2")
                  .children(
                    h.div.class("flex flex-col gap-0.5 min-w-0").children(
                      h.span.class("text-xs font-mono font-medium text-[var(--sp-text)] truncate").children(`#${step.step} · ${step.summary || step.kind}`),
                      h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(step.createdAt ? new Date(step.createdAt).toLocaleTimeString() : "")
                    ),
                    step.step < repo.currentStep
                      ? h.button
                          .attr("type", "button")
                          .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                          .on("click", repoActions.onRewindStep(step.step))
                          .children(historyIcon(h, "w-3 h-3"), "Rewind")
                      : h.span.class("text-[10px] font-mono text-[var(--sp-accent)] shrink-0").children("HEAD")
                  )
              )
            )
      );
    }

    if (modalSection === "snapshots") {
      return h.div.class("flex flex-col gap-3").children(
        h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-3").children(
          h.div.class("flex flex-col gap-0.5").children(
            h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("Durable Object RAM & Workspace Checkpoints"),
            h.span.class("text-[11px] text-[var(--sp-text-subtle)]").children("SHA-256 verified compressed page-delta snapshots stored in DO SQLite.")
          ),
          settings?.onTakeSnapshot
            ? h.button
                .attr("type", "button")
                .class("sp-btn sp-btn-primary sp-btn-xs shrink-0")
                .on("click", settings.onTakeSnapshot())
                .children("Save snapshot")
            : h.span.class("hidden").children("")
        ),
        h.div.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
          `Workspace: ${repo.files.length.toLocaleString("en-US")} files · step #${repo.currentStep}`
        )
      );
    }

    return h.div.class("flex flex-col gap-3").children(
      h.div.class("p-3.5 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-3").children(
        h.div.class("flex items-center gap-2").children(
          h.span
            .class(
              shell.wsConnected
                ? "w-2 h-2 rounded-full bg-[var(--sp-accent-dot)]"
                : "w-2 h-2 rounded-full bg-[var(--sp-text-muted)]"
            )
            .children(""),
          h.span.class("text-xs font-medium text-[var(--sp-text)]").children(
            shell.wsConnected ? "Live WebSocket stream connected to Durable Object" : "Connecting to Durable Object event stream…"
          )
        ),
        h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children("kwtel + Warden")
      ),
      h.div.class("p-3 rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
        "Every file write, exec, rewind, and snapshot pushes live updates over WebSocket with Ed25519 receipt verification and kernel IFC taint tracking."
      )
    );
  };

  return h.div
    .attr("data-spore-shell", meta.boxName)
    .attr("style", "--sh-explorer-w: 272px; --sh-split-pct: 50%; --sh-term-h: 220px;")
    .onMount(SporeShellInteractionMount({}))
    .class("sp-shell-safe w-screen flex flex-col overflow-hidden bg-[var(--sp-canvas)] text-[var(--sp-text)]")
    .children(
      opts.eventsMount ?? h.span.class("hidden").children(""),
      h.input
        .id("shell-open-file-bridge")
        .attr("type", "hidden")
        .on("change", (ev) => opts.onShellAction("select-file", ev.value)),

      h.header
        .class("shrink-0 sp-topbar-safe border-b border-[var(--sp-hairline)] bg-[var(--sp-base)]")
        .children(
          h.div.class("sp-shell-global").children(
            h.button
              .attr("type", "button")
              .attr("title", "Spore home")
              .attr("aria-label", "Spore home")
              .class("sp-btn sp-btn-ghost sp-header-icon shrink-0")
              .on("click", opts.onHome())
              .children(animatedSporeMark(h, 20)),
            h.nav
              .attr("aria-label", "Repository path")
              .class("sp-shell-breadcrumb")
              .children(
                h.button
                  .attr("type", "button")
                  .attr("title", meta.ownerHandle)
                  .class("sp-shell-owner inline-flex items-center min-h-8 px-1 rounded text-[14px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer")
                  .on("click", opts.onOpenOwner(meta.ownerHandle))
                  .children(meta.ownerHandle),
                h.span
                  .id("branches-parent-trail")
                  .attr("hidden", effectiveParent ? undefined : "true")
                  .class("hidden sm:inline-flex items-center gap-1.5 min-w-0 shrink")
                  .children(
                    h.span.class("text-[var(--sp-text-muted)] text-[14px]").children("/"),
                    h.a
                      .id("branches-parent-link")
                      .attr("href", parentHref)
                      .attr("title", effectiveParent || "")
                      .class("inline-flex items-center min-h-8 px-1 rounded text-[14px] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline no-underline truncate max-w-[140px] lg:max-w-[200px]")
                      .children(effectiveParent || "")
                  ),
                h.span.class("text-[var(--sp-text-muted)] text-[14px] shrink-0").children("/"),
                h.span
                  .attr("title", effectiveLeaf)
                  .class("sp-shell-leaf inline-flex items-center gap-1.5 px-1 py-1 text-[14px] font-semibold text-[var(--sp-text)]")
                  .children(
                    effectiveParent ? gitBranchIcon(h, "w-3.5 h-3.5 shrink-0 opacity-75") : h.span.class("hidden").children(""),
                    h.span.id("shell-breadcrumb-leaf").class("truncate").children(effectiveLeaf)
                  )
              ),
            h.button
              .attr("type", "button")
              .id("btn-shell-settings")
              .attr("title", "Spore settings & command center (⌘K)")
              .attr("aria-label", "Settings")
              .attr("aria-expanded", modalOpen ? "true" : "false")
              .class(
                modalOpen
                  ? "sp-btn sp-btn-secondary sp-header-icon lg:w-auto lg:px-3"
                  : "sp-btn sp-btn-ghost sp-header-icon lg:w-auto lg:px-3"
              )
              .on("click", opts.onShellAction("toggle-settings"))
              .children(
                settingsIcon(h, "w-4 h-4 shrink-0"),
                h.span.class("hidden lg:inline").children("Settings"),
                h.kbd.class("hidden lg:inline font-mono text-[11px] opacity-65 ml-0.5").children("⌘K")
              )
          ),
          h.nav
            .attr("aria-label", "Repository views")
            .class("sp-shell-subnav")
            .children(
              h.a
                .attr("href", stageHref("files"))
                .on("click", opts.onShellAction("workspace", "files"), { preventDefault: true })
                .id("btn-shell-subnav-files")
                .attr("aria-current", shell.stage.kind === "files" || shell.stage.kind === "file" ? "page" : undefined)
                .class("sp-shell-tab")
                .children(
                  fileIcon(h, "sp-shell-tab-icon w-4 h-4 opacity-75 shrink-0"),
                  h.span.children("Files")
                ),
              h.div.class("inline-flex items-stretch").children(
                h.a
                  .attr("href", stageHref("preview"))
                  .on("click", opts.onShellAction("workspace", "preview"), { preventDefault: true })
                  .id("btn-shell-subnav-preview")
                  .attr("aria-current", shell.stage.kind === "display" || shell.stage.kind === "split" ? "page" : undefined)
                  .class("sp-shell-tab")
                  .children(
                    h.span.children("Preview")
                  ),
                !meta.boxName.startsWith("lab-")
                  ? h.a
                      .attr("href", appHref)
                      .attr("target", "_blank")
                      .attr("rel", "noreferrer")
                      .attr("title", `Open ${appHref} in new tab`)
                      .attr("aria-label", `Open ${appHref} in new tab`)
                      .class("hidden lg:inline-flex items-center justify-center min-w-6 min-h-6 px-1.5 text-xs font-mono text-[var(--sp-text-muted)] hover:text-[var(--sp-accent)] transition-colors")
                      .children("↗")
                  : h.span.class("hidden").children("")
              ),
              (opts.branchParent ? h.a.attr("href",workspacePath(meta.ownerHandle,opts.branchParent,"branches")) : h.a
                .attr("href", workspacePath(meta.ownerHandle, meta.displayName, "branches"))
                .on("click", opts.onShellAction("workspace", "branches"), { preventDefault: true }))
                .id("btn-shell-branches")
                .attr("aria-current", shell.stage.kind === "branches" ? "page" : undefined)
                .attr("title", "Copy-on-Write branches, PRs & issues")
                .class("sp-shell-tab")
                .children(
                  gitBranchIcon(h, "sp-shell-tab-icon w-4 h-4 opacity-75 shrink-0"),
                  h.span.children("Branches"),
                  h.span
                    .id("branches-pill-count")
                    .class("hidden px-1.5 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)] tabular-nums leading-none")
                    .children("")
                )
            )
        ),

      h.div.class("shrink-0 sp-repo-bar").children(
        h.div
          .class("sp-repo-heading w-full")
          .children(
            h.div.class("flex items-center gap-2 min-w-0").children(
              h.span.class("hidden min-[360px]:inline-flex w-6 h-6 rounded-full bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] text-[var(--sp-accent)] text-xs font-mono font-semibold items-center justify-center shrink-0 uppercase").children(
                meta.ownerHandle.slice(0, 1)
              ),
              h.h1.class("m-0 text-[18px] lg:text-[20px] font-semibold tracking-tight text-[var(--sp-text)] truncate min-w-0").children(
                effectiveLeaf
              ),
              h.span.class("hidden min-[360px]:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--sp-hairline)] text-[11px] font-medium text-[var(--sp-text-subtle)] shrink-0").children(
                currentVis === "private" ? lockIcon(h, "w-2.5 h-2.5") : h.span.class("hidden").children(""),
                currentVis === "private" ? "Private" : "Public"
              )
            ),
            h.div.id("repo-actions").class("sp-repo-actions").children(
              h.div
                .id("repo-actions-overflow")
                .attr("data-overflow-open", "false")
                .class("sp-repo-overflow-group")
                .children(
                  h.button
                    .attr("type", "button")
                    .id("btn-shell-star")
                    .key(`star-btn-${meta.ownerHandle}/${meta.boxName}`)
                    .onMount(StarButtonMount({ boxName: meta.boxName, ownerHandle: meta.ownerHandle }))
                    .class("sp-btn sp-btn-secondary sp-header-action")
                    .children("Star"),
                  h.div
                    .key(`watch-pop-${meta.ownerHandle}/${meta.boxName}`)
                    .onMount(
                      WatchPopoverMount({
                        ownerHandle: meta.ownerHandle,
                        boxName: meta.boxName,
                        displayName: meta.displayName,
                      })
                    )
                    .children(""),
                  h.button
                    .attr("type", "button")
                    .id("btn-shell-fork")
                    .attr("disabled", opts.forking ? "true" : undefined)
                    .class("sp-btn sp-btn-secondary sp-header-action")
                    .on("click", opts.onShellAction("open-fork", meta.displayName))
                    .children(forkIcon(h, "w-4 h-4 shrink-0"), h.span.children(opts.forking ? "Forking…" : "Fork"))
                ),
              h.div
                .key(`connect-pop-${meta.boxName}-${opts.connectMeta?.readOnly ? "ro" : "rw"}`)
                .onMount(
                  ConnectPopoverMount({
                    boxName: meta.boxName,
                    ownerHandle: meta.ownerHandle,
                    displayName: meta.displayName,
                    readOnly: Boolean(opts.connectMeta?.readOnly),
                    sourceCloneUrl: opts.connectMeta?.sourceCloneUrl || "",
                    canonicalPath: opts.connectMeta?.canonicalPath || canonicalPath,
                  })
                )
                .children(""),
              h.button
                .attr("type", "button")
                .id("btn-repo-more")
                .attr("title", "More repository actions")
                .attr("aria-label", "More repository actions")
                .attr("aria-expanded", "false")
                .onMount(RepoOverflowMount({}))
                .class("sp-btn sp-btn-ghost sp-header-icon sm:hidden shrink-0")
                .children(h.span.class("text-base leading-none tracking-widest").children("···"))
            )
          )
      ),

      opts.externalBanner || h.span.class("hidden").children(""),

      opts.forkError
        ? h.div
            .attr("role", "alert")
            .class("px-3 py-1.5 text-xs bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2")
            .children(h.span.children(`Fork failed: ${opts.forkError}`))
        : h.span.class("hidden").children(""),

      h.div.class("sh-workspace-body").children(
        explorerVisible && isMobileViewport
          ? h.button
              .attr("type", "button")
              .attr("aria-label", "Close file explorer")
              .class("sh-explorer-backdrop")
              .on("click", opts.onShellAction("close-explorer-drawer"))
              .children("")
          : h.span.class("hidden").children(""),

        explorerVisible
          ? h.aside
              .id("shell-explorer-tree")
              .class("sh-explorer")
              .children(
                h.div.class("sh-toolbar sh-explorer-header").children(
                  renderExplorerToggle(),
                  h.div
                    .class("sh-explorer-heading")
                    .attr(
                      "title",
                      repo.loading ? "Loading files…" : `${visibleFileCount.toLocaleString("en-US")} ${visibleFileCount === 1 ? "file" : "files"}`
                    )
                    .attr(
                      "aria-label",
                      repo.loading ? "Loading files" : `${visibleFileCount.toLocaleString("en-US")} ${visibleFileCount === 1 ? "file" : "files"}`
                    )
                    .children(
                      h.span.class("sh-explorer-label").children(repo.loading ? "Files…" : "Files"),
                      !repo.loading
                        ? h.span.class("sh-explorer-count").children(visibleFileCount.toLocaleString("en-US"))
                        : h.span.class("hidden").children("")
                    ),
                  h.div.class("sh-toolbar-actions").children(
                    allDirPaths.length > 0
                      ? h.button
                          .attr("type", "button")
                          .id("btn-shell-toggle-all-dirs")
                          .attr("title", allDirsCollapsed ? "Expand all folders" : "Collapse all folders")
                          .attr("aria-label", allDirsCollapsed ? "Expand all folders" : "Collapse all folders")
                          .class("sh-icon-button")
                          .on(
                            "click",
                            allDirsCollapsed
                              ? opts.onShellAction("expand-all-dirs")
                              : opts.onShellAction("collapse-all-dirs", allDirPaths.join("\n"))
                          )
                          .children(
                            allDirsCollapsed
                              ? expandFoldersIcon(h, "w-4 h-4")
                              : collapseFoldersIcon(h, "w-4 h-4")
                          )
                      : h.span.class("hidden").children(""),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-new-file")
                      .attr("title", "New file")
                      .attr("aria-label", "New file")
                      .class("sh-icon-button")
                      .on("click", opts.onShellAction("open-new-file"))
                      .children(plusIcon(h, "w-4 h-4"))
                  )
                ),
                h.div.class("flex-1 overflow-y-auto px-2 py-2 select-none").children(
                  tree.length === 0
                    ? h.div.class("px-3 py-6 text-xs text-[var(--sp-text-muted)]").children(
                        repo.loading ? "Loading workspace files…" : "No files yet. Click + to create one."
                      )
                    : h.div.class("flex flex-col gap-0.5").children(...renderTreeNodes(tree, 0))
                )
              )
          : h.span.class("hidden").children(""),

        explorerVisible && !isMobileViewport
          ? h.div
              .attr("role", "separator")
              .attr("aria-orientation", "vertical")
              .attr("aria-label", "Resize explorer")
              .attr("aria-valuemin", "168")
              .attr("aria-valuemax", "480")
              .attr("aria-valuenow", "272")
              .attr("data-shell-resize", "explorer")
              .attr("title", "Drag to resize · double-click to reset")
              .attr("style", "touch-action: none")
              .class("sh-explorer-resizer w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-[var(--sp-accent-border)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors flex items-center justify-center group")
              .children(h.span.class("w-0.5 h-6 rounded-full bg-[var(--sp-border)] opacity-0 group-hover:opacity-100 transition-opacity").children(""))
          : h.span.class("hidden").children(""),

        h.div.class("flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden").children(
          h.main.attr("data-spore-stage", "1").class("flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--sp-canvas)]").children(
            shell.previewMounted || shell.stage.kind === "display"
              ? h.div.key("shell-preview").class(shell.stage.kind === "display" ? "h-full w-full overflow-y-auto" : "hidden").children(opts.displayNode)
              : h.span.class("hidden").children(""),
            filesPane && shell.stage.kind !== "split"
              ? h.div.key(workspaceKey(filesPane.kind === "file" ? "file:"+filesPane.path : "dir:"+filesPane.dir))
                .class(shell.stage.kind === "file" || shell.stage.kind === "files" ? "h-full w-full min-h-0 flex flex-col" : "hidden")
                .children(filesPane.kind === "file" ? renderCodePane(filesPane.path || firstFile) : renderFilesHomePane(filesPane.dir))
              : h.span.class("hidden").children(""),
            shell.stage.kind === "branches"
              ? h.section.id("shell-branches-page").attr("aria-label", "Branches")
                .class("flex flex-col h-full min-h-0 overflow-hidden")
                .onMount(BranchesPageMount({ boxName: meta.boxName, ownerHandle: meta.ownerHandle }))
                .children(
              h.div.class("h-12 shrink-0 px-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-3").children(
                h.div.class("flex items-center gap-2 min-w-0").children(
                  gitBranchIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-subtle)] shrink-0"),
                  h.span.class("text-sm font-semibold text-[var(--sp-text)] whitespace-nowrap").children("Branches"),
                  h.span.id("branches-page-meta").class("text-xs font-mono text-[var(--sp-text-muted)] tabular-nums truncate").children("")
                ),
                h.div.class("flex items-center gap-1.5 shrink-0").children(
                  h.button
                    .attr("type", "button")
                    .id("btn-branches-toggle-actions")
                    .attr("aria-expanded", "false")
                    .class("sp-btn sp-btn-ghost sp-btn-xs")
                    .children("+ New")
                )
              ),
              h.div.class("px-4 py-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-base)] flex flex-wrap items-center gap-2 shrink-0").children(
                h.input
                  .id("branches-page-search")
                  .attrs({ type: "search", placeholder: "Filter branches…", "aria-label": "Filter branches" })
                  .class("sp-input sp-input-sm flex-1 min-w-[160px]"),
                h.div.class("flex flex-wrap items-center gap-1").children(
                  ...[
                    ["all", "All"],
                    ["p0-bug", "P0"],
                    ["quick-win", "Quick Win"],
                    ["stale-dirty", "Dirty"],
                    ["active", "Active"],
                  ].map(([key, label]) =>
                    h.button
                      .key(key)
                      .attr("type", "button")
                      .attr("data-branch-filter", key)
                      .attr("aria-pressed", key === "all" ? "true" : "false")
                      .class(
                        "px-2.5 h-7 rounded-md text-[11px] font-medium border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] aria-pressed:bg-[var(--sp-text)] aria-pressed:text-[var(--sp-base)] aria-pressed:border-[var(--sp-text)] cursor-pointer"
                      )
                      .children(label)
                  )
                )
              ),
              h.div
                .id("branches-actions-drawer")
                .attr("hidden", "true")
                .class("px-4 py-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-col gap-2 shrink-0")
                .children(
                  h.div.class("flex flex-wrap items-center gap-2").children(
                    h.input
                      .id("branches-fork-name")
                      .attrs({ type: "text", placeholder: "New branch name…", "aria-label": "New branch name" })
                      .class("sp-input sp-input-sm flex-1 min-w-[160px]"),
                    h.button
                      .attr("type", "button")
                      .id("btn-branches-fork")
                      .class("sp-btn sp-btn-secondary sp-btn-xs")
                      .children("Create branch")
                  ),
                  h.div.class("flex flex-wrap items-center gap-2").children(
                    h.input
                      .id("branches-sync-repo")
                      .attrs({ type: "text", placeholder: "owner/repo", "aria-label": "Repository slug" })
                      .class("sp-input sp-input-sm flex-1 min-w-[140px] font-mono text-xs"),
                    h.input
                      .id("branches-sync-token")
                      .attrs({ type: "password", placeholder: "Token (optional)", autocomplete: "off", "aria-label": "Access token" })
                      .class("sp-input sp-input-sm w-36 font-mono text-xs"),
                    h.button
                      .attr("type", "button")
                      .id("btn-branches-sync")
                      .class("sp-btn sp-btn-primary sp-btn-xs")
                      .children("Sync")
                  )
                ),
              h.div.id("branches-page-status").class("px-4 py-1.5 text-[11px] font-mono text-[var(--sp-text-muted)] border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] empty:hidden shrink-0").children(""),
              h.div
                .id("branches-page-list")
                .class("flex-1 min-h-0 overflow-y-auto")
                .children(
                  h.div.class("py-10 text-center text-xs text-[var(--sp-text-muted)]").children("Loading branches…")
                )
                )
              : shell.stage.kind === "files" || shell.stage.kind === "file" || shell.stage.kind === "display"
              ? h.span.class("hidden").children("")
              : shell.stage.kind === "diff"
                ? h.div
                    .key("split-diff-" + shell.stage.baseBox + "-" + meta.boxName)
                    .class("h-full w-full overflow-hidden")
                    .onMount(SplitDiffMount({ baseBox: shell.stage.baseBox || meta.boxName, headBox: meta.boxName }))
                    .children("")
                : h.div
                    .attr("data-shell-split", "1")
                    .class("h-full w-full flex flex-col xl:flex-row overflow-hidden")
                    .children(
                      h.div
                        .attr("style", "flex-basis: var(--sh-split-pct)")
                        .class("min-w-0 min-h-0 flex-none flex flex-col overflow-hidden")
                        .children(renderCodePane(shell.stage.path || firstFile)),
                      h.div
                        .attr("role", "separator")
                        .attr("aria-label", "Resize split panes")
                        .attr("aria-valuemin", "22")
                        .attr("aria-valuemax", "78")
                        .attr("aria-valuenow", "50")
                        .attr("data-shell-resize", "split")
                        .attr("title", "Drag to resize · double-click to reset")
                        .attr("style", "touch-action: none")
                        .class("h-1.5 w-full xl:h-full xl:w-1.5 shrink-0 cursor-row-resize xl:cursor-col-resize bg-[var(--sp-hairline)] hover:bg-[var(--sp-accent-border)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors flex items-center justify-center group")
                        .children(
                          h.span
                            .class("w-8 h-0.5 xl:w-0.5 xl:h-8 rounded-full bg-[var(--sp-border)] group-hover:bg-[var(--sp-accent)] transition-colors")
                            .children("")
                        ),
                      h.div
                        .class("min-w-0 min-h-0 flex-1 overflow-y-auto")
                        .children(opts.displayNode)
                    )
          ),

          shell.terminal.open
            ? h.div
                .attr("role", "separator")
                .attr("aria-orientation", "horizontal")
                .attr("aria-label", "Resize terminal dock")
                .attr("aria-valuemin", "120")
                .attr("aria-valuemax", "700")
                .attr("aria-valuenow", "220")
                .attr("data-shell-resize", "terminal")
                .attr("title", "Drag to resize terminal · double-click to reset")
                .attr("style", "touch-action: none")
                .class("h-2 shrink-0 cursor-row-resize bg-[var(--sp-surface)] border-t border-[var(--sp-hairline)] hover:bg-[var(--sp-accent-tint)] data-[dragging=true]:bg-[var(--sp-accent)] transition-colors flex items-center justify-center group")
                .children(
                  h.span
                    .class("w-10 h-1 rounded-full bg-[var(--sp-border)] group-hover:bg-[var(--sp-accent)] transition-colors")
                    .children("")
                )
            : h.span.class("hidden").children(""),

          shell.terminal.open || shell.terminal.mounted
            ? h.section
                .attr("style", shell.terminal.open ? "height: var(--sh-term-h)" : "display:none")
                .class("shrink-0 bg-[#070b08] text-[#dcfce7] flex flex-col overflow-hidden")
                .children(
                  h.div.class("h-9 shrink-0 px-2.5 border-b border-[#1b2b20] bg-[#0b120d] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-1 overflow-x-auto").children(
                      ...shell.terminal.tabs.map((tab) => {
                        const active = tab.id === activeTermTab.id;
                        return h.div
                          .key(`ttab-${tab.id}`)
                          .class(
                            active
                              ? "inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#15241a] text-[#84ff4e] text-[11px] font-mono"
                              : "inline-flex items-center gap-1 px-2 py-0.5 rounded text-[#8aa391] hover:text-[#dcfce7] text-[11px] font-mono"
                          )
                          .children(
                            h.button
                              .attr("type", "button")
                              .class("cursor-pointer")
                              .on("click", opts.onShellAction("terminal-select-tab", tab.id))
                              .children(tab.title),
                            h.button
                              .attr("type", "button")
                              .attr("aria-label", `Close ${tab.title}`)
                              .class("opacity-60 hover:opacity-100 cursor-pointer")
                              .on("click", opts.onShellAction("terminal-close-tab", tab.id))
                              .children("×")
                          );
                      }),
                      h.button
                        .attr("type", "button")
                        .attr("title", "New terminal tab")
                        .class("inline-flex items-center justify-center w-6 h-6 rounded text-[#8aa391] hover:text-[#dcfce7] hover:bg-[#15241a] text-sm cursor-pointer")
                        .on("click", opts.onShellAction("terminal-new-tab"))
                        .children("+")
                    ),
                    h.div.class("flex items-center shrink-0").children(
                      h.button
                        .attr("type", "button")
                        .id("btn-shell-terminal-close")
                        .attr("title", "Close terminal")
                        .attr("aria-label", "Close terminal")
                        .class("inline-flex items-center justify-center w-7 h-7 rounded-md text-[#a7c4b0] hover:text-white hover:bg-[#15241a] cursor-pointer transition-colors")
                        .on("click", opts.onShellAction("toggle-terminal"))
                        .children(closeIcon(h, "w-4 h-4"))
                    )
                  ),
                  h.div.class("flex-1 min-h-0 relative").children(
                    ...shell.terminal.tabs.map((tab) =>
                      h.div
                        .key(workspaceKey("pty:"+tab.id))
                        .class(tab.id === activeTermTab.id ? "absolute inset-0 p-1.5" : "hidden")
                        .onMount(SporeShellPtyMount({ box: meta.boxName, owner: meta.ownerHandle, tabId: tab.id }))
                        .children("")
                    )
                  )
                )
            : h.span.class("hidden").children(""),

          h.footer.class("h-8 shrink-0 border-t border-[var(--sp-hairline)] bg-[var(--sp-base)] px-3 flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
            h.div.class("flex items-center gap-3 min-w-0").children(
              h.button
                .attr("type", "button")
                .id("btn-shell-terminal-toggle")
                .attr("title", "Toggle terminal dock (⌃`)")
                .class(
                  shell.terminal.open
                    ? "inline-flex items-center gap-1.5 min-h-6 px-1.5 rounded font-medium text-[var(--sp-accent)] hover:bg-[var(--sp-hover)] cursor-pointer"
                    : "inline-flex items-center gap-1.5 min-h-6 px-1.5 rounded font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer"
                )
                .on("click", opts.onShellAction("toggle-terminal"))
                .children(terminalIcon(h, "w-3 h-3"), h.span.children("Terminal")),
              h.span.class("inline-flex items-center gap-1.5").children(
                h.span
                  .class(
                    shell.wsConnected
                      ? "w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]"
                      : "w-1.5 h-1.5 rounded-full bg-[var(--sp-text-muted)]"
                  )
                  .children(""),
                h.span.class("hidden sm:inline").children(shell.wsConnected ? "Live" : "Syncing")
              )
            ),
            h.div.class("flex items-center gap-3 shrink-0").children(
              h.span.class("hidden md:inline tabular-nums").children(`${visibleFileCount.toLocaleString("en-US")} files · step #${repo.currentStep}`),
              h.button
                .attr("type", "button")
                .id("btn-shell-scout")
                .attr("title", "Zero-inference Scout frontend QA report")
                .class("inline-flex items-center gap-1.5 min-h-6 px-2 rounded font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-hover)] cursor-pointer tabular-nums")
                .children(
                  h.span.attr("data-scout-dot", "1").class("w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
                  h.span.attr("data-scout-label", "1").children("Scout")
                ),
              h.span.class("inline-flex items-center gap-1 text-[var(--sp-text-subtle)]").children(
                shieldCheckIcon(h, "w-3 h-3 text-[var(--sp-accent)]"),
                h.span.class("hidden sm:inline").children("Warden")
              )
            )
          )
        )
      ),

      h.div
        .id("shell-scout-modal")
        .onMount(SporeScoutMount({ box: meta.boxName, owner: meta.ownerHandle || "" }))
        .attr("role", "dialog")
        .attr("aria-modal", "true")
        .attr("aria-label", "Scout zero-inference QA report")
        .class("hidden fixed inset-0 z-50 flex items-start justify-center px-3 sp-modal-safe sm:pt-20")
        .children(
          h.div
            .attr("aria-hidden", "true")
            .attr("data-scout-close", "1")
            .class("fixed inset-0 bg-black/45 backdrop-blur-[2px]")
            .children(""),
          h.div
            .class("relative z-10 w-full max-w-xl rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col")
            .children(
              h.div.class("h-11 shrink-0 px-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                h.div.class("flex items-center gap-2").children(
                  shieldCheckIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
                  h.span.class("text-xs font-semibold text-[var(--sp-text)]").children("Scout QA · Zero Inference")
                ),
                h.button
                  .attr("type", "button")
                  .attr("data-scout-close", "1")
                  .attr("aria-label", "Close Scout modal")
                  .class("inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                  .children(closeIcon(h, "w-3.5 h-3.5"))
              ),
              h.div.id("shell-scout-modal-body").class("p-4 flex flex-col gap-3").children(""),
              h.div.class("px-4 py-3 border-t border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex flex-wrap items-center justify-between gap-2").children(
                h.div.class("flex items-center gap-2").children(
                  h.button
                    .attr("type", "button")
                    .id("btn-scout-rescan")
                    .class("sp-btn sp-btn-secondary sp-btn-xs")
                    .children("Rescan DOM"),
                  h.button
                    .attr("type", "button")
                    .id("btn-scout-server")
                    .class("sp-btn sp-btn-primary sp-btn-xs")
                    .children("Run Server Check →")
                ),
                h.button
                  .attr("type", "button")
                  .id("btn-scout-copy")
                  .class("sp-btn sp-btn-ghost sp-btn-xs")
                  .children("Copy JSON")
              )
            )
        ),

      newFileModalOpen
        ? h.div
            .id("shell-new-file-modal")
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", "Create new file")
            .class("fixed inset-0 z-50 flex items-start justify-center p-3 sm:pt-24")
            .children(
              h.div
                .attr("aria-hidden", "true")
                .class("fixed inset-0 bg-black/45 backdrop-blur-[2px]")
                .on("click", opts.onShellAction("close-overlay"))
                .children(""),
              h.form
                .class("relative z-10 w-full max-w-md rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col")
                .on("submit", () => repoActions.onCreateFile(), { preventDefault: true })
                .children(
                  h.div.class("h-11 shrink-0 px-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-2").children(
                      fileIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)]"),
                      h.span.class("text-xs font-medium text-[var(--sp-text)]").children("New file")
                    ),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-close-overlay")
                      .attr("aria-label", "Close dialog")
                      .class("inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", opts.onShellAction("close-overlay"))
                      .children(closeIcon(h, "w-3.5 h-3.5"))
                  ),
                  h.div.class("p-4 flex flex-col gap-3").children(
                    h.label.class("flex flex-col gap-1.5").children(
                      h.span.class("text-xs font-medium text-[var(--sp-text-subtle)]").children("File path inside /workspace"),
                      h.input
                        .id("input-shell-new-file")
                        .attr("type", "text")
                        .attr("autofocus", "true")
                        .attr("placeholder", "src/hello.ts")
                        .prop("value", repo.newFilePath)
                        .on("input", (ev) => repoActions.onNewFilePath(ev.value))
                        .class("sp-input font-mono text-xs")
                    ),
                    repo.error
                      ? h.p.attr("role", "alert").class("text-xs text-[var(--sp-danger)]").children(repo.error)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center justify-end gap-2 pt-1").children(
                      h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-secondary sp-btn-sm")
                        .on("click", opts.onShellAction("close-overlay"))
                        .children("Cancel"),
                      h.button
                        .attr("type", "submit")
                        .id("btn-shell-create-file-submit")
                        .attr("disabled", repo.saving || !repo.newFilePath.trim() ? "true" : undefined)
                        .class("sp-btn sp-btn-primary sp-btn-sm")
                        .children(repo.saving ? "Creating…" : "Create file")
                    )
                  )
                )
            )
        : h.span.class("hidden").children(""),

      forkOverlay
        ? h.div
            .id("shell-fork-modal")
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", `Fork ${meta.displayName}`)
            .class("fixed inset-0 z-[200] flex items-start justify-center p-3 sm:pt-24")
            .children(
              h.div
                .attr("aria-hidden", "true")
                .class("fixed inset-0 bg-black/45 backdrop-blur-[2px]")
                .on("click", opts.onShellAction("close-overlay"))
                .children(""),
              h.form
                .class("relative z-10 w-full max-w-md rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col")
                .on(
                  "submit",
                  () => repoActions.onForkBox(meta.boxName, forkOverlay.targetName),
                  { preventDefault: true }
                )
                .children(
                  h.div.class("h-11 shrink-0 px-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-2 min-w-0").children(
                      forkIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
                      h.span.class("text-xs font-medium text-[var(--sp-text)] truncate").children(`Fork ${meta.ownerHandle}/${meta.displayName}`)
                    ),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-close-overlay")
                      .attr("aria-label", "Close dialog")
                      .class("inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", opts.onShellAction("close-overlay"))
                      .children(closeIcon(h, "w-3.5 h-3.5"))
                  ),
                  h.div.class("p-4 flex flex-col gap-3").children(
                    h.p.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
                      `Copy the current workspace into a new private spore. Commit history is not copied.`
                    ),
                    h.label.class("flex flex-col gap-1.5").children(
                      h.span.class("text-xs font-medium text-[var(--sp-text-subtle)]").children("New spore name"),
                      h.input
                        .id("input-shell-fork-name")
                        .attr("type", "text")
                        .attr("autofocus", "true")
                        .attr("placeholder", "my-fork")
                        .prop("value", forkOverlay.targetName)
                        .on("input", (ev) => opts.onShellAction("fork-draft", ev.value))
                        .class("sp-input font-mono text-xs")
                    ),
                    opts.forkError
                      ? h.p.attr("role", "alert").class("text-xs text-[var(--sp-danger)]").children(`Fork failed: ${opts.forkError}`)
                      : h.span.class("hidden").children(""),
                    h.div.class("flex items-center justify-end gap-2 pt-1").children(
                      h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-secondary sp-btn-sm")
                        .on("click", opts.onShellAction("close-overlay"))
                        .children("Cancel"),
                      h.button
                        .attr("type", "submit")
                        .id("btn-shell-fork-confirm")
                        .attr("disabled", opts.forking || !forkOverlay.targetName.trim() ? "true" : undefined)
                        .class("sp-btn sp-btn-primary sp-btn-sm")
                        .children(opts.forking ? "Forking…" : "Fork spore")
                    )
                  )
                )
            )
        : h.span.class("hidden").children(""),

      fileMenuOverlay
        ? h.div
            .id("shell-file-menu-modal")
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", `File actions for ${fileMenuOverlay.path}`)
            .class("fixed inset-0 z-50 flex items-start justify-center p-3 sm:pt-24")
            .children(
              h.div
                .attr("aria-hidden", "true")
                .class("fixed inset-0 bg-black/45 backdrop-blur-[2px]")
                .on("click", opts.onShellAction("close-overlay"))
                .children(""),
              h.div
                .class("relative z-10 w-full max-w-md rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col")
                .children(
                  h.div.class("h-11 shrink-0 px-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between gap-2").children(
                    h.div.class("flex items-center gap-2 min-w-0").children(
                      fileIcon(h, "w-3.5 h-3.5 text-[var(--sp-text-muted)] shrink-0"),
                      h.span.class("text-xs font-mono font-medium text-[var(--sp-text)] truncate").children(fileMenuOverlay.path)
                    ),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-close-overlay")
                      .attr("aria-label", "Close dialog")
                      .class("inline-flex items-center justify-center min-w-6 min-h-6 p-1 rounded hover:bg-[var(--sp-hover)] text-[var(--sp-text-muted)] hover:text-[var(--sp-text)] cursor-pointer")
                      .on("click", opts.onShellAction("close-overlay"))
                      .children(closeIcon(h, "w-3.5 h-3.5"))
                  ),
                  h.div.class("p-4 flex flex-col gap-3.5").children(
                    repoActions.onRenameFile
                      ? h.form
                          .class("flex flex-col gap-2")
                          .on(
                            "submit",
                            () =>
                              repoActions.onRenameFile!(
                                fileMenuOverlay.path,
                                fileMenuOverlay.draftName.trim() || fileMenuOverlay.path
                              ),
                            { preventDefault: true }
                          )
                          .children(
                            h.label.class("flex flex-col gap-1.5").children(
                              h.span.class("text-xs font-medium text-[var(--sp-text-subtle)]").children("Rename or move path"),
                              h.div.class("flex items-center gap-2").children(
                                h.input
                                  .id("input-shell-rename-file")
                                  .attr("type", "text")
                                  .attr("autofocus", "true")
                                  .prop("value", fileMenuOverlay.draftName)
                                  .on("input", (ev) => opts.onShellAction("file-menu-draft", ev.value))
                                  .class("sp-input font-mono text-xs flex-1 min-w-0"),
                                h.button
                                  .attr("type", "submit")
                                  .id("btn-shell-rename-file-submit")
                                  .attr(
                                    "disabled",
                                    repo.saving ||
                                      !fileMenuOverlay.draftName.trim() ||
                                      fileMenuOverlay.draftName.trim().replace(/^\/+/, "") === fileMenuOverlay.path
                                      ? "true"
                                      : undefined
                                  )
                                  .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
                                  .children(repo.saving ? "Saving…" : "Rename")
                              )
                            )
                          )
                      : h.span.class("hidden").children(""),
                    repo.error
                      ? h.p.attr("role", "alert").class("text-xs text-[var(--sp-danger)]").children(repo.error)
                      : h.span.class("hidden").children(""),
                    h.div.class("pt-2 border-t border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2").children(
                      h.div.class("flex items-center gap-2").children(
                        repoActions.onDuplicateFile
                          ? h.button
                              .attr("type", "button")
                              .id("btn-shell-duplicate-file")
                              .attr("disabled", repo.saving ? "true" : undefined)
                              .class("sp-btn sp-btn-secondary sp-btn-xs")
                              .on("click", repoActions.onDuplicateFile(fileMenuOverlay.path))
                              .children(copyIcon(h, "w-3 h-3"), "Duplicate")
                          : h.span.class("hidden").children(""),
                        h.button
                          .attr("type", "button")
                          .id("btn-shell-copy-file-path")
                          .class("sp-btn sp-btn-secondary sp-btn-xs")
                          .on("click", opts.onCopyText(`path:${fileMenuOverlay.path}`, `/workspace/${fileMenuOverlay.path}`))
                          .children(
                            shell.copiedKey === `path:${fileMenuOverlay.path}`
                              ? checkIcon(h, "w-3 h-3 text-[var(--sp-accent)]")
                              : copyIcon(h, "w-3 h-3"),
                            shell.copiedKey === `path:${fileMenuOverlay.path}` ? "Copied" : "Copy path"
                          )
                      ),
                      repoActions.onDeleteFile
                        ? h.button
                            .attr("type", "button")
                            .id("btn-shell-delete-file")
                            .attr("disabled", repo.saving ? "true" : undefined)
                            .class("sp-btn sp-btn-ghost sp-btn-xs text-[var(--sp-danger)]")
                            .on("click", repoActions.onDeleteFile(fileMenuOverlay.path))
                            .children(trashIcon(h, "w-3 h-3"), "Delete")
                        : h.span.class("hidden").children("")
                    )
                  )
                )
            )
        : h.span.class("hidden").children(""),

      modalOpen
        ? h.div
            .id("shell-command-modal")
            .attr("role", "dialog")
            .attr("aria-modal", "true")
            .attr("aria-label", "Spore settings and command center")
            .class("fixed inset-0 z-50 flex items-start justify-center px-3 sp-modal-safe sm:pt-16")
            .children(
              h.div
                .attr("aria-hidden", "true")
                .class("fixed inset-0 bg-black/45 backdrop-blur-[2px]")
                .on("click", opts.onShellAction("close-overlay"))
                .children(""),
              h.div
                .class("relative z-10 w-full max-w-3xl h-[540px] max-h-[82vh] rounded-2xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] shadow-2xl overflow-hidden flex flex-col")
                .children(
                  h.div.class("h-12 shrink-0 px-3.5 border-b border-[var(--sp-hairline)] flex items-center gap-2.5").children(
                    settingsIcon(h, "w-4 h-4 text-[var(--sp-text-muted)] shrink-0"),
                    h.input
                      .attr("aria-label", "input shell command")
                      .id("input-shell-command")
                      .attr("type", "search")
                      .attr("autofocus", "true")
                      .attr("placeholder", `Search files, commands, or settings for ${meta.displayName}…`)
                      .prop("value", modalQuery)
                      .on("input", (ev) => opts.onShellAction("palette-query", ev.value))
                      .class("flex-1 bg-transparent text-sm text-[var(--sp-text)] focus:outline-none"),
                    h.button
                      .attr("type", "button")
                      .id("btn-shell-close-overlay")
                      .class("sp-btn sp-btn-ghost sp-btn-xs font-mono text-[11px]")
                      .on("click", opts.onShellAction("close-overlay"))
                      .children("ESC")
                  ),
                  h.div.class("flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden").children(
                    h.nav
                      .attr("aria-label", "Spore settings sections")
                      .class("sm:w-44 shrink-0 border-b sm:border-b-0 sm:border-r border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-2 flex sm:flex-col gap-1 overflow-x-auto")
                      .children(
                        ...MODAL_NAV_ITEMS.map((item) => {
                          const active = modalSection === item.id;
                          return h.button
                            .key(`mnav-${item.id}`)
                            .attr("type", "button")
                            .attr("data-modal-section", item.id)
                            .class(
                              active
                                ? "px-2.5 py-1.5 rounded-lg text-left text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer shrink-0"
                                : "px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer shrink-0"
                            )
                            .on("click", opts.onShellAction("open-modal", item.id))
                            .children(item.label);
                        })
                      ),
                    h.div.class("flex-1 min-w-0 overflow-y-auto p-4").children(renderModalBody())
                  ),
                  h.div.class("h-9 shrink-0 px-3.5 border-t border-[var(--sp-hairline)] bg-[var(--sp-surface)] flex items-center justify-between text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                    h.span.class("truncate").children(`${canonicalPath} · ${meta.boxName}`),
                    h.span.class("inline-flex items-center gap-1.5 shrink-0").children(
                      globeIcon(h, "w-3 h-3"),
                      h.span.children("⌘K settings · ⌘B files · ⌃` terminal")
                    )
                  )
                )
            )
        : h.span.class("hidden").children("")
    );
}
