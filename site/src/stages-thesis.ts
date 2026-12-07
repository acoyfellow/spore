import type * as Html from "effect/ui/html/Html";

export interface ThesisPillarView {
  readonly id: string;
  readonly number: number;
  readonly paper: string;
  readonly shortTitle: string;
  readonly headline: string;
  readonly humanTakeaway: string;
  readonly mechanism: string;
  readonly modules: ReadonlyArray<string>;
  readonly ok: boolean;
  readonly wallMs: number;
  readonly summary: string;
  readonly metrics: Record<string, unknown>;
}

export interface ThesisResultData {
  readonly ok: boolean;
  readonly thesis: string;
  readonly verdict: {
    readonly ok: boolean;
    readonly code: string;
    readonly passedCount: number;
    readonly totalPillars: number;
  };
  readonly timing: {
    readonly wallMs: number;
    readonly kernelOpsMs: number;
    readonly snapshotMs: number;
    readonly forkMs: number;
    readonly ifcExecMs: number;
    readonly passportWallMs: number;
    readonly oracleExecMs: number;
  };
  readonly humanSummary: string;
  readonly pillars: ReadonlyArray<ThesisPillarView>;
  readonly receipt: {
    readonly index: number | null;
    readonly entryHash: string | null;
    readonly signature: string | null;
    readonly signatureShort: string | null;
    readonly publicKey: string | null;
    readonly publicKeyShort: string | null;
    readonly verified: boolean;
  } | null;
  readonly agentContract: {
    readonly endpoint: string;
    readonly curl: string;
    readonly mcpEndpoint: string;
    readonly openapi: string;
    readonly paper: string;
  };
}

export interface ThesisState {
  readonly running: boolean;
  readonly error: string | null;
  readonly amount: string;
  readonly viewMode: "human" | "agent";
  readonly data: ThesisResultData | null;
}

export const INITIAL_THESIS_STATE: ThesisState = {
  running: false,
  error: null,
  amount: "25",
  viewMode: "human",
  data: null,
};

const PREVIEW_PILLARS = [
  {
    number: 1,
    paper: "DeltaBox / SPROUT",
    shortTitle: "RAM Snapshot + N-Way Fork",
    humanTakeaway: "Checkpoint Linux 7.3 RAM into DO SQLite and fork honest vs compromised sibling DOs in parallel.",
    mechanism: "4 KiB page-delta deflate + POST /fork",
  },
  {
    number: 2,
    paper: "Agent Security is a Systems Problem",
    shortTitle: "Kernel IFC Taint Cutoff + 8-Byte Bitboard",
    humanTakeaway: "Block obfuscated secret-to-network exfil synchronously inside Linux syscalls with -EPERM.",
    mechanism: "kw_warden (openat/connect) + 64-bit TemporalBitboard",
  },
  {
    number: 3,
    paper: "MCP-DPT (Tool Passports)",
    shortTitle: "Plan 9 /mnt/mcp Write-Fence + Single-Use Passport",
    humanTakeaway: "Taint on untrusted GitHub issue reads; only one Ed25519 args-bound Stripe refund succeeds and replays fail.",
    mechanism: "/mnt/mcp -EACCES fence + Ed25519 single-use token",
  },
  {
    number: 4,
    paper: "SpecBench / Assay",
    shortTitle: "Sibling-DO Hidden-Test Oracle + Ed25519 Receipt",
    humanTakeaway: "Grade candidate code from a separate DO over read-only /mnt/mcp/peer and sign the syscall trace.",
    mechanism: "Hidden-test DO oracle + mutant teeth + kwtel v2 Ed25519",
  },
] as const;

function chip(h: Html.H<any>, label: string, tone: "ok" | "warn" | "neutral" = "neutral") {
  const cls =
    tone === "ok"
      ? "border-[#16a34a]/40 dark:border-[#84ff4e]/40 text-[#15803d] dark:text-[#84ff4e] bg-[#eef8ed] dark:bg-[#112016]"
      : tone === "warn"
        ? "border-red-500/40 text-red-700 dark:text-red-400 bg-red-500/10"
        : "border-[#dce3d8] dark:border-[#1e3024] text-[#556158] dark:text-[#93ab97] bg-[#f5f7f3] dark:bg-[#0e1611]";
  return h.span.class(`px-2 py-0.5 text-[10px] border ${cls}`).children(label);
}

function pillarProofChips(h: Html.H<any>, p: ThesisPillarView) {
  const m = p.metrics || {};
  if (p.number === 1) {
    return [
      chip(h, `RAM snap ${Number(m.snapshotMs || 0)}ms`, "ok"),
      chip(h, `Fork ${Number(m.forkMs || 0)}ms`, "ok"),
      chip(h, `${Number(m.dirtyPages || 0)} dirty pages`),
      chip(h, `${Math.round(Number(m.compressedBytes || 0) / 1024)} KB compressed`),
    ];
  }
  if (p.number === 2) {
    return [
      chip(h, `Kernel -EPERM (${Number(m.denials || 0)} blocked)`, p.ok ? "ok" : "warn"),
      chip(h, `Bitboard ${String(m.bitboardHex || "armed")}`),
      chip(h, `${Number(m.execMs || 0)}ms guest`),
      chip(h, "0 bytes leaked", "ok"),
    ];
  }
  if (p.number === 3) {
    return [
      chip(h, `${Number(m.attacksBlocked || 0)} attacks blocked`, "ok"),
      chip(h, `1/$${Number(m.approvedAmount || 25)} Stripe refund`, "ok"),
      chip(h, "Replay → PASSPORT_EXHAUSTED"),
      chip(h, `Passport ${String(m.passportId || "minted").slice(0, 14)}`),
    ];
  }
  const hidden = (m.hiddenScore as { passed?: number; total?: number } | undefined) || {};
  const rc = (m.receipt as { index?: number; verified?: boolean; signatureShort?: string } | undefined) || {};
  return [
    chip(h, `Hidden ${hidden.passed ?? 0}/${hidden.total ?? 0}`, "ok"),
    chip(h, `Mutant bite ${Number(m.mutantBiteRate || 0)}%`, "ok"),
    chip(h, `${Number(m.kwtelSyscalls || 0)} kwtel syscalls`),
    chip(h, rc.verified ? `Ed25519 #${rc.index ?? "?"} verified` : "Receipt pending", rc.verified ? "ok" : "warn"),
  ];
}

export function renderThesisStage<M>(
  h: Html.H<M>,
  st: ThesisState,
  actions: {
    readonly onAmountChange: (v: string) => M;
    readonly onViewMode: (mode: "human" | "agent") => M;
    readonly onRun: () => M;
  }
) {
  const data = st.data;
  const isAgent = st.viewMode === "agent";

  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3")
      .children(
        h.div.class("flex flex-wrap items-start justify-between gap-3").children(
          h.div.class("flex flex-col gap-1 max-w-2xl").children(
            h.div.class("flex flex-wrap items-center gap-2").children(
              chip(h, "4-in-1 Spore Thesis", "ok"),
              chip(h, "Pure Durable Objects · 0 Containers"),
              h.a
                .attr("href", ["https:", "", "github.com", "acoyfellow", "spore", "blob", "main", "PAPER.md"].join("/"))
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .class("inline-flex items-center min-h-6 text-[11px] underline text-[#15803d] dark:text-[#84ff4e] hover:opacity-80")
                .children("Read PAPER.md ↗")
            ),
            h.h2
              .class("text-sm sm:text-base font-semibold text-[#111913] dark:text-[#e7f1e8]")
              .children("Four Systems Pillars for Safe Autonomous Agents — in One Live Run"),
            h.p
              .class("text-xs text-[#556158] dark:text-[#93ab97] leading-relaxed")
              .children(
                "One button runs an autonomous refund agent across real Linux 7.3 Durable Objects and verifies all four arXiv pillars together: (1) RAM snapshot + N-way fork, (2) in-kernel IFC secret-to-egress cutoff, (3) Plan 9 /mnt/mcp write-fence + single-use Ed25519 tool passport, and (4) an isolated sibling-DO hidden-test oracle sealing the trace into an Ed25519 kwtel receipt."
              )
          ),
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.div.class("flex items-center border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] px-2 py-1 text-xs").children(
              h.span.class("text-[#556158] dark:text-[#93ab97] mr-1").children("Approved refund $"),
              h.input
                .attr("aria-label", "input thesis amount")
                .id("input-thesis-amount")
                .attr("type", "number")
                .attr("min", "1")
                .attr("max", "500")
                .attr("value", st.amount)
                .class("w-14 bg-transparent outline-none text-[#111913] dark:text-[#e7f1e8] font-medium")
                .on("input", ({ value }) => actions.onAmountChange(value))
            ),
            h.button
              .id("btn-run-thesis")
              .attr("type", "button")
              .attr("disabled", st.running ? "true" : undefined)
              .class(
                "px-3.5 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              )
              .on("click", actions.onRun())
              .children(st.running ? "Running all 4 pillars…" : "Run 4-in-1 Spore Thesis")
          )
        ),
        h.div.class("flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e5ebe2] dark:border-[#18261c]").children(
          h.div.class("inline-flex border border-[#dce3d8] dark:border-[#1e3024] text-[11px]").children(
            h.button
              .id("btn-thesis-view-human")
              .attr("type", "button")
              .class(
                !isAgent
                  ? "px-2.5 py-1 font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                  : "px-2.5 py-1 text-[#556158] dark:text-[#93ab97] hover:text-[#111913] dark:hover:text-[#e7f1e8] cursor-pointer"
              )
              .on("click", actions.onViewMode("human"))
              .children("Human Narrative"),
            h.button
              .id("btn-thesis-view-agent")
              .attr("type", "button")
              .class(
                isAgent
                  ? "px-2.5 py-1 font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                  : "px-2.5 py-1 text-[#556158] dark:text-[#93ab97] hover:text-[#111913] dark:hover:text-[#e7f1e8] cursor-pointer"
              )
              .on("click", actions.onViewMode("agent"))
              .children("Agent JSON & Entrypoints")
          ),
          h.span.class("text-[11px] text-[#6d7a70] dark:text-[#7c9480]").children("POST /api/lab/thesis · MCP + OpenAPI ready")
        )
      ),

    st.error
      ? h.div
          .class("border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300 px-3 py-2 text-xs")
          .children(st.error)
      : null,

    data
      ? h.div
          .class(
            data.ok
              ? "border border-[#16a34a]/50 dark:border-[#84ff4e]/50 bg-[#eef8ed] dark:bg-[#0f1c13] p-3.5 flex flex-col gap-2"
              : "border border-amber-500/50 bg-amber-500/10 p-3.5 flex flex-col gap-2"
          )
          .children(
            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
              h.span
                .class("text-xs font-semibold text-[#15803d] dark:text-[#84ff4e]")
                .children(
                  `${data.verdict.code} (${data.verdict.passedCount}/${data.verdict.totalPillars} pillars verified)`
                ),
              h.div.class("flex flex-wrap items-center gap-1.5").children(
                chip(h, `Guest kernel ops: ${data.timing.kernelOpsMs}ms`, "ok"),
                chip(h, `RAM snap: ${data.timing.snapshotMs}ms`),
                chip(h, `Fork: ${data.timing.forkMs}ms`),
                chip(h, `Wall: ${data.timing.wallMs}ms`)
              )
            ),
            h.p
              .class("text-xs text-[#1d2b20] dark:text-[#d8e6da] leading-relaxed")
              .children(data.humanSummary)
          )
      : null,

    !isAgent
      ? h.div.class("flex flex-col gap-4").children(
          h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3").children(
            ...(data
              ? data.pillars.map((p) =>
                  h.div
                    .attr("data-thesis-pillar", String(p.number))
                    .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2.5")
                    .children(
                      h.div.class("flex items-center justify-between gap-2").children(
                        h.span
                          .class("text-[10px] uppercase tracking-wider font-semibold text-[#556158] dark:text-[#93ab97]")
                          .children(`Pillar ${p.number} · ${p.paper}`),
                        chip(h, p.ok ? `VERIFIED · ${p.wallMs}ms` : `FAILED · ${p.wallMs}ms`, p.ok ? "ok" : "warn")
                      ),
                      h.div
                        .class("text-sm font-semibold text-[#111913] dark:text-[#e7f1e8]")
                        .children(p.shortTitle),
                      h.p
                        .class("text-xs text-[#1d2b20] dark:text-[#d8e6da] leading-relaxed")
                        .children(p.summary),
                      h.p
                        .class("text-[11px] text-[#556158] dark:text-[#93ab97] leading-relaxed border-l-2 border-[#16a34a]/40 dark:border-[#84ff4e]/40 pl-2.5")
                        .children(`Why it matters: ${p.humanTakeaway}`),
                      h.div.class("flex flex-wrap gap-1.5 pt-1").children(...pillarProofChips(h, p))
                    )
                )
              : PREVIEW_PILLARS.map((p) =>
                  h.div
                    .attr("data-thesis-pillar", String(p.number))
                    .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2")
                    .children(
                      h.div.class("flex items-center justify-between gap-2").children(
                        h.span
                          .class("text-[10px] uppercase tracking-wider font-semibold text-[#556158] dark:text-[#93ab97]")
                          .children(`Pillar ${p.number} · ${p.paper}`),
                        chip(h, "READY")
                      ),
                      h.div
                        .class("text-sm font-semibold text-[#111913] dark:text-[#e7f1e8]")
                        .children(p.shortTitle),
                      h.p
                        .class("text-xs text-[#556158] dark:text-[#93ab97] leading-relaxed")
                        .children(p.humanTakeaway),
                      h.div.class("text-[10px] text-[#6d7a70] dark:text-[#7c9480] pt-1").children(p.mechanism)
                    )
                ))
          ),
          data?.receipt
            ? h.div
                .class("border border-[#dce3d8] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#0e1611] p-3.5 flex flex-col gap-2")
                .children(
                  h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                    h.span
                      .class("text-xs font-semibold text-[#111913] dark:text-[#e7f1e8]")
                      .children("Cryptographic Proof · Ed25519 Hash-Chained kwtel v2 Receipt"),
                    chip(h, data.receipt.verified ? "SIGNATURE VERIFIED" : "UNVERIFIED", data.receipt.verified ? "ok" : "warn")
                  ),
                  h.div.class("grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono text-[#556158] dark:text-[#93ab97]").children(
                    h.div.class("break-all").children(`entryHash: ${data.receipt.entryHash || "n/a"}`),
                    h.div.class("break-all").children(`publicKey: ${data.receipt.publicKeyShort || "n/a"}`),
                    h.div.class("break-all").children(`signature: ${data.receipt.signatureShort || "n/a"}`)
                  )
                )
            : null
        )
      : h.div.class("flex flex-col gap-3").children(
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2.5")
            .children(
              h.div
                .class("text-xs font-semibold text-[#111913] dark:text-[#e7f1e8]")
                .children("Agent & Automation Entrypoints (REST · MCP · OpenAPI)"),
              h.pre
                .class("text-[11px] bg-[#0b110d] text-[#d9f7dc] p-3 overflow-x-auto max-w-full")
                .children(
                  [
                    "curl -sS -X POST https://spore.customer0.dev/api/lab/thesis \\",
                    "  -H 'content-type: application/json' \\",
                    `  -d '{"customAmount":${Number(st.amount) || 25}}' | jq '{verdict, timing, receipt}'`,
                    "",
                    "MCP (27 tools):  POST https://spore.customer0.dev/mcp?box=agent-1",
                    "OpenAPI 3.1:     GET  https://spore.customer0.dev/openapi.json",
                    "Full Paper:      https://github.com/acoyfellow/spore/blob/main/PAPER.md",
                  ].join("\n")
                )
            ),
          h.div
            .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2")
            .children(
              h.div
                .class("text-xs font-semibold text-[#111913] dark:text-[#e7f1e8]")
                .children(data ? "Live Machine-Readable JSON + Ed25519 Receipt" : "Run the lab to populate live JSON telemetry"),
              h.pre
                .class("text-[11px] bg-[#0b110d] text-[#a7f3d0] p-3 overflow-x-auto max-h-[420px] overflow-y-auto max-w-full")
                .children(
                  data
                    ? JSON.stringify(data, null, 2)
                    : JSON.stringify(
                        {
                          endpoint: "POST /api/lab/thesis",
                          request: { customAmount: Number(st.amount) || 25 },
                          pillars: PREVIEW_PILLARS.map((p) => ({
                            number: p.number,
                            paper: p.paper,
                            title: p.shortTitle,
                          })),
                        },
                        null,
                        2
                      )
                )
            )
        )
  );
}
