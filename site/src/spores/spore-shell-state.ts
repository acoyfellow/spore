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

export function dirnameOf(filePath: string): string {
  const parts = String(filePath || "")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join("/") : "";
}

export function describeFilePath(filePath: string) {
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

export function isMobileShellViewport(): boolean {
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

