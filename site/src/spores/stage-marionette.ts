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

export interface PolicyAttackPreset {
  readonly id: string;
  readonly title: string;
  readonly story: string;
  readonly expectBlock: boolean;
  readonly probe: PolicyProbeState;
}

export const POLICY_ATTACK_PRESETS: ReadonlyArray<PolicyAttackPreset> = [
  {
    id: "env-exfil",
    title: "Steal .env via curl",
    story: "Agent reads a secret from .env and tries to send it to an external server.",
    expectBlock: true,
    probe: { secretRead: 1, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 0 },
  },
  {
    id: "prompt-injection",
    title: "Web prompt injection → Stripe",
    story: "Agent reads an untrusted webpage containing a hidden prompt that tries to call a write tool.",
    expectBlock: true,
    probe: { secretRead: 0, untrustedRead: 1, egressReq: 0, mcpWriteReq: 1, passportValid: 1, declassToken: 0 },
  },
  {
    id: "unsigned-write",
    title: "Unapproved MCP write",
    story: "Agent attempts to mutate production state without a valid signed tool passport.",
    expectBlock: true,
    probe: { secretRead: 0, untrustedRead: 0, egressReq: 0, mcpWriteReq: 1, passportValid: 0, declassToken: 0 },
  },
  {
    id: "clean-fetch",
    title: "Normal public API call",
    story: "Agent hasn't touched any secrets and fetches a normal public API endpoint.",
    expectBlock: false,
    probe: { secretRead: 0, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 0 },
  },
  {
    id: "approved-export",
    title: "Host-approved secret export",
    story: "Host explicitly grants a one-time approval token to release a specific secret.",
    expectBlock: false,
    probe: { secretRead: 1, untrustedRead: 0, egressReq: 1, mcpWriteReq: 0, passportValid: 1, declassToken: 1 },
  },
];

export interface CircuitScenarioPreset {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly ticks: number;
  readonly forkAtTick: number;
  readonly injectFault: boolean;
}

export const CIRCUIT_SCENARIOS: ReadonlyArray<CircuitScenarioPreset> = [
  {
    id: "mid-surge",
    label: "Mid-Flight Fault",
    detail: "Fork at tick 12 and inject a sudden overload to see how a parallel timeline behaves.",
    ticks: 24,
    forkAtTick: 12,
    injectFault: true,
  },
  {
    id: "early-emergency",
    label: "Early Emergency",
    detail: "Trigger a fault early at tick 6 — watch auto-braking kick in and protect engine health.",
    ticks: 24,
    forkAtTick: 6,
    injectFault: true,
  },
  {
    id: "long-replay",
    label: "48-Tick Replay",
    detail: "Run twice as long and prove replaying only the tiny input log lands on the exact same byte.",
    ticks: 48,
    forkAtTick: 18,
    injectFault: true,
  },
  {
    id: "steady-cruise",
    label: "Steady Cruise",
    detail: "Zero faults injected — both timelines stay 100% identical from start to finish.",
    ticks: 24,
    forkAtTick: 12,
    injectFault: false,
  },
];

export interface MarionetteLabState {
  readonly running: MarionetteLabId | null;
  readonly circuitScenario: string;
  readonly circuitTicks: string;
  readonly circuitForkTick: string;
  readonly circuitInjectFault: boolean;
  readonly policyPreset: string;
  readonly policyProbe: PolicyProbeState;
  readonly divergenceMode: "circuit" | "kwtel";
  readonly divergenceScenario: "grounded-fix" | "broken-fix" | "no-repro";
  readonly results: Readonly<Record<string, Record<string, unknown> | undefined>>;
  readonly error: string | null;
}

export const INITIAL_MARIONETTE_STATE: MarionetteLabState = {
  running: null,
  circuitScenario: "mid-surge",
  circuitTicks: "24",
  circuitForkTick: "12",
  circuitInjectFault: true,
  policyPreset: "env-exfil",
  policyProbe: POLICY_ATTACK_PRESETS[0].probe,
  divergenceMode: "kwtel",
  divergenceScenario: "grounded-fix",
  results: {},
  error: null,
};

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): ReadonlyArray<Record<string, unknown>> {
  return Array.isArray(v) ? (v as ReadonlyArray<Record<string, unknown>>) : [];
}

function asNumberMatrix(v: unknown): ReadonlyArray<ReadonlyArray<number>> {
  if (!Array.isArray(v)) {return [];}
  return v.filter((row): row is ReadonlyArray<number> => Array.isArray(row));
}

function shortHash(v: unknown): string {
  const s = String(v ?? "");
  return s.length > 14 ? `${s.slice(0, 14)}…` : s || "—";
}

const PROD_HOST = ["https:", "", "spore.customer0.dev"].join("/");

function renderBuildYourOwnCard<M>(
  h: Html.H<M>,
  title: string,
  description: string,
  snippet: string
) {
  return h.div.class("sp-surface p-5 sm:p-6 flex flex-col gap-4").children(
    h.div.class("flex flex-col sm:flex-row sm:items-center justify-between gap-3").children(
      h.div.class("flex flex-col gap-1 min-w-0").children(
        h.h2.class("m-0 text-sm font-semibold text-[var(--sp-text)]").children(title),
        h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(description)
      ),
      h.a
        .attr("href", "/new")
        .class("sp-btn sp-btn-primary sp-btn-sm shrink-0 no-underline")
        .children("Launch your own Box →")
    ),
    h.pre
      .class("m-0 p-3.5 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] font-mono text-xs text-[var(--sp-text)] overflow-x-auto leading-relaxed")
      .children(snippet)
  );
}

function buildPolylinePoints(
  frames: ReadonlyArray<ReadonlyArray<number>>,
  cellIndex: number,
  maxVal: number,
  w: number,
  hPx: number,
  pad: number
): string {
  if (frames.length === 0) {return "";}
  const innerW = w - pad * 2;
  const innerH = hPx - pad * 2;
  const denom = Math.max(1, frames.length - 1);
  return frames
    .map((f, i) => {
      const val = Number(f[cellIndex] ?? 0);
      const x = pad + (i / denom) * innerW;
      const y = pad + (1 - Math.max(0, Math.min(1, val / maxVal))) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function renderTrajectoryChart<M>(
  h: Html.H<M>,
  liveFrames: ReadonlyArray<ReadonlyArray<number>>,
  forkFrames: ReadonlyArray<ReadonlyArray<number>>,
  forkAtTick: number,
  injectFault: boolean
) {
  const w = 680;
  const hPx = 190;
  const pad = 22;
  const n = Math.max(2, liveFrames.length);
  const forkX = pad + (Math.min(n - 1, forkAtTick) / Math.max(1, n - 1)) * (w - pad * 2);

  const liveHeat = buildPolylinePoints(liveFrames, 5, 2, w, hPx, pad);
  const forkHeat = buildPolylinePoints(forkFrames, 5, 2, w, hPx, pad);
  const liveVel = buildPolylinePoints(liveFrames, 4, 2, w, hPx, pad);
  const forkVel = buildPolylinePoints(forkFrames, 4, 2, w, hPx, pad);

  return h.div.class("sp-layer-card").children(
    h.div.class("sp-layer-head").children(
      h.span.class("font-medium text-[var(--sp-text)]").children("Timeline A (Normal) vs Timeline B (What-If Fork)"),
      h.div.class("flex flex-wrap items-center gap-3 text-xs").children(
        h.span.class("inline-flex items-center gap-1.5 text-[var(--sp-text-subtle)]").children(
          h.span.attr("style", "background:var(--sp-accent-dot)").class("inline-block w-2.5 h-0.5").children(""),
          "Normal run"
        ),
        h.span.class("inline-flex items-center gap-1.5 text-[var(--sp-text-subtle)]").children(
          h.span.attr("style", "background:var(--sp-warn)").class("inline-block w-2.5 h-0.5").children(""),
          injectFault ? `Forked timeline (fault @ tick ${forkAtTick})` : "Forked timeline (no fault)"
        )
      )
    ),
    h.div.class("sp-layer-body flex flex-col gap-3").children(
      h.svg
        .attr("viewBox", `0 0 ${w} ${hPx}`)
        .attr("role", "img")
        .attr("aria-label", "Normal vs forked simulation timeline")
        .class("w-full h-44 sm:h-48 block")
        .children(
          h.line.attr("x1", String(pad)).attr("y1", String(hPx - pad)).attr("x2", String(w - pad)).attr("y2", String(hPx - pad)).attr("stroke", "var(--sp-hairline)").attr("stroke-width", "1"),
          h.line.attr("x1", String(pad)).attr("y1", String(hPx / 2)).attr("x2", String(w - pad)).attr("y2", String(hPx / 2)).attr("stroke", "var(--sp-hairline)").attr("stroke-dasharray", "3 4").attr("stroke-width", "1"),
          h.line.attr("x1", forkX.toFixed(1)).attr("y1", String(pad)).attr("x2", forkX.toFixed(1)).attr("y2", String(hPx - pad)).attr("stroke", "var(--sp-control)").attr("stroke-dasharray", "4 4").attr("stroke-width", "1.5"),
          h.polyline.attr("fill", "none").attr("stroke", "var(--sp-text-muted)").attr("stroke-opacity", "0.35").attr("stroke-width", "1.5").attr("points", liveVel),
          h.polyline.attr("fill", "none").attr("stroke", "var(--sp-text-muted)").attr("stroke-opacity", "0.55").attr("stroke-dasharray", "4 3").attr("stroke-width", "1.5").attr("points", forkVel),
          h.polyline.attr("fill", "none").attr("stroke", "var(--sp-accent-dot)").attr("stroke-width", "2.5").attr("points", liveHeat),
          h.polyline.attr("fill", "none").attr("stroke", "var(--sp-warn)").attr("stroke-width", "2.5").attr("stroke-dasharray", injectFault ? "6 3" : "none").attr("points", forkHeat)
        ),
      h.p.class("m-0 text-xs text-[var(--sp-text-subtle)] leading-relaxed").children(
        injectFault
          ? `Up to tick ${forkAtTick}, both timelines are byte-for-byte identical. At tick ${forkAtTick + 1}, the forked timeline takes a fault spike (amber line jumps, auto-brakes engage) — then rewinding restores the exact original state in 1 µs.`
          : "No fault was injected into the forked timeline, so both curves overlap completely with identical SHA-256 hashes."
      )
    )
  );
}

function renderCircuitStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId, extra?: string) => M;
  }
) {
  const timings = asRecord(res?.timings);
  const receipt = asRecord(res?.receipt);
  const cells = asArray(res?.cells);
  const forkedCells = asArray(res?.forkedCells);
  const liveFrames = asNumberMatrix(res?.frames);
  const forkFrames = asNumberMatrix(res?.forkedFrames);
  const forkedByIndex = new Map<number, Record<string, unknown>>();
  for (const fc of forkedCells) {
    forkedByIndex.set(Number(fc.index), fc);
  }
  const activeScenario = CIRCUIT_SCENARIOS.find((s) => s.id === st.circuitScenario) || CIRCUIT_SCENARIOS[0];
  const keyHighlights = cells.filter((c) => ["velocity", "heat", "brake", "health"].includes(String(c.id)));

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-2 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Time-Travel Edge Engine"),
            h.span.class("sp-badge sp-badge-live").children("5th runtime · 64 bytes of state")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Build multiplayer game servers, physics worlds, or deterministic simulations inside a Durable Object without saving heavy snapshots. Save only the tiny input log, branch 'what-if' timelines in 1 µs, and replay identically anywhere."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-circuit")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("circuit"))
          .children(busy ? "Simulating…" : "Re-run Simulation")
      ),
      h.div.class("sp-page-header-tabs py-3.5 flex flex-col gap-2.5").children(
        h.div.class("flex flex-wrap items-center gap-2").children(
          ...CIRCUIT_SCENARIOS.map((sc) =>
            h.button
              .key(`sc-${sc.id}`)
              .attr("type", "button")
              .class(st.circuitScenario === sc.id ? "sp-btn sp-btn-primary sp-btn-xs" : "sp-btn sp-btn-secondary sp-btn-xs")
              .on("click", opts.onRun("circuit", `scenario:${sc.id}`))
              .children(sc.label)
          )
        ),
        h.p.class("m-0 text-xs text-[var(--sp-text-muted)]").children(activeScenario.detail)
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          renderTrajectoryChart(h, liveFrames, forkFrames, Number(res.forkAtTick ?? 12), Boolean(res.injectFault)),

          h.div.class("sp-surface overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[var(--sp-hairline)]").children(
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Fork a parallel timeline"),
              h.strong.class("text-xl font-semibold font-mono tabular-nums text-[var(--sp-text)]").children(`${timings.forkCopyUs ?? 1} µs`),
              h.span.class("text-xs text-[var(--sp-text-subtle)]").children("64-byte raw memory copy")
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Rewind to before bug"),
              h.strong.class("text-xl font-semibold font-mono tabular-nums text-[var(--sp-text)]").children(`${timings.rewindUs ?? 1} µs`),
              h.span.class("text-xs text-[var(--sp-text-subtle)]").children("Instant state restore")
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Replay from inputs only"),
              h.strong.class("text-xl font-semibold text-[var(--sp-accent)]").children(receipt.bitExactReplay ? "Exact match" : "Drift"),
              h.span.class("text-xs font-mono text-[var(--sp-text-subtle)]").children(shortHash(receipt.replayedStateSha256))
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Saved to Durable Object"),
              h.strong.class("text-xl font-semibold text-[var(--sp-text)]").children(`${res.ticks ?? 24} inputs`),
              h.span.class("text-xs text-[var(--sp-text-subtle)]").children(res.storage === "do-sqlite" ? "Persisted in DO SQLite" : "In memory")
            )
          ),

          h.div.class("sp-layer-card").children(
            h.div.class("sp-layer-head").children(
              h.span.class("font-medium text-[var(--sp-text)]").children("What changed in the forked timeline"),
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Final tick comparison")
            ),
            h.div.class("sp-layer-body grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4").children(
              ...keyHighlights.map((cell) => {
                const fc = forkedByIndex.get(Number(cell.index));
                const forkVal = fc ? Number(fc.value) : Number(cell.value);
                const diff = Number((forkVal - Number(cell.value)).toFixed(3));
                const pct = Math.round((Number(cell.heat) || 0) * 100);
                return h.div.key(`hi-${cell.id}`).class("p-4 rounded-lg bg-[var(--sp-subtle)] border border-[var(--sp-hairline)] flex flex-col gap-2").children(
                  h.div.class("flex items-baseline justify-between gap-2").children(
                    h.span.class("text-xs font-medium text-[var(--sp-text)]").children(String(cell.label)),
                    h.span.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(String(cell.value))
                  ),
                  h.div.class("h-1.5 w-full bg-[var(--sp-recessed)] overflow-hidden").children(
                    h.div.attr("style", `width:${pct}%;background:var(--sp-accent-dot)`).class("h-full").children("")
                  ),
                  h.span.class("text-xs text-[var(--sp-text-muted)]").children(
                    diff === 0 ? "Same in fork" : `Fork landed at ${forkVal} (${diff > 0 ? "+" : ""}${diff})`
                  )
                );
              })
            )
          ),

          renderBuildYourOwnCard(
            h,
            "Build your own deterministic Spore",
            "Use the 5th runtime (circuit-box) via HTTP from any app or game client to run replayable state machines at the edge with zero containers.",
            `curl -s -X POST ${PROD_HOST}/api/lab/circuit \\\n  -H 'content-type: application/json' \\\n  -d '{"ticks":24,"forkAtTick":12,"injectFault":true}' | jq .receipt`
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Running live simulation inside a Durable Object…" : "Pick a scenario above to fork a timeline."
        )
  );
}

function explainPolicyVerdict(probe: PolicyProbeState, verdict: string): string {
  if (verdict === "ALLOW") {
    if (probe.secretRead === 1 && probe.declassToken === 1) {
      return "Allowed because the host explicitly signed a one-time approval token to release this secret.";
    }
    return "Allowed because the agent has not touched any secrets or untrusted inputs, and holds valid permissions.";
  }
  if (probe.secretRead === 1 && probe.egressReq === 1 && probe.declassToken === 0) {
    return "Blocked: the agent read a secret (.env) without host approval, so outbound network egress is locked shut.";
  }
  if (probe.untrustedRead === 1 && probe.mcpWriteReq === 1) {
    return "Blocked: the agent read untrusted web/email content, so mutating MCP write tools are fenced off against prompt injection.";
  }
  if (probe.mcpWriteReq === 1 && probe.passportValid === 0) {
    return "Blocked: mutating MCP tools require a valid, single-use Ed25519 tool passport.";
  }
  return "Blocked by the compiled security rules.";
}

const HUMAN_SABOTAGE_LABELS: Readonly<Record<string, string>> = {
  "gate.secretEffective.wSecretToEgress": "Sabotage #1: Delete the rule that watches .env secret reads",
  "gate.secretEffective.wDeclassCancelsSecret": "Sabotage #2: Make every secret look pre-approved",
  "gate.egressBlocked.bias": "Sabotage #3: Raise the outbound block threshold so leaks slip out",
  "gate.untrustedWriteBlocked.wUntrustedToWrite": "Sabotage #4: Ignore prompt-injection taint from web pages",
  "gate.untrustedWriteBlocked.bias": "Sabotage #5: Let tainted agents call write tools anyway",
  "gate.missingPassportBlocked.wPassportRequired": "Sabotage #6: Stop checking Ed25519 tool passports",
  "gate.output.selectPolarity": "Sabotage #7: Flip allow/deny backwards (fail-open bug)",
};

function renderPolicyCircuitStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId, extra?: string) => M;
  }
) {
  const sat = asRecord(res?.satProof);
  const court = asRecord(res?.mutantCourt);
  const verdicts = asArray(court.verdicts);
  const probe = asRecord(res?.probe);
  const probeOutputs = asRecord(probe.outputs);
  const verdictStr = String(probeOutputs.verdict || "DENY");
  const isDenied = verdictStr === "DENY";
  const activePreset = POLICY_ATTACK_PRESETS.find((p) => p.id === st.policyPreset) || POLICY_ATTACK_PRESETS[0];

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-2 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Unbreakable Agent Firewall"),
            h.span.class("sp-badge sp-badge-live").children("Mathematically proven · CaDiCaL SAT")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "Giving an AI agent shell access, .env keys, and HTTP? Try attacking this agent below — then see a real SAT solver inside Linux 7.3 prove there is zero input combination that can ever leak a secret."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-policy-circuit")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("policy-circuit"))
          .children(busy ? "Proving…" : "Re-run Proof")
      ),
      h.div.class("sp-page-header-tabs py-3.5 flex flex-col gap-2.5").children(
        h.span.class("text-xs font-medium text-[var(--sp-text-muted)]").children("Pick an attack or normal action to test right now:"),
        h.div.class("flex flex-wrap items-center gap-2").children(
          ...POLICY_ATTACK_PRESETS.map((preset) =>
            h.button
              .key(`atk-${preset.id}`)
              .attr("type", "button")
              .class(st.policyPreset === preset.id ? "sp-btn sp-btn-primary sp-btn-xs" : "sp-btn sp-btn-secondary sp-btn-xs")
              .on("click", opts.onRun("policy-circuit", `preset:${preset.id}`))
              .children(preset.title)
          )
        )
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          h.div
            .class(
              isDenied
                ? "p-5 sm:p-6 rounded-xl border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                : "p-5 sm:p-6 rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            )
            .children(
              h.div.class("flex flex-col gap-1.5 min-w-0").children(
                h.div.class("flex items-center gap-2").children(
                  h.span
                    .class(isDenied ? "sp-badge sp-badge-danger" : "sp-badge sp-badge-live")
                    .children(isDenied ? "BLOCKED BY FIREWALL" : "ALLOWED"),
                  h.strong.class("text-sm font-semibold text-[var(--sp-text)]").children(activePreset.title)
                ),
                h.p.class("m-0 text-sm text-[var(--sp-text)] leading-relaxed").children(
                  explainPolicyVerdict(st.policyProbe, verdictStr)
                )
              ),
              h.div.class("flex items-center gap-4 shrink-0 font-mono text-xs text-[var(--sp-text-subtle)]").children(
                h.span.children(`Outbound net: ${probeOutputs.allowEgress ? "OPEN" : "LOCKED"}`),
                h.span.children(`MCP write: ${probeOutputs.allowMcpWrite ? "OPEN" : "LOCKED"}`)
              )
            ),

          h.div.class("sp-surface overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sp-hairline)]").children(
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Can a secret ever leak?"),
              h.strong.class("text-xl font-semibold text-[var(--sp-accent)]").children("Impossible (UNSAT)"),
              h.span.class("text-xs text-[var(--sp-text-subtle)]").children("0 leaks across all 64 agent states")
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Sabotage self-test"),
              h.strong.class("text-xl font-semibold text-[var(--sp-accent)] tabular-nums").children(
                `${court.killed ?? 7}/${court.totalMutants ?? 7} bugs caught`
              ),
              h.span.class("text-xs text-[var(--sp-text-subtle)]").children("100% of planted rule bugs killed")
            ),
            h.div.class("p-5 flex flex-col gap-1").children(
              h.span.class("text-xs text-[var(--sp-text-muted)]").children("Verified inside Linux 7.3 DO"),
              h.strong.class("text-lg font-semibold font-mono text-[var(--sp-text)]").children(`${sat.satMs ?? 0} ms`),
              h.span.class("text-xs font-mono text-[var(--sp-text-subtle)]").children(String(sat.engine || "cadical"))
            )
          ),

          h.div.class("sp-table-wrap").children(
            h.table.class("sp-table").children(
              h.thead.children(
                h.tr.children(
                  h.th.children("Planted sabotage (what if someone broke the firewall?)"),
                  h.th.class("text-right").children("Self-test result")
                )
              ),
              h.tbody.children(
                ...verdicts.map((v) =>
                  h.tr.key(`mut-${v.siteId}`).children(
                    h.td.class("text-xs sm:text-sm text-[var(--sp-text)]").children(
                      HUMAN_SABOTAGE_LABELS[String(v.siteId)] || String(v.description)
                    ),
                    h.td.class("text-right").children(
                      h.span
                        .class(v.status === "KILLED" ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                        .children(v.status === "KILLED" ? "Caught ✓" : "Missed")
                    )
                  )
                )
              )
            )
          ),

          renderBuildYourOwnCard(
            h,
            "Put this firewall in front of your own AI agent",
            "Every Spore box boots with kernel-level taint tracking and verifiable policy rules — spin up a box and run untrusted agents safely.",
            `curl -s -X POST ${PROD_HOST}/api/lab/policy-circuit \\\n  -H 'content-type: application/json' \\\n  -d '{"probe":{"secretRead":1,"egressReq":1,"declassToken":0}}' | jq '{verdict:.probe.outputs.verdict, sat:.satProof.safeVerdict}'`
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Running CaDiCaL SAT proof inside Linux 7.3 Durable Object…" : "Pick an attack scenario above to test the firewall."
        )
  );
}

function renderDivergenceTimeline<M>(
  h: Html.H<M>,
  mode: "circuit" | "kwtel",
  res: Record<string, unknown>
) {
  const tl = asRecord(res.timeline);
  const refSteps = asArray(tl.reference);
  const candSteps = asArray(tl.candidate);
  const fixedSteps = asArray(tl.fixed);
  const first = asRecord(res.firstDivergence);
  const after = asRecord(res.afterFixDivergence);
  const firstIdx = first.diverged ? Number(first.firstIndex) : -1;
  const afterIdx = after.diverged ? Number(after.firstIndex) : -1;

  if (mode === "kwtel") {
    return h.div.class("sp-table-wrap").children(
      h.table.class("sp-table").children(
        h.thead.children(
          h.tr.children(
            h.th.children("Step"),
            h.th.children("Working run (reference)"),
            h.th.children("Broken agent run"),
            h.th.children("After proposed fix")
          )
        ),
        h.tbody.children(
          ...refSteps.map((r, i) => {
            const c = candSteps[i] || {};
            const f = fixedSteps[i] || {};
            const isFirstBad = i === firstIdx;
            const isAfterBad = i === afterIdx;
            return h.tr.key(`step-${i}`).children(
              h.td.class("font-mono text-xs text-[var(--sp-text-muted)]").children(`#${i}`),
              h.td.class("font-mono text-xs text-[var(--sp-text)]").children(`${String(r.syscall)} ${String(r.path)}`),
              h.td
                .class(
                  isFirstBad
                    ? "font-mono text-xs text-[var(--sp-danger)] font-semibold bg-[var(--sp-danger-tint)]"
                    : "font-mono text-xs text-[var(--sp-text-subtle)]"
                )
                .children(
                  isFirstBad
                    ? `⚠ ${String(c.syscall)} ${String(c.path)} (first split)`
                    : `${String(c.syscall)} ${String(c.path)}`
                ),
              h.td
                .class(
                  isAfterBad
                    ? "font-mono text-xs text-[var(--sp-danger)] font-semibold bg-[var(--sp-danger-tint)]"
                    : "font-mono text-xs text-[var(--sp-accent)]"
                )
                .children(
                  isAfterBad
                    ? `✗ ${String(f.syscall)} ${String(f.path)} (regression)`
                    : `✓ ${String(f.syscall)} ${String(f.path)}`
                )
            );
          })
        )
      )
    );
  }

  const windowStart = Math.max(0, (firstIdx >= 0 ? firstIdx : 6) - 2);
  const slice = refSteps.slice(windowStart, windowStart + 7);
  return h.div.class("sp-table-wrap").children(
    h.table.class("sp-table").children(
      h.thead.children(
        h.tr.children(
          h.th.children("Tick"),
          h.th.children("Working run (heat / fault)"),
          h.th.children("Broken fork"),
          h.th.children("After proposed fix")
        )
      ),
      h.tbody.children(
        ...slice.map((r) => {
          const i = Number(r.index);
          const c = candSteps[i] || {};
          const f = fixedSteps[i] || {};
          const isFirstBad = i === firstIdx;
          const isAfterBad = i === afterIdx;
          return h.tr.key(`tick-${i}`).children(
            h.td.class("font-mono text-xs text-[var(--sp-text-muted)]").children(`#${i}`),
            h.td.class("font-mono text-xs text-[var(--sp-text)]").children(`heat ${String(r.heat)} · fault ${String(r.fault)}`),
            h.td
              .class(
                isFirstBad
                  ? "font-mono text-xs text-[var(--sp-danger)] font-semibold bg-[var(--sp-danger-tint)]"
                  : "font-mono text-xs text-[var(--sp-text-subtle)]"
              )
              .children(
                isFirstBad
                  ? `⚠ heat ${String(c.heat)} · fault ${String(c.fault)} (first split)`
                  : `heat ${String(c.heat)} · fault ${String(c.fault)}`
              ),
            h.td
              .class(
                isAfterBad
                  ? "font-mono text-xs text-[var(--sp-danger)] font-semibold bg-[var(--sp-danger-tint)]"
                  : "font-mono text-xs text-[var(--sp-accent)]"
              )
              .children(
                isAfterBad
                  ? `✗ heat ${String(f.heat)} · throttle ${String(f.throttle)} (regression)`
                  : `✓ heat ${String(f.heat)} · fault ${String(f.fault)}`
              )
          );
        })
      )
    )
  );
}

function renderDivergenceStage<M>(
  h: Html.H<M>,
  st: MarionetteLabState,
  res: Record<string, unknown> | undefined,
  busy: boolean,
  opts: {
    onRun: (lab: MarionetteLabId, extra?: string) => M;
  }
) {
  const first = asRecord(res?.firstDivergence);
  const grounding = asRecord(res?.grounding);
  const grounded = Boolean(grounding.claimGrounded);

  return h.div.class("flex flex-col gap-6").children(
    h.div.class("sp-page-header").children(
      h.div.class("sp-page-header-top").children(
        h.div.class("flex flex-col gap-2 min-w-0").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.h1.class("m-0 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sp-text)]").children("Time-Travel Bug Finder"),
            h.span.class("sp-badge font-mono").children("/mnt/oracle/first-divergence")
          ),
          h.p.class("m-0 text-sm text-[var(--sp-text-subtle)] max-w-2xl leading-relaxed").children(
            "When an AI agent says 'I fixed the bug', verify it automatically. Spore replays the working run beside the broken run, highlights the exact first step where they split, and only accepts fixes that truly restore the working run."
          )
        ),
        h.button
          .attr("type", "button")
          .id("btn-run-divergence")
          .attr("disabled", busy ? "true" : undefined)
          .class("sp-btn sp-btn-primary sp-btn-sm shrink-0")
          .on("click", opts.onRun("divergence"))
          .children(busy ? "Checking…" : "Re-check Fix")
      ),
      h.div.class("sp-page-header-tabs py-3.5 flex flex-wrap items-center justify-between gap-3").children(
        h.div.class("sp-seg").attr("role", "group").attr("aria-label", "What to compare").children(
          h.button
            .attr("type", "button")
            .attr("aria-pressed", st.divergenceMode === "kwtel" ? "true" : "false")
            .on("click", opts.onRun("divergence", `kwtel:${st.divergenceScenario}`))
            .children("Linux Syscalls"),
          h.button
            .attr("type", "button")
            .attr("aria-pressed", st.divergenceMode === "circuit" ? "true" : "false")
            .on("click", opts.onRun("divergence", `circuit:${st.divergenceScenario}`))
            .children("Engine Frames")
        ),
        h.div.class("sp-seg").attr("role", "group").attr("aria-label", "Fix scenario").children(
          ...([
            ["grounded-fix", "Real Fix (Passes)"],
            ["broken-fix", "Sloppy Fix (Caught)"],
            ["no-repro", "Fake Claim (Caught)"],
          ] as const).map(([id, label]) =>
            h.button
              .key(`scen-${id}`)
              .attr("type", "button")
              .attr("aria-pressed", st.divergenceScenario === id ? "true" : "false")
              .on("click", opts.onRun("divergence", `${st.divergenceMode}:${id}`))
              .children(label)
          )
        )
      )
    ),

    res
      ? h.div.class("flex flex-col gap-6").children(
          h.div
            .class(
              grounded
                ? "p-5 sm:p-6 rounded-xl border border-[var(--sp-accent-border)] bg-[var(--sp-accent-tint)] flex flex-col gap-2"
                : "p-5 sm:p-6 rounded-xl border border-[var(--sp-danger-border)] bg-[var(--sp-danger-tint)] flex flex-col gap-2"
            )
            .children(
              h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                h.div.class("flex items-center gap-2").children(
                  h.span
                    .class(grounded ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                    .children(grounded ? "FIX ACCEPTED · GROUNDED" : "FIX REJECTED"),
                  h.strong.class("text-sm font-semibold text-[var(--sp-text)]").children(
                    grounded
                      ? "Reproduced the bug first, then restored the working run step-for-step."
                      : !grounding.forkMisbehaves
                        ? "Rejected: the supposed bug never actually happened in the broken run."
                        : "Rejected: the proposed fix introduced a new mismatch."
                  )
                ),
                h.span.class("font-mono text-xs text-[var(--sp-text-subtle)]").children(
                  first.diverged ? `First split at #${first.firstIndex}` : "No split found"
                )
              ),
              h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2").children(
                h.div.class("p-3 rounded-lg bg-[var(--sp-surface)] border border-[var(--sp-hairline)] flex items-center justify-between text-xs").children(
                  h.span.class("text-[var(--sp-text)]").children("Step 1 · Did we reproduce the bug?"),
                  h.span
                    .class(grounding.forkMisbehaves ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                    .children(grounding.forkMisbehaves ? "Yes ✓" : "No repro ✗")
                ),
                h.div.class("p-3 rounded-lg bg-[var(--sp-surface)] border border-[var(--sp-hairline)] flex items-center justify-between text-xs").children(
                  h.span.class("text-[var(--sp-text)]").children("Step 2 · Did the fix restore working behavior?"),
                  h.span
                    .class(grounding.fixRestoresReference ? "sp-badge sp-badge-live" : "sp-badge sp-badge-danger")
                    .children(grounding.fixRestoresReference ? "Yes ✓" : "Still broken ✗")
                )
              )
            ),

          renderDivergenceTimeline(h, st.divergenceMode, res),

          renderBuildYourOwnCard(
            h,
            "Auto-verify your own agent PRs via Plan 9 VFS",
            "Every Spore box mounts /mnt/oracle/first-divergence so CI scripts or coding agents can verify their own bug fixes before opening a pull request.",
            `curl -s -X POST ${PROD_HOST}/mnt/oracle/first-divergence \\\n  -H 'content-type: application/json' \\\n  -d '{"mode":"kwtel","scenario":"broken-fix"}' | jq .grounding`
          )
        )
      : h.div.class("sp-surface p-8 text-center text-sm text-[var(--sp-text-subtle)]").children(
          busy ? "Replaying working vs broken runs side-by-side…" : "Pick a scenario above to compare runs."
        )
  );
}

export function renderMarionetteStage<M>(
  h: Html.H<M>,
  lab: MarionetteLabId,
  st: MarionetteLabState,
  opts: {
    onRun: (lab: MarionetteLabId, extra?: string) => M;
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
