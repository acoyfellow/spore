import type { Html } from "effect/ui/html";
import { StickyScrollMount } from "./chat-scroll";
import type { SavedBox } from "./chrome";

export type BoxDrawerTab = "allowlist" | "mounts" | "snapshots" | "traces" | "rail" | "doos" | "settings";

export interface BoxTraceEntry {
  readonly ts?: string;
  readonly kind?: string;
  readonly detail?: string;
  readonly bitboardHex?: string;
  readonly ok?: boolean;
  readonly ms?: number;
}

export interface NetAllowlistRule {
  readonly id: string;
  readonly url: string;
  readonly origin: string;
  readonly host: string;
  readonly pathPrefix: string;
  readonly methods: ReadonlyArray<string>;
  readonly enabled: boolean;
  readonly headerName: string | null;
  readonly hasSecret: boolean;
  readonly note: string;
}

export interface NetLogEntry {
  readonly ts?: number;
  readonly method?: string;
  readonly url?: string;
  readonly host?: string;
  readonly allowed?: boolean;
  readonly status?: number;
  readonly code?: string;
  readonly secretInjected?: boolean;
  readonly durationMs?: number;
}

export interface AllowlistFormState {
  readonly url: string;
  readonly methods: ReadonlyArray<string>;
  readonly headerName: string;
  readonly headerValue: string;
  readonly note: string;
  readonly busy: boolean;
  readonly error: string | null;
}

export const INITIAL_ALLOWLIST_FORM: AllowlistFormState = {
  url: "",
  methods: ["GET", "POST"],
  headerName: "",
  headerValue: "",
  note: "",
  busy: false,
  error: null,
};

export const ALL_HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;

const HTTPS_EXAMPLE = "https:" + String.fromCharCode(47, 47) + "api.github.com/repos/*";

export interface BoxDrawerProps<M> {
  readonly box: string;
  readonly tab: BoxDrawerTab;
  readonly canManage: boolean;
  readonly boxMeta: SavedBox | null;
  readonly visibilitySaving: boolean;
  readonly resetFeedback: "rebooting" | "rebooted" | "wiping" | "wiped" | null;
  readonly wsFiles: number;
  readonly wsBytes: number;
  readonly binsFetched: number;
  readonly binsTotal: number;
  readonly mcpServers: ReadonlyArray<string>;
  readonly r2Files: number;
  readonly repoMounted: string | null;
  readonly rules: ReadonlyArray<NetAllowlistRule>;
  readonly netLog: ReadonlyArray<NetLogEntry>;
  readonly allowlistForm: AllowlistFormState;
  readonly shareEmailInput: string;
  readonly shareBusy: boolean;
  readonly shareError: string | null;
  readonly grantedScopes: ReadonlyArray<string>;
  readonly snapshots: ReadonlyArray<{
    readonly generation: number;
    readonly label?: string;
    readonly bytes?: number;
  }>;
  readonly busyAddon: string | null;
  readonly addonNotice: string | null;
  readonly traces?: ReadonlyArray<BoxTraceEntry>;
  readonly tracesLoading?: boolean;
  readonly loopFrozen?: boolean;
  readonly loopReason?: string | null;
  readonly gitCloneUrl?: string;
  readonly onClose: () => M;
  readonly onSelectDrawerTab: (tab: BoxDrawerTab) => M;
  readonly onAllowlistUrl: (v: string) => M;
  readonly onToggleAllowlistMethod: (method: string) => M;
  readonly onAllowlistHeaderName: (v: string) => M;
  readonly onAllowlistHeaderValue: (v: string) => M;
  readonly onAllowlistNote: (v: string) => M;
  readonly onCreateAllowlistRule: () => M;
  readonly onToggleAllowlistRule: (id: string, enabled: boolean) => M;
  readonly onDeleteAllowlistRule: (id: string) => M;
  readonly onShareEmailChange: (v: string) => M;
  readonly onAddShareEmail: () => M;
  readonly onRemoveShareEmail: (email: string) => M;
  readonly onEnableAddon: (addon: "r2" | "cfdocs" | "repo" | "warm") => M;
  readonly onTakeSnapshot: () => M;
  readonly onRestoreSnapshot: (gen: number) => M;
  readonly onSetVisibility: (v: "private" | "public") => M;
  readonly onReboot: (wipe: boolean) => M;
  readonly onDestroyBox: () => M;
  readonly onRefreshTraces?: () => M;
  readonly onUnfreezeLoop?: () => M;
  readonly rail?: {
    readonly loading: boolean;
    readonly live: { readonly id: number; readonly receiptHash?: string; readonly commitOid?: string } | null;
    readonly releases: ReadonlyArray<{ readonly id: number; readonly status?: string; readonly receiptHash?: string; readonly commitOid?: string }>;
    readonly notice: string | null;
    readonly error: string | null;
  };
  readonly doos?: {
    readonly busy: string | null;
    readonly vfsText: string | null;
    readonly aiText: string | null;
    readonly memText: string | null;
    readonly overlayText: string | null;
    readonly error: string | null;
  };
  readonly onRailAction?: (action: "rail.load" | "rail.release" | "rail.rollback") => M;
  readonly onDoOsAction?: (action: "doos.vfsSwap" | "doos.aiGuardrail" | "doos.aiTaint" | "doos.memAlloc" | "doos.memReclaim" | "doos.overlayMount", arg?: string) => M;
}

function fmtBytes(bytes: number): string {
  if (!bytes) {return "0 B";}
  if (bytes < 1024) {return `${bytes} B`;}
  if (bytes < 1024 * 1024) {return `${(bytes / 1024).toFixed(1)} KB`;}
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function renderBoxDrawer<M>(h: Html.H<M>, p: BoxDrawerProps<M>) {
  const safeOrigin = typeof location !== "undefined" ? location.origin : "";
  const cloneUrl = p.gitCloneUrl ?? `${safeOrigin}/spore/${encodeURIComponent(p.box)}.git`;
  const cloneCommand = `git clone ${cloneUrl}`;
  const traceEntries = p.traces ?? [];

  const tabs: ReadonlyArray<{ id: BoxDrawerTab; label: string; count?: number }> = [
    { id: "allowlist", label: "Allowlist", count: p.rules.length },
    { id: "mounts", label: "Mounts" },
    { id: "snapshots", label: "Snapshots", count: p.snapshots.length },
    { id: "traces", label: "Traces", count: traceEntries.length },
    { id: "rail", label: "Rail", count: p.rail?.releases.length },
    { id: "doos", label: "DO OS" },
    { id: "settings", label: "Settings" },
  ];

  const hasCfDocs = p.mcpServers.includes("cfdocs");
  const addons: ReadonlyArray<{
    id: "r2" | "cfdocs" | "repo" | "warm";
    title: string;
    detail: string;
    active: boolean;
    statusText: string;
  }> = [
    {
      id: "r2",
      title: "/mnt/r2 Storage",
      detail: "Writable Cloudflare R2 bucket mounted inside Linux",
      active: p.r2Files > 0,
      statusText: p.r2Files > 0 ? `${p.r2Files} file(s)` : "Ready",
    },
    {
      id: "cfdocs",
      title: "Cloudflare Docs MCP",
      detail: "Mount docs.mcp.cloudflare.com at /mnt/mcp/cfdocs",
      active: hasCfDocs,
      statusText: hasCfDocs ? "Mounted" : "Off",
    },
    {
      id: "repo",
      title: "Lazy Git Repo (/repo)",
      detail: "Lazy-mount any public GitHub repo over 9p without cloning",
      active: Boolean(p.repoMounted),
      statusText: p.repoMounted ? p.repoMounted : "Off",
    },
    {
      id: "warm",
      title: "Pre-warmed Tools (/opt/spore)",
      detail: "Load MicroPython & ripgrep eagerly from R2",
      active: p.binsFetched >= 2,
      statusText: `${p.binsFetched} / ${p.binsTotal} loaded`,
    },
  ];

  const wsOrigin = safeOrigin.replace(/^http/, "ws");

  return h.div
    .class("fixed inset-0 z-40 flex justify-end")
    .children(
      h.div
        .class("fixed inset-0 bg-black/35 backdrop-blur-[1px]")
        .on("click", p.onClose()),
      h.aside
        .id("box-workspace-drawer")
        .class(
          "relative z-10 w-full max-w-[520px] h-full bg-[var(--sp-canvas)] border-l border-[var(--sp-hairline)] flex flex-col shadow-2xl"
        )
        .children(
          h.div
            .class(
              "shrink-0 px-5 sm:px-6 py-4 border-b border-[var(--sp-hairline)] bg-[var(--sp-base)] flex items-start justify-between gap-3 min-w-0"
            )
            .children(
              h.div.class("flex flex-col gap-2 min-w-0 flex-1").children(
                h.div.class("flex items-center gap-2 min-w-0").children(
                  h.span
                    .class("font-mono text-sm font-semibold text-[var(--sp-text)] truncate")
                    .children(p.box),
                  h.span.class("shrink-0 text-xs text-[var(--sp-text-muted)]").children("Controls")
                ),
                h.div.class("flex items-center gap-2 min-w-0 flex-wrap").children(
                  h.code
                    .attr("title", cloneCommand)
                    .class(
                      "inline-flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden px-2.5 py-1 rounded-md text-[11px] font-mono bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] text-[var(--sp-text-subtle)]"
                    )
                    .children(
                      h.span.class("shrink-0 text-[var(--sp-text-muted)]").children("git clone"),
                      h.span.class("min-w-0 truncate").children(cloneUrl)
                    ),
                  h.a
                    .attr("href", `/apps/spore/${encodeURIComponent(p.box)}/`)
                    .attr("target", "_blank")
                    .attr("rel", "noopener")
                    .attr("title", "Open the box HTTP preview")
                    .class("sp-btn sp-btn-secondary sp-btn-xs no-underline")
                    .children("Preview ↗"),
                  h.a
                    .attr("href", `/live/${encodeURIComponent(p.box)}`)
                    .attr("target", "_blank")
                    .attr("rel", "noopener")
                    .attr("title", "Open the live box session")
                    .class("sp-btn sp-btn-ghost sp-btn-xs no-underline")
                    .children("Live ↗")
                )
              ),
              h.button
                .attr("type", "button")
                .id("btn-close-drawer")
                .class("sp-btn sp-btn-secondary sp-btn-xs shrink-0")
                .on("click", p.onClose())
                .children(
                  h.span.class("hidden sm:inline text-[var(--sp-text-muted)]").children("Esc · "),
                  h.span.children("Close")
                )
            ),

          h.nav
            .class(
              "shrink-0 px-5 sm:px-6 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)] sp-utabs"
            )
            .children(
              ...tabs.map((t) => {
                const active = p.tab === t.id;
                return h.button
                  .key(`drawer-tab-${t.id}`)
                  .attr("type", "button")
                  .attr("data-drawer-tab", t.id)
                  .attr("aria-selected", active ? "true" : "false")
                  .class("sp-utab")
                  .on("click", p.onSelectDrawerTab(t.id))
                  .children(
                    h.span.children(t.label),
                    t.count !== undefined
                      ? h.span
                          .class("font-mono text-xs text-[var(--sp-text-muted)] tabular-nums")
                          .children(String(t.count))
                      : h.span.children("")
                  );
              })
            ),

          h.div.class("flex-1 overflow-y-auto p-5 sm:p-6 flex flex-col gap-6").children(
            p.addonNotice
              ? h.div
                  .class("px-4 py-3 rounded-lg text-sm border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]")
                  .children(p.addonNotice)
              : h.span.class("hidden").children(""),

            p.tab === "allowlist"
              ? h.div.class("flex flex-col gap-6").children(
                  h.div.class("flex flex-col gap-1.5").children(
                    h.div.class("flex items-center justify-between gap-2").children(
                      h.h2.class("m-0 text-base font-semibold text-[var(--sp-text)]").children("Outbound HTTPS allowlist"),
                      h.span.class("sp-badge").children("Default deny")
                    ),
                    h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] leading-relaxed").children(
                      "Every outbound request from Linux fails closed unless its origin, path prefix, and HTTP method match an enabled rule below."
                    )
                  ),

                  p.canManage
                    ? h.form
                        .id("form-allowlist-rule")
                        .class("sp-surface p-5 flex flex-col gap-4")
                        .on(
                          "submit",
                          () => p.onCreateAllowlistRule(),
                          { preventDefault: true }
                        )
                        .children(
                          h.div.class("flex flex-col gap-1.5").children(
                            h.label
                              .attr("for", "allowlist-url-input")
                              .class("text-xs font-medium text-[var(--sp-text)]")
                              .children("Allowed URL prefix"),
                            h.input
                              .attr("aria-label", "allowlist url input")
                              .id("allowlist-url-input")
                              .attr("type", "url")
                              .attr("placeholder", HTTPS_EXAMPLE)
                              .prop("value", p.allowlistForm.url)
                              .class("sp-input sp-input-sm w-full font-mono text-xs")
                              .on("input", (ev) => p.onAllowlistUrl(ev.value))
                          ),

                          h.div.class("flex flex-col gap-2").children(
                            h.span
                              .class("text-xs font-medium text-[var(--sp-text)]")
                              .children("Allowed methods"),
                            h.div.class("flex flex-wrap gap-1.5").children(
                              ...ALL_HTTP_METHODS.map((method) => {
                                const active = p.allowlistForm.methods.includes(method);
                                return h.button
                                  .key(`method-${method}`)
                                  .attr("type", "button")
                                  .attr("data-method", method)
                                  .class(
                                    active
                                      ? "px-2.5 py-1 text-[11px] font-mono font-semibold border border-[#16a34a] dark:border-[#84ff4e] bg-[#16a34a]/15 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] cursor-pointer"
                                      : "px-2.5 py-1 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] text-[#556158] dark:text-[#8aa391] hover:border-[#16a34a]/60 cursor-pointer"
                                  )
                                  .on("click", p.onToggleAllowlistMethod(method))
                                  .children(method);
                              })
                            )
                          ),

                          h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-2.5").children(
                            h.div.class("flex flex-col gap-1").children(
                              h.label
                                .attr("for", "allowlist-header-name")
                                .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                                .children("Secret Header (optional)"),
                              h.input
                                .id("allowlist-header-name")
                                .attr("type", "text")
                                .attr("placeholder", "Authorization")
                                .prop("value", p.allowlistForm.headerName)
                                .class(
                                  "w-full px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                                )
                                .on("input", (ev) => p.onAllowlistHeaderName(ev.value))
                            ),
                            h.div.class("flex flex-col gap-1").children(
                              h.label
                                .attr("for", "allowlist-header-value")
                                .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                                .children("Header Value (host-injected)"),
                              h.input
                                .attr("aria-label", "Bearer")
                                .id("allowlist-header-value")
                                .attr("type", "password")
                                .attr("placeholder", "Bearer ...")
                                .prop("value", p.allowlistForm.headerValue)
                                .class(
                                  "w-full px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                                )
                                .on("input", (ev) => p.onAllowlistHeaderValue(ev.value))
                            )
                          ),

                          h.div.class("flex flex-col gap-1").children(
                            h.label
                              .attr("for", "allowlist-note")
                              .class("text-[11px] text-[#4e6154] dark:text-[#8aa391]")
                              .children("Note (optional)"),
                            h.input
                              .attr("aria-label", "GitHub REST API for issue triage")
                              .id("allowlist-note")
                              .attr("type", "text")
                              .attr("placeholder", "GitHub REST API for issue triage")
                              .prop("value", p.allowlistForm.note)
                              .class(
                                "w-full px-2.5 py-1.5 text-xs bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                              )
                              .on("input", (ev) => p.onAllowlistNote(ev.value))
                          ),

                          p.allowlistForm.error
                            ? h.div
                                .id("allowlist-form-error")
                                .class("px-3 py-2 text-xs border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300")
                                .children(p.allowlistForm.error)
                            : h.span.class("hidden").children(""),

                          h.div.class("flex items-center justify-between gap-2 pt-1").children(
                            h.span.class("text-[10px] text-[#677b6e] dark:text-[#6f8978]").children(
                              "Secrets stay in host DO SQLite; guest never reads them."
                            ),
                            h.button
                              .id("btn-add-allowlist-rule")
                              .attr("type", "submit")
                              .attr("disabled", p.allowlistForm.busy ? "true" : undefined)
                              .class(
                                "shrink-0 px-3.5 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              )
                              .children(p.allowlistForm.busy ? "Saving…" : "Add Rule")
                          )
                        )
                    : h.div
                        .class("p-3 text-xs border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] text-[#4e6154] dark:text-[#8aa391]")
                        .children("Read-only view. Only the box owner can edit outbound allowlist rules."),

                  h.div.class("flex flex-col gap-2").children(
                    h.div.class("text-[11px] font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children(
                      `Configured Rules (${p.rules.length})`
                    ),
                    p.rules.length === 0
                      ? h.div
                          .class("p-4 text-xs text-[#556158] dark:text-[#8aa391] border border-dashed border-[#cdd7c9] dark:border-[#1e3024] bg-white/60 dark:bg-[#0b120d]/60")
                          .children("No outbound URLs allowlisted yet. All outbound HTTP traffic from this box is blocked.")
                      : h.div
                          .class("flex flex-col gap-2")
                          .children(
                            ...p.rules.map((rule) =>
                              h.div
                                .key(rule.id)
                                .attr("data-rule-id", rule.id)
                                .class(
                                  "p-3.5 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-2"
                                )
                                .children(
                                  h.div.class("flex items-start justify-between gap-2").children(
                                    h.div.class("min-w-0 flex flex-col gap-1").children(
                                      h.span
                                        .class(
                                          rule.enabled
                                            ? "text-xs font-mono font-semibold text-[#0e1711] dark:text-[#ecfdf2] break-all"
                                            : "text-xs font-mono line-through text-[#677b6e] dark:text-[#6f8978] break-all"
                                        )
                                        .children(rule.url),
                                      rule.note
                                        ? h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(rule.note)
                                        : h.span.class("hidden").children("")
                                    ),
                                    p.canManage
                                      ? h.div.class("flex items-center gap-1.5 shrink-0").children(
                                          h.button
                                            .attr("type", "button")
                                            .attr("data-toggle-rule", rule.id)
                                            .class(
                                              rule.enabled
                                                ? "px-2 py-1 text-[10px] font-semibold border border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e] bg-[#16a34a]/10 cursor-pointer"
                                                : "px-2 py-1 text-[10px] border border-[#dce3d8] dark:border-[#1e3024] text-[#677b6e] cursor-pointer"
                                            )
                                            .on("click", p.onToggleAllowlistRule(rule.id, !rule.enabled))
                                            .children(rule.enabled ? "Enabled" : "Paused"),
                                          h.button
                                            .attr("type", "button")
                                            .attr("data-delete-rule", rule.id)
                                            .class(
                                              "px-2 py-1 text-[10px] border border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                                            )
                                            .on("click", p.onDeleteAllowlistRule(rule.id))
                                            .children("Delete")
                                        )
                                      : h.span.class("hidden").children("")
                                  ),
                                  h.div.class("flex flex-wrap items-center gap-1.5").children(
                                    ...rule.methods.map((m) =>
                                      h.span
                                        .key(`${rule.id}-${m}`)
                                        .class("px-1.5 py-0.5 text-[10px] font-mono bg-[#e4ece1] dark:bg-[#16241b] text-[#2c4334] dark:text-[#9fc3a8]")
                                        .children(m)
                                    ),
                                    rule.hasSecret && rule.headerName
                                      ? h.span
                                          .class("px-1.5 py-0.5 text-[10px] font-mono border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300")
                                          .children(`Secret: ${rule.headerName}`)
                                      : h.span.class("hidden").children("")
                                  )
                                )
                            )
                          )
                  ),

                  h.div.class("flex flex-col gap-2 pt-2 border-t border-[#dce3d8] dark:border-[#1e3024]").children(
                    h.div.class("text-[11px] font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children(
                      `Recent Outbound Requests (${p.netLog.length})`
                    ),
                    p.netLog.length === 0
                      ? h.div
                          .class("p-3 text-xs text-[#556158] dark:text-[#8aa391] border border-dashed border-[#cdd7c9] dark:border-[#1e3024]")
                          .children("No proxied outbound requests recorded yet for this box.")
                      : h.div
                          .class("flex flex-col gap-1.5 max-h-56 overflow-y-auto")
                          .children(
                            ...[...p.netLog].reverse().slice(0, 15).map((entry, idx) =>
                              h.div
                                .key(`nlog-${entry.ts || idx}-${idx}`)
                                .class("p-2.5 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex flex-col gap-1 text-[11px] font-mono")
                                .children(
                                  h.div.class("flex items-center justify-between gap-2").children(
                                    h.span
                                      .class(
                                        entry.allowed
                                          ? "px-1.5 py-0.5 text-[10px] bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                                          : "px-1.5 py-0.5 text-[10px] bg-red-500/15 text-red-700 dark:text-red-300"
                                      )
                                      .children(
                                        entry.allowed
                                          ? `ALLOW ${entry.status || 200}`
                                          : `DENY ${entry.code || "BLOCKED"}`
                                      ),
                                    h.div.class("flex items-center gap-1.5 text-[10px] text-[#677b6e]").children(
                                      entry.secretInjected
                                        ? h.span.class("text-amber-600 dark:text-amber-300").children("secret injected")
                                        : h.span.class("hidden").children(""),
                                      h.span.children(entry.durationMs !== undefined ? `${entry.durationMs}ms` : "")
                                    )
                                  ),
                                  h.div.class("text-[10px] text-[#4e6154] dark:text-[#8aa391] break-all").children(
                                    `${entry.method || "GET"} ${entry.url || entry.host || ""}`
                                  )
                                )
                            )
                          )
                  )
                )
              : p.tab === "mounts"
                ? h.div.class("flex flex-col gap-4").children(
                    h.div.class("grid grid-cols-2 gap-2.5 text-xs").children(
                      h.div.class("p-3 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d]").children(
                        h.div.class("text-[10px] uppercase tracking-wider text-[#677b6e]").children("Workspace SQLite"),
                        h.div.class("text-sm font-semibold mt-0.5 tabular-nums").children(`${p.wsFiles} files · ${fmtBytes(p.wsBytes)}`)
                      ),
                      h.div.class("p-3 border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d]").children(
                        h.div.class("text-[10px] uppercase tracking-wider text-[#677b6e]").children("R2 Tools (/opt/spore)"),
                        h.div.class("text-sm font-semibold mt-0.5 tabular-nums").children(`${p.binsFetched} / ${p.binsTotal} loaded`)
                      )
                    ),
                    h.div
                      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                      .children(
                        ...addons.map((a) =>
                          h.div
                            .key(a.id)
                            .class("p-3.5 flex items-center justify-between gap-3")
                            .children(
                              h.div.class("flex flex-col gap-0.5 min-w-0").children(
                                h.div.class("flex items-center gap-2").children(
                                  h.span.class("text-xs font-semibold").children(a.title),
                                  h.span
                                    .class(
                                      a.active
                                        ? "text-[10px] px-1.5 py-0.5 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                                        : "text-[10px] px-1.5 py-0.5 bg-[#e4ece1] dark:bg-[#16241b] text-[#4e6154] dark:text-[#8aa391]"
                                    )
                                    .children(a.statusText)
                                ),
                                h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(a.detail),
                                a.id === "repo"
                                  ? h.input
                                      .attrs({
                                        id: "drawer-mount-repo-input",
                                        type: "text",
                                        placeholder: "owner/repo or github.com/owner/repo",
                                        value: p.repoMounted || "",
                                        "aria-label": "GitHub repository to lazy-mount at /repo",
                                      })
                                      .class(
                                        "mt-1.5 w-full max-w-xs px-2.5 py-1 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f7faf6] dark:bg-[#070b08] text-[#0e1711] dark:text-[#ecfdf2]"
                                      )
                                  : h.span.children("")
                              ),
                              h.button
                                .attr("type", "button")
                                .attr("data-enable-addon", a.id)
                                .class(
                                  "shrink-0 px-2.5 py-1 text-xs font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] dark:hover:border-[#84ff4e] cursor-pointer"
                                )
                                .on("click", p.onEnableAddon(a.id))
                                .children(
                                  p.busyAddon === a.id
                                    ? "Working…"
                                    : a.id === "repo"
                                      ? a.active
                                        ? "Mount"
                                        : "Mount"
                                      : a.active
                                        ? "Refresh"
                                        : "Enable"
                                )
                            )
                        )
                      )
                  )
                : p.tab === "snapshots"
                  ? h.div.class("flex flex-col gap-4").children(
                      h.div.class("flex items-center justify-between gap-2").children(
                        h.div.class("flex flex-col gap-0.5").children(
                          h.h2.class("text-sm font-semibold").children("RAM & Workspace Snapshots"),
                          h.p.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
                            "4 KiB page-delta checkpoints persisted in Durable Object SQLite."
                          )
                        ),
                        h.button
                          .attr("type", "button")
                          .id("btn-take-snapshot")
                          .class(
                            "shrink-0 px-3 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 cursor-pointer"
                          )
                          .on("click", p.onTakeSnapshot())
                          .children(p.busyAddon === "snapshot" ? "Saving…" : "Take Snapshot")
                      ),
                      h.div
                        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                        .children(
                          p.snapshots.length === 0
                            ? h.div.class("p-4 text-xs text-[#4e6154] dark:text-[#8aa391]").children(
                                "No snapshots yet. Click Take Snapshot to freeze the running VM."
                              )
                            : h.div.children(
                                ...p.snapshots.map((sn) =>
                                  h.div
                                    .key(`snap-${sn.generation}`)
                                    .class("p-3 flex items-center justify-between text-xs border-b last:border-b-0 border-[#dce3d8] dark:border-[#1e3024]")
                                    .children(
                                      h.div.class("flex items-center gap-2.5").children(
                                        h.span.class("font-mono font-semibold").children(`gen #${sn.generation}`),
                                        h.span.class("text-[#4e6154] dark:text-[#8aa391]").children(sn.label || "checkpoint"),
                                        sn.bytes
                                          ? h.span.class("text-[#677b6e] tabular-nums").children(fmtBytes(sn.bytes))
                                          : h.span.children("")
                                      ),
                                      h.button
                                        .attr("type", "button")
                                        .class("px-2.5 py-1 text-xs border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                                        .on("click", p.onRestoreSnapshot(sn.generation))
                                        .children("Restore")
                                    )
                                )
                              )
                        )
                    )
                  : p.tab === "traces"
                    ? h.div.class("flex flex-col gap-4").children(
                        h.div.class("flex items-start justify-between gap-2").children(
                          h.div.class("flex flex-col gap-0.5").children(
                            h.h2.class("text-sm font-semibold").children("Box Traces"),
                            h.p.class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(
                              "Schema v2 events from exec, file writes, outbound flows, and warden denies. 0 PII."
                            )
                          ),
                          p.onRefreshTraces
                            ? h.button
                                .attr("type", "button")
                                .id("btn-refresh-traces")
                                .attr("disabled", p.tracesLoading ? "true" : undefined)
                                .class(
                                  "shrink-0 px-3 py-1.5 text-xs font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] dark:hover:border-[#84ff4e] disabled:opacity-50 cursor-pointer"
                                )
                                .on("click", p.onRefreshTraces())
                                .children(p.tracesLoading ? "Loading…" : "Refresh")
                            : h.span.class("hidden").children("")
                        ),

                        p.loopFrozen
                          ? h.div
                              .class("p-3 border border-amber-500/50 bg-amber-500/10 flex flex-col gap-2")
                              .children(
                                h.div.class("flex items-center justify-between gap-2").children(
                                  h.span
                                    .class("text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300")
                                    .children("Loop Circuit Breaker · LOOP_FROZEN"),
                                  p.onUnfreezeLoop
                                    ? h.button
                                        .attr("type", "button")
                                        .id("btn-unfreeze-loop")
                                        .class(
                                          "shrink-0 px-2.5 py-1 text-[11px] font-semibold border border-amber-600/60 bg-white dark:bg-[#0b120d] text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                                        )
                                        .on("click", p.onUnfreezeLoop())
                                        .children("Unfreeze Box")
                                    : h.span.class("hidden").children("")
                                ),
                                h.span.class("text-[11px] font-mono text-amber-900 dark:text-amber-200 break-words").children(
                                  p.loopReason || "Repeated identical command sequence detected; exec is paused until unfrozen."
                                )
                              )
                          : h.span.class("hidden").children(""),

                        h.div.class("flex flex-col gap-2").children(
                          h.div.class("text-[11px] font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children(
                            `Live Trace Stream (${traceEntries.length})`
                          ),
                          traceEntries.length === 0
                            ? h.div
                                .class("p-4 text-xs text-[#556158] dark:text-[#8aa391] border border-dashed border-[#cdd7c9] dark:border-[#1e3024]")
                                .children(
                                  p.tracesLoading
                                    ? "Loading traces for this box…"
                                    : p.onRefreshTraces
                                      ? "No traces recorded yet. Run a command in the console, then refresh."
                                      : "No traces recorded yet for this box."
                                )
                            : h.div
                                .class(
                                  "max-h-72 overflow-y-auto font-mono text-[11px] flex flex-col divide-y divide-[#dce3d8] dark:divide-[#1e3024] border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d]"
                                )
                                .onMount(StickyScrollMount({ id: "box-drawer-traces" }))
                                .children(
                                  ...[...traceEntries].reverse().map((t, idx) =>
                                    h.div
                                      .key(`box-trace-${t.ts || idx}-${idx}`)
                                      .class("px-2.5 py-2 flex flex-col gap-1")
                                      .children(
                                        h.div.class("flex items-center justify-between gap-2").children(
                                          h.div.class("flex items-center gap-1.5 min-w-0").children(
                                            h.span
                                              .class(
                                                t.ok === false
                                                  ? "shrink-0 px-1.5 py-0.5 text-[10px] bg-red-500/15 text-red-700 dark:text-red-300"
                                                  : "shrink-0 px-1.5 py-0.5 text-[10px] bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                                              )
                                              .children(t.kind || "event"),
                                            h.span.class("text-[10px] text-[#677b6e] dark:text-[#6f8978] truncate").children(
                                              t.ts || ""
                                            )
                                          ),
                                          h.span.class("shrink-0 text-[10px] tabular-nums text-[#677b6e] dark:text-[#6f8978]").children(
                                            t.ms !== undefined ? `${t.ms}ms` : ""
                                          )
                                        ),
                                        t.bitboardHex
                                          ? h.span
                                              .class("text-[10px] break-all text-[#2c4334] dark:text-[#9fc3a8]")
                                              .children(`bitboard ${t.bitboardHex}`)
                                          : h.span.class("hidden").children(""),
                                        t.detail
                                          ? h.span
                                              .class("text-[10px] break-all text-[#4e6154] dark:text-[#8aa391]")
                                              .children(t.detail)
                                          : h.span.class("hidden").children("")
                                      )
                                  )
                                )
                        )
                    )
                    : p.tab === "rail"
                      ? h.div.class("flex flex-col gap-4").children(
                          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3").children(
                            h.div.class("flex items-center justify-between gap-2").children(
                              h.div.class("flex flex-col gap-0.5").children(
                                h.h2.class("text-xs font-semibold uppercase tracking-wider").children("Rail Atomic Release Gate"),
                                h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                                  "Zero-egress env.LOADER candidate probe -> atomic /live cutover -> instant rollback."
                                )
                              ),
                              h.a
                                .attr("href", `/live/${encodeURIComponent(p.box)}`)
                                .attr("target", "_blank")
                                .attr("rel", "noopener")
                                .class("shrink-0 px-2.5 py-1 text-[11px] font-mono border border-[#16a34a]/60 text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 no-underline")
                                .children("Open /live ↗")
                            ),
                            h.div.class("flex flex-wrap items-center gap-2").children(
                              h.button
                                .id("btn-rail-promote")
                                .attr("type", "button")
                                .attr("disabled", p.rail?.loading ? "true" : undefined)
                                .class("px-3 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
                                .on("click", p.onRailAction ? p.onRailAction("rail.release") : p.onClose())
                                .children(p.rail?.loading ? "Probing…" : "Promote to /live →"),
                              h.button
                                .id("btn-rail-rollback")
                                .attr("type", "button")
                                .attr("disabled", p.rail?.loading ? "true" : undefined)
                                .class("px-3 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer")
                                .on("click", p.onRailAction ? p.onRailAction("rail.rollback") : p.onClose())
                                .children("Rollback"),
                              h.button
                                .attr("type", "button")
                                .class("px-2.5 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                                .on("click", p.onRailAction ? p.onRailAction("rail.load") : p.onClose())
                                .children("Refresh")
                            ),
                            p.rail?.notice
                              ? h.div.class("px-2.5 py-1.5 text-[11px] font-mono bg-[#16a34a]/10 border border-[#16a34a]/40 text-[#15803d] dark:text-[#84ff4e]").children(p.rail.notice)
                              : h.span.class("hidden").children(""),
                            p.rail?.error
                              ? h.div.class("px-2.5 py-1.5 text-[11px] font-mono bg-red-500/10 border border-red-500/40 text-red-700 dark:text-red-300").children(p.rail.error)
                              : h.span.class("hidden").children(""),
                            h.div.class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children(
                              p.rail?.live
                                ? `Active live release: #${p.rail.live.id} · receipt ${String(p.rail.live.receiptHash || "").slice(0, 16)}`
                                : "No live release promoted for this box yet. Click Promote to /live."
                            )
                          ),
                          h.div.class("flex flex-col gap-1.5").children(
                            h.div.class("text-[11px] font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children(
                              `Release History (${p.rail?.releases.length ?? 0})`
                            ),
                            ...(p.rail?.releases ?? []).map((rel) =>
                              h.div
                                .key(`rail-rel-${rel.id}`)
                                .class("px-3 py-2 text-[11px] font-mono border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] flex items-center justify-between gap-2")
                                .children(
                                  h.span.children(`#${rel.id} · ${rel.status || "recorded"} · ${String(rel.commitOid || "").slice(0, 12)}`),
                                  h.span.class("text-[#15803d] dark:text-[#84ff4e]").children(String(rel.receiptHash || "").slice(0, 12))
                                )
                            )
                          )
                        )
                    : p.tab === "doos"
                      ? h.div.class("flex flex-col gap-3 font-mono text-xs").children(
                          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
                            h.div.class("flex items-center justify-between gap-2").children(
                              h.span.class("font-semibold").children("1. Hot-Swappable Plan 9 VFS"),
                              h.button
                                .id("btn-doos-vfs-swap")
                                .attr("type", "button")
                                .class("px-2.5 py-1 text-[11px] bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] font-semibold cursor-pointer")
                                .on("click", p.onDoOsAction ? p.onDoOsAction("doos.vfsSwap", "memfs") : p.onClose())
                                .children("Hot-Swap memfs")
                            ),
                            h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                              p.doos?.vfsText || "Upgrade /mnt/memfs handler live without rebooting Linux 7.3."
                            )
                          ),
                          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
                            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                              h.span.class("font-semibold").children("2. Unified /mnt/ai Hybrid Inference"),
                              h.div.class("flex items-center gap-1.5").children(
                                h.button
                                  .id("btn-doos-ai-guard")
                                  .attr("type", "button")
                                  .class("px-2 py-1 text-[11px] bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] font-semibold cursor-pointer")
                                  .on("click", p.onDoOsAction ? p.onDoOsAction("doos.aiGuardrail") : p.onClose())
                                  .children("0ms Guardrail"),
                                h.button
                                  .id("btn-doos-ai-taint")
                                  .attr("type", "button")
                                  .class("px-2 py-1 text-[11px] border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                                  .on("click", p.onDoOsAction ? p.onDoOsAction("doos.aiTaint") : p.onClose())
                                  .children("SECRET_ENV Taint")
                              )
                            ),
                            h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                              p.doos?.aiText || "Sub-ms in-DO ternary CPU guardrail + taint-fenced Workers AI offload."
                            )
                          ),
                          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
                            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                              h.span.class("font-semibold").children("3. Zero-Static 64 MiB Buffer Arena"),
                              h.div.class("flex items-center gap-1.5").children(
                                h.button
                                  .id("btn-doos-mem-alloc")
                                  .attr("type", "button")
                                  .class("px-2 py-1 text-[11px] border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                                  .on("click", p.onDoOsAction ? p.onDoOsAction("doos.memAlloc") : p.onClose())
                                  .children("Alloc 2 MiB"),
                                h.button
                                  .id("btn-doos-mem-reclaim")
                                  .attr("type", "button")
                                  .class("px-2 py-1 text-[11px] bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] font-semibold cursor-pointer")
                                  .on("click", p.onDoOsAction ? p.onDoOsAction("doos.memReclaim") : p.onClose())
                                  .children("Reclaim Idle")
                              )
                            ),
                            h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                              p.doos?.memText || "Allocate /dev/fb0 on demand and reclaim back to 0 B when idle."
                            )
                          ),
                          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-3.5 flex flex-col gap-2").children(
                            h.div.class("flex items-center justify-between gap-2").children(
                              h.span.class("font-semibold").children("4. On-Demand R2 Task Overlays"),
                              h.button
                                .id("btn-doos-overlay-mount")
                                .attr("type", "button")
                                .class("px-2.5 py-1 text-[11px] bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] font-semibold cursor-pointer")
                                .on("click", p.onDoOsAction ? p.onDoOsAction("doos.overlayMount", "c-dev") : p.onClose())
                                .children("Mount c-dev R2")
                            ),
                            h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                              p.doos?.overlayText || "Fetch static aarch64 toolchains (tcc, micropython, semguard) lazily from R2."
                            )
                          )
                        )
                    : h.div.class("flex flex-col gap-4").children(
                      p.boxMeta
                        ? h.div
                            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
                            .children(
                              h.div.class("flex items-center justify-between gap-2").children(
                                h.div.class("flex flex-col gap-0.5").children(
                                  h.h2.class("text-xs font-semibold uppercase tracking-wider").children("Visibility"),
                                  h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
                                    p.boxMeta.visibility === "public"
                                      ? "Public read link active; only you can manage."
                                      : "Private to your Cloudflare identity."
                                  )
                                ),
                                p.canManage
                                  ? h.div.class("inline-flex border border-[#cdd7c9] dark:border-[#1e3024] text-xs").children(
                                      h.button
                                        .attr("type", "button")
                                        .id("btn-vis-private")
                                        .attr("disabled", p.visibilitySaving ? "true" : undefined)
                                        .class(
                                          p.boxMeta.visibility !== "public"
                                            ? "px-2.5 py-1 font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                                            : "px-2.5 py-1 text-[#4e6154] dark:text-[#8aa391] cursor-pointer"
                                        )
                                        .on("click", p.onSetVisibility("private"))
                                        .children("Private"),
                                      h.button
                                        .attr("type", "button")
                                        .id("btn-vis-public")
                                        .attr("disabled", p.visibilitySaving ? "true" : undefined)
                                        .class(
                                          p.boxMeta.visibility === "public"
                                            ? "px-2.5 py-1 font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                                            : "px-2.5 py-1 text-[#4e6154] dark:text-[#8aa391] cursor-pointer"
                                        )
                                        .on("click", p.onSetVisibility("public"))
                                        .children("Public")
                                    )
                                  : h.span
                                      .class("text-[11px] px-2 py-0.5 border border-[#dce3d8] dark:border-[#1e3024]")
                                      .children(p.boxMeta.accessRole || "public")
                              ),
                              p.boxMeta.visibility === "public"
                                ? h.div
                                    .class("p-2 text-[11px] font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] truncate")
                                    .children(`${safeOrigin}/spore/${encodeURIComponent(p.boxMeta.id || p.box)}`)
                                : h.span.class("hidden").children(""),
                              p.canManage
                                ? h.div.class("pt-3 border-t border-[#dce3d8] dark:border-[#1e3024] flex flex-col gap-2.5").children(
                                    h.div.class("text-[11px] font-semibold uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children(
                                      `Invited Collaborators (${(p.boxMeta.sharedWith || []).length})`
                                    ),
                                    h.form
                                      .class("flex items-center gap-1.5")
                                      .on("submit", () => p.onAddShareEmail(), { preventDefault: true })
                                      .children(
                                        h.input
                                          .attr("aria-label", "teammate@example.com")
                                          .id("share-email-input")
                                          .attr("type", "email")
                                          .attr("placeholder", "teammate@example.com")
                                          .prop("value", p.shareEmailInput)
                                          .on("input", (ev) => p.onShareEmailChange(ev.value))
                                          .class(
                                            "flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]"
                                          ),
                                        h.button
                                          .id("btn-invite-share")
                                          .attr("type", "submit")
                                          .attr("disabled", p.shareBusy ? "true" : undefined)
                                          .class(
                                            "shrink-0 px-3 py-1.5 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer"
                                          )
                                          .children(p.shareBusy ? "Saving…" : "Invite")
                                      ),
                                    p.shareError
                                      ? h.div.class("text-[11px] text-red-600 dark:text-red-400").children(p.shareError)
                                      : h.span.class("hidden").children(""),
                                    (p.boxMeta.sharedWith || []).length > 0
                                      ? h.div.class("flex flex-col gap-1").children(
                                          ...(p.boxMeta.sharedWith || []).map((em) =>
                                            h.div
                                              .key(`share-${em}`)
                                              .class("px-2.5 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] flex items-center justify-between gap-2")
                                              .children(
                                                h.span.class("truncate").children(em),
                                                h.button
                                                  .attr("type", "button")
                                                  .attr("data-remove-share", em)
                                                  .class("text-[10px] text-red-600 dark:text-red-400 hover:underline cursor-pointer shrink-0")
                                                  .on("click", p.onRemoveShareEmail(em))
                                                  .children("Remove")
                                              )
                                          )
                                        )
                                      : h.span.class("text-[11px] text-[#677b6e] dark:text-[#6f8978]").children(
                                          "No invited emails yet. Invited users can open this private box when signed in."
                                        )
                                  )
                                : h.span.class("hidden").children("")
                            )
                        : h.span.class("hidden").children(""),

                      h.div
                        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2.5")
                        .children(
                          h.div.class("flex items-center justify-between gap-2").children(
                            h.h2.class("text-xs font-semibold uppercase tracking-wider").children("Cloudflare OAuth Scopes"),
                            h.span.class("text-[10px] font-mono text-[#677b6e]").children("PROGRESSIVE")
                          ),
                          h.div.class("flex flex-wrap gap-1.5").children(
                            ...(p.grantedScopes.length ? p.grantedScopes : ["user-details.read"]).map((sc) =>
                              h.span
                                .key(`scope-${sc}`)
                                .class("px-2 py-0.5 text-[10px] font-mono border border-[#16a34a]/40 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e]")
                                .children(sc)
                            )
                          ),
                          h.div.class("flex flex-wrap gap-1.5 pt-1").children(
                            h.a
                              .attr(
                                "href",
                                `/auth/login?scope=${encodeURIComponent("user-details.read r2.read r2.write")}&next=${encodeURIComponent(`/spore/${p.box}`)}`
                              )
                              .class("px-2.5 py-1 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] no-underline")
                              .children("+ Request R2 Scope"),
                            h.a
                              .attr(
                                "href",
                                `/auth/login?scope=${encodeURIComponent("user-details.read workers_scripts.write")}&next=${encodeURIComponent(`/spore/${p.box}`)}`
                              )
                              .class("px-2.5 py-1 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] no-underline")
                              .children("+ Request Workers Scope")
                          )
                        ),

                      h.div
                        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex items-center justify-between gap-2")
                        .children(
                          h.div.class("flex flex-col gap-0.5").children(
                            h.h2.class("text-xs font-semibold uppercase tracking-wider").children("Analytics Engine"),
                            h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Live dataset: spore_events")
                          ),
                          h.a
                            .attr("href", "/api/analytics/summary")
                            .attr("target", "_blank")
                            .attr("rel", "noopener noreferrer")
                            .class("px-2.5 py-1 text-[11px] font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] no-underline")
                            .children("JSON Summary ↗")
                        ),

                      h.div
                        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2.5")
                        .children(
                          h.h2.class("text-xs font-semibold uppercase tracking-wider").children("Connect (Git · CLI · WebSocket · MCP)"),
                          h.pre
                            .class("p-2.5 text-[11px] font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#dce3d8] dark:border-[#1e3024] overflow-x-auto")
                            .children(
                              `${cloneCommand}\nnpx github:acoyfellow/spore ssh ${p.box} --url ${safeOrigin}\nwebsocat "${wsOrigin}/ws?box=${encodeURIComponent(p.box)}&format=raw"\n${safeOrigin}/mcp?box=${encodeURIComponent(p.box)}`
                            )
                        ),

                      h.div
                        .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] divide-y divide-[#dce3d8] dark:divide-[#1e3024]")
                        .children(
                          h.div.class("p-3.5 flex items-center justify-between gap-3").children(
                            h.div.class("flex flex-col gap-0.5").children(
                              h.span.class("text-xs font-semibold").children("Reboot Linux VM"),
                              h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Keep /workspace files; restart kernel.")
                            ),
                            h.button
                              .attr("type", "button")
                              .id("btn-reboot")
                              .class("px-3 py-1.5 text-xs font-semibold border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer")
                              .on("click", p.onReboot(false))
                              .children(
                                p.resetFeedback === "rebooting"
                                  ? "Rebooting…"
                                  : p.resetFeedback === "rebooted"
                                    ? "Rebooted ✓"
                                    : "Reboot"
                              )
                          ),
                          h.div.class("p-3.5 flex items-center justify-between gap-3").children(
                            h.div.class("flex flex-col gap-0.5").children(
                              h.span.class("text-xs font-semibold text-red-700 dark:text-red-400").children("Destroy Box"),
                              h.span.class("text-[11px] text-[#4e6154] dark:text-[#8aa391]").children("Wipe workspace and remove this box.")
                            ),
                            h.button
                              .attr("type", "button")
                              .id("btn-destroy-box")
                              .class("px-3 py-1.5 text-xs font-semibold border border-red-500/50 text-red-700 dark:text-red-400 hover:bg-red-500/10 cursor-pointer")
                              .on("click", p.onDestroyBox())
                              .children("Destroy")
                          )
                        )
                    )
          )
        )
    );
}
