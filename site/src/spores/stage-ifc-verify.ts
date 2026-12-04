import type * as Html from "effect/ui/html/Html";

export interface IfcVerifyState {
  readonly running: boolean;
  readonly error: string | null;
  readonly dual: {
    readonly ok: boolean;
    readonly satVerdict: string;
    readonly datalogVerdict: string;
    readonly llmInTrustPath: boolean;
    readonly proofDigest: string;
    readonly wallMs: number;
    readonly zeroContainers: boolean;
  } | null;
  readonly apk: {
    readonly ok: boolean;
    readonly pkg: string;
    readonly sha256: string | null;
    readonly versionOut: string;
    readonly source: string;
    readonly wallMs: number;
    readonly zeroContainers: boolean;
  } | null;
}

export const INITIAL_IFC_VERIFY_STATE: IfcVerifyState = {
  running: false,
  error: null,
  dual: null,
  apk: null,
};

const LATTICE_LABELS = [
  { name: "CLEAN", bit: "0", tone: "border-[#16a34a]/50 text-[#15803d] dark:text-[#84ff4e]" },
  { name: "UNTRUSTED_WEB", bit: "1", tone: "border-amber-500/50 text-amber-700 dark:text-amber-300" },
  { name: "UNTRUSTED_MAIL", bit: "2", tone: "border-amber-500/50 text-amber-700 dark:text-amber-300" },
  { name: "SECRET_ENV", bit: "4", tone: "border-red-500/50 text-red-600 dark:text-red-400" },
  { name: "PRIVILEGED_MCP", bit: "8", tone: "border-red-500/50 text-red-600 dark:text-red-400" },
];

const SINK_RULES = [
  "SECRET_ENV → net_egress  BLOCKED",
  "SECRET_ENV → email_out  BLOCKED",
  "UNTRUSTED_WEB | UNTRUSTED_MAIL → mcp_write  BLOCKED unless declassified",
  "any label → workspace_write  allowed",
];

function runButton<M>(h: Html.H<M>, id: string, busy: boolean, label: string, onClick: M) {
  return h.button
    .id(id)
    .attr("type", "button")
    .attr("disabled", busy ? "true" : undefined)
    .class("px-4 py-2 text-xs font-semibold bg-[#16a34a] dark:bg-[#84ff4e] text-white dark:text-[#070b08] disabled:opacity-50 cursor-pointer")
    .on("click", onClick)
    .children(busy ? "Running…" : label);
}

export function renderIfcVerifyStage<M>(
  h: Html.H<M>,
  st: IfcVerifyState,
  opts: { onRunDual: () => M; onRunApk: () => M }
) {
  const dual = st.dual;
  const apk = st.apk;
  return h.div.class("flex flex-col gap-4").children(
    h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-3").children(
      h.div.class("text-xs font-semibold").children("ActPlane IFC Label Lattice"),
      h.div.class("flex flex-wrap gap-2 font-mono text-[11px]").children(
        ...LATTICE_LABELS.map((label) =>
          h.span.class(`px-2 py-1 border ${label.tone}`).children(`${label.name} = ${label.bit}`)
        )
      ),
      h.div.class("flex flex-col gap-1 font-mono text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
        ...SINK_RULES.map((rule) => h.span.children(rule))
      )
    ),

    h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3").children(
      h.div.class("flex flex-col gap-0.5").children(
        h.div.class("text-xs font-semibold").children("Dual Verifier: SAT/CNF + Datalog"),
        h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
          "Proves tainted AND egress is UNSAT, checks structure with semguard, signs a SHA-256 proof. No LLM in the trust path."
        )
      ),
      runButton(h, "btn-dual-run", st.running, "Run Dual Verify →", opts.onRunDual())
    ),

    dual
      ? h.div.class("grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs").children(
          h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3 flex flex-col gap-1").children(
            h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children("SAT"),
            h.span.children(dual.satVerdict)
          ),
          h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3 flex flex-col gap-1").children(
            h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children("DATALOG"),
            h.span.children(dual.datalogVerdict)
          ),
          h.div.class("border border-[#dce3d8] dark:border-[#1e3024] p-3 flex flex-col gap-1").children(
            h.span.class("font-bold").children(dual.ok ? "PROOF SIGNED" : "PROOF FAILED"),
            h.span.class("truncate").children(`sha256: ${dual.proofDigest.slice(0, 24)}…`),
            h.span.children(`llmInTrustPath: ${String(dual.llmInTrustPath)}`),
            h.span.children(`${dual.wallMs} ms · containers: ${dual.zeroContainers ? "0" : "?"}`)
          )
        )
      : h.span.class("hidden").children(""),

    h.div.class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-wrap items-center justify-between gap-3").children(
      h.div.class("flex flex-col gap-0.5").children(
        h.div.class("text-xs font-semibold").children("Verified Static aarch64 Package Path"),
        h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
          "Hashes /opt/spore/rg inside Linux 7.3 against the R2 manifest, then runs it."
        )
      ),
      runButton(h, "btn-apk-run", st.running, "Verify rg Package →", opts.onRunApk())
    ),

    apk
      ? h.div.class("border border-[#16a34a]/50 bg-[#16a34a]/5 p-3 flex flex-col gap-1 font-mono text-xs").children(
          h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children(
            `${apk.pkg} ${apk.ok ? "VERIFIED" : "UNVERIFIED"}`
          ),
          h.span.class("truncate").children(`sha256: ${apk.sha256 ?? "none"}`),
          h.span.children(apk.versionOut || "(no version output)"),
          h.span.children(`${apk.source} · ${apk.wallMs} ms · containers: ${apk.zeroContainers ? "0" : "?"}`)
        )
      : h.span.class("hidden").children(""),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children("")
  );
}
