import type * as Html from "effect/ui/html/Html";

export interface RepoFileEntry {
  readonly path: string;
  readonly size: number;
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

export type RepoBrowserTab = "files" | "history" | "imprint";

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

const BTN_SEC =
  "inline-flex items-center justify-center whitespace-nowrap h-8 px-2.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer";

const BTN_PRI =
  "inline-flex items-center justify-center whitespace-nowrap h-8 px-3 text-xs font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer";

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 1024) {return `${Math.max(0, Math.round(n || 0))} B`;}
  if (n < 1024 * 1024) {return `${(n / 1024).toFixed(1)} KB`;}
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function cleanPath(p: string): string {
  return p.replace(/^\/+/, "");
}

export function renderRepoBrowserView<M>(
  h: Html.H<M>,
  st: RepoBrowserState,
  opts: {
    onBackExplore: () => M;
    onOpenTerminal: (box: string) => M;
    onForkBox: (box: string) => M;
    onRefresh: (box: string) => M;
    onSelectTab: (tab: RepoBrowserTab) => M;
    onSelectFile: (path: string) => M;
    onToggleEdit: () => M;
    onDraftChange: (v: string) => M;
    onSaveFile: () => M;
    onNewFilePath: (v: string) => M;
    onCreateFile: () => M;
    onRewindStep: (step: number) => M;
    onSealRepo: () => M;
    onAskQuestionChange: (v: string) => M;
    onAskSubmit: () => M;
    onCopyClone: (url: string) => M;
  }
) {
  const origin = typeof location !== "undefined" ? location.origin : "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";
  const box = st.box || "default";
  const cloneUrl = `${origin}/git/${encodeURIComponent(box)}.git`;
  const lines = (st.fileContent ?? "").split("\n");

  const tabs: ReadonlyArray<{ readonly id: RepoBrowserTab; readonly label: string }> = [
    { id: "files", label: `Files (${st.files.length})` },
    { id: "history", label: `History (${st.history.length})` },
    { id: "imprint", label: st.sealHash ? `Imprint (${st.sealHash.slice(0, 8)})` : "Imprint Seal" },
  ];

  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.div.class("flex flex-wrap items-center justify-between gap-2").children(
          h.div.class("flex flex-wrap items-center gap-1.5 font-mono text-xs min-w-0").children(
            h.button
              .attr("type", "button")
              .class("text-[#15803d] dark:text-[#84ff4e] hover:underline cursor-pointer")
              .on("click", opts.onBackExplore())
              .children("Explore"),
            h.span.class("text-[#677b6e] dark:text-[#8aa391]").children("/"),
            h.span.class("font-semibold text-sm text-[#0e1711] dark:text-[#ecfdf2] truncate").children(box),
            h.span
              .class("px-1.5 py-0.5 text-[10px] border border-[#16a34a]/40 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e]")
              .children("git · DO SQLite")
          ),
          h.div.class("flex flex-wrap items-center gap-1.5").children(
            h.button
              .attr("type", "button")
              .class(BTN_SEC)
              .on("click", opts.onRefresh(box))
              .children(st.loading ? "Syncing…" : "Refresh"),
            h.a
              .attr("href", `/preview/${encodeURIComponent(box)}`)
              .attr("target", "_blank")
              .attr("rel", "noopener")
              .class(BTN_SEC)
              .children("Preview ↗"),
            h.button
              .attr("type", "button")
              .class(BTN_SEC)
              .on("click", opts.onForkBox(box))
              .children("Fork DO"),
            h.button
              .attr("type", "button")
              .class(BTN_PRI)
              .on("click", opts.onOpenTerminal(box))
              .children("Open Terminal ->")
          )
        ),
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.button
            .attr("type", "button")
            .class(
              "flex-1 min-w-[14rem] text-left px-2.5 py-1.5 text-[11px] font-mono truncate border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] hover:border-[#16a34a] cursor-pointer"
            )
            .on("click", opts.onCopyClone(cloneUrl))
            .children(st.copiedClone ? "Copied git clone command ✓" : `git clone ${cloneUrl}`),
          h.span.class("text-[10px] font-mono text-[#677b6e] dark:text-[#8aa391]").children(
            `step #${st.currentStep} · ${st.files.length} files`
          )
        ),
        h.div.class("flex flex-wrap items-center gap-1 border-t border-[#dce3d8] dark:border-[#1e3024] pt-2.5").children(
          ...tabs.map((t) =>
            h.button
              .key(`repo-tab-${t.id}`)
              .attr("type", "button")
              .attr("aria-pressed", st.tab === t.id ? "true" : "false")
              .class(
                st.tab === t.id
                  ? "inline-flex items-center h-8 px-3 text-xs font-mono font-semibold border border-[#16a34a] bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                  : "inline-flex items-center h-8 px-3 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
              )
              .on("click", opts.onSelectTab(t.id))
              .children(t.label)
          )
        )
      ),

    st.error
      ? h.div
          .class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300")
          .children(st.error)
      : h.span.class("hidden").children(""),
    st.notice
      ? h.div
          .class("p-2.5 text-xs font-mono bg-[#16a34a]/10 border border-[#16a34a]/40 text-[#15803d] dark:text-[#84ff4e]")
          .children(st.notice)
      : h.span.class("hidden").children(""),

    st.tab === "files"
      ? h.div.class("grid grid-cols-1 lg:grid-cols-12 gap-4").children(
          h.div
            .class("lg:col-span-4 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col")
            .children(
              h.div
                .class("px-3 py-2 border-b border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between gap-2 text-[11px] font-mono")
                .children(
                  h.span.class("font-semibold").children("/workspace"),
                  h.span.class("text-[#677b6e] dark:text-[#8aa391]").children(`${st.files.length} files`)
                ),
              st.files.length > 0
                ? h.div.class("divide-y divide-[#edf2ea] dark:divide-[#16231a] max-h-[480px] overflow-y-auto").children(
                    ...st.files.map((f) => {
                      const p = cleanPath(f.path);
                      const active = st.selectedPath && cleanPath(st.selectedPath) === p;
                      return h.button
                        .key(`repo-file-${p}`)
                        .attr("type", "button")
                        .class(
                          active
                            ? "w-full text-left px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e] font-semibold cursor-pointer"
                            : "w-full text-left px-3 py-2 flex items-center justify-between gap-2 font-mono text-xs hover:bg-[#f5f7f3] dark:hover:bg-[#101c14] cursor-pointer"
                        )
                        .on("click", opts.onSelectFile(p))
                        .children(
                          h.span.class("truncate").children(p),
                          h.span.class("shrink-0 text-[10px] text-[#677b6e] dark:text-[#8aa391]").children(formatBytes(f.size))
                        );
                    })
                  )
                : h.div.class("p-4 text-xs font-mono text-[#677b6e] dark:text-[#8aa391]").children(
                    st.loading ? "Loading workspace files…" : "Workspace is empty. Create a file below or git push."
                  ),
              h.div
                .class("p-2.5 border-t border-[#dce3d8] dark:border-[#1e3024] flex items-center gap-1.5")
                .children(
                  h.input
                    .attr("type", "text")
                    .attr("placeholder", "new-file.txt")
                    .prop("value", st.newFilePath)
                    .on("input", (ev) => opts.onNewFilePath(ev.value))
                    .class(
                      "flex-1 min-w-0 h-8 px-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                    ),
                  h.button
                    .attr("type", "button")
                    .attr("disabled", !st.newFilePath.trim() || st.saving ? "true" : undefined)
                    .class(BTN_SEC)
                    .on("click", opts.onCreateFile())
                    .children("+ File")
                )
            ),
          h.div
            .class("lg:col-span-8 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col min-w-0")
            .children(
              h.div
                .class("px-3 py-2 border-b border-[#dce3d8] dark:border-[#1e3024] flex flex-wrap items-center justify-between gap-2")
                .children(
                  h.span.class("font-mono text-xs font-semibold truncate").children(
                    st.selectedPath ? `/workspace/${cleanPath(st.selectedPath)}` : "Select a file"
                  ),
                  st.selectedPath
                    ? h.div.class("flex items-center gap-1.5").children(
                        h.a
                          .attr("href", `/api/files/${encodeURIComponent(cleanPath(st.selectedPath))}?box=${encodeURIComponent(box)}`)
                          .attr("target", "_blank")
                          .attr("rel", "noopener")
                          .class(BTN_SEC)
                          .children("Raw ↗"),
                        h.button
                          .attr("type", "button")
                          .class(BTN_SEC)
                          .on("click", opts.onToggleEdit())
                          .children(st.editing ? "Cancel" : "Edit"),
                        st.editing
                          ? h.button
                              .attr("type", "button")
                              .attr("disabled", st.saving ? "true" : undefined)
                              .class(BTN_PRI)
                              .on("click", opts.onSaveFile())
                              .children(st.saving ? "Saving…" : "Save to DO")
                          : h.span.class("hidden").children("")
                      )
                    : h.span.class("hidden").children("")
                ),
              st.fileLoading
                ? h.div.class("p-6 text-xs font-mono text-[#677b6e]").children("Reading file from Durable Object…")
                : st.selectedPath === null
                  ? h.div.class("p-6 text-xs font-mono text-[#677b6e]").children("Choose a file from the tree to inspect or edit it live.")
                  : st.editing
                    ? h.textarea
                        .prop("value", st.draftContent)
                        .on("input", (ev) => opts.onDraftChange(ev.value))
                        .class(
                          "w-full min-h-[380px] p-3 font-mono text-xs leading-relaxed bg-[#070b08] text-[#dcfce7] focus:outline-none"
                        )
                    : h.div.class("overflow-x-auto max-h-[540px] overflow-y-auto bg-[#f8faf7] dark:bg-[#070b08] p-3 font-mono text-xs leading-relaxed").children(
                        ...lines.map((line, idx) =>
                          h.div.key(`ln-${idx}`).class("flex gap-3").children(
                            h.span.class("w-8 shrink-0 text-right select-none text-[#8fa095] dark:text-[#44614d]").children(String(idx + 1)),
                            h.span.class("whitespace-pre text-[#0e1711] dark:text-[#dcfce7]").children(line || " ")
                          )
                        )
                      )
            )
        )
      : st.tab === "history"
        ? h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#edf2ea] dark:divide-[#16231a]").children(
            ...(st.history.length > 0
              ? st.history.map((item) =>
                  h.div
                    .key(`hist-${item.step}`)
                    .class("p-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs")
                    .children(
                      h.div.class("flex flex-col gap-0.5 min-w-0").children(
                        h.div.class("flex items-center gap-2").children(
                          h.span.class("px-1.5 py-0.5 text-[10px] border border-[#16a34a]/40 text-[#15803d] dark:text-[#84ff4e]").children(`#${item.step}`),
                          h.span.class("font-semibold truncate").children(item.summary || item.kind || "workspace commit")
                        ),
                        h.div.class("text-[10px] text-[#677b6e] dark:text-[#8aa391]").children(
                          `${item.kind || "step"} · +${item.added?.length ?? 0} ~${item.modified?.length ?? 0} -${item.deleted?.length ?? 0}`
                        )
                      ),
                      h.button
                        .attr("type", "button")
                        .attr("disabled", item.step === st.currentStep || st.loading ? "true" : undefined)
                        .class(BTN_SEC)
                        .on("click", opts.onRewindStep(item.step))
                        .children(item.step === st.currentStep ? "HEAD" : `Rewind #${item.step}`)
                    )
                )
              : [
                  h.div
                    .key("hist-empty")
                    .class("p-6 text-xs font-mono text-[#677b6e]")
                    .children("No workspace history recorded yet. Edit a file or git push to create steps."),
                ])
          )
        : h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3").children(
            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
              h.div.class("flex flex-col gap-0.5").children(
                h.span.class("text-xs font-semibold").children("Cryptographic Commit Imprint (.spore/imprint.json)"),
                h.span.class("text-[11px] font-mono text-[#677b6e] dark:text-[#8aa391] break-all").children(
                  st.sealHash ? `SHA-256: ${st.sealHash} (${st.sealFileCount} files)` : "Not sealed yet — click Seal Repo to compute SHA-256 commit imprint."
                )
              ),
              h.button
                .attr("type", "button")
                .attr("disabled", st.loading ? "true" : undefined)
                .class(BTN_PRI)
                .on("click", opts.onSealRepo())
                .children(st.loading ? "Sealing…" : "Seal Repo Now")
            ),
            h.div.class("flex flex-wrap items-center gap-2 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]").children(
              h.input
                .attr("type", "text")
                .attr("placeholder", "Ask this sealed repo (returns exact path:line SHA-256 citations)…")
                .prop("value", st.askQuestion)
                .on("input", (ev) => opts.onAskQuestionChange(ev.value))
                .class(
                  "flex-1 min-w-[14rem] h-9 px-3 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                ),
              h.button
                .attr("type", "button")
                .attr("disabled", !st.askQuestion.trim() || st.loading ? "true" : undefined)
                .class(BTN_SEC)
                .on("click", opts.onAskSubmit())
                .children("Ask Sealed Repo")
            ),
            st.askAnswer !== null
              ? h.div.class("p-3 bg-[#f8faf7] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] font-mono text-xs flex flex-col gap-2").children(
                  h.pre.class("whitespace-pre-wrap m-0").children(st.askAnswer || "No grounded match found in sealed files."),
                  ...(st.askCitations.length > 0
                    ? st.askCitations.map((c, idx) =>
                        h.button
                          .key(`cite-${idx}`)
                          .attr("type", "button")
                          .class("text-left text-[11px] text-[#15803d] dark:text-[#84ff4e] hover:underline cursor-pointer")
                          .on("click", opts.onSelectFile(cleanPath(c.path)))
                          .children(`${c.path}:${c.line} · ${c.text.trim()}`)
                      )
                    : [])
                )
              : h.span.class("hidden").children("")
          )
  );
}
