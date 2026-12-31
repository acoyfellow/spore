import { mountPath } from "../../../shared/canonical-route.mjs";
import type { View } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import {
  checkIcon,
  copyIcon,
  editIcon,
  externalIcon,
  fileIcon,
  forkIcon,
  repoIcon,
  shieldCheckIcon,
  terminalIcon,
} from "./icons";

export interface RepoFileEntry {
  readonly path: string;
  readonly size: number;
  readonly kind?: string;
  readonly updatedAt?: number | string;
  readonly mtime?: number;
}

export interface RepoHistoryStep {
  readonly step: number;
  readonly kind?: string;
  readonly summary?: string;
  readonly createdAt?: number;
  readonly added?: ReadonlyArray<string>;
  readonly modified?: ReadonlyArray<string>;
  readonly deleted?: ReadonlyArray<string>;
}

export interface RepoImprintCitation {
  readonly path: string;
  readonly line: number;
  readonly text: string;
  readonly fileSha256?: string;
}

export type RepoBrowserTab = "readme" | "files" | "history" | "imprint";

export interface RepoBrowserState {
  readonly box: string;
  readonly loading: boolean;
  readonly tab: RepoBrowserTab;
  readonly files: ReadonlyArray<RepoFileEntry>;
  readonly selectedPath: string | null;
  readonly fileContent: string | null;
  readonly fileLoading: boolean;
  readonly editing: boolean;
  readonly draftContent: string;
  readonly draftStatus?: string | null;
  readonly draftConflict?: boolean;
  readonly newFilePath: string;
  readonly saving: boolean;
  readonly history: ReadonlyArray<RepoHistoryStep>;
  readonly currentStep: number;
  readonly sealHash: string | null;
  readonly sealFileCount: number;
  readonly askQuestion: string;
  readonly askAnswer: string | null;
  readonly askCitations: ReadonlyArray<RepoImprintCitation>;
  readonly copiedClone: boolean;
  readonly notice: string | null;
  readonly error: string | null;
}

export const INITIAL_REPO_STATE: RepoBrowserState = {
  box: "",
  loading: false,
  tab: "files",
  files: [],
  selectedPath: null,
  fileContent: null,
  fileLoading: false,
  editing: false,
  draftContent: "",
  newFilePath: "",
  saving: false,
  history: [],
  currentStep: 0,
  sealHash: null,
  sealFileCount: 0,
  askQuestion: "",
  askAnswer: null,
  askCitations: [],
  copiedClone: false,
  notice: null,
  error: null,
};

export interface RepoActions<M> {
  readonly onBackExplore: () => M;
  readonly onOpenProfile?: (handle: string) => M;
  readonly onOpenTerminal: (box: string) => M;
  readonly onForkBox: (box: string, targetName?: string) => M;
  readonly onRefresh: (box: string) => M;
  readonly onSelectTab: (tab: RepoBrowserTab) => M;
  readonly onSelectFile: (path: string) => M;
  readonly onToggleEdit: () => M;
  readonly onDraftChange: (v: string) => M;
  readonly onSaveFile: () => M;
  readonly onNewFilePath: (v: string) => M;
  readonly onCreateFile: () => M;
  readonly onRenameFile?: (fromPath: string, toPath: string) => M;
  readonly onDuplicateFile?: (path: string) => M;
  readonly onDeleteFile?: (path: string) => M;
  readonly onRewindStep: (step: number) => M;
  readonly onSealRepo: () => M;
  readonly onAskQuestionChange: (v: string) => M;
  readonly onAskSubmit: () => M;
  readonly onCopyClone: (url: string) => M;
}

export interface SporeWorkbenchMeta {
  readonly ownerHandle: string;
  readonly displayName: string;
  readonly boxName: string;
  readonly title: string;
  readonly summary: string;
  readonly badge?: string;
  readonly endpoint?: string;
  readonly tags?: ReadonlyArray<string>;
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

function cleanPath(p: string): string {
  return p.replace(/^\/+/, "");
}

function renderCodePreview<M>(
  h: Html.H<M>,
  st: RepoBrowserState,
  box: string,
  opts: RepoActions<M>,
  tall: boolean
) {
  const lines = (st.fileContent ?? "").split("\n");
  return h.div.class("flex flex-col min-w-0 flex-1 bg-[var(--sp-base)]").children(
    h.div
      .class("px-4 py-2.5 border-b border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2 shrink-0")
      .children(
        h.span.class("inline-flex items-center gap-1.5 font-mono text-xs text-[var(--sp-text-subtle)] truncate").children(
          fileIcon(h),
          h.span.class("truncate").children(st.selectedPath ? cleanPath(st.selectedPath) : "Select a file")
        ),
        st.selectedPath
          ? h.div.class("flex items-center gap-1.5").children(
              h.a
                .attr("href", `/api/files/${encodeURIComponent(cleanPath(st.selectedPath))}?box=${encodeURIComponent(box)}`)
                .attr("target", "_blank")
                .attr("rel", "noopener")
                .attr("title", "Open raw file")
                .class("sp-btn sp-btn-ghost sp-btn-xs no-underline inline-flex items-center gap-1")
                .children(externalIcon(h, "w-3 h-3"), h.span.children("Raw")),
              h.button
                .attr("type", "button")
                .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
                .on("click", opts.onToggleEdit())
                .children(
                  st.editing ? h.span.class("hidden").children("") : editIcon(h, "w-3 h-3"),
                  h.span.children(st.editing ? "Cancel" : "Edit")
                ),
              st.editing
                ? h.button
                    .attr("type", "button")
                    .attr("disabled", st.saving ? "true" : undefined)
                    .class("sp-btn sp-btn-primary sp-btn-xs")
                    .on("click", opts.onSaveFile())
                    .children(st.saving ? "Saving…" : "Save")
                : h.span.class("hidden").children("")
            )
          : h.span.class("hidden").children("")
      ),
    st.fileLoading
      ? h.div.class("p-5 text-xs text-[var(--sp-text-muted)]").children("Reading file from Durable Object…")
      : st.selectedPath === null
        ? h.div.class("p-5 text-xs text-[var(--sp-text-muted)]").children("Select a file to inspect or edit it live.")
        : st.editing
          ? h.textarea
              .attr("aria-label", "Code or script editor")
              .prop("value", st.draftContent)
              .on("input", (ev) => opts.onDraftChange(ev.value))
              .class(
                tall
                  ? "w-full flex-1 min-h-[380px] p-4 font-mono text-[12.5px] leading-6 bg-[var(--sp-subtle)] text-[var(--sp-text)] focus:outline-none border-0"
                  : "w-full min-h-[260px] p-3.5 font-mono text-xs leading-6 bg-[var(--sp-subtle)] text-[var(--sp-text)] focus:outline-none border-0"
              )
          : h.div
              .class(
                tall
                  ? "flex-1 overflow-auto p-4 font-mono text-[12.5px] leading-6"
                  : "overflow-auto max-h-[340px] p-3.5 font-mono text-xs leading-6"
              )
              .children(
                ...lines.map((line, idx) =>
                  h.div.key(`ln-${idx}`).class("grid grid-cols-[1.75rem_1fr] gap-3").children(
                    h.span.class("text-right select-none text-[var(--sp-text-muted)] tabular-nums").children(String(idx + 1)),
                    h.span.class("whitespace-pre text-[var(--sp-text)]").children(line || " ")
                  )
                )
              )
  );
}

export function renderSporeWorkbenchView<M>(
  h: Html.H<M>,
  opts: {
    readonly meta: SporeWorkbenchMeta;
    readonly repo: RepoBrowserState;
    readonly actions: RepoActions<M>;
    readonly mainStage: View.Input<M, never>;
  }
) {
  const { meta, repo: st, actions } = opts;
  const origin =
    typeof location !== "undefined" ? location.origin : "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";
  const box = meta.boxName || st.box || "default";
  const cloneUrl = `${origin}/${encodeURIComponent(meta.ownerHandle)}/${encodeURIComponent(meta.displayName)}.git`;
  const readmeEntry = st.files.find((f) => cleanPath(f.path).toLowerCase() === "readme.md");
  const isShowingReadmeBlob =
    readmeEntry !== undefined &&
    st.selectedPath !== null &&
    cleanPath(st.selectedPath).toLowerCase() === "readme.md" &&
    st.fileContent !== null;

  const sidebarTabs: ReadonlyArray<{
    readonly id: RepoBrowserTab;
    readonly label: string;
    readonly count: string | null;
  }> = [
    { id: "files", label: "Code", count: String(st.files.length) },
    { id: "history", label: "History", count: String(st.history.length) },
    { id: "imprint", label: "Ask Repo", count: st.sealHash ? "✓" : null },
  ];

  const headerBar = h.div
    .class(
      "shrink-0 border-b border-[var(--sp-hairline)] bg-[var(--sp-surface)] px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3"
    )
    .children(
      h.div.class("flex items-center gap-2 text-sm min-w-0").children(
        repoIcon(h),
        actions.onOpenProfile
          ? h.button
              .attr("type", "button")
              .class("text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:underline cursor-pointer shrink-0")
              .on("click", actions.onOpenProfile(meta.ownerHandle))
              .children(meta.ownerHandle)
          : h.span.class("text-[var(--sp-text-subtle)] shrink-0").children(meta.ownerHandle),
        h.span.class("text-[var(--sp-control)] shrink-0").children("/"),
        h.h1.class("m-0 font-mono font-semibold text-sm sm:text-[15px] text-[var(--sp-text)] truncate").children(meta.displayName),
        meta.badge
          ? h.span.class("hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-mono border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-muted)] shrink-0").children(
              meta.badge
            )
          : h.span.class("hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-mono border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] text-[var(--sp-text-muted)] shrink-0").children(
              `step #${st.currentStep}`
            )
      ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        h.button
          .attr("type", "button")
          .attr("title", `git clone ${cloneUrl}`)
          .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1.5")
          .on("click", actions.onCopyClone(cloneUrl))
          .children(
            st.copiedClone ? checkIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]") : copyIcon(h),
            h.span.children(st.copiedClone ? "Copied" : "Clone")
          ),
        h.button
          .attr("type", "button")
          .attr("title", "Fork spore into your account")
          .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1.5")
          .on("click", actions.onForkBox(box))
          .children(forkIcon(h), h.span.children("Fork")),
        h.a
          .attr("href", mountPath(meta.ownerHandle, meta.displayName))
          .attr("target", "_blank")
          .attr("rel", "noopener")
          .attr("title", "Open live preview in new tab")
          .class("sp-btn sp-btn-secondary sp-btn-xs no-underline inline-flex items-center gap-1.5")
          .children(externalIcon(h), h.span.class("hidden sm:inline").children("Preview")),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-primary sp-btn-xs inline-flex items-center gap-1.5")
          .on("click", actions.onOpenTerminal(box))
          .children(terminalIcon(h), h.span.children("Terminal"))
      )
    );

  const readmeBody = h.div.class("p-4 sm:p-5 flex flex-col gap-5 overflow-y-auto flex-1").children(
    h.div.class("flex flex-col gap-2").children(
      h.h2.class("m-0 text-base font-semibold tracking-tight text-[var(--sp-text)] leading-snug").children(meta.title),
      h.p.class("m-0 text-[13px] text-[var(--sp-text-subtle)] leading-relaxed").children(meta.summary)
    ),

    meta.tags && meta.tags.length > 0
      ? h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...meta.tags.map((tag) =>
            h.span
              .key(`wb-tag-${tag}`)
              .class("px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] text-[var(--sp-text-subtle)]")
              .children(tag)
          )
        )
      : h.span.class("hidden").children(""),

    h.div.class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-3 flex flex-col gap-2 text-xs").children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.span.class("font-medium text-[var(--sp-text)]").children("Connect"),
        h.button
          .attr("type", "button")
          .class("text-[11px] font-mono text-[var(--sp-accent)] hover:underline cursor-pointer")
          .on("click", actions.onCopyClone(cloneUrl))
          .children(st.copiedClone ? "Copied ✓" : "Copy clone")
      ),
      h.code.class("block font-mono text-[11.5px] text-[var(--sp-text-subtle)] bg-[var(--sp-subtle)] rounded px-2.5 py-1.5 break-all").children(
        `git clone ${cloneUrl}`
      ),
      meta.endpoint
        ? h.code.class("block font-mono text-[11.5px] text-[var(--sp-text-muted)] bg-[var(--sp-subtle)] rounded px-2.5 py-1.5 break-all").children(
            `POST ${meta.endpoint}`
          )
        : h.span.class("hidden").children("")
    ),

    isShowingReadmeBlob
      ? h.div.class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-3.5 flex flex-col gap-2").children(
          h.div.class("flex items-center justify-between text-xs text-[var(--sp-text-muted)] font-mono").children(
            h.span.children("README.md"),
            h.button
              .attr("type", "button")
              .class("text-[var(--sp-accent)] hover:underline cursor-pointer")
              .on("click", actions.onToggleEdit())
              .children("Edit")
          ),
          h.pre.class("m-0 whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--sp-text)]").children(st.fileContent || "")
        )
      : h.span.class("hidden").children("")
  );

  const filesBody = h.div.class("flex flex-col flex-1 min-h-0 overflow-y-auto").children(
    h.div.class("p-3 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/50 flex flex-col gap-2 shrink-0").children(
      st.files.length > 0
        ? h.div.class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] divide-y divide-[var(--sp-hairline)] overflow-hidden").children(
            ...st.files.map((f) => {
              const p = cleanPath(f.path);
              const active = st.selectedPath && cleanPath(st.selectedPath) === p;
              return h.button
                .key(`repo-file-${p}`)
                .attr("type", "button")
                .class(
                  active
                    ? "w-full text-left px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs font-medium bg-[var(--sp-accent-tint)] text-[var(--sp-text)] cursor-pointer"
                    : "w-full text-left px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs font-medium text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer transition-colors"
                )
                .on("click", actions.onSelectFile(p))
                .children(
                  h.span.class("inline-flex items-center gap-2 min-w-0").children(fileIcon(h), h.span.class("truncate").children(p)),
                  (() => {
                    const ts = parseUpdatedMs(f.updatedAt ?? f.mtime);
                    const label = formatUpdatedAt(ts);
                    return label
                      ? h.span
                          .attr("title", new Date(ts).toISOString())
                          .class("shrink-0 text-[11px] text-[var(--sp-text-muted)] tabular-nums")
                          .children(label)
                      : h.span.class("hidden").children("");
                  })()
                );
            })
          )
        : h.div.class("py-3 text-xs text-[var(--sp-text-muted)] text-center").children(
            st.loading ? "Loading repo files…" : "Workspace is empty. Add a file below."
          ),
      h.div.class("flex items-center gap-1.5").children(
        h.input
          .attr("aria-label", "new-file.js")
          .attr("type", "text")
          .attr("placeholder", "new-file.js")
          .prop("value", st.newFilePath)
          .on("input", (ev) => actions.onNewFilePath(ev.value))
          .class("sp-input sp-input-sm flex-1 font-mono text-xs"),
        h.button
          .attr("type", "button")
          .attr("disabled", !st.newFilePath.trim() || st.saving ? "true" : undefined)
          .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
          .on("click", actions.onCreateFile())
          .children("+ File")
      )
    ),
    st.tab !== "readme" && st.selectedPath !== null && (!isShowingReadmeBlob || st.editing)
      ? h.div.class("flex flex-col flex-1 min-h-0").children(
          h.div.class("px-3.5 py-2 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/40 flex items-center justify-between gap-2 text-xs").children(
            h.button
              .attr("type", "button")
              .class("font-mono text-[var(--sp-accent)] hover:underline cursor-pointer")
              .on("click", actions.onSelectTab("readme"))
              .children("← README"),
            h.span.class("font-mono text-[11px] text-[var(--sp-text-muted)] truncate").children(cleanPath(st.selectedPath))
          ),
          renderCodePreview(h, st, box, actions, false)
        )
      : readmeBody
  );

  const historyBody = h.div.class("p-4 flex flex-col gap-2.5 overflow-y-auto flex-1").children(
    st.history.length > 0
      ? h.div.class("flex flex-col divide-y divide-[var(--sp-hairline)] rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-hidden").children(
          ...st.history.map((item) =>
            h.div.key(`hist-${item.step}`).class("p-3 flex items-center justify-between gap-2.5 text-xs").children(
              h.div.class("flex flex-col gap-0.5 min-w-0").children(
                h.div.class("flex items-center gap-1.5 min-w-0").children(
                  h.span.class("font-mono text-[11px] text-[var(--sp-text-muted)] shrink-0").children(`#${item.step}`),
                  h.span.class("font-medium text-[var(--sp-text)] truncate").children(item.summary || item.kind || "commit")
                ),
                h.span.class("font-mono text-[11px] text-[var(--sp-text-muted)] tabular-nums").children(
                  `+${item.added?.length ?? 0} ~${item.modified?.length ?? 0} -${item.deleted?.length ?? 0}`
                )
              ),
              h.button
                .attr("type", "button")
                .attr("disabled", item.step === st.currentStep || st.loading ? "true" : undefined)
                .class(item.step === st.currentStep ? "sp-badge sp-badge-live shrink-0" : "sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                .on("click", actions.onRewindStep(item.step))
                .children(item.step === st.currentStep ? "HEAD" : "Rewind")
            )
          )
        )
      : h.div.class("rounded-lg border border-dashed border-[var(--sp-control)] p-6 text-center text-xs text-[var(--sp-text-muted)]").children(
          "No workspace steps recorded yet."
        )
  );

  const imprintBody = h.div.class("p-4 flex flex-col gap-4 overflow-y-auto flex-1").children(
    h.div.class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-3.5 flex flex-col gap-3").children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.span.class("inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sp-text)]").children(
          shieldCheckIcon(h, "w-3.5 h-3.5 text-[var(--sp-accent)]"),
          h.span.children("Ask Repo · Verified Snapshot")
        ),
        h.button
          .attr("type", "button")
          .attr("disabled", st.loading ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-xs")
          .on("click", actions.onSealRepo())
          .children(st.loading ? "Sealing…" : "Seal")
      ),
      h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)] break-all").children(
        st.sealHash ? `SHA-256 ${st.sealHash} (${st.sealFileCount} files)` : "Not sealed yet. Compute deterministic SHA-256 over /workspace."
      )
    ),
    h.div.class("flex flex-col gap-2").children(
      h.input
        .attr("aria-label", "Ask this sealed repo (path:line citations)")
        .attr("type", "text")
        .attr("placeholder", "Ask this sealed repo (path:line citations)…")
        .prop("value", st.askQuestion)
        .on("input", (ev) => actions.onAskQuestionChange(ev.value))
        .class("sp-input sp-input-sm w-full"),
      h.button
        .attr("type", "button")
        .attr("disabled", !st.askQuestion.trim() || st.loading ? "true" : undefined)
        .class("sp-btn sp-btn-secondary sp-btn-xs self-start")
        .on("click", actions.onAskSubmit())
        .children("Ask repo")
    ),
    st.askAnswer !== null
      ? h.div.class("p-3.5 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] font-mono text-xs flex flex-col gap-2.5").children(
          h.pre.class("whitespace-pre-wrap m-0 leading-relaxed text-[var(--sp-text)]").children(
            st.askAnswer || "No grounded match found in sealed files."
          ),
          ...st.askCitations.map((c, idx) =>
            h.button
              .key(`cite-${idx}`)
              .attr("type", "button")
              .class("text-left text-xs text-[var(--sp-accent)] hover:underline cursor-pointer")
              .on("click", actions.onSelectFile(cleanPath(c.path)))
              .children(`${c.path}:${c.line} · ${c.text.trim()}`)
          )
        )
      : h.span.class("hidden").children("")
  );

  const leftSidebar = h.aside
    .attr("aria-label", "Spore repository")
    .class(
      "w-full lg:w-[370px] xl:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--sp-hairline)] bg-[var(--sp-canvas)] flex flex-col min-h-0 overflow-hidden"
    )
    .children(
      h.div.class("px-3 border-b border-[var(--sp-hairline)] flex items-center justify-between gap-2 shrink-0").children(
        h.div.class("flex items-center gap-1 overflow-x-auto").attr("role", "tablist").children(
          ...sidebarTabs.map((t) =>
            h.button
              .key(`wb-tab-${t.id}`)
              .attr("type", "button")
              .attr("role", "tab")
              .attr("aria-selected", (st.tab === t.id || (t.id === "files" && st.tab === "readme")) ? "true" : "false")
              .class(
                st.tab === t.id || (t.id === "files" && st.tab === "readme")
                  ? "px-2.5 py-2.5 text-xs font-medium text-[var(--sp-text)] border-b-2 border-[var(--sp-accent)] cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                  : "px-2.5 py-2.5 text-xs font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] border-b-2 border-transparent cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
              )
              .on("click", actions.onSelectTab(t.id))
              .children(
                h.span.children(t.label),
                t.count !== null
                  ? h.span.class("font-mono text-[10.5px] text-[var(--sp-text-muted)]").children(t.count)
                  : h.span.class("hidden").children("")
              )
          )
        )
      ),
      st.error
        ? h.div.class("mx-3 mt-3 p-2.5 rounded-lg text-xs bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)] shrink-0").children(
            st.error
          )
        : h.span.class("hidden").children(""),
      st.notice
        ? h.div.class("mx-3 mt-3 p-2.5 rounded-lg text-xs bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] text-[var(--sp-accent)] shrink-0").children(
            st.notice
          )
        : h.span.class("hidden").children(""),
      st.tab === "history"
        ? historyBody
        : st.tab === "imprint"
          ? imprintBody
          : filesBody
    );

  const mainStage = h.section
    .attr("aria-label", "Running spore stage")
    .class("flex-1 min-w-0 min-h-0 overflow-y-auto bg-[var(--sp-subtle)]/35")
    .children(opts.mainStage);

  return h.div.class("flex-1 min-h-0 flex flex-col overflow-hidden").children(
    headerBar,
    h.div.class("flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden").children(leftSidebar, mainStage)
  );
}

export function renderRepoBrowserView<M>(h: Html.H<M>, st: RepoBrowserState, opts: RepoActions<M>, owner: string) {
  const box = st.box || "default";
  const previewUrl = mountPath(owner, box);
  const liveRunnerStage = h.div.class("h-full min-h-[540px] flex flex-col").children(
    h.div.class("px-4 py-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-canvas)] flex items-center justify-between gap-3 shrink-0").children(
      h.div.class("flex items-center gap-2 min-w-0").children(
        h.span.class("w-2 h-2 rounded-full bg-[var(--sp-accent-dot)] shrink-0").children(""),
        h.span.class("font-mono text-xs font-medium text-[var(--sp-text)] truncate").children(
          st.tab === "files" && st.editing && st.selectedPath
            ? `Editing ${cleanPath(st.selectedPath)}`
            : `Live runtime · ${previewUrl}`
        )
      ),
      h.div.class("flex items-center gap-2 shrink-0").children(
        h.a
          .attr("href", previewUrl)
          .attr("target", "_blank")
          .attr("rel", "noopener")
          .class("sp-btn sp-btn-ghost sp-btn-xs no-underline inline-flex items-center gap-1")
          .children(externalIcon(h, "w-3 h-3"), h.span.children("Pop out")),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-secondary sp-btn-xs inline-flex items-center gap-1")
          .on("click", opts.onOpenTerminal(box))
          .children(terminalIcon(h, "w-3 h-3"), h.span.children("PTY"))
      )
    ),
    st.tab === "files" && st.editing && st.selectedPath
      ? renderCodePreview(h, st, box, opts, true)
      : h.iframe
          .attrs({
            src: previewUrl,
            title: `Live preview for ${box}`,
            sandbox: "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock",
          })
          .class("flex-1 w-full min-h-[500px] border-0 bg-white dark:bg-[#070b08]")
          .children("")
  );

  return renderSporeWorkbenchView(h, {
    meta: {
      ownerHandle: owner,
      displayName: box,
      boxName: box,
      title: box,
      summary: "Live Linux 7.3 Durable Object repository. Browse or edit files in the left rail while running the live app or terminal on the main stage.",
    },
    repo: st,
    actions: opts,
    mainStage: liveRunnerStage,
  });
}
