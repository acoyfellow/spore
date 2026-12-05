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

  const tabs: ReadonlyArray<{ readonly id: RepoBrowserTab; readonly label: string; readonly count: string }> = [
    { id: "files", label: "Files", count: String(st.files.length) },
    { id: "history", label: "History", count: String(st.history.length) },
    { id: "imprint", label: "Imprint", count: st.sealHash ? st.sealHash.slice(0, 8) : "unsealed" },
  ];

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-wrap items-center gap-2 text-sm text-[var(--sp-text-subtle)] min-w-0").children(
          h.button
            .attr("type", "button")
            .class("hover:text-[var(--sp-text)] cursor-pointer")
            .on("click", opts.onBackExplore())
            .children("Explore"),
          h.span.class("text-[var(--sp-control)]").children("/"),
          h.span.class("font-mono font-semibold text-[var(--sp-text)] truncate").children(box),
          h.span.class("sp-badge").children(`step #${st.currentStep}`)
        ),
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-secondary sp-btn-sm")
            .on("click", opts.onCopyClone(cloneUrl))
            .children(st.copiedClone ? "Copied ✓" : "Copy clone"),
          h.a
            .attr("href", `/preview/${encodeURIComponent(box)}`)
            .attr("target", "_blank")
            .attr("rel", "noopener")
            .class("sp-btn sp-btn-secondary sp-btn-sm no-underline")
            .children("Preview ↗"),
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-secondary sp-btn-sm")
            .on("click", opts.onForkBox(box))
            .children("Fork"),
          h.button
            .attr("type", "button")
            .class("sp-btn sp-btn-primary sp-btn-sm")
            .on("click", opts.onOpenTerminal(box))
            .children("Terminal →")
        )
      ),
      h.div.class("sp-page-header-tabs flex items-center justify-between gap-4").children(
        h.div.class("sp-utabs border-b-0").attr("role", "tablist").children(
          ...tabs.map((t) =>
            h.button
              .key(`repo-tab-${t.id}`)
              .attr("type", "button")
              .attr("role", "tab")
              .attr("aria-selected", st.tab === t.id ? "true" : "false")
              .class("sp-utab")
              .on("click", opts.onSelectTab(t.id))
              .children(
                h.span.children(t.label),
                h.span.class("font-mono text-xs text-[var(--sp-text-muted)]").children(t.count)
              )
          )
        ),
        h.button
          .attr("type", "button")
          .class("sp-btn sp-btn-ghost sp-btn-xs hidden sm:inline-flex")
          .on("click", opts.onRefresh(box))
          .children(st.loading ? "Syncing…" : "Sync")
      )
    ),

    st.error
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
          .children(st.error)
      : h.span.class("hidden").children(""),
    st.notice
      ? h.div
          .class("p-4 rounded-lg text-sm bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] text-[var(--sp-accent)]")
          .children(st.notice)
      : h.span.class("hidden").children(""),

    st.tab === "files"
      ? h.div.class("sp-surface overflow-hidden grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)]").children(
          h.div.class("border-b md:border-b-0 md:border-r border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex flex-col justify-between").children(
            h.div.class("p-3 sm:p-4 flex flex-col gap-1 max-h-[500px] overflow-y-auto").children(
              st.files.length > 0
                ? h.div.class("flex flex-col gap-1").children(
                    ...st.files.map((f) => {
                      const p = cleanPath(f.path);
                      const active = st.selectedPath && cleanPath(st.selectedPath) === p;
                      return h.button
                        .key(`repo-file-${p}`)
                        .attr("type", "button")
                        .class(
                          active
                            ? "w-full text-left px-3 py-2 rounded-md flex items-center justify-between gap-2 font-mono text-[13px] bg-[var(--sp-base)] text-[var(--sp-text)] font-medium shadow-xs cursor-pointer"
                            : "w-full text-left px-3 py-2 rounded-md flex items-center justify-between gap-2 font-mono text-[13px] text-[var(--sp-text-subtle)] hover:bg-[var(--sp-hover)] hover:text-[var(--sp-text)] cursor-pointer"
                        )
                        .on("click", opts.onSelectFile(p))
                        .children(
                          h.span.class("truncate").children(p),
                          h.span.class("shrink-0 text-[11px] text-[var(--sp-text-muted)] tabular-nums").children(formatBytes(f.size))
                        );
                    })
                  )
                : h.div.class("p-4 text-xs text-[var(--sp-text-muted)]").children(
                    st.loading ? "Loading workspace files…" : "Workspace is empty. Create a file below or git push."
                  )
            ),
            h.div
              .class("p-3 sm:p-4 border-t border-[var(--sp-hairline)] flex items-center gap-2")
              .children(
                h.input
                  .attr("type", "text")
                  .attr("placeholder", "new-file.txt")
                  .prop("value", st.newFilePath)
                  .on("input", (ev) => opts.onNewFilePath(ev.value))
                  .class("sp-input sp-input-sm flex-1 font-mono text-xs"),
                h.button
                  .attr("type", "button")
                  .attr("disabled", !st.newFilePath.trim() || st.saving ? "true" : undefined)
                  .class("sp-btn sp-btn-secondary sp-btn-sm")
                  .on("click", opts.onCreateFile())
                  .children("+ File")
              )
          ),
          h.div.class("flex flex-col min-w-0 bg-[var(--sp-base)]").children(
            h.div
              .class("px-5 py-3.5 border-b border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-3")
              .children(
                h.span.class("font-mono text-[13px] text-[var(--sp-text-subtle)] truncate").children(
                  st.selectedPath ? `/workspace/${cleanPath(st.selectedPath)}` : "Select a file"
                ),
                st.selectedPath
                  ? h.div.class("flex items-center gap-2").children(
                      h.a
                        .attr("href", `/api/files/${encodeURIComponent(cleanPath(st.selectedPath))}?box=${encodeURIComponent(box)}`)
                        .attr("target", "_blank")
                        .attr("rel", "noopener")
                        .class("sp-btn sp-btn-ghost sp-btn-xs no-underline")
                        .children("Raw ↗"),
                      h.button
                        .attr("type", "button")
                        .class("sp-btn sp-btn-secondary sp-btn-xs")
                        .on("click", opts.onToggleEdit())
                        .children(st.editing ? "Cancel" : "Edit"),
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
              ? h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Reading file from Durable Object…")
              : st.selectedPath === null
                ? h.div.class("p-8 text-sm text-[var(--sp-text-muted)]").children("Choose a file from the tree to inspect or edit it live.")
                : st.editing
                  ? h.textarea
                      .prop("value", st.draftContent)
                      .on("input", (ev) => opts.onDraftChange(ev.value))
                      .class(
                        "w-full min-h-[420px] p-5 font-mono text-[13px] leading-7 bg-[var(--sp-subtle)] text-[var(--sp-text)] focus:outline-none border-0"
                      )
                  : h.div.class("overflow-x-auto max-h-[580px] overflow-y-auto p-5 font-mono text-[13px] leading-7").children(
                      ...lines.map((line, idx) =>
                        h.div.key(`ln-${idx}`).class("grid grid-cols-[2rem_1fr] gap-4").children(
                          h.span.class("text-right select-none text-[var(--sp-text-muted)] tabular-nums").children(String(idx + 1)),
                          h.span.class("whitespace-pre text-[var(--sp-text)]").children(line || " ")
                        )
                      )
                    )
          )
        )
      : st.tab === "history"
        ? h.div.class("sp-table-wrap").children(
            st.history.length > 0
              ? h.table.class("sp-table").children(
                  h.thead.children(
                    h.tr.children(
                      h.th.children("Step"),
                      h.th.children("Summary"),
                      h.th.class("sp-col-sm text-right").children("Changes"),
                      h.th.class("text-right").children("Action")
                    )
                  ),
                  h.tbody.children(
                    ...st.history.map((item) =>
                      h.tr.key(`hist-${item.step}`).children(
                        h.td.class("font-mono text-xs text-[var(--sp-text-muted)]").children(`#${item.step}`),
                        h.td.class("font-medium text-[var(--sp-text)]").children(item.summary || item.kind || "workspace commit"),
                        h.td.class("sp-col-sm text-right font-mono text-xs text-[var(--sp-text-subtle)] tabular-nums").children(
                          `+${item.added?.length ?? 0} ~${item.modified?.length ?? 0} -${item.deleted?.length ?? 0}`
                        ),
                        h.td.class("text-right").children(
                          h.button
                            .attr("type", "button")
                            .attr("disabled", item.step === st.currentStep || st.loading ? "true" : undefined)
                            .class(item.step === st.currentStep ? "sp-badge sp-badge-live" : "sp-btn sp-btn-secondary sp-btn-xs")
                            .on("click", opts.onRewindStep(item.step))
                            .children(item.step === st.currentStep ? "HEAD" : `Rewind #${item.step}`)
                        )
                      )
                    )
                  )
                )
              : h.div.class("p-10 text-center text-sm text-[var(--sp-text-subtle)]").children(
                  "No workspace history recorded yet. Edit a file or git push to create steps."
                )
          )
        : h.div.class("sp-layer-card").children(
            h.div.class("sp-layer-head").children(
              h.span.class("font-medium text-[var(--sp-text)]").children("Cryptographic commit imprint"),
              h.span.class("font-mono text-xs").children(".spore/imprint.json")
            ),
            h.div.class("sp-layer-body flex flex-col gap-5").children(
              h.div.class("flex flex-wrap items-center justify-between gap-4").children(
                h.div.class("flex flex-col gap-1 min-w-0").children(
                  h.span.class("text-sm font-medium text-[var(--sp-text)]").children(
                    st.sealHash ? `Sealed · ${st.sealFileCount} files` : "Not sealed yet"
                  ),
                  h.span.class("text-xs font-mono text-[var(--sp-text-muted)] break-all").children(
                    st.sealHash ? `SHA-256 ${st.sealHash}` : "Click Seal repo to compute a deterministic SHA-256 commit imprint."
                  )
                ),
                h.button
                  .attr("type", "button")
                  .attr("disabled", st.loading ? "true" : undefined)
                  .class("sp-btn sp-btn-primary sp-btn-sm")
                  .on("click", opts.onSealRepo())
                  .children(st.loading ? "Sealing…" : "Seal repo")
              ),
              h.div.class("flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-[var(--sp-hairline)]").children(
                h.input
                  .attr("type", "text")
                  .attr("placeholder", "Ask this sealed repo (returns path:line SHA-256 citations)…")
                  .prop("value", st.askQuestion)
                  .on("input", (ev) => opts.onAskQuestionChange(ev.value))
                  .class("sp-input sp-input-sm flex-1"),
                h.button
                  .attr("type", "button")
                  .attr("disabled", !st.askQuestion.trim() || st.loading ? "true" : undefined)
                  .class("sp-btn sp-btn-secondary sp-btn-sm")
                  .on("click", opts.onAskSubmit())
                  .children("Ask repo")
              ),
              st.askAnswer !== null
                ? h.div.class("p-5 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] font-mono text-xs flex flex-col gap-3").children(
                    h.pre.class("whitespace-pre-wrap m-0 leading-relaxed text-[var(--sp-text)]").children(
                      st.askAnswer || "No grounded match found in sealed files."
                    ),
                    ...(st.askCitations.length > 0
                      ? st.askCitations.map((c, idx) =>
                          h.button
                            .key(`cite-${idx}`)
                            .attr("type", "button")
                            .class("text-left text-xs text-[var(--sp-accent)] hover:underline cursor-pointer")
                            .on("click", opts.onSelectFile(cleanPath(c.path)))
                            .children(`${c.path}:${c.line} · ${c.text.trim()}`)
                        )
                      : [])
                  )
                : h.span.class("hidden").children("")
            )
          )
  );
}
