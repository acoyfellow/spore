import type * as Html from "effect/ui/html/Html";

export type MarionetteLabId = "circuit" | "policy-circuit" | "divergence";

export interface PolicyProbeState {
  readonly secretRead: number;
  readonly untrustedRead: number;
  readonly egressReq: number;
  readonly mcpWriteReq: number;
  readonly passportValid: number;
  readonly declassToken: number;
}

export interface MarionetteLabState {
  readonly running: MarionetteLabId | null;
  readonly circuitTicks: string;
  readonly circuitForkTick: string;
  readonly circuitInjectFault: boolean;
  readonly policyProbe: PolicyProbeState;
  readonly divergenceMode: "circuit" | "kwtel";
  readonly divergenceScenario: "grounded-fix" | "broken-fix" | "no-repro";
  readonly results: Readonly<Record<string, Record<string, unknown> | undefined>>;
  readonly error: string | null;
}

export const INITIAL_MARIONETTE_STATE: MarionetteLabState = {
  running: null,
  circuitTicks: "24",
  circuitForkTick: "12",
  circuitInjectFault: true,
  policyProbe: {
    secretRead: 1,
    untrustedRead: 0,
    egressReq: 1,
    mcpWriteReq: 0,
    passportValid: 1,
    declassToken: 0,
  },
  divergenceMode: "circuit",
  divergenceScenario: "grounded-fix",
  results: {},
  error: null,
};

const POLICY_INPUT_LABELS: ReadonlyArray<{ readonly key: keyof PolicyProbeState; readonly label: string }> = [
  { key: "secretRead", label: "Secret Read" },
  { key: "untrustedRead", label: "Untrusted Read" },
  { key: "egressReq", label: "Egress Req" },
  { key: "mcpWriteReq", label: "MCP Write Req" },
  { key: "passportValid", label: "Passport Valid" },
  { key: "declassToken", label: "Declass Token" },
];

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): ReadonlyArray<Record<string, unknown>> {
  return Array.isArray(v) ? (v as ReadonlyArray<Record<string, unknown>>) : [];
}

function shortHash(v: unknown): string {
  const s = String(v ?? "");
  return s.length > 16 ? `${s.slice(0, 16)}…` : s || "—";
}

function renderCircuitStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId) => M;
    onField: (field: string, value: string) => M;
  }
) {
  const timings = asRecord(res?.timings);
  const receipt = asRecord(res?.receipt);
  const cells = asArray(res?.cells);
  const forkedCells = asArray(res?.forkedCells);
  const forkedByIndex = new Map<number, Record<string, unknown>>();
  for (const fc of forkedCells) {
    forkedByIndex.set(Number(fc.index), fc);
  }

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Circuit Box · Branchless Float32 Runtime"),
            h.span.class("sp-badge sp-badge-live").children("5th runtime · 0 containers")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Runs a 16-cell sum+ReLU+select Float32Array machine inside a Durable Object, stores only the input journal, forks & rewinds RAM in microseconds, and proves bit-exact replay."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-circuit")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("circuit"))
          .children(busy ? "Running…" : "Run & Verify Replay")
      ),
      h.div.class("sp-page-header-tabs py-3 flex flex-wrap items-center justify-between gap-3").children(
        h.div.class("flex flex-wrap items-center gap-3").children(
          h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Ticks").children(
            ...["16", "24", "48"].map((n) =>
              h.button
                .key(`ticks-${n}`)
                .attr("type", "button")
                .attr("aria-pressed", st.circuitTicks === n ? "true" : "false")
                .on("click", opts.onField("marionette.circuitTicks", n))
                .children(`${n} ticks`)
            )
          ),
          h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Fork tick").children(
            ...["6", "12", "18"].map((n) =>
              h.button
                .key(`fork-${n}`)
                .attr("type", "button")
                .attr("aria-pressed", st.circuitForkTick === n ? "true" : "false")
                .on("click", opts.onField("marionette.circuitForkTick", n))
                .children(`Fork @${n}`)
            )
          )
        ),
        h.button
          .attr("type", "button")
          .class(st.circuitInjectFault ? "sp-btn sp-btn-secondary sp-btn-xs" : "sp-btn sp-btn-ghost sp-btn-xs")
          .on("click", opts.onField("marionette.circuitInjectFault", st.circuitInjectFault ? "0" : "1"))
          .children(st.circuitInjectFault ? "Fault pulse: ON" : "Fault pulse: OFF")
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          h.div.class("sp-surface overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--sp-hairline)]").children(
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("RAM-copy fork"),
              h.strong.class("text-xl font-semibold tabular-nums font-mono text-[var(--sp-text)]").children(`${timings.forkCopyUs ?? 0} µs`)
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("RAM rewind"),
              h.strong.class("text-xl font-semibold tabular-nums font-mono text-[var(--sp-text)]").children(`${timings.rewindUs ?? 0} µs`)
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Input-only replay"),
              h.strong.class("text-xl font-semibold tabular-nums font-mono text-[var(--sp-text)]").children(`${timings.replayUs ?? 0} µs`)
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Replay parity"),
              h.strong.class("text-xl font-semibold tabular-nums text-[var(--sp-accent)]").children(
                receipt.bitExactReplay ? `Bit-exact (0 ULP)` : `Mismatch`
              )
            )
          ),

          h.div.class("sp-layer-card").children(
            h.div.class("sp-layer-head").children(
              h.span.class("font-medium text-[var(--sp-text)]").children("Cell-heat panel (16 Float32 cells · 64 bytes RAM)"),
              h.span.class("font-mono text-xs").children(
                `${res.storage === "do-sqlite" ? "Persisted in DO SQLite" : "In-memory"} · all ranges ${receipt.allCellsInRange ? "valid" : "violated"}`
              )
            ),
            h.div.class("sp-layer-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4").children(
              ...cells.map((cell) => {
                const heat = Math.max(0, Math.min(1, Number(cell.heat) || 0));
                const pct = Math.round(heat * 100);
                const fc = forkedByIndex.get(Number(cell.index));
                const delta = fc ? Number((Number(fc.value) - Number(cell.value)).toFixed(3)) : 0;
                const hot = heat > 0.72;
                return h.div
                  .key(`cell-${cell.id}`)
                  .class("p-3.5 rounded-lg border border-[var(--sp-hairline)] bg-[var(--sp-subtle)] flex flex-col gap-2 min-w-0")
                  .children(
                    h.div.class("flex items-baseline justify-between gap-2").children(
                      h.span.class("text-xs font-medium text-[var(--sp-text)] truncate").children(String(cell.label)),
                      h.span.class("font-mono text-xs tabular-nums text-[var(--sp-text)]").children(String(cell.value))
                    ),
                    h.div.class("h-1.5 w-full bg-[var(--sp-recessed)] overflow-hidden").children(
                      h.div
                        .attr("style", `width:${pct}%;background:${hot ? "var(--sp-warn)" : "var(--sp-accent-dot)"}`)
                        .class("h-full")
                        .children("")
                    ),
                    h.div.class("flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--sp-text-muted)]").children(
                      h.span.children(`[${cell.min}, ${cell.max}]`),
                      h.span.children(delta !== 0 ? `fork ${delta > 0 ? "+" : ""}${delta}` : String(cell.kind))
                    )
                  );
              })
            )
          ),

          h.div.class("sp-table-wrap").children(
            h.table.class("sp-table").children(
              h.thead.children(
                h.tr.children(
                  h.th.children("Receipt field"),
                  h.th.children("SHA-256 / Value"),
                  h.th.class("text-right").children("Status")
                )
              ),
              h.tbody.children(
                h.tr.children(
                  h.td.class("font-medium").children("Live Float32 RAM"),
                  h.td.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(shortHash(receipt.liveStateSha256)),
                  h.td.class("text-right").children(h.span.class("sp-badge").children(`${res.ramBytes ?? 64} B`))
                ),
                h.tr.children(
                  h.td.class("font-medium").children("Replay from inputs only"),
                  h.td.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(shortHash(receipt.replayedStateSha256)),
                  h.td.class("text-right").children(
                    h.span.class(receipt.bitExactReplay ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger").children(
                      receipt.bitExactReplay ? "Bit-exact" : "Drift"
                    )
                  )
                ),
                h.tr.children(
                  h.td.class("font-medium").children("Rewound RAM checkpoint"),
                  h.td.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(shortHash(receipt.rewoundStateSha256)),
                  h.td.class("text-right").children(
                    h.span.class(receipt.bitExactRewind ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger").children(
                      receipt.bitExactRewind ? "Restored" : "Drift"
                    )
                  )
                ),
                h.tr.children(
                  h.td.class("font-medium").children("Fault-injected fork"),
                  h.td.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(shortHash(receipt.forkedStateSha256)),
                  h.td.class("text-right").children(
                    h.span.class(receipt.forkDiverged ? "sp-badge sp-badge-warn" : "sp-badge").children(
                      receipt.forkDiverged ? "Diverged" : "Identical"
                    )
                  )
                )
              )
            )
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Executing 16-cell Float32 circuit inside Durable Object…" : "Click Run & Verify Replay to boot the branchless circuit."
        )
  );
}

function renderPolicyCircuitStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId) => M;
    onField: (field: string, value: string) => M;
  }
) {
  const sat = asRecord(res?.satProof);
  const court = asRecord(res?.mutantCourt);
  const verdicts = asArray(court.verdicts);
  const probe = asRecord(res?.probe);
  const probeOutputs = asRecord(probe.outputs);
  const probeGates = asRecord(probe.gates);

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Security Policy Circuit · SAT + Mutant Court"),
            h.span.class("sp-badge sp-badge-live").children("kw_warden · IfcLattice · Passport")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Compiles Spore's taint and passport enforcement into a branchless sum+ReLU+select circuit, proves secret-to-egress is UNSAT via CaDiCaL, and tests every sitesOf() mutation."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-policy-circuit")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("policy-circuit"))
          .children(busy ? "Proving…" : "Prove SAT + Mutant Court")
      ),
      h.div.class("sp-page-header-tabs py-3 flex flex-wrap items-center gap-2").children(
        ...POLICY_INPUT_LABELS.map((item) => {
          const active = st.policyProbe[item.key] === 1;
          return h.button
            .key(`probe-${item.key}`)
            .attr("type", "button")
            .attr("aria-pressed", active ? "true" : "false")
            .class(active ? "sp-btn sp-btn-primary sp-btn-xs" : "sp-btn sp-btn-secondary sp-btn-xs")
            .on("click", opts.onField(`marionette.probe.${item.key}`, active ? "0" : "1"))
            .children(`${item.label}: ${active ? "1" : "0"}`);
        })
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          h.div.class("sp-surface overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--sp-hairline)]").children(
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Secret → Egress"),
              h.strong.class("text-xl font-semibold text-[var(--sp-accent)] font-mono").children(String(sat.safeVerdict || "UNSAT"))
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Leaky mutant check"),
              h.strong.class("text-xl font-semibold font-mono text-[var(--sp-text)]").children(String(sat.leakyMutantVerdict || "SAT"))
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("sitesOf() bite rate"),
              h.strong.class("text-xl font-semibold tabular-nums text-[var(--sp-accent)]").children(
                `${court.biteRatePct ?? 0}% (${court.killed ?? 0}/${court.totalMutants ?? 0})`
              )
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("SAT solver"),
              h.strong.class("text-base font-semibold font-mono text-[var(--sp-text)]").children(
                `${String(sat.engine || "cadical")} · ${sat.satMs ?? 0} ms`
              )
            )
          ),

          h.div.class("sp-layer-card").children(
            h.div.class("sp-layer-head").children(
              h.span.class("font-medium text-[var(--sp-text)]").children("Live probe evaluation"),
              h.span
                .class(probeOutputs.verdict === "DENY" ? "sp-badge sp-badge-danger" : "sp-badge sp-badge-live")
                .children(`Verdict: ${String(probeOutputs.verdict || "—")}`)
            ),
            h.div.class("sp-layer-body grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs").children(
              ...([
                ["secretEffective", probeGates.secretEffective],
                ["egressBlocked", probeGates.egressBlocked],
                ["untrustedBlocked", probeGates.untrustedWriteBlocked],
                ["passportBlocked", probeGates.missingPassportBlocked],
                ["allowEgress", probeOutputs.allowEgress],
                ["allowMcpWrite", probeOutputs.allowMcpWrite],
              ] as const).map(([label, val]) =>
                h.div.key(`gate-${label}`).class("p-3 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] flex flex-col gap-1").children(
                  h.span.class("text-[var(--sp-text-muted)] truncate").children(label),
                  h.strong.class("font-mono text-sm text-[var(--sp-text)]").children(String(val ?? 0))
                )
              )
            )
          ),

          h.div.class("sp-table-wrap").children(
            h.table.class("sp-table").children(
              h.thead.children(
                h.tr.children(
                  h.th.children("Mutant site"),
                  h.th.class("sp-col-md").children("Planted fault"),
                  h.th.class("sp-col-sm").children("Caught by test"),
                  h.th.class("text-right").children("Verdict")
                )
              ),
              h.tbody.children(
                ...verdicts.map((v) =>
                  h.tr.key(`mut-${v.siteId}`).children(
                    h.td.class("font-mono text-xs text-[var(--sp-text)]").children(String(v.siteId)),
                    h.td.class("sp-col-md text-xs text-[var(--sp-text-subtle)]").children(String(v.description)),
                    h.td.class("sp-col-sm font-mono text-xs text-[var(--sp-text-subtle)]").children(String(v.caughtByTest || "—")),
                    h.td.class("text-right").children(
                      h.span
                        .class(v.status === "KILLED" ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                        .children(String(v.status))
                    )
                  )
                )
              )
            )
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Running CaDiCaL SAT proof inside DO and evaluating sitesOf() mutant court…" : "Click Prove SAT + Mutant Court to verify the policy circuit."
        )
  );
}

function renderDivergenceStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId) => M;
    onField: (field: string, value: string) => M;
  }
) {
  const first = asRecord(res?.firstDivergence);
  const after = asRecord(res?.afterFixDivergence);
  const grounding = asRecord(res?.grounding);
  const digests = asRecord(res?.digests);

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-1.5 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("First-Divergence Oracle"),
            h.span.class("sp-badge font-mono").children("/mnt/oracle/first-divergence")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Pinpoints the exact first frame or kwtel syscall where two runs diverge, and enforces replay grounding: a fix claim only counts if the fork misbehaves and the fix restores the reference."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-divergence")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("divergence"))
          .children(busy ? "Comparing…" : "Run Divergence Oracle")
      ),
      h.div.class("sp-page-header-tabs py-3 flex flex-wrap items-center justify-between gap-3").children(
        h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Oracle mode").children(
          h.button
            .attr("type", "button")
            .attr("aria-pressed", st.divergenceMode === "circuit" ? "true" : "false")
            .on("click", opts.onField("marionette.divergenceMode", "circuit"))
            .children("Circuit Frames"),
          h.button
            .attr("type", "button")
            .attr("aria-pressed", st.divergenceMode === "kwtel" ? "true" : "false")
            .on("click", opts.onField("marionette.divergenceMode", "kwtel"))
            .children("kwtel Syscalls")
        ),
        h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Scenario").children(
          ...([
            ["grounded-fix", "Grounded Fix"],
            ["broken-fix", "Broken Fix"],
            ["no-repro", "No Repro"],
          ] as const).map(([id, label]) =>
            h.button
              .key(`scen-${id}`)
              .attr("type", "button")
              .attr("aria-pressed", st.divergenceScenario === id ? "true" : "false")
              .on("click", opts.onField("marionette.divergenceScenario", id))
              .children(label)
          )
        )
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          h.div.class("sp-surface overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--sp-hairline)]").children(
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Grounding court"),
              h.strong
                .class(
                  grounding.claimGrounded
                    ? "text-xl font-semibold text-[var(--sp-accent)]"
                    : "text-xl font-semibold text-[var(--sp-danger)]"
                )
                .children(grounding.claimGrounded ? "GROUNDED" : "REJECTED")
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("First divergence"),
              h.strong.class("text-xl font-semibold font-mono tabular-nums text-[var(--sp-text)]").children(
                first.diverged ? `#${first.firstIndex}` : "None"
              )
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Divergent field"),
              h.strong.class("text-base font-semibold font-mono text-[var(--sp-text)] truncate").children(String(first.field || "identical"))
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Oracle latency"),
              h.strong.class("text-xl font-semibold font-mono tabular-nums text-[var(--sp-text)]").children(`${res.oracleMs ?? 0} ms`)
            )
          ),

          h.div.class("sp-layer-card").children(
            h.div.class("sp-layer-head").children(
              h.span.class("font-medium text-[var(--sp-text)]").children("Replay-grounding verdict"),
              h.span.class("font-mono text-xs").children(String(res.mountpoint || "/mnt/oracle/first-divergence"))
            ),
            h.div.class("sp-layer-body flex flex-col gap-4").children(
              h.p.class("m-0 text-sm text-[var(--sp-text)]").children(String(grounding.reason || "")),
              h.div.class("grid grid-cols-1 md:grid-cols-2 gap-4").children(
                h.div.class("p-4 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] flex flex-col gap-1.5").children(
                  h.div.class("flex items-center justify-between").children(
                    h.span.class("text-xs font-medium text-[var(--sp-text)]").children("1. Fork reproduces divergence"),
                    h.span
                      .class(grounding.forkMisbehaves ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                      .children(grounding.forkMisbehaves ? "Verified" : "No repro")
                  ),
                  h.span.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(
                    first.diverged
                      ? `expected ${String(first.expected)} vs actual ${String(first.actual)} at #${first.firstIndex}`
                      : "Candidate matched reference at every step."
                  )
                ),
                h.div.class("p-4 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] flex flex-col gap-1.5").children(
                  h.div.class("flex items-center justify-between").children(
                    h.span.class("text-xs font-medium text-[var(--sp-text)]").children("2. Fix restores reference"),
                    h.span
                      .class(grounding.fixRestoresReference ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                      .children(grounding.fixRestoresReference ? "Restored" : "Still diverges")
                  ),
                  h.span.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(
                    after.diverged
                      ? `still diverges at #${after.firstIndex} (${String(after.field)})`
                      : `SHA-256 ${shortHash(digests.fixedSha256)} matches reference`
                  )
                )
              )
            )
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Running first-divergence oracle…" : "Click Run Divergence Oracle to compare runs and verify grounding."
        )
  );
}

export function renderMarionetteStage<M>(
  h: Html.H<M>,
  lab: MarionetteLabId,
  st: MarionetteLabState,
  opts: {
    onRun: (lab: MarionetteLabId) => M;
    onField: (field: string, value: string) => M;
  }
) {
  const res = st.results[lab];
  const busy = st.running === lab;
  return h.div.class("flex flex-col gap-4").children(
    st.error
      ? h.div.class("p-4 rounded-lg text-sm bg-[var(--sp-danger-tint)] border border-[var(--sp-danger-border)] text-[var(--sp-danger)]").children(st.error)
      : h.span.class("hidden").children(""),
    lab === "circuit"
      ? renderCircuitStage(h, st, res, busy, opts)
      : lab === "policy-circuit"
        ? renderPolicyCircuitStage(h, st, res, busy, opts)
        : renderDivergenceStage(h, st, res, busy, opts)
  );
}
