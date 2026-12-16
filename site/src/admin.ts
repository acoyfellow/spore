import type { Html } from "effect/ui/html";
import { siteFooter } from "./footer";

export type AdminTab = "overview" | "boxes" | "storage" | "telemetry" | "community";
export type AdminBoxFilter = "all" | "user" | "lab" | "public" | "private";

export interface AdminOverviewData {
  readonly ok: boolean;
  readonly readOnly: boolean;
  readonly generatedAt?: string;
  readonly code?: string;
  readonly error?: string;
  readonly authenticated?: boolean;
  readonly email?: string | null;
  readonly loginUrl?: string;
  readonly access?: { readonly mode: string; readonly actor: string };
  readonly platform?: {
    readonly version: string;
    readonly cfVersionId: string | null;
    readonly cfVersionTag: string | null;
    readonly zeroContainers: boolean;
    readonly bindingsBound: number;
    readonly bindingsTotal: number;
    readonly bindings: ReadonlyArray<{ readonly name: string; readonly kind: string; readonly bound: boolean; readonly detail: string }>;
    readonly runtimes: ReadonlyArray<{ readonly id: string; readonly label: string; readonly engine: string; readonly arch: string }>;
    readonly lazyBinCount: number;
    readonly config: {
      readonly adminEmailsConfigured: number;
      readonly oauthConfigured: boolean;
      readonly authTokenConfigured: boolean;
      readonly analyticsSqlConfigured: boolean;
    };
  };
  readonly registry?: {
    readonly ok: boolean;
    readonly totals: {
      readonly totalBoxes: number;
      readonly publicBoxes: number;
      readonly privateBoxes: number;
      readonly labBoxes: number;
      readonly userBoxes: number;
      readonly uniqueOwners: number;
      readonly totalShares: number;
      readonly profiles: number;
      readonly stars: number;
      readonly forks: number;
      readonly cells: number;
    };
    readonly byImage: Record<string, number>;
    readonly owners: ReadonlyArray<{
      readonly owner: string;
      readonly boxCount: number;
      readonly publicCount: number;
      readonly privateCount: number;
      readonly labCount: number;
      readonly lastUpdatedAt: string;
    }>;
    readonly boxes: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly ownerEmail: string;
      readonly image: string;
      readonly visibility: string;
      readonly isLab: boolean;
      readonly sharedCount: number;
      readonly createdAt: string;
      readonly updatedAt: string;
    }>;
    readonly community: {
      readonly profiles: ReadonlyArray<{
        readonly email: string;
        readonly handle: string;
        readonly displayName: string;
        readonly website: string;
        readonly cellUrl: string;
        readonly updatedAt: string;
      }>;
      readonly topStarred: ReadonlyArray<{ readonly boxName: string; readonly stars: number }>;
      readonly topForked: ReadonlyArray<{ readonly boxName: string; readonly forks: number }>;
    };
    readonly cells: {
      readonly total: number;
      readonly byBinding: Record<string, number>;
      readonly items: ReadonlyArray<{
        readonly email: string;
        readonly accountId: string;
        readonly workerName: string;
        readonly cellUrl: string;
        readonly bindings: ReadonlyArray<string>;
        readonly updatedAt: string;
      }>;
    };
  };
  readonly storage?: {
    readonly bound: boolean;
    readonly totalObjects: number;
    readonly totalBytes: number;
    readonly truncated: boolean;
    readonly prefixes: ReadonlyArray<{ readonly prefix: string; readonly objects: number; readonly bytes: number }>;
    readonly largest: ReadonlyArray<{ readonly key: string; readonly size: number; readonly uploaded: string }>;
    readonly newest: ReadonlyArray<{ readonly key: string; readonly size: number; readonly uploaded: string }>;
  };
  readonly analytics?: {
    readonly enabled: boolean;
    readonly dataset: string;
    readonly source: string;
    readonly bindingMode?: string;
    readonly totals: {
      readonly bufferedEvents: number;
      readonly byEvent: Record<string, { readonly count: number; readonly errors: number; readonly avgMs: number }>;
    };
    readonly recent: ReadonlyArray<{
      readonly ts: number;
      readonly event: string;
      readonly target: string;
      readonly outcome: string;
      readonly actor: string;
      readonly detail: string;
      readonly durationMs: number;
      readonly bytes: number;
    }>;
    readonly sqlRows: ReadonlyArray<Record<string, unknown>> | null;
    readonly queries?: ReadonlyArray<{ readonly id: string; readonly label: string; readonly sql: string }>;
  };
  readonly arena?: {
    readonly totalRuns: number;
    readonly blocked: number;
    readonly escaped: number;
    readonly byChallenge: Record<string, unknown>;
  };
  readonly toolshed?: {
    readonly certifiedTools: number;
    readonly tools: ReadonlyArray<Record<string, unknown>>;
  };
}

export interface AdminState {
  readonly loading: boolean;
  readonly status: number;
  readonly error: string | null;
  readonly tab: AdminTab;
  readonly boxFilter: AdminBoxFilter;
  readonly boxQuery: string;
  readonly copiedKey: string | null;
  readonly data: AdminOverviewData | null;
}

export const INITIAL_ADMIN_STATE: AdminState = {
  loading: false,
  status: 0,
  error: null,
  tab: "overview",
  boxFilter: "all",
  boxQuery: "",
  copiedKey: null,
  data: null,
};

function fmtBytes(bytes: number): string {
  const n = Number(bytes || 0);
  if (n < 1024) {return `${n} B`;}
  if (n < 1024 * 1024) {return `${(n / 1024).toFixed(1)} KB`;}
  if (n < 1024 * 1024 * 1024) {return `${(n / (1024 * 1024)).toFixed(2)} MB`;}
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtIso(iso?: string): string {
  if (!iso) {return "—";}
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {return iso.slice(0, 19);}
  return d.toISOString().replace("T", " ").slice(0, 19) + "Z";
}

function fmtTs(ts?: number): string {
  if (!ts) {return "—";}
  return new Date(ts).toISOString().replace("T", " ").slice(11, 19) + "Z";
}

const CARD = "sp-panel p-4 sm:p-5 flex flex-col gap-3 min-w-0";
const LABEL = "text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--sp-text-muted)]";
const TH = "text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sp-text-muted)] px-3 py-2 border-b border-[var(--sp-hairline)] whitespace-nowrap";
const TD = "px-3 py-2.5 text-xs border-b border-[var(--sp-hairline)] text-[var(--sp-text)] align-top";

export function renderAdminPage<M>(
  h: Html.H<M>,
  st: AdminState,
  opts: {
    readonly onRefresh: () => M;
    readonly onTab: (tab: AdminTab) => M;
    readonly onBoxFilter: (filter: AdminBoxFilter) => M;
    readonly onBoxQuery: (q: string) => M;
    readonly onCopy: (key: string, text: string) => M;
    readonly onOpenBox: (name: string) => M;
    readonly onOpenRepo: (name: string) => M;
  }
) {
  const data = st.data;
  const locked = st.status === 401 || st.status === 403 || (data && !data.ok);

  if (locked) {
    const isUnauth = st.status === 401 || data?.code === "AUTH_REQUIRED";
    return h.main.class("max-w-[960px] mx-auto w-full px-5 sm:px-8 py-12 flex flex-col gap-8").children(
      h.div.class(`${CARD} max-w-xl mx-auto w-full gap-4 p-6 sm:p-8`).children(
        h.div.class("flex items-center gap-2").children(
          h.span.class("px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-line)]").children("READ-ONLY ADMIN"),
          h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(isUnauth ? "401 · AUTH REQUIRED" : "403 · FORBIDDEN")
        ),
        h.h1.class("text-2xl font-semibold tracking-tight text-[var(--sp-text)] m-0").children(
          isUnauth ? "Sign in to view Spore usage" : "Admin access required"
        ),
        h.p.class("text-sm text-[var(--sp-text-subtle)] leading-relaxed m-0").children(
          data?.error || st.error || "This read-only usage panel is restricted to Spore administrators."
        ),
        data?.email
          ? h.div.class("text-xs font-mono text-[var(--sp-text-muted)]").children(`Signed in as ${data.email}`)
          : h.span.class("hidden").children(""),
        h.div.class("flex flex-wrap gap-2 pt-2").children(
          isUnauth
            ? h.a
                .attr("href", data?.loginUrl || "/auth/login?next=%2Fadmin")
                .class("sp-btn sp-btn-primary no-underline")
                .children("Sign in with Cloudflare →")
            : h.span.class("hidden").children(""),
          h.button.attr("type", "button").class("sp-btn sp-btn-secondary").on("click", opts.onRefresh()).children("Retry")
        )
      ),
      siteFooter(h)
    );
  }

  const reg = data?.registry;
  const totals = reg?.totals;
  const storage = data?.storage;
  const analytics = data?.analytics;
  const platform = data?.platform;
  const arena = data?.arena;
  const toolshed = data?.toolshed;

  const eventEntries = Object.entries(analytics?.totals?.byEvent || {}).sort((a, b) => b[1].count - a[1].count);
  const totalRingEvents = eventEntries.reduce((sum, [, v]) => sum + v.count, 0);
  const totalSqlEvents = Array.isArray(analytics?.sqlRows)
    ? analytics.sqlRows.reduce((sum: number, r: Record<string, unknown>) => sum + Number(r.events ?? r.hits ?? 0), 0)
    : 0;

  const tabs: ReadonlyArray<{ readonly id: AdminTab; readonly label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "boxes", label: `Boxes & Owners (${totals?.totalBoxes ?? 0})` },
    { id: "storage", label: `Storage R2 (${storage?.totalObjects ?? 0})` },
    { id: "telemetry", label: "Telemetry & SQL" },
    { id: "community", label: `Cells & Community (${(totals?.cells ?? 0) + (totals?.profiles ?? 0)})` },
  ];

  const renderStatCard = (label: string, value: string, sub: string) =>
    h.div.class("sp-panel p-4 flex flex-col gap-1.5 min-w-0").children(
      h.span.class(LABEL).children(label),
      h.span.class("text-2xl font-semibold tracking-tight font-mono text-[var(--sp-text)] tabular-nums truncate").children(value),
      h.span.class("text-xs text-[var(--sp-text-subtle)] truncate").children(sub)
    );

  const renderOverviewTab = () => {
    const imageEntries = Object.entries(reg?.byImage || {}).sort((a, b) => b[1] - a[1]);
    const maxImg = Math.max(1, ...imageEntries.map(([, c]) => c));
    const prefixes = storage?.prefixes || [];
    const maxPrefixBytes = Math.max(1, ...prefixes.map((p) => p.bytes));

    return h.div.class("flex flex-col gap-6").children(
      h.div.class("grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4").children(
        renderStatCard(
          "Total Boxes",
          String(totals?.totalBoxes ?? 0),
          `${totals?.publicBoxes ?? 0} public · ${totals?.privateBoxes ?? 0} private · ${totals?.labBoxes ?? 0} labs`
        ),
        renderStatCard(
          "Unique Owners",
          String(totals?.uniqueOwners ?? 0),
          `${totals?.profiles ?? 0} profiles · ${totals?.totalShares ?? 0} shared invites`
        ),
        renderStatCard(
          "R2 Storage (spore-bins)",
          fmtBytes(storage?.totalBytes ?? 0),
          `${storage?.totalObjects ?? 0} objects${storage?.truncated ? "+" : ""} · ${platform?.lazyBinCount ?? 23} lazy bins`
        ),
        renderStatCard(
          analytics?.source === "analytics-engine-sql" ? "Analytics Events (24h)" : "Buffered Events (Isolate)",
          String(analytics?.source === "analytics-engine-sql" ? totalSqlEvents : totalRingEvents),
          `${analytics?.dataset || "spore_events"} · ${analytics?.source || "loading"}`
        ),
        renderStatCard(
          "User spore-cells",
          String(totals?.cells ?? 0),
          `${Object.keys(reg?.cells?.byBinding || {}).length} CF bindings active across cells`
        ),
        renderStatCard(
          "Social & Arena",
          `${totals?.stars ?? 0} ★ / ${totals?.forks ?? 0} ⑂`,
          `${arena?.totalRuns ?? 0} arena runs · ${toolshed?.certifiedTools ?? 0} certified tools`
        )
      ),

      h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-4").children(
        h.section.class(CARD).children(
          h.div.class("flex items-center justify-between gap-2").children(
            h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Cloudflare Bindings & Runtime Health"),
            h.span.class("text-xs font-mono text-[var(--sp-accent)]").children(
              `${platform?.bindingsBound ?? 0}/${platform?.bindingsTotal ?? 8} bound`
            )
          ),
          h.div.class("flex flex-col divide-y divide-[var(--sp-hairline)]").children(
            ...(platform?.bindings || []).map((b) =>
              h.div.key(b.name).class("py-2 flex items-center justify-between gap-3 text-xs").children(
                h.div.class("flex items-center gap-2 min-w-0").children(
                  h.span
                    .class(b.bound ? "w-2 h-2 rounded-full bg-[var(--sp-accent)] shrink-0" : "w-2 h-2 rounded-full bg-amber-500 shrink-0")
                    .children(""),
                  h.span.class("font-mono font-semibold text-[var(--sp-text)]").children(b.name),
                  h.span.class("text-[var(--sp-text-muted)] hidden sm:inline").children(b.kind)
                ),
                h.span.class("text-[var(--sp-text-subtle)] truncate text-right").children(b.detail)
              )
            )
          ),
          h.div.class("pt-2 border-t border-[var(--sp-hairline)] flex flex-wrap gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
            h.span.children(`zero-containers: true`),
            h.span.children(`· oauth: ${platform?.config.oauthConfigured ? "on" : "off"}`),
            h.span.children(`· admins: ${platform?.config.adminEmailsConfigured ?? 0}`),
            h.span.children(`· sql: ${platform?.config.analyticsSqlConfigured ? "connected" : "ring-only"}`)
          )
        ),

        h.section.class(CARD).children(
          h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Storage Prefixes & Box Images"),
          h.div.class("flex flex-col gap-2.5").children(
            h.span.class(LABEL).children("R2 Prefix Breakdown"),
            prefixes.length === 0
              ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No objects listed in R2 bucket yet.")
              : h.div.class("flex flex-col gap-2").children(
                  ...prefixes.slice(0, 6).map((p) => {
                    const pct = Math.max(4, Math.round((p.bytes / maxPrefixBytes) * 100));
                    return h.div.key(p.prefix).class("flex flex-col gap-1").children(
                      h.div.class("flex items-center justify-between text-xs").children(
                        h.span.class("font-mono text-[var(--sp-text)]").children(p.prefix),
                        h.span.class("font-mono text-[var(--sp-text-muted)]").children(`${p.objects} obj · ${fmtBytes(p.bytes)}`)
                      ),
                      h.div.class("h-1.5 rounded-full bg-[var(--sp-subtle)] overflow-hidden").children(
                        h.div.class("h-full rounded-full bg-[var(--sp-accent)]").attr("style", `width:${pct}%`).children("")
                      )
                    );
                  })
                )
          ),
          h.div.class("pt-3 border-t border-[var(--sp-hairline)] flex flex-col gap-2").children(
            h.span.class(LABEL).children("Boxes by Image"),
            imageEntries.length === 0
              ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No registered boxes yet.")
              : h.div.class("flex flex-col gap-1.5").children(
                  ...imageEntries.map(([img, count]) => {
                    const pct = Math.max(6, Math.round((count / maxImg) * 100));
                    return h.div.key(img).class("flex items-center gap-3 text-xs").children(
                      h.span.class("w-14 font-mono text-[var(--sp-text)]").children(img),
                      h.div.class("flex-1 h-1.5 rounded-full bg-[var(--sp-subtle)] overflow-hidden").children(
                        h.div.class("h-full rounded-full bg-[var(--sp-ink-bg)]").attr("style", `width:${pct}%`).children("")
                      ),
                      h.span.class("w-8 text-right font-mono text-[var(--sp-text-muted)]").children(String(count))
                    );
                  })
                )
          ),
          h.div.class("pt-3 border-t border-[var(--sp-hairline)] flex flex-col gap-2").children(
            h.span.class(LABEL).children("5 Zero-Container Runtimes"),
            h.div.class("flex flex-wrap gap-1.5").children(
              ...(platform?.runtimes || []).map((r) =>
                h.span
                  .key(r.id)
                  .class("px-2 py-1 rounded text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-subtle)] border border-[var(--sp-hairline)]")
                  .children(`${r.id} (${r.arch})`)
              )
            )
          )
        )
      )
    );
  };

  const renderBoxesTab = () => {
    const q = st.boxQuery.trim().toLowerCase();
    const allBoxes = reg?.boxes || [];
    const filtered = allBoxes.filter((b) => {
      if (st.boxFilter === "user" && b.isLab) {return false;}
      if (st.boxFilter === "lab" && !b.isLab) {return false;}
      if (st.boxFilter === "public" && b.visibility !== "public") {return false;}
      if (st.boxFilter === "private" && b.visibility !== "private") {return false;}
      if (q) {
        const hay = `${b.name} ${b.ownerEmail} ${b.image} ${b.visibility}`.toLowerCase();
        if (!hay.includes(q)) {return false;}
      }
      return true;
    });
    const filterPills: ReadonlyArray<{ readonly id: AdminBoxFilter; readonly label: string }> = [
      { id: "all", label: "All" },
      { id: "user", label: "User" },
      { id: "lab", label: "Labs" },
      { id: "public", label: "Public" },
      { id: "private", label: "Private" },
    ];

    return h.div.class("flex flex-col gap-6").children(
      h.section.class(CARD).children(
        h.div.class("flex flex-col sm:flex-row sm:items-center justify-between gap-3").children(
          h.input
            .attr("aria-label", "Filter boxes by name, owner, or image")
            .id("admin-box-search")
            .attr("type", "search")
            .attr("placeholder", "Filter boxes by name, owner, or image...")
            .prop("value", st.boxQuery)
            .on("input", (ev) => opts.onBoxQuery(ev.value))
            .class("sp-input sm:max-w-xs"),
          h.div.class("flex flex-wrap gap-1.5").children(
            ...filterPills.map((fp) =>
              h.button
                .key(fp.id)
                .attr("type", "button")
                .on("click", opts.onBoxFilter(fp.id))
                .class(
                  st.boxFilter === fp.id
                    ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
                    : "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-subtle)] text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
                )
                .children(fp.label)
            )
          )
        ),
        h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
          filtered.length === 0
            ? h.div.class("py-6 text-xs text-[var(--sp-text-muted)] text-center").children("No registered boxes match this filter.")
            : h.table.class("w-full border-collapse").children(
                h.thead.children(
                  h.tr.children(
                    h.th.class(TH).children("Box"),
                    h.th.class(TH).children("Owner"),
                    h.th.class(TH).children("Image"),
                    h.th.class(TH).children("Visibility"),
                    h.th.class(TH).children("Shares"),
                    h.th.class(TH).children("Updated"),
                    h.th.class(TH).children("Inspect")
                  )
                ),
                h.tbody.children(
                  ...filtered.map((b) =>
                    h.tr.key(b.id).class("hover:bg-[var(--sp-subtle)]/50").children(
                      h.td.class(`${TD} font-mono font-medium whitespace-nowrap`).children(
                        b.name,
                        b.isLab
                          ? h.span.class("ml-1.5 px-1.5 py-0.5 rounded text-[10px] bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]").children("lab")
                          : h.span.class("hidden").children("")
                      ),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-subtle)]`).children(b.ownerEmail || "—"),
                      h.td.class(`${TD} font-mono`).children(b.image),
                      h.td.class(TD).children(
                        h.span
                          .class(
                            b.visibility === "public"
                              ? "px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)]"
                              : "px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]"
                          )
                          .children(b.visibility)
                      ),
                      h.td.class(`${TD} font-mono tabular-nums`).children(String(b.sharedCount)),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-muted)] whitespace-nowrap`).children(fmtIso(b.updatedAt)),
                      h.td.class(`${TD} whitespace-nowrap`).children(
                        h.div.class("flex items-center gap-2").children(
                          h.a
                            .attr("href", `/${encodeURIComponent("spore")}/${encodeURIComponent(b.name)}`)
                            .on("click", () => opts.onOpenRepo(b.name), { preventDefault: true })
                            .class("text-xs text-[var(--sp-accent)] hover:underline no-underline")
                            .children("Repo"),
                          h.a
                            .attr("href", `/?box=${encodeURIComponent(b.name)}`)
                            .on("click", () => opts.onOpenBox(b.name), { preventDefault: true })
                            .class("text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] no-underline")
                            .children("Box")
                        )
                      )
                    )
                  )
                )
              )
        )
      ),

      h.section.class(CARD).children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Owners Leaderboard"),
        h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
          (reg?.owners || []).length === 0
            ? h.div.class("py-4 text-xs text-[var(--sp-text-muted)]").children("No owners recorded yet.")
            : h.table.class("w-full border-collapse").children(
                h.thead.children(
                  h.tr.children(
                    h.th.class(TH).children("Owner"),
                    h.th.class(TH).children("Boxes"),
                    h.th.class(TH).children("Public"),
                    h.th.class(TH).children("Private"),
                    h.th.class(TH).children("Last Active")
                  )
                ),
                h.tbody.children(
                  ...(reg?.owners || []).map((o) =>
                    h.tr.key(o.owner).children(
                      h.td.class(`${TD} font-mono`).children(o.owner),
                      h.td.class(`${TD} font-mono font-semibold tabular-nums`).children(String(o.boxCount)),
                      h.td.class(`${TD} font-mono tabular-nums text-[var(--sp-accent)]`).children(String(o.publicCount)),
                      h.td.class(`${TD} font-mono tabular-nums text-[var(--sp-text-muted)]`).children(String(o.privateCount)),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-muted)] whitespace-nowrap`).children(fmtIso(o.lastUpdatedAt))
                    )
                  )
                )
              )
        )
      )
    );
  };

  const renderStorageTab = () =>
    h.div.class("flex flex-col gap-6").children(
      h.div.class("grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4").children(
        renderStatCard("R2 Bucket", storage?.bound ? "spore-bins" : "unbound", storage?.truncated ? "Scanned first 1,000 objects" : "Full bucket scan"),
        renderStatCard("Total Objects", String(storage?.totalObjects ?? 0), `${(storage?.prefixes || []).length} top-level prefixes`),
        renderStatCard("Total Stored Bytes", fmtBytes(storage?.totalBytes ?? 0), `${platform?.lazyBinCount ?? 23} /opt/spore binaries in manifest`)
      ),
      h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-4").children(
        h.section.class(CARD).children(
          h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Largest R2 Objects"),
          h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
            (storage?.largest || []).length === 0
              ? h.div.class("py-4 text-xs text-[var(--sp-text-muted)]").children("No objects in bucket.")
              : h.table.class("w-full border-collapse").children(
                  h.thead.children(h.tr.children(h.th.class(TH).children("Key"), h.th.class(TH).children("Size"))),
                  h.tbody.children(
                    ...(storage?.largest || []).map((o) =>
                      h.tr.key(o.key).children(
                        h.td.class(`${TD} font-mono break-all`).children(o.key),
                        h.td.class(`${TD} font-mono whitespace-nowrap tabular-nums`).children(fmtBytes(o.size))
                      )
                    )
                  )
                )
          )
        ),
        h.section.class(CARD).children(
          h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Newest R2 Objects"),
          h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
            (storage?.newest || []).length === 0
              ? h.div.class("py-4 text-xs text-[var(--sp-text-muted)]").children("No objects in bucket.")
              : h.table.class("w-full border-collapse").children(
                  h.thead.children(h.tr.children(h.th.class(TH).children("Key"), h.th.class(TH).children("Uploaded"))),
                  h.tbody.children(
                    ...(storage?.newest || []).map((o) =>
                      h.tr.key(o.key).children(
                        h.td.class(`${TD} font-mono break-all`).children(o.key),
                        h.td.class(`${TD} font-mono whitespace-nowrap text-[var(--sp-text-muted)]`).children(fmtIso(o.uploaded))
                      )
                    )
                  )
                )
          )
        )
      )
    );

  const renderTelemetryTab = () => {
    const sqlRows = Array.isArray(analytics?.sqlRows) ? analytics.sqlRows : null;
    return h.div.class("flex flex-col gap-6").children(
      h.div.class("grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4").children(
        renderStatCard("Analytics Engine", analytics?.enabled ? "Writing" : "Disabled", `Dataset: ${analytics?.dataset || "spore_events"}`),
        renderStatCard("Query Source", analytics?.source || "isolate-ring", analytics?.bindingMode || "in-isolate ring"),
        renderStatCard("Arena & Tool Shed", `${arena?.totalRuns ?? 0} runs`, `${arena?.blocked ?? 0} blocked · ${arena?.escaped ?? 0} escaped · ${toolshed?.certifiedTools ?? 0} tools`)
      ),

      sqlRows && sqlRows.length > 0
        ? h.section.class(CARD).children(
            h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Live Analytics Engine SQL (Last 24h)"),
            h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
              h.table.class("w-full border-collapse").children(
                h.thead.children(
                  h.tr.children(
                    h.th.class(TH).children("Event"),
                    h.th.class(TH).children("Target"),
                    h.th.class(TH).children("Outcome"),
                    h.th.class(TH).children("Events"),
                    h.th.class(TH).children("Avg ms")
                  )
                ),
                h.tbody.children(
                  ...sqlRows.slice(0, 50).map((row, idx) =>
                    h.tr.key(String(idx)).children(
                      h.td.class(`${TD} font-mono`).children(String(row.event ?? "")),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-subtle)]`).children(String(row.target ?? "")),
                      h.td.class(`${TD} font-mono`).children(String(row.outcome ?? "")),
                      h.td.class(`${TD} font-mono tabular-nums`).children(String(row.events ?? 0)),
                      h.td.class(`${TD} font-mono tabular-nums`).children(String(row.avg_ms ?? 0))
                    )
                  )
                )
              )
            )
          )
        : h.div.class("sp-panel p-4 text-xs text-[var(--sp-text-subtle)]").children(
            "Live isolate ring is active below. To pull 24h/7d aggregated SQL rows directly into this panel, set Worker secrets ",
            h.code.class("font-mono text-[var(--sp-text)]").children("CF_ACCOUNT_ID"),
            " and ",
            h.code.class("font-mono text-[var(--sp-text)]").children("CF_ANALYTICS_API_TOKEN"),
            " (Account Analytics Read)."
          ),

      h.div.class("grid grid-cols-1 lg:grid-cols-2 gap-4").children(
        h.section.class(CARD).children(
          h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Isolate Event Counters"),
          eventEntries.length === 0
            ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No events buffered in this isolate yet.")
            : h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
                h.table.class("w-full border-collapse").children(
                  h.thead.children(
                    h.tr.children(
                      h.th.class(TH).children("Event"),
                      h.th.class(TH).children("Count"),
                      h.th.class(TH).children("Errors"),
                      h.th.class(TH).children("Avg ms")
                    )
                  ),
                  h.tbody.children(
                    ...eventEntries.map(([name, info]) =>
                      h.tr.key(name).children(
                        h.td.class(`${TD} font-mono`).children(name),
                        h.td.class(`${TD} font-mono tabular-nums`).children(String(info.count)),
                        h.td.class(`${TD} font-mono tabular-nums`).children(String(info.errors)),
                        h.td.class(`${TD} font-mono tabular-nums`).children(`${info.avgMs} ms`)
                      )
                    )
                  )
                )
              )
        ),

        h.section.class(CARD).children(
          h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Recent Live Events"),
          (analytics?.recent || []).length === 0
            ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No recent events in this isolate.")
            : h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
                h.table.class("w-full border-collapse").children(
                  h.thead.children(
                    h.tr.children(
                      h.th.class(TH).children("Time"),
                      h.th.class(TH).children("Event"),
                      h.th.class(TH).children("Target"),
                      h.th.class(TH).children("Outcome")
                    )
                  ),
                  h.tbody.children(
                    ...(analytics?.recent || []).slice(0, 20).map((ev, idx) =>
                      h.tr.key(`${ev.ts}-${idx}`).children(
                        h.td.class(`${TD} font-mono text-[var(--sp-text-muted)] whitespace-nowrap`).children(fmtTs(ev.ts)),
                        h.td.class(`${TD} font-mono`).children(ev.event),
                        h.td.class(`${TD} font-mono text-[var(--sp-text-subtle)] break-all`).children(ev.target || "—"),
                        h.td.class(`${TD} font-mono`).children(ev.outcome)
                      )
                    )
                  )
                )
              )
        )
      ),

      h.section.class(CARD).children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children("Analytics Engine SQL Queries"),
        h.div.class("flex flex-col gap-3").children(
          ...(analytics?.queries || []).map((q) =>
            h.div.key(q.id).class("border border-[var(--sp-hairline)] rounded-lg overflow-hidden").children(
              h.div.class("px-3 py-2 bg-[var(--sp-subtle)] flex items-center justify-between gap-2").children(
                h.span.class("text-xs font-medium text-[var(--sp-text)]").children(q.label),
                h.button
                  .attr("type", "button")
                  .on("click", opts.onCopy(`sql-${q.id}`, q.sql))
                  .class("text-[11px] font-mono text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer")
                  .children(st.copiedKey === `sql-${q.id}` ? "Copied" : "Copy SQL")
              ),
              h.pre.class("p-3 text-xs font-mono text-[var(--sp-text-subtle)] overflow-x-auto m-0").children(q.sql)
            )
          )
        )
      )
    );
  };

  const renderCommunityTab = () =>
    h.div.class("flex flex-col gap-6").children(
      h.section.class(CARD).children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(`BYO-CF spore-cells (${reg?.cells?.total ?? 0})`),
        (reg?.cells?.items || []).length === 0
          ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No user-owned spore-cell Workers registered yet.")
          : h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
              h.table.class("w-full border-collapse").children(
                h.thead.children(
                  h.tr.children(
                    h.th.class(TH).children("Owner"),
                    h.th.class(TH).children("Worker"),
                    h.th.class(TH).children("Bindings"),
                    h.th.class(TH).children("Updated")
                  )
                ),
                h.tbody.children(
                  ...(reg?.cells?.items || []).map((c) =>
                    h.tr.key(`${c.email}-${c.workerName}`).children(
                      h.td.class(`${TD} font-mono`).children(c.email),
                      h.td.class(`${TD} font-mono`).children(c.workerName),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-subtle)]`).children(c.bindings.join(", ") || "base"),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-muted)] whitespace-nowrap`).children(fmtIso(c.updatedAt))
                    )
                  )
                )
              )
            )
      ),

      h.section.class(CARD).children(
        h.h2.class("text-sm font-semibold text-[var(--sp-text)] m-0").children(`Community Profiles (${reg?.community?.profiles?.length ?? 0})`),
        (reg?.community?.profiles || []).length === 0
          ? h.div.class("text-xs text-[var(--sp-text-muted)]").children("No public profiles saved yet.")
          : h.div.class("overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5").children(
              h.table.class("w-full border-collapse").children(
                h.thead.children(
                  h.tr.children(
                    h.th.class(TH).children("Handle"),
                    h.th.class(TH).children("Display Name"),
                    h.th.class(TH).children("Email"),
                    h.th.class(TH).children("Updated")
                  )
                ),
                h.tbody.children(
                  ...(reg?.community?.profiles || []).map((pr) =>
                    h.tr.key(pr.handle).children(
                      h.td.class(`${TD} font-mono text-[var(--sp-accent)]`).children(`@${pr.handle}`),
                      h.td.class(TD).children(pr.displayName || "—"),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-subtle)]`).children(pr.email),
                      h.td.class(`${TD} font-mono text-[var(--sp-text-muted)] whitespace-nowrap`).children(fmtIso(pr.updatedAt))
                    )
                  )
                )
              )
            )
      )
    );

  return h.main.class("max-w-[1280px] mx-auto w-full px-5 sm:px-8 lg:px-10 py-8 sm:py-10 flex flex-col gap-6").children(
    h.header.class("flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--sp-hairline)]").children(
      h.div.class("flex flex-col gap-2 min-w-0").children(
        h.div.class("flex flex-wrap items-center gap-2").children(
          h.span.class("px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-line)]").children("READ-ONLY"),
          data?.access
            ? h.span.class("px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-subtle)] text-[var(--sp-text-muted)]").children(`${data.access.mode} · ${data.access.actor}`)
            : h.span.class("hidden").children(""),
          platform?.version
            ? h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(`v:${platform.version.slice(0, 12)}`)
            : h.span.class("hidden").children("")
        ),
        h.h1.class("text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--sp-text)] m-0").children("Spore Admin · Usage & Telemetry"),
        h.p.class("text-sm text-[var(--sp-text-subtle)] m-0").children(
          "Live read-only snapshot across Durable Object SQLite registry, R2 storage, Analytics Engine, Arena, Tool Shed, and Cloudflare bindings."
        )
      ),
      h.div.class("flex items-center gap-3 shrink-0").children(
        data?.generatedAt
          ? h.span.class("text-xs font-mono text-[var(--sp-text-muted)] hidden sm:inline").children(fmtIso(data.generatedAt))
          : h.span.class("hidden").children(""),
        h.button
          .id("admin-refresh-btn")
          .attr("type", "button")
          .attr("disabled", st.loading ? "true" : undefined)
          .on("click", opts.onRefresh())
          .class("sp-btn sp-btn-secondary")
          .children(st.loading ? "Refreshing..." : "Refresh")
      )
    ),

    h.nav.attr("aria-label", "Admin sections").class("flex flex-wrap gap-1.5").children(
      ...tabs.map((t) =>
        h.button
          .key(t.id)
          .attr("type", "button")
          .attr("data-admin-tab", t.id)
          .on("click", opts.onTab(t.id))
          .class(
            st.tab === t.id
              ? "px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
              : "px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] hover:bg-[var(--sp-subtle)] cursor-pointer"
          )
          .children(t.label)
      )
    ),

    st.error && !data
      ? h.div.class("sp-panel p-4 text-xs text-red-600 dark:text-red-400 font-mono").children(st.error)
      : st.loading && !data
        ? h.div.class("sp-panel p-8 text-sm text-[var(--sp-text-muted)] text-center").children("Loading live usage snapshot...")
        : st.tab === "boxes"
          ? renderBoxesTab()
          : st.tab === "storage"
            ? renderStorageTab()
            : st.tab === "telemetry"
              ? renderTelemetryTab()
              : st.tab === "community"
                ? renderCommunityTab()
                : renderOverviewTab(),

    siteFooter(h)
  );
}
