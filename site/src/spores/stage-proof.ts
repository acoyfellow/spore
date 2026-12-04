import type * as Html from "effect/ui/html/Html";

export interface ProofBundleView {
  readonly hash: string;
  readonly createdAt: string;
  readonly runtime: string;
  readonly box: string;
  readonly cmd: string;
  readonly code: number;
  readonly stdout: string;
  readonly inputHash: string;
  readonly outputHash: string;
  readonly signature: string;
  readonly wallMs: number;
  readonly shareUrl: string;
}

export interface ProofLabState {
  readonly preset: string;
  readonly running: boolean;
  readonly verifying: boolean;
  readonly error: string | null;
  readonly bundle: ProofBundleView | null;
  readonly verifyResult: {
    readonly ok: boolean;
    readonly verdict: string;
    readonly signatureValid: boolean;
    readonly bitIdentical: boolean;
    readonly rerunBox: string;
    readonly rerunWallMs: number;
  } | null;
}

export const INITIAL_PROOF_STATE: ProofLabState = {
  preset: "primes",
  running: false,
  verifying: false,
  error: null,
  bundle: null,
  verifyResult: null,
};

const PRESETS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "primes", label: "Prime Sieve (C / tcc)" },
  { id: "sqlite", label: "Ledger Audit (SQLite)" },
  { id: "qjs", label: "Fib(90) (QuickJS)" },
];

export function renderProofStage<M>(
  h: Html.H<M>,
  st: ProofLabState,
  opts: {
    onMint: (preset: string) => M;
    onVerify: (hash: string) => M;
  }
) {
  const b = st.bundle;
  const v = st.verifyResult;
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-2")
      .children(
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...PRESETS.map((pr) =>
            h.button
              .key(`pf-${pr.id}`)
              .attr("type", "button")
              .attr("disabled", st.running ? "true" : undefined)
              .class(
                st.preset === pr.id
                  ? "px-3 py-1.5 text-xs font-mono font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] cursor-pointer"
                  : "px-3 py-1.5 text-xs font-mono border border-[#cdd7c9] dark:border-[#1e3024] hover:border-[#16a34a] cursor-pointer"
              )
              .on("click", opts.onMint(pr.id))
              .children(pr.label)
          )
        ),
        h.button
          .id("btn-proof-mint")
          .attr("type", "button")
          .attr("disabled", st.running ? "true" : undefined)
          .class("px-4 py-1.5 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
          .on("click", opts.onMint(st.preset))
          .children(st.running ? "Running & Signing Proof…" : "Mint Verifiable Proof →")
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    b
      ? h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3 font-mono text-xs").children(
          h.div.class("flex flex-wrap items-center justify-between gap-2").children(
            h.div.class("flex items-center gap-2").children(
              h.span.class("px-2 py-0.5 text-[10px] font-bold bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]").children("SIGNED R2 PROOF"),
              h.a
                .attr("href", b.shareUrl)
                .class("underline text-[#15803d] dark:text-[#84ff4e]")
                .children(`/p/${b.hash}`)
            ),
            h.button
              .id("btn-proof-verify")
              .attr("type", "button")
              .attr("disabled", st.verifying ? "true" : undefined)
              .class("px-3 py-1.5 text-xs font-semibold border border-[#16a34a] text-[#15803d] dark:text-[#84ff4e] hover:bg-[#16a34a]/10 disabled:opacity-50 cursor-pointer")
              .on("click", opts.onVerify(b.hash))
              .children(st.verifying ? "Re-running in Fresh DO…" : "Re-run in Fresh DO & Diff →")
          ),
          h.pre.class("p-3 bg-[#070b08] text-[#84ff4e] text-[11px] overflow-x-auto m-0").children(
            b.stdout.trim() || "(no stdout)"
          ),
          h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] text-[#4e6154] dark:text-[#8aa391]").children(
            h.span.class("truncate").children(`inputHash:  ${b.inputHash}`),
            h.span.class("truncate").children(`outputHash: ${b.outputHash}`),
            h.span.class("truncate").children(`signature:  ${b.signature}`),
            h.span.children(`DO: ${b.box} · exit ${b.code} · ${b.wallMs}ms`)
          ),
          v
            ? h.div
                .class(
                  v.ok
                    ? "p-3 border border-[#16a34a]/50 bg-[#16a34a]/10 text-[#15803d] dark:text-[#84ff4e] flex flex-wrap items-center justify-between gap-2"
                    : "p-3 border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300"
                )
                .children(
                  h.span.class("font-bold").children(`${v.verdict} · signature=${v.signatureValid} · bitIdentical=${v.bitIdentical}`),
                  h.span.class("text-[11px]").children(`Verified in fresh DO ${v.rerunBox} (${v.rerunWallMs}ms)`)
                )
            : h.span.class("hidden").children("")
        )
      : h.div
          .class("border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]")
          .children("Run a deterministic workload in a fresh DO, sign its SHA-256 input+output proof into R2 (/p/<hash>), then spawn a second fresh DO to prove bit-for-bit reproducibility.")
  );
}
