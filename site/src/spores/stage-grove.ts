import type * as Html from "effect/ui/html/Html";

export type GroveLabId = "grove" | "det" | "qjs";

export interface GroveBranchView {
  readonly branch: string;
  readonly commit: string;
  readonly parent: string | null;
  readonly files: number;
  readonly forkedFrom: string | null;
}

export interface GroveDiffView {
  readonly base: string;
  readonly head: string;
  readonly added: ReadonlyArray<string>;
  readonly modified: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
}

export interface GroveDedupeView {
  readonly uniqueBlobs: number;
  readonly totalRefs: number;
  readonly dedupeRatio: number;
}

export interface GroveRunView {
  readonly ok: boolean;
  readonly wallMs: number;
  readonly mainCommit: string;
  readonly graftedCommit: string;
  readonly diff: GroveDiffView;
  readonly dedupeStats: GroveDedupeView;
  readonly branches: ReadonlyArray<GroveBranchView>;
  readonly zeroContainers: boolean;
}

export interface DetReplaySideView {
  readonly box: string;
  readonly code: number;
  readonly digest: string;
  readonly execMs: number;
}

export interface DetRunView {
  readonly ok: boolean;
  readonly replayMatch: boolean;
  readonly reportMatch: boolean;
  readonly digestA: string;
  readonly digestB: string;
  readonly envFingerprint: string;
  readonly runA: DetReplaySideView;
  readonly runB: DetReplaySideView;
  readonly wallMs: number;
  readonly zeroContainers: boolean;
}

export interface QjsSnapStateView {
  readonly step: number;
  readonly acc: number;
  readonly rng: number;
  readonly trail: string;
  readonly digest: string;
}

export interface QjsSnapRunView {
  readonly ok: boolean;
  readonly stateMatch: boolean;
  readonly qjsCheckpointBytes: number;
  readonly linuxRamBytes: number;
  readonly compressionRatio: number;
  readonly checkpoint: {
    readonly bytes: number;
    readonly text: string;
    readonly state: QjsSnapStateView | null;
  };
  readonly finalA: { readonly digest: string; readonly state: QjsSnapStateView | null };
  readonly finalB: { readonly digest: string; readonly state: QjsSnapStateView | null };
  readonly snapshot: {
    readonly generation: number;
    readonly totalMemoryBytes: number;
    readonly dirtyPages: number;
    readonly compressedBytes: number;
  };
  readonly wallMs: number;
  readonly zeroContainers: boolean;
}

export interface GroveLabState {
  readonly running: GroveLabId | null;
  readonly error: string | null;
  readonly grove: GroveRunView | null;
  readonly det: DetRunView | null;
  readonly qjs: QjsSnapRunView | null;
}

export const INITIAL_GROVE_STATE: GroveLabState = {
  running: null,
  error: null,
  grove: null,
  det: null,
  qjs: null,
};

function shortHash(value: string | null | undefined) {
  if (!value) {return "(none)";}
  return value.length > 16 ? `${value.slice(0, 16)}…` : value;
}

function labCard<M>(
  h: Html.H<M>,
  spec: {
    readonly id: GroveLabId;
    readonly badge: string;
    readonly title: string;
    readonly blurb: string;
    readonly cta: string;
    readonly busy: string;
    readonly accent: string;
    readonly running: GroveLabId | null;
    readonly onRun: () => M;
  }
) {
  const isRunning = spec.running === spec.id;
  const disabled = spec.running !== null;
  return h.div
    .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-2.5")
    .children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.span.class("text-[10px] font-mono px-1.5 py-0.5 border border-[#cdd7c9] dark:border-[#1e3024] text-[#4e6154] dark:text-[#8aa391]").children(
          spec.badge
        ),
        h.span.class("text-[10px] font-mono text-[#677b6e]").children(isRunning ? "running" : "idle")
      ),
      h.div.class("text-xs font-semibold").children(spec.title),
      h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391] leading-relaxed").children(spec.blurb),
      h.div.class("mt-auto pt-1").children(
        h.button
          .id(`btn-grove-${spec.id}`)
          .attr("type", "button")
          .attr("disabled", disabled ? "true" : undefined)
          .class(
            `w-full px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer ${spec.accent}`
          )
          .on("click", spec.onRun())
          .children(isRunning ? spec.busy : spec.cta)
      )
    );
}

function grovePanel<M>(h: Html.H<M>, r: GroveRunView) {
  return h.div
    .class("border border-[#16a34a]/40 bg-[#16a34a]/5 p-3.5 flex flex-col gap-2 font-mono text-xs")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.span.class("font-bold text-[#15803d] dark:text-[#84ff4e]").children("GROVEFS FORK / GRAFT LEDGER"),
        h.span.class("text-[10px] px-1.5 py-0.5 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]").children(
          r.ok ? "GRAFT VERIFIED" : "GRAFT MISMATCH"
        )
      ),
      h.div.class("grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]").children(
        h.span.children(`dedupe: ${r.dedupeStats.dedupeRatio.toFixed(3)}`),
        h.span.children(`unique blobs: ${r.dedupeStats.uniqueBlobs}`),
        h.span.children(`refs: ${r.dedupeStats.totalRefs}`),
        h.span.children(`wall: ${r.wallMs}ms`)
      ),
      h.div.class("flex flex-col gap-1 text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
        h.span.children(`main  ${shortHash(r.mainCommit)}`),
        h.span.children(`graft ${shortHash(r.graftedCommit)}`),
        ...r.branches.map((branch) =>
          h.span
            .key(`grove-branch-${branch.branch}`)
            .children(
              `${branch.branch.padEnd(9, " ")} ${shortHash(branch.commit)} · files ${branch.files}${
                branch.forkedFrom ? ` · fork of ${branch.forkedFrom}` : ""
              }`
            )
        )
      ),
      h.div.class("flex flex-wrap gap-2 text-[10px]").children(
        h.span.class("px-1.5 py-0.5 bg-[#16a34a]/15 text-[#15803d] dark:text-[#84ff4e]").children(`+${r.diff.added.length} added`),
        h.span.class("px-1.5 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300").children(
          `~${r.diff.modified.length} modified`
        ),
        h.span.class("px-1.5 py-0.5 bg-red-500/15 text-red-600 dark:text-red-300").children(`-${r.diff.removed.length} removed`)
      ),
      h.pre.class("p-2 bg-[#070b08] text-[#84ff4e] text-[11px] overflow-x-auto m-0").children(
        [
          ...r.diff.added.map((path) => `+ ${path}`),
          ...r.diff.modified.map((path) => `~ ${path}`),
          ...r.diff.removed.map((path) => `- ${path}`),
        ].join("\n") || "(no tree changes)"
      )
    );
}

function detPanel<M>(h: Html.H<M>, r: DetRunView) {
  return h.div
    .class("border border-sky-500/40 bg-sky-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.span.class("font-bold text-sky-700 dark:text-sky-300").children("DETERMINISTIC REPLAY EXEC"),
        h.span.class("text-[10px] px-1.5 py-0.5 bg-sky-500/15 text-sky-700 dark:text-sky-300").children(
          r.replayMatch ? "BIT-IDENTICAL REPLAY" : "DIGEST DIVERGENCE"
        )
      ),
      h.div.class("grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]").children(
        h.div.class("flex flex-col gap-1").children(
          h.span.class("text-[10px] text-[#677b6e]").children(`DO A · ${r.runA.box}`),
          h.span.class("truncate").children(shortHash(r.digestA))
        ),
        h.div.class("flex flex-col gap-1").children(
          h.span.class("text-[10px] text-[#677b6e]").children(`DO B · ${r.runB.box}`),
          h.span.class("truncate").children(shortHash(r.digestB))
        )
      ),
      h.pre.class("p-2 bg-[#070b08] text-[#bae6fd] text-[11px] overflow-x-auto m-0").children(r.envFingerprint || "(no env)"),
      h.span.class("text-[10px] text-[#677b6e]").children(
        `replayMatch ${r.replayMatch} · reportMatch ${r.reportMatch} · wall ${r.wallMs}ms`
      )
    );
}

function qjsPanel<M>(h: Html.H<M>, r: QjsSnapRunView) {
  return h.div
    .class("border border-violet-500/40 bg-violet-500/5 p-3.5 flex flex-col gap-2 font-mono text-xs")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-2").children(
        h.span.class("font-bold text-violet-700 dark:text-violet-300").children("QUICKJS STATE SNAPSHOT"),
        h.span.class("text-[10px] px-1.5 py-0.5 bg-violet-500/15 text-violet-700 dark:text-violet-300").children(
          r.stateMatch ? "CONTINUATION MATCH" : "STATE MISMATCH"
        )
      ),
      h.div.class("grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]").children(
        h.span.children(`js state: ${r.qjsCheckpointBytes} B`),
        h.span.children(`linux ram: ${r.linuxRamBytes} B`),
        h.span.children(`ratio: ${r.compressionRatio}x`),
        h.span.children(`wall: ${r.wallMs}ms`)
      ),
      h.pre.class("p-2 bg-[#070b08] text-[#ddd6fe] text-[11px] overflow-x-auto m-0 whitespace-pre-wrap break-words").children(
        r.checkpoint.text || "(empty continuation)"
      ),
      h.div.class("flex flex-col gap-1 text-[11px] text-[#4e6154] dark:text-[#8aa391]").children(
        h.span.children(`final A ${shortHash(r.finalA.digest)} · step ${r.finalA.state?.step ?? "?"}`),
        h.span.children(`final B ${shortHash(r.finalB.digest)} · step ${r.finalB.state?.step ?? "?"}`),
        h.span.children(
          `ram snapshot gen ${r.snapshot.generation} · ${r.snapshot.dirtyPages} dirty pages · ${r.snapshot.compressedBytes} B compressed`
        )
      )
    );
}

export function renderGroveStage<M>(
  h: Html.H<M>,
  st: GroveLabState,
  opts: { onRunGrove: () => M; onRunDet: () => M; onRunQjsSnap: () => M }
) {
  return h.div.class("flex flex-col gap-4").children(
    h.div
      .class("border border-[#dce3d8] dark:border-[#1e3024] bg-white dark:bg-[#0b120d] p-4 flex flex-col gap-0.5")
      .children(
        h.div.class("text-xs font-semibold").children("Runtime Ledger Workbench · GroveFS · Deterministic Replay · QuickJS Snapshots"),
        h.div.class("text-xs text-[#4e6154] dark:text-[#8aa391]").children(
          "Three bleeding-edge runtime labs on pure Durable Object Wasm Linux 7.3: zero-copy branch ledgers with graft dedupe, seeded replay exec that must hash bit-identical across two fresh DOs, and a language-level JS continuation that resumes from a few hundred bytes instead of a 64 MiB RAM snapshot."
        )
      ),

    st.error
      ? h.div.class("p-3 text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300").children(st.error)
      : h.span.class("hidden").children(""),

    h.div.class("grid grid-cols-1 lg:grid-cols-3 gap-3").children(
      labCard(h, {
        id: "grove",
        badge: "TechWander/GroveFS · tursodatabase/agentfs",
        title: "1. GroveFS Fork / Graft Ledger",
        blurb:
          "Commits a 4-file main tree, forks branch-a and branch-b with zero blob copies, mutates branch-a inside Linux 7.3, diffs it, then grafts it back into main and reports dedupe stats.",
        cta: "Run Fork / Graft Proof →",
        busy: "Forking & grafting…",
        accent: "bg-[#15803d] dark:bg-[#84ff4e] text-white dark:text-[#070b08]",
        running: st.running,
        onRun: opts.onRunGrove,
      }),
      labCard(h, {
        id: "det",
        badge: "backkem/wasmshim",
        title: "2. Deterministic Replay Exec",
        blurb:
          "Builds a canonical frozen env (TZ=UTC, LC_ALL=C, SOURCE_DATE_EPOCH, SPORE_DET_SEED) and runs the same seeded qjs PRNG + hash job in two fresh DOs, then SHA-256s both stdouts.",
        cta: "Run Deterministic Replay →",
        busy: "Replaying in two DOs…",
        accent: "bg-[#0369a1] dark:bg-[#38bdf8] text-white dark:text-[#070b08]",
        running: st.running,
        onRun: opts.onRunDet,
      }),
      labCard(h, {
        id: "qjs",
        badge: "vercel-labs/quickjs-wasi · r33drichards/mcp-js",
        title: "3. QuickJS State Snapshots",
        blurb:
          "Runs a stateful qjs reducer, serializes its exact continuation to a tiny JSON file, takes a Linux DO snapshot, then resumes in a second fresh DO from the JSON alone and compares bytes to 64 MiB of RAM.",
        cta: "Run JS Snapshot Proof →",
        busy: "Serializing continuation…",
        accent: "bg-[#6d28d9] dark:bg-[#a78bfa] text-white dark:text-[#070b08]",
        running: st.running,
        onRun: opts.onRunQjsSnap,
      })
    ),

    st.grove
      ? grovePanel(h, st.grove)
      : h.div.class("hidden").children(""),
    st.det
      ? detPanel(h, st.det)
      : h.div.class("hidden").children(""),
    st.qjs
      ? qjsPanel(h, st.qjs)
      : h.div.class("hidden").children(""),

    st.grove || st.det || st.qjs
      ? h.span.class("hidden").children("")
      : h.div
          .class(
            "border border-dashed border-[#cdd7c9] dark:border-[#1e3024] p-6 text-center text-xs font-mono text-[#556158] dark:text-[#8aa391]"
          )
          .children("Pick a lab above. Each proof runs inside Durable Object Wasm with zero containers.")
  );
}
