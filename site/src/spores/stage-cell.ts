import type * as Html from "effect/ui/html/Html";

const HTTPS_P = "https:" + String.fromCharCode(47, 47);

export interface CellBindingOption {
  readonly id: string;
  readonly label: string;
  readonly desc: string;
  readonly scope: string;
  readonly core: boolean;
}

export interface CellLabState {
  readonly workerName: string;
  readonly accountId: string;
  readonly cellUrl: string;
  readonly enabledBindings: ReadonlyArray<string>;
  readonly busy: boolean;
  readonly error: string | null;
  readonly notice: string | null;
  readonly wranglerPreview: string;
  readonly cfConfigTs?: string;
  readonly progressiveScopeUrl: string;
  readonly connectedCellUrl: string | null;
}

export const CELL_BINDINGS: ReadonlyArray<CellBindingOption> = [
  {
    id: "durable_objects",
    label: "Durable Objects",
    desc: "Linux 7.3 Spores live in your Cloudflare account. Always enabled.",
    scope: "account:durable_objects:write",
    core: true,
  },
  {
    id: "r2",
    label: "R2 Storage",
    desc: "Stores binaries, snapshots, and workspace artifacts in your own bucket.",
    scope: "account:r2:write",
    core: false,
  },
  {
    id: "analytics_engine",
    label: "Analytics Engine",
    desc: "Records per-Spore execution metrics and audit counters in your dataset.",
    scope: "account:analytics_engine:write",
    core: false,
  },
  {
    id: "ai",
    label: "Workers AI",
    desc: "Runs local model inference and embeddings without a third-party API key.",
    scope: "account:workers_ai:read",
    core: false,
  },
  {
    id: "worker_loaders",
    label: "Worker Loader",
    desc: "Runs zero-egress V8 isolates for live previews and JS/TS offload.",
    scope: "account:workers_scripts:write",
    core: false,
  },
  {
    id: "workflows",
    label: "Workflows",
    desc: "Durable multi-step runs for long builds, releases, and migrations.",
    scope: "account:workflows:write",
    core: false,
  },
  {
    id: "vectorize",
    label: "Vectorize",
    desc: "Vector index for semantic search across repositories.",
    scope: "account:vectorize:write",
    core: false,
  },
  {
    id: "queues",
    label: "Queues",
    desc: "Buffered background delivery for webhooks and fan-out jobs.",
    scope: "account:queues:write",
    core: false,
  },
  {
    id: "browser",
    label: "Browser Rendering",
    desc: "Headless Chromium for screenshots, scraping, and /mnt/browser.",
    scope: "account:browser_rendering:write",
    core: false,
  },
  {
    id: "pipelines",
    label: "Pipelines + Iceberg",
    desc: "Streams telemetry into your R2 Data Catalog as Iceberg tables.",
    scope: "account:pipelines:write",
    core: false,
  },
  {
    id: "email",
    label: "Email Routing",
    desc: "Routes inbound email events into a Spore and sends replies from your domain.",
    scope: "zone:email_routing:write",
    core: false,
  },
  {
    id: "ai_gateway",
    label: "AI Gateway",
    desc: "Adds caching, rate limits, and logging in front of model requests.",
    scope: "account:ai_gateway:write",
    core: false,
  },
  {
    id: "kv",
    label: "KV",
    desc: "Low-latency key-value storage for config and feature flags.",
    scope: "account:workers_kv:write",
    core: false,
  },
  {
    id: "agent_memory",
    label: "Agent Memory",
    desc: "Typed long-term recall namespaces with summaries and TTLs.",
    scope: "account:agent_memory:write",
    core: false,
  },
  {
    id: "artifacts",
    label: "Artifacts",
    desc: "Versioned build outputs managed directly by your Worker.",
    scope: "account:artifacts:write",
    core: false,
  },
  {
    id: "analytics_sql",
    label: "Analytics SQL",
    desc: "Direct SQL queries over your Analytics Engine datasets.",
    scope: "account:analytics_engine:write",
    core: false,
  },
  {
    id: "ai_search",
    label: "AI Search",
    desc: "Managed retrieval with chunking, embeddings, and reranking.",
    scope: "account:ai_search:write",
    core: false,
  },
  {
    id: "dispatch_namespace",
    label: "Dispatch Namespace",
    desc: "Dispatches per-branch preview workers inside your own namespace.",
    scope: "account:workers_scripts:write",
    core: false,
  },
];

const ESSENTIAL_IDS = new Set(["durable_objects", "r2", "ai", "worker_loaders", "analytics_engine"]);

export const INITIAL_CELL_STATE: CellLabState = {
  workerName: "spore-cell",
  accountId: "",
  cellUrl: "",
  enabledBindings: ["durable_objects", "r2", "analytics_engine", "ai", "worker_loaders"],
  busy: false,
  error: null,
  notice: null,
  wranglerPreview: "",
  cfConfigTs: "",
  progressiveScopeUrl: "",
  connectedCellUrl: null,
};

const QUICK_DEPLOY_SNIPPET = [
  `git clone ${HTTPS_P}github.com/acoyfellow/spore.git && cd spore`,
  "npx wrangler secret put SPORE_AUTH_TOKEN",
  "npx wrangler deploy",
].join("\n");

export function renderCellStage<M>(
  h: Html.H<M>,
  st: CellLabState,
  opts: {
    onWorkerName: (v: string) => M;
    onAccountId: (v: string) => M;
    onCellUrl: (v: string) => M;
    onToggleBinding: (id: string) => M;
    onGeneratePlan: () => M;
    onConnectCell: () => M;
    onDisconnectCell: () => M;
  }
) {
  const connected = st.connectedCellUrl !== null && st.connectedCellUrl.trim() !== "";
  const cfConfigTs = (st.cfConfigTs ?? "").trim();
  const generatedConfig = cfConfigTs !== "" ? cfConfigTs : st.wranglerPreview;
  const configTitle = cfConfigTs !== "" ? "cloudflare.config.ts" : "wrangler.jsonc";

  const essentialBindings = CELL_BINDINGS.filter((b) => ESSENTIAL_IDS.has(b.id));
  const optionalBindings = CELL_BINDINGS.filter((b) => !ESSENTIAL_IDS.has(b.id));
  const optionalEnabledCount = optionalBindings.filter((b) => st.enabledBindings.includes(b.id)).length;

  const bindingRow = (b: CellBindingOption) => {
    const on = b.core || st.enabledBindings.includes(b.id);
    return h.label
      .key(`cell-bind-${b.id}`)
      .class(
        on
          ? "flex items-start gap-2.5 p-3 rounded-lg cursor-pointer border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] transition-colors"
          : "flex items-start gap-2.5 p-3 rounded-lg cursor-pointer border border-[var(--sp-hairline)] bg-[var(--sp-canvas)] hover:border-[var(--sp-control-hover)] transition-colors"
      )
      .children(
        h.input
          .attr("aria-label", "Text input")
          .id(`cell-bind-${b.id}`)
          .attr("type", "checkbox")
          .attr("disabled", b.core ? "true" : undefined)
          .checked(on)
          .on("change", () => opts.onToggleBinding(b.id))
          .class("mt-0.5 accent-[var(--sp-accent)] cursor-pointer"),
        h.div.class("flex flex-col gap-0.5 min-w-0").children(
          h.div.class("flex items-center gap-1.5").children(
            h.span.class("text-xs font-medium text-[var(--sp-text)]").children(b.label),
            b.core
              ? h.span
                  .class("px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]")
                  .children("Required")
              : h.span.class("hidden").children("")
          ),
          h.span.class("text-xs text-[var(--sp-text-subtle)] leading-snug").children(b.desc)
        )
      );
  };

  return h.div.class("flex flex-col gap-6 max-w-4xl").children(
    h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 flex flex-wrap items-start justify-between gap-4").children(
      h.div.class("flex flex-col gap-1.5 max-w-2xl").children(
        h.h2.class("text-base font-semibold tracking-tight text-[var(--sp-text)] m-0").children(
          "Run Spore in your own Cloudflare account"
        ),
        h.p.class("text-sm text-[var(--sp-text-subtle)] leading-relaxed m-0").children(
          "A Private Cell is your own standalone Spore deployment — your Durable Objects, your R2 bucket, and your domain. It works completely independently for solo or company use with no central hub required."
        )
      ),
      h.div.class("flex flex-wrap items-center gap-2 shrink-0").children(
        h.span
          .class(
            connected
              ? "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]"
              : "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)]"
          )
          .children(connected ? "Cell linked" : "Standalone ready"),
        h.span
          .class("px-2.5 py-1 rounded-full text-xs font-mono bg-[var(--sp-canvas)] text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)]")
          .children("0 containers")
      )
    ),

    h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-5 flex flex-col gap-3").children(
      h.div.class("flex items-center gap-2.5").children(
        h.span.class("w-6 h-6 rounded-full bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0").children("1"),
        h.h3.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Deploy your own Spore Worker")
      ),
      h.p.class("text-xs text-[var(--sp-text-subtle)] leading-relaxed m-0").children(
        "Clone the repo and deploy straight to your Cloudflare account. Set SPORE_PRIVATE_MODE=1 with SPORE_ALLOWED_DOMAINS=yourcompany.com (or put Cloudflare Access in front of it) to keep every Spore private to your team."
      ),
      h.pre
        .class("m-0 p-3.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] text-xs font-mono text-[var(--sp-text)] overflow-x-auto leading-relaxed")
        .children(QUICK_DEPLOY_SNIPPET)
    ),

    h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-5 flex flex-col gap-4").children(
      h.div.class("flex items-center gap-2.5").children(
        h.span.class("w-6 h-6 rounded-full bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0").children("2"),
        h.div.class("flex flex-col").children(
          h.h3.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Link your Cell URL (optional)"),
          h.span.class("text-xs text-[var(--sp-text-muted)]").children(
            "Only needed if you want spore.customer0.dev to forward ?cell=1 MCP and file requests to your deployed Worker."
          )
        )
      ),
      h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
        h.label.class("flex flex-col gap-1 text-xs").children(
          h.span.class("font-medium text-[var(--sp-text)]").children("Deployed Cell URL"),
          h.input
            .id("cell-url")
            .attr("type", "url")
            .attr("placeholder", HTTPS_P + "spore.your-domain.com")
            .prop("value", st.cellUrl)
            .on("input", (ev) => opts.onCellUrl(ev.value))
            .class("sp-input w-full font-mono text-xs")
        ),
        h.label.class("flex flex-col gap-1 text-xs").children(
          h.span.class("font-medium text-[var(--sp-text)]").children("Cloudflare Account ID (optional)"),
          h.input
            .id("cell-account-id")
            .attr("type", "text")
            .attr("placeholder", "32-character account ID")
            .prop("value", st.accountId)
            .on("input", (ev) => opts.onAccountId(ev.value))
            .class("sp-input w-full font-mono text-xs")
        )
      ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        h.button
          .id("btn-cell-connect")
          .attr("type", "button")
          .attr("disabled", st.busy || st.cellUrl.trim() === "" ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm disabled:opacity-50")
          .on("click", opts.onConnectCell())
          .children(connected ? "Update Cell URL" : "Save Cell URL"),
        connected
          ? h.button
              .id("btn-cell-disconnect")
              .attr("type", "button")
              .attr("disabled", st.busy ? "true" : undefined)
              .class("sp-btn sp-btn-secondary sp-btn-sm disabled:opacity-50")
              .on("click", opts.onDisconnectCell())
              .children("Disconnect")
          : h.span.class("hidden").children("")
      ),
      connected && st.connectedCellUrl
        ? h.div.class("text-xs font-mono text-[var(--sp-accent)] bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] rounded-lg px-3 py-2 truncate").children(
            `Linked to ${st.connectedCellUrl}`
          )
        : h.span.class("hidden").children(""),
      st.error
        ? h.div
            .class("p-3 rounded-lg text-xs font-mono bg-red-500/10 border border-red-500/30 text-[var(--sp-danger)]")
            .children(st.error)
        : h.span.class("hidden").children(""),
      st.notice
        ? h.div
            .class("p-3 rounded-lg text-xs font-mono bg-[var(--sp-accent-tint)] border border-[var(--sp-accent-border)] text-[var(--sp-accent)]")
            .children(st.notice)
        : h.span.class("hidden").children("")
    ),

    h.section.class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-base)] p-5 flex flex-col gap-4").children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.div.class("flex items-center gap-2.5").children(
          h.span.class("w-6 h-6 rounded-full bg-[var(--sp-subtle)] text-[var(--sp-text)] border border-[var(--sp-hairline)] text-xs font-mono font-semibold inline-flex items-center justify-center shrink-0").children("3"),
          h.div.class("flex flex-col").children(
            h.h3.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Customize bindings & generate config"),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children(
              "Pick which Cloudflare bindings to include in your generated cloudflare.config.ts."
            )
          )
        ),
        h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
          `${st.enabledBindings.length} selected`
        )
      ),
      h.div.class("max-w-sm").children(
        h.label.class("flex flex-col gap-1 text-xs").children(
          h.span.class("font-medium text-[var(--sp-text)]").children("Worker name"),
          h.input
            .id("cell-worker-name")
            .attr("type", "text")
            .attr("placeholder", "spore-cell")
            .prop("value", st.workerName)
            .on("input", (ev) => opts.onWorkerName(ev.value))
            .class("sp-input w-full font-mono text-xs")
        )
      ),
      h.div.class("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5").children(
        ...essentialBindings.map(bindingRow)
      ),
      h.el("details")
        .attrs({ class: "rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-3" })
        .children(
          h.el("summary")
            .attrs({ class: "text-xs font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer select-none" })
            .children(
              optionalEnabledCount > 0
                ? `Optional Cloudflare bindings (${optionalBindings.length} available · ${optionalEnabledCount} enabled)`
                : `Optional Cloudflare bindings (${optionalBindings.length} more)`
            ),
          h.div.class("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-3").children(
            ...optionalBindings.map(bindingRow)
          )
        ),
      h.div.class("flex items-center gap-2").children(
        h.button
          .id("btn-cell-generate-plan")
          .attr("type", "button")
          .attr("disabled", st.busy ? "true" : undefined)
          .class("sp-btn sp-btn-secondary sp-btn-sm disabled:opacity-50")
          .on("click", opts.onGeneratePlan())
          .children(st.busy ? "Generating…" : "Generate cloudflare.config.ts")
      ),
      generatedConfig
        ? h.div
            .class("rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-hidden flex flex-col")
            .children(
              h.div.class("px-3.5 py-2 border-b border-[var(--sp-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--sp-text-muted)]").children(
                h.span.class("font-medium text-[var(--sp-text)]").children(configTitle),
                h.span.children("Deploy with: npx cf deploy")
              ),
              h.pre
                .class("m-0 p-3.5 text-xs font-mono text-[var(--sp-text)] overflow-x-auto max-h-80 leading-relaxed")
                .children(generatedConfig)
            )
        : h.span.class("hidden").children("")
    )
  );
}
