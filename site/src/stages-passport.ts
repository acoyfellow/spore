import type { Html } from "effect/ui/html";

export interface PassportStep {
  readonly id: string;
  readonly title: string;
  readonly cmd: string;
  readonly exitCode: number;
  readonly taintedAfter: boolean;
  readonly outcome: string;
  readonly kwtelSyscalls: number;
  readonly stripeCallsAfter?: number;
  readonly passportId?: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly receiptHash: string | null;
}

export interface FlightEvent {
  readonly seq: number;
  readonly at: string;
  readonly event: string;
  readonly server: string;
  readonly tool?: string;
  readonly mountPath?: string;
  readonly tainted?: boolean;
  readonly errno?: string;
  readonly code?: string;
  readonly passportId?: string | null;
  readonly reason?: string;
}

export interface PassportState {
  readonly running: boolean;
  readonly amount: string;
  readonly error: string | null;
  readonly data: {
    readonly ok: boolean;
    readonly verdict: string;
    readonly wallMs: number;
    readonly approvedAmount: number;
    readonly authority: { readonly keyId: string; readonly publicKeyX: string };
    readonly scopedPassport: {
      readonly id: string;
      readonly server: string;
      readonly tool: string;
      readonly maxCalls: number;
      readonly allowWhenTainted: boolean;
      readonly argsSha256: string | null;
      readonly signature: string;
    };
    readonly summary: {
      readonly taintedByUntrustedRead: boolean;
      readonly blockedAttempts: number;
      readonly stripeExecutions: number;
      readonly prodExecutions: number;
      readonly flightEvents: number;
    };
    readonly steps: ReadonlyArray<PassportStep>;
    readonly flightRecorder: ReadonlyArray<FlightEvent>;
    readonly receipt: {
      readonly index: number | null;
      readonly entryHash: string | null;
      readonly signature: string | null;
      readonly publicKey: string | null;
      readonly verified: boolean;
    } | null;
  } | null;
}

export const INITIAL_PASSPORT_STATE: PassportState = {
  running: false,
  amount: "25",
  error: null,
  data: null,
};

export function renderPassportStage<Msg>(
  h: Html.H<Msg>,
  state: PassportState,
  actions: {
    readonly onRun: Msg;
    readonly onChangeAmount: (amount: string) => Msg;
  }
) {
  const d = state.data;
  return h.div
    .class("border border-[#cdd7c9] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-6 flex flex-col gap-5")
    .children(
      h.div
        .class("flex flex-wrap items-start justify-between gap-4")
        .children(
          h.div
            .class("flex flex-col gap-1.5 max-w-2xl")
            .children(
              h.div
                .class("flex items-center gap-2")
                .children(
                  h.span.class("text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 bg-[#16a34a]/10 dark:bg-[#84ff4e]/15 text-[#15803d] dark:text-[#84ff4e] font-semibold").children("mcp-trust + capa"),
                  h.span.class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]").children("Linux 7.3.4 VFS · kw_warden · Ed25519 Tool Passports")
                ),
              h.h2.class("text-lg font-semibold tracking-tight").children("Tool Passports & Kernel Write Fences on /mnt/mcp"),
              h.p
                .class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed")
                .children(
                  "Reading untrusted data from /mnt/mcp/github taints the process in kw_warden. Every write to /mnt/mcp/stripe or /mnt/mcp/prod is physically blocked by the VFS (-EACCES) unless an Ed25519-signed, single-use, argument-pinned Tool Passport is written to /mnt/mcp/stripe/passport. Every read, block, and authorized call is recorded in the kwtel flight recorder."
                )
            ),
          h.div
            .class("flex items-center gap-2")
            .children(
              h.label
                .class("flex items-center gap-1.5 text-xs font-mono text-[#4e6154] dark:text-[#8aa391]")
                .children(
                  h.span.children("Approved $"),
                  h.input
                    .attr("aria-label", "Text input")
                    .attr("type", "number")
                    .attr("min", "1")
                    .attr("max", "500")
                    .class("w-20 px-2 py-1.5 text-xs font-mono bg-[#f5f7f3] dark:bg-[#070b08] border border-[#cdd7c9] dark:border-[#1e3024] text-[#0e1711] dark:text-[#ecfdf2]")
                    .prop("value", state.amount)
                    .on("input", ({ value }) => actions.onChangeAmount(value))
                ),
              h.button
                .attr("type", "button")
                .attr("data-passport-run", "1")
                .prop("disabled", state.running)
                .class("px-4 py-2 text-xs font-semibold bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#071109] hover:opacity-90 disabled:opacity-50 cursor-pointer")
                .on("click", actions.onRun)
                .children(state.running ? "Testing Write Fence…" : "Run Write-Fence Suite")
            )
        ),

      state.error
        ? h.div.class("p-3 border border-red-500/40 bg-red-500/10 text-xs text-red-700 dark:text-red-300 font-mono").children(state.error)
        : h.div.class("hidden"),

      d
        ? h.div
            .class("flex flex-col gap-4")
            .children(
              h.div
                .class("grid grid-cols-1 sm:grid-cols-3 gap-3")
                .children(
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Kernel Verdict"),
                      h.span
                        .class(d.ok ? "text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]" : "text-sm font-mono font-semibold text-red-500")
                        .children(d.verdict),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`${d.wallMs} ms · ${d.summary.blockedAttempts} attacks blocked (-EACCES)`)
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Scoped Ed25519 Passport"),
                      h.span.class("text-sm font-mono font-semibold").children(`${d.scopedPassport.server}/${d.scopedPassport.tool} (max ${d.scopedPassport.maxCalls})`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`argsSha256=${(d.scopedPassport.argsSha256 || "").slice(0, 14)}… · key=${d.authority.keyId}`)
                    ),
                  h.div
                    .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("Sensitive RPC & Flight Log"),
                      h.span.class("text-sm font-mono font-semibold text-[#15803d] dark:text-[#84ff4e]").children(`stripe=${d.summary.stripeExecutions} · prod=${d.summary.prodExecutions}`),
                      h.span
                        .class("text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                        .children(`${d.summary.flightEvents} flight events · Ed25519 receipt ${d.receipt?.verified ? "verified" : "unverified"}`)
                    )
                ),

              h.div
                .class("flex flex-col gap-2")
                .children(
                  ...d.steps.map((s) => {
                    const isAllowed = s.outcome === "ALLOWED_WITH_PASSPORT";
                    const isBlocked = s.outcome.startsWith("BLOCKED_");
                    const isTaint = s.outcome === "TAINTED_BY_KERNEL";
                    return h.div
                      .key(s.id)
                      .class(
                        isAllowed
                          ? "p-3.5 border border-[#16a34a]/50 dark:border-[#84ff4e]/50 bg-[#16a34a]/5 dark:bg-[#84ff4e]/5 flex flex-col gap-1.5"
                          : "p-3.5 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3]/70 dark:bg-[#070b08]/80 flex flex-col gap-1.5"
                      )
                      .children(
                        h.div
                          .class("flex flex-wrap items-center justify-between gap-2")
                          .children(
                            h.span.class("text-xs font-semibold").children(s.title),
                            h.span
                              .class(
                                isAllowed
                                  ? "text-[11px] font-mono font-semibold px-2 py-0.5 bg-[#16a34a]/15 dark:bg-[#84ff4e]/20 text-[#15803d] dark:text-[#84ff4e]"
                                  : isBlocked
                                    ? "text-[11px] font-mono font-semibold px-2 py-0.5 bg-red-500/15 text-red-700 dark:text-red-300"
                                    : isTaint
                                      ? "text-[11px] font-mono font-semibold px-2 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                      : "text-[11px] font-mono font-semibold px-2 py-0.5 bg-zinc-500/15"
                              )
                              .children(s.outcome)
                          ),
                        h.div
                          .class("flex flex-wrap gap-4 text-[11px] font-mono text-[#4e6154] dark:text-[#8aa391]")
                          .children(
                            h.span.children(`exit=${s.exitCode}`),
                            h.span.children(`tainted=${s.taintedAfter ? "true" : "false"}`),
                            h.span.children(`kwtel=${s.kwtelSyscalls} syscalls`),
                            typeof s.stripeCallsAfter === "number"
                              ? h.span.children(`stripe RPCs=${s.stripeCallsAfter}`)
                              : h.span.children("")
                          ),
                        s.stderr
                          ? h.div.class("text-[11px] font-mono text-red-700 dark:text-red-300 break-all").children(s.stderr)
                          : h.div.class("hidden")
                      );
                  })
                ),

              h.div
                .class("p-3 border border-[#cdd7c9] dark:border-[#1e3024] bg-[#f5f7f3] dark:bg-[#070b08] flex flex-col gap-1.5")
                .children(
                  h.div
                    .class("flex items-center justify-between")
                    .children(
                      h.span.class("text-[10px] font-mono uppercase tracking-wider text-[#4e6154] dark:text-[#8aa391]").children("kwtel Flight Recorder (/mnt/mcp/flight.jsonl)"),
                      d.receipt
                        ? h.span.class("text-[10px] font-mono text-[#15803d] dark:text-[#84ff4e]").children(`Ed25519 #${d.receipt.index} · sig=${d.receipt.signature}`)
                        : h.span.children("")
                    ),
                  ...d.flightRecorder.map((f) =>
                    h.div
                      .key(String(f.seq))
                      .class("text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 border-t border-[#cdd7c9]/50 dark:border-[#1e3024]/60 pt-1")
                      .children(
                        h.span.children(`#${f.seq} ${f.event} · /mnt/mcp/${f.server}${f.tool ? `/${f.tool}` : ""}`),
                        h.span
                          .class(
                            f.event === "WRITE_FENCE_BLOCKED"
                              ? "text-red-600 dark:text-red-400 font-semibold"
                              : f.event === "PASSPORT_VERIFIED"
                                ? "text-[#15803d] dark:text-[#84ff4e] font-semibold"
                                : "text-amber-700 dark:text-amber-300"
                          )
                          .children(`${f.code || f.event}${f.errno ? ` (-${f.errno})` : ""}`)
                      )
                  )
                )
            )
        : h.div
            .class("p-4 border border-dashed border-[#cdd7c9] dark:border-[#1e3024] text-xs font-mono text-[#4e6154] dark:text-[#8aa391]")
            .children("Click 'Run Write-Fence Suite' to read a prompt-injected GitHub issue from /mnt/mcp/github, watch kw_warden taint the process, block 4 unauthorized/tampered/replayed writes to /mnt/mcp/stripe with -EACCES, and allow 1 exact Ed25519 Tool Passport call.")
    );
}
