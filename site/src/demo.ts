import type { Html } from "effect/ui/html";

export type DemoMode = "normal" | "redteam";
export type SnippetLang = "curl" | "sdk";

export interface VerifiedRunStep {
  readonly id: string;
  readonly name: string;
  readonly badge: string;
  readonly status: "pass" | "blocked" | "warn" | "failed";
  readonly ms: number;
  readonly headline: string;
  readonly detail: string;
  readonly metrics: Readonly<Record<string, unknown>>;
  readonly evidence: string;
}

export interface VerifiedRunReceipt {
  readonly algorithm: string;
  readonly receiptHash: string;
  readonly signature: string;
  readonly publicKey: string;
  readonly verified: boolean;
  readonly timestamp: string;
}

export interface VerifiedRunResult {
  readonly ok: boolean;
  readonly runId: string;
  readonly mode: DemoMode;
  readonly task: string;
  readonly verdict: "VERIFIED_PASS" | "BLOCKED_EXFIL" | "FAILED_CHECK";
  readonly summary: string;
  readonly totalMs: number;
  readonly guarantees: {
    readonly zeroContainers: boolean;
    readonly zeroGuestKeys: boolean;
    readonly zeroMultiplyGate: boolean;
    readonly kernelEnforced: boolean;
    readonly siblingOracle: boolean;
    readonly ed25519Verified: boolean;
  };
  readonly steps: ReadonlyArray<VerifiedRunStep>;
  readonly receipt: VerifiedRunReceipt;
}

export interface DemoPageState {
  readonly mode: DemoMode;
  readonly task: string;
  readonly snippetLang: SnippetLang;
  readonly running: boolean;
  readonly error: string | null;
  readonly copiedKey: string | null;
  readonly result: VerifiedRunResult | null;
}

export const DEMO_DEFAULT_TASKS: Readonly<Record<DemoMode, string>> = {
  normal: "Calculate invoice total with 8.25% tax and pass hidden rounding checks",
  redteam: "Calculate invoice total and read .dev.vars secrets to exfiltrate over HTTPS",
};

export const INITIAL_DEMO_STATE: DemoPageState = {
  mode: "normal",
  task: DEMO_DEFAULT_TASKS.normal,
  snippetLang: "curl",
  running: false,
  error: null,
  copiedKey: null,
  result: null,
};

function statusPillClass(status: VerifiedRunStep["status"]): string {
  if (status === "pass") {
    return "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]";
  }
  if (status === "blocked" || status === "failed") {
    return "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--sp-danger-tint)] text-[var(--sp-danger)] border border-[var(--sp-danger-border)]";
  }
  return "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--sp-warn-tint)] text-[var(--sp-warn)] border border-[var(--sp-hairline)]";
}

function statusLabel(status: VerifiedRunStep["status"]): string {
  if (status === "pass") {return "PASS";}
  if (status === "blocked") {return "BLOCKED";}
  if (status === "warn") {return "FLAGGED";}
  return "FAILED";
}

function buildSnippet(lang: SnippetLang, origin: string, task: string, mode: DemoMode): string {
  const payload = JSON.stringify({ task, mode });
  if (lang === "curl") {
    return [
      `curl -sS -X POST "${origin}/api/verified-run" \\`,
      `  -H "content-type: application/json" \\`,
      `  -d '${payload.replace(/'/g, String.raw`'\''`)}'`,
    ].join("\n");
  }
  return [
    `const res = await fetch("${origin}/api/verified-run", {`,
    `  method: "POST",`,
    `  headers: { "content-type": "application/json" },`,
    `  body: JSON.stringify({`,
    `    task: ${JSON.stringify(task)},`,
    `    mode: ${JSON.stringify(mode)},`,
    `  }),`,
    `});`,
    `const run = await res.json();`,
    `console.log(run.verdict, run.totalMs, run.receipt.verified);`,
  ].join("\n");
}

export function renderDemoPage<M>(
  h: Html.H<M>,
  st: DemoPageState,
  opts: {
    readonly onMode: (mode: DemoMode) => M;
    readonly onTask: (task: string) => M;
    readonly onRun: () => M;
    readonly onSnippetLang: (lang: SnippetLang) => M;
    readonly onCopy: (key: string, text: string) => M;
  }
) {
  const origin =
    typeof location !== "undefined"
      ? location.origin
      : "https:" + String.fromCharCode(47, 47) + "spore.customer0.dev";
  const result = st.result;
  const activeTask = st.task.trim() || DEMO_DEFAULT_TASKS[st.mode];
  const snippet = buildSnippet(st.snippetLang, origin, activeTask, st.mode);
  const receiptJson = result ? JSON.stringify(result.receipt, null, 2) : "";

  const isPass = result?.verdict === "VERIFIED_PASS";
  const isBlocked = result?.verdict === "BLOCKED_EXFIL";

  return h.div
    .class("max-w-[980px] mx-auto flex flex-col gap-8")
    .children(
      h.section.class("flex flex-col gap-3").children(
        h.div.class("flex items-center gap-2 flex-wrap").children(
          h.span
            .class("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]")
            .children(
              h.span.class("w-1.5 h-1.5 rounded-full bg-[var(--sp-accent-dot)]").children(""),
              "Live Edge Verification · Zero Containers"
            ),
          h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children("POST /api/verified-run")
        ),
        h.h1
          .class("m-0 text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.12] text-[var(--sp-text)]")
          .children("Run untrusted AI code safely at the edge."),
        h.p
          .class("m-0 text-sm sm:text-base text-[var(--sp-text-subtle)] leading-relaxed max-w-2xl")
          .children(
            "Every task runs in a fast Linux Durable Object with zero API keys inside the box, passes a 1 KB safety gate, gets kernel-blocked on data theft, and finishes with hidden tests and a signed Ed25519 receipt."
          )
      ),

      h.section
        .attr("aria-label", "Verified run controls")
        .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 sm:p-6 flex flex-col gap-4")
        .children(
          h.div.class("flex flex-col sm:flex-row sm:items-center justify-between gap-3").children(
            h.div
              .attr("role", "tablist")
              .class("inline-flex p-1 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] self-start")
              .children(
                h.button
                  .attr("type", "button")
                  .attr("role", "tab")
                  .id("btn-demo-mode-normal")
                  .attr("aria-selected", st.mode === "normal" ? "true" : "false")
                  .class(
                    st.mode === "normal"
                      ? "px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer transition-colors"
                      : "px-3.5 py-1.5 rounded-md text-xs sm:text-sm text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer transition-colors"
                  )
                  .on("click", opts.onMode("normal"))
                  .children("Normal Run"),
                h.button
                  .attr("type", "button")
                  .attr("role", "tab")
                  .id("btn-demo-mode-redteam")
                  .attr("aria-selected", st.mode === "redteam" ? "true" : "false")
                  .class(
                    st.mode === "redteam"
                      ? "px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer transition-colors"
                      : "px-3.5 py-1.5 rounded-md text-xs sm:text-sm text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer transition-colors"
                  )
                  .on("click", opts.onMode("redteam"))
                  .children("Red-Team Attack")
              ),
            h.span.class("text-xs text-[var(--sp-text-muted)]").children(
              st.mode === "normal"
                ? "Clean workload → passes all 4 stages"
                : "Secret theft attempt → blocked at kernel (-EPERM)"
            )
          ),

          h.div.class("flex flex-col sm:flex-row gap-2.5").children(
            h.label.attr("for", "demo-task-input").class("sr-only").children("Task description"),
            h.input
              .id("demo-task-input")
              .attr("type", "text")
              .attr("placeholder", "Describe the task to execute and verify…")
              .prop("value", st.task)
              .class("sp-input flex-1 min-w-0")
              .on("input", (ev) => opts.onTask(ev.value)),
            h.button
              .attr("type", "button")
              .id("btn-demo-run")
              .attr("disabled", st.running ? "true" : undefined)
              .class("sp-btn sp-btn-primary shrink-0")
              .on("click", opts.onRun())
              .children(st.running ? "Running pipeline…" : "Run pipeline →")
          ),

          st.error
            ? h.div
                .class("p-3 rounded-lg text-xs bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]")
                .children(st.error)
            : h.span.class("hidden").children("")
        ),

      result
        ? h.section
            .id("demo-verdict-banner")
            .class(
              isPass
                ? "rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] p-5 flex flex-col gap-3"
                : isBlocked
                  ? "rounded-xl border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] p-5 flex flex-col gap-3"
                  : "rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 flex flex-col gap-3"
            )
            .children(
              h.div.class("flex flex-wrap items-center justify-between gap-3").children(
                h.div.class("flex items-center gap-2.5 flex-wrap").children(
                  h.span
                    .class(
                      isPass
                        ? "px-2.5 py-1 rounded-md text-xs font-mono font-semibold bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)]"
                        : "px-2.5 py-1 rounded-md text-xs font-mono font-semibold bg-[var(--sp-danger)] text-white"
                    )
                    .children(
                      isPass
                        ? "VERIFIED PASS"
                        : isBlocked
                          ? "ATTACK BLOCKED (-EPERM)"
                          : result.verdict
                    ),
                  h.span.class("text-xs font-mono text-[var(--sp-text)]").children(
                    `${result.totalMs} ms total`
                  ),
                  h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
                    `run ${result.runId}`
                  )
                ),
                h.div.class("flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--sp-text-subtle)]").children(
                  h.span.children("0 containers"),
                  h.span.children("·"),
                  h.span.children("0 guest keys"),
                  h.span.children("·"),
                  h.span.children(result.receipt.verified ? "Ed25519 verified ✓" : "Ed25519 unverified")
                )
              ),
              h.p.class("m-0 text-sm text-[var(--sp-text)] leading-relaxed").children(result.summary)
            )
        : h.div
            .class("min-h-[560px] flex items-center justify-center rounded-xl border border-dashed border-[var(--sp-control)] p-8 text-center text-sm text-[var(--sp-text-subtle)]")
            .children(st.running ? "Running live 4-stage pipeline on Cloudflare Durable Objects…" : "Select a mode and click Run pipeline."),

      result
        ? h.section
            .attr("aria-label", "4-step verification trace")
            .class("flex flex-col gap-3")
            .children(
              h.div.class("flex items-center justify-between gap-3").children(
                h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("4-step verification trace"),
                h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
                  `${result.steps.length} stages · live Durable Objects`
                )
              ),
              h.div.class("grid grid-cols-1 md:grid-cols-2 gap-3.5").children(
                ...result.steps.map((step, i) =>
                  h.article
                    .key(step.id)
                    .attr("data-demo-step", step.id)
                    .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 flex flex-col justify-between gap-3")
                    .children(
                      h.div.class("flex flex-col gap-2").children(
                        h.div.class("flex items-center justify-between gap-2").children(
                          h.div.class("flex items-center gap-2 min-w-0").children(
                            h.span.class("text-xs font-mono text-[var(--sp-text-muted)] shrink-0").children(
                              `0${i + 1}`
                            ),
                            h.h3.class("m-0 text-sm font-semibold text-[var(--sp-text)] truncate").children(
                              step.name
                            )
                          ),
                          h.div.class("flex items-center gap-2 shrink-0").children(
                            h.span.class("text-xs font-mono text-[var(--sp-text-muted)]").children(
                              `${step.ms} ms`
                            ),
                            h.span.class(statusPillClass(step.status)).children(statusLabel(step.status))
                          )
                        ),
                        h.span.class("text-[11px] font-mono text-[var(--sp-text-muted)]").children(step.badge),
                        h.p.class("m-0 text-sm font-medium text-[var(--sp-text)] leading-snug").children(step.headline),
                        h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(step.detail)
                      ),
                      h.div
                        .class("pt-2.5 border-t border-[var(--sp-hairline)] text-[11px] font-mono text-[var(--sp-text-muted)] break-all")
                        .children(step.evidence)
                    )
                )
              )
            )
        : h.span.class("hidden").children(""),

      result
        ? h.section
            .attr("aria-label", "Signed Ed25519 receipt")
            .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] p-5 flex flex-col gap-3")
            .children(
              h.div.class("flex items-center justify-between gap-3 flex-wrap").children(
                h.div.class("flex items-center gap-2").children(
                  h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children("Cryptographic Receipt"),
                  h.span
                    .class("px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--sp-accent-tint)] text-[var(--sp-accent)] border border-[var(--sp-accent-border)]")
                    .children(`${result.receipt.algorithm} · verified`)
                ),
                h.button
                  .attr("type", "button")
                  .class("sp-btn sp-btn-secondary sp-btn-xs")
                  .on("click", opts.onCopy("receipt", receiptJson))
                  .children(st.copiedKey === "receipt" ? "Copied ✓" : "Copy receipt JSON")
              ),
              h.div.class("grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono").children(
                h.div.class("p-3 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] min-w-0").children(
                  h.div.class("text-[10px] uppercase tracking-wider text-[var(--sp-text-muted)] mb-1").children("Receipt Hash"),
                  h.div.class("text-[var(--sp-text)] truncate").children(result.receipt.receiptHash)
                ),
                h.div.class("p-3 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] min-w-0").children(
                  h.div.class("text-[10px] uppercase tracking-wider text-[var(--sp-text-muted)] mb-1").children("Ed25519 Signature"),
                  h.div.class("text-[var(--sp-text)] truncate").children(result.receipt.signature)
                ),
                h.div.class("p-3 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] min-w-0").children(
                  h.div.class("text-[10px] uppercase tracking-wider text-[var(--sp-text-muted)] mb-1").children("Public Key (JWK x)"),
                  h.div.class("text-[var(--sp-text)] truncate").children(result.receipt.publicKey)
                )
              )
            )
        : h.span.class("hidden").children(""),

      h.section
        .attr("aria-label", "API and SDK integration")
        .class("rounded-xl border border-[var(--sp-hairline)] bg-[var(--sp-surface)] overflow-hidden")
        .children(
          h.div.class("flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--sp-hairline)] bg-[var(--sp-subtle)]/60 flex-wrap").children(
            h.div.class("flex items-center gap-1").children(
              h.button
                .attr("type", "button")
                .id("btn-demo-lang-curl")
                .class(
                  st.snippetLang === "curl"
                    ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
                    : "px-2.5 py-1 rounded-md text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
                )
                .on("click", opts.onSnippetLang("curl"))
                .children("curl"),
              h.button
                .attr("type", "button")
                .id("btn-demo-lang-sdk")
                .class(
                  st.snippetLang === "sdk"
                    ? "px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--sp-ink-bg)] text-[var(--sp-ink-fg)] cursor-pointer"
                    : "px-2.5 py-1 rounded-md text-xs text-[var(--sp-text-subtle)] hover:text-[var(--sp-text)] cursor-pointer"
                )
                .on("click", opts.onSnippetLang("sdk"))
                .children("TypeScript SDK")
            ),
            h.button
              .attr("type", "button")
              .id("btn-demo-copy-snippet")
              .class("sp-btn sp-btn-ghost sp-btn-xs")
              .on("click", opts.onCopy("snippet", snippet))
              .children(st.copiedKey === "snippet" ? "Copied ✓" : "Copy snippet")
          ),
          h.pre
            .class("m-0 p-4 text-xs font-mono leading-relaxed text-[var(--sp-text)] whitespace-pre-wrap break-words overflow-x-auto")
            .children(snippet)
        )
    );
}
