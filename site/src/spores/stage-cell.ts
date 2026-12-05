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
    desc: "Wasm Linux 7.3 boxes live in your account. Core primitive — cannot be turned off.",
    scope: "account:durable_objects:write",
    core: true,
  },
  {
    id: "r2",
    label: "R2",
    desc: "Bins, spore blobs and every workspace file, stored in your own bucket.",
    scope: "account:r2:write",
    core: false,
  },
  {
    id: "analytics_engine",
    label: "Analytics Engine",
    desc: "Per-spore receipts, wall-ms and taint counters written straight to your dataset.",
    scope: "account:analytics_engine:write",
    core: false,
  },
  {
    id: "ai",
    label: "Workers AI",
    desc: "Inference for agent turns, embeddings and vision without a third-party key.",
    scope: "account:workers_ai:read",
    core: false,
  },
  {
    id: "worker_loaders",
    label: "Worker Loader (env.LOADER)",
    desc: "Ephemeral V8 isolates with globalOutbound: null for CPU offload.",
    scope: "account:workers_scripts:write",
    core: false,
  },
  {
    id: "workflows",
    label: "Workflows",
    desc: "Durable multi-step runs for long assays, releases and migrations.",
    scope: "account:workflows:write",
    core: false,
  },
  {
    id: "vectorize",
    label: "Vectorize",
    desc: "Memory index for Deja recall and repo-wide semantic search.",
    scope: "account:vectorize:write",
    core: false,
  },
  {
    id: "queues",
    label: "Queues",
    desc: "Backpressure for tool calls, webhooks and outbound fan-out.",
    scope: "account:queues:write",
    core: false,
  },
  {
    id: "browser",
    label: "Browser Rendering",
    desc: "Headless browser for /mnt/browser mounts, screenshots and page reads.",
    scope: "account:browser_rendering:write",
    core: false,
  },
  {
    id: "pipelines",
    label: "Pipelines + Iceberg",
    desc: "Streaming ingest into your R2 Data Catalog, queryable as Iceberg tables.",
    scope: "account:pipelines:write",
    core: false,
  },
  {
    id: "email",
    label: "Email Routing",
    desc: "Inbound mail becomes a spore event; replies route from your domain.",
    scope: "zone:email_routing:write",
    core: false,
  },
  {
    id: "ai_gateway",
    label: "AI Gateway",
    desc: "Caching, rate limits and logs in front of every model call.",
    scope: "account:ai_gateway:write",
    core: false,
  },
  {
    id: "kv",
    label: "KV",
    desc: "Small hot config, feature flags and session pointers at the edge.",
    scope: "account:workers_kv:write",
    core: false,
  },
  {
    id: "agent_memory",
    label: "Agent Memory (cf/config)",
    desc: "Typed long-term agent recall — namespaces, summaries and TTLs from bindings.agentMemory().",
    scope: "account:agent_memory:write",
    core: false,
  },
  {
    id: "artifacts",
    label: "Artifacts (cf/config)",
    desc: "Versioned files the spore writes and serves — bindings.artifacts(), no bucket to wire up.",
    scope: "account:artifacts:write",
    core: false,
  },
  {
    id: "analytics_sql",
    label: "Analytics SQL (cf/config)",
    desc: "Direct SQL over your Analytics Engine datasets via bindings.analytics().",
    scope: "account:analytics_engine:write",
    core: false,
  },
  {
    id: "ai_search",
    label: "AI Search (cf/config)",
    desc: "Managed retrieval index with chunking, embeddings and reranking via bindings.aiSearch().",
    scope: "account:ai_search:write",
    core: false,
  },
  {
    id: "dispatch_namespace",
    label: "Dispatch Namespace (cf/config)",
    desc: "Spawn per-user workers from the cell into your own namespace via bindings.dispatchNamespace().",
    scope: "account:workers_scripts:write",
    core: false,
  },
];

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
  progressiveScopeUrl:
    HTTPS_P +
    "dash.cloudflare.com/oauth2/auth?client_id=spore-cell&response_type=code&scope=account%3Adurable_objects%3Awrite+account%3Ar2%3Awrite",
  connectedCellUrl: null,
};

const INPUT_CLASS =
  "w-full px-3 py-2 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] focus:outline-none focus:border-[#16a34a]";

const PANEL_CLASS =
  "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3";

const BTN_PRIMARY =
  "px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer";

const BTN_SECONDARY =
  "px-3 py-2 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] disabled:opacity-50 cursor-pointer";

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
  const connected = st.connectedCellUrl !== null;
  const cfConfigTs = (st.cfConfigTs ?? "").trim();
  const generatedConfig = cfConfigTs !== "" ? cfConfigTs : st.wranglerPreview;
  const configTitle =
    cfConfigTs !== "" ? "cloudflare.config.ts · cf CLI 1.0 (typed cf/config)" : "wrangler.jsonc · generated cell plan";
  const cfDeployCmd = "npx cf deploy";
  const cfPreviewCmd = "npx cf previews deploy";

  const fieldLabel = (text: string) =>
    h.div
      .class("text-[10px] font-mono uppercase tracking-wide text-[#677b6e] dark:text-[#8aa391]")
      .children(text);

  const textField = (
    id: string,
    label: string,
    value: string,
    placeholder: string,
    onInput: (v: string) => M
  ) =>
    h.div.class("flex flex-col gap-1").children(
      fieldLabel(label),
      h.input
        .id(id)
        .attr("type", "text")
        .attr("placeholder", placeholder)
        .prop("value", value)
        .on("input", (ev) => onInput(ev.value))
        .class(INPUT_CLASS)
    );

  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class(
        "border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-start justify-between gap-3"
      )
      .children(
        h.div.class("flex flex-col gap-1 max-w-2xl").children(
          h.div.class("text-xs font-semibold").children(
            "Self-Host Cell Config & Registry · Beta (0 Containers)"
          ),
          h.div.class("text-[11px] text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(
            "Generate a typed cloudflare.config.ts / wrangler.jsonc for your own Cloudflare account and register your cell URL. Today, cell forwarding covers ?cell=1 on /mcp, /api/files and /api/traces — full interactive terminal (/ws/pty) and /api/exec cell routing are still in progress."
          )
        ),
        h.div.class("flex flex-wrap items-center gap-1.5 font-mono text-[10px]").children(
          h.span
            .class(
              connected
                ? "px-1.5 py-0.5 border border-[#16a34a]/40 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]"
                : "px-1.5 py-0.5 border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
            )
            .children(connected ? "URL SAVED · BETA" : "CONFIG GENERATOR · BETA"),
          h.span
            .class("px-1.5 py-0.5 border border-[#cdd7c9] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]")
            .children("0 CONTAINERS"),
          h.span
            .class("px-1.5 py-0.5 border border-[#cdd7c9] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]")
            .children(`${st.enabledBindings.length}/${CELL_BINDINGS.length} BINDINGS`)
        )
      ),

    h.div.class(PANEL_CLASS).children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.div.class("text-xs font-semibold").children("Cloudflare Bindings · 18 zero-container primitives"),
        h.span.class("font-mono text-[10px] text-[#677b6e] dark:text-[#8aa391]").children(
          "durable_objects is core and always on"
        )
      ),
      h.div.class("grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2").children(
        ...CELL_BINDINGS.map((b) => {
          const on = b.core || st.enabledBindings.includes(b.id);
          return h.label
            .key(`cell-bind-${b.id}`)
            .class(
              on
                ? "flex items-start gap-2.5 p-2.5 cursor-pointer border border-[#16a34a] ring-1 ring-[#16a34a]/40 bg-[#16a34a]/5"
                : "flex items-start gap-2.5 p-2.5 cursor-pointer border border-[#cdd7c9] dark:border-[#1e3024] ring-1 ring-transparent hover:border-[#16a34a]"
            )
            .children(
              h.input
                .id(`cell-bind-${b.id}`)
                .attr("type", "checkbox")
                .attr("disabled", b.core ? "true" : undefined)
                .checked(on)
                .on("change", () => opts.onToggleBinding(b.id))
                .class("mt-0.5 accent-[#16a34a] cursor-pointer"),
              h.div.class("flex flex-col gap-0.5 min-w-0").children(
                h.div.class("flex items-center gap-1.5").children(
                  h.span.class("text-[11px] font-mono font-semibold").children(b.label),
                  b.core
                    ? h.span
                        .class("px-1 py-0.5 text-[9px] font-mono bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]")
                        .children("CORE")
                    : h.span.class("hidden").children("")
                ),
                h.span.class("text-[10px] text-[#4e6154] dark:text-[#8aa391] leading-snug").children(b.desc),
                h.span.class("text-[10px] font-mono text-[#677b6e] dark:text-[#8aa391] truncate").children(b.scope)
              )
            );
        })
      )
    ),

    h.div.class(PANEL_CLASS).children(
      h.div.class("text-xs font-semibold").children("Connect Your Cloudflare Account"),
      h.div.class("grid grid-cols-1 md:grid-cols-3 gap-2").children(
        textField("cell-worker-name", "Worker Name", st.workerName, "spore-cell", opts.onWorkerName),
        textField("cell-account-id", "Cloudflare Account ID", st.accountId, "32 hex characters", opts.onAccountId),
        textField(
          "cell-url",
          "Connect Existing Cell URL",
          st.cellUrl,
          HTTPS_P + "spore-cell.<subdomain>.workers.dev",
          opts.onCellUrl
        )
      ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        h.button
          .id("btn-cell-generate-plan")
          .attr("type", "button")
          .attr("disabled", st.busy ? "true" : undefined)
          .class(BTN_PRIMARY)
          .on("click", opts.onGeneratePlan())
          .children(st.busy ? "Generating…" : "Generate Cell Plan & Scope Link →"),
        h.button
          .id("btn-cell-connect")
          .attr("type", "button")
          .attr("disabled", st.busy || st.accountId.trim() === "" ? "true" : undefined)
          .class(BTN_SECONDARY)
          .on("click", opts.onConnectCell())
          .children("Connect My spore-cell"),
        connected
          ? h.button
              .id("btn-cell-disconnect")
              .attr("type", "button")
              .attr("disabled", st.busy ? "true" : undefined)
              .class(BTN_SECONDARY)
              .on("click", opts.onDisconnectCell())
              .children("Disconnect Cell")
          : h.span.class("hidden").children(""),
        st.progressiveScopeUrl
          ? h.a
              .attr("href", st.progressiveScopeUrl)
              .attr("target", "_blank")
              .attr("rel", "noreferrer")
              .class("text-[11px] font-mono text-[#15803d] dark:text-[#84ff4e] underline underline-offset-2")
              .children("Elevate scopes progressively (OAuth) →")
          : h.span.class("hidden").children("")
      ),
      connected && st.connectedCellUrl
        ? h.div.class("text-[10px] font-mono text-[#4e6154] dark:text-[#8aa391] truncate").children(
            `Bound to ${st.connectedCellUrl}`
          )
        : h.span.class("hidden").children(""),
      st.error
        ? h.div
            .class("p-2.5 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300")
            .children(st.error)
        : h.span.class("hidden").children(""),
      st.notice
        ? h.div
            .class("p-2.5 text-xs font-mono bg-[#16a34a]/10 border border-[#16a34a]/30 text-[#15803d] dark:text-[#84ff4e]")
            .children(st.notice)
        : h.span.class("hidden").children("")
    ),

    generatedConfig
      ? h.div
          .class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#070b08] text-[#ecfdf2] p-4 flex flex-col gap-3")
          .children(
            h.div.class("flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]").children(
              h.span.class("text-[#84ff4e]").children(configTitle),
              h.span.class("text-[#8aa391]").children(
                `${st.workerName || "spore-cell"} · ${st.enabledBindings.length} bindings · 0 containers`
              )
            ),
            cfConfigTs !== ""
              ? h.div.class("flex flex-col gap-1 font-mono text-[11px]").children(
                  h.div.class("text-[#8aa391]").children("Ship it from your own account with the cf CLI 1.0:"),
                  h.div.class("flex flex-wrap items-center gap-1.5").children(
                    h.code
                      .class("px-2 py-1 bg-[#16a34a]/15 text-[#84ff4e] border border-[#16a34a]/40")
                      .children(cfDeployCmd),
                    h.code
                      .class("px-2 py-1 bg-[#16a34a]/15 text-[#84ff4e] border border-[#16a34a]/40")
                      .children(cfPreviewCmd)
                  )
                )
              : h.span.class("hidden").children(""),
            h.pre.class("text-[11px] text-[#dcfce7] whitespace-pre-wrap break-words overflow-x-auto m-0").children(
              generatedConfig
            )
          )
      : h.div
          .class(
            "border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]"
          )
          .children(
            "Generate a cell plan to preview the exact cloudflare.config.ts (cf CLI 1.0) for your own account — typed bindings, LinuxBox SQLite export and zero containers."
          )
  );
}
