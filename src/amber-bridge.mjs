import {
  DurableScript,
  Option,
  Schema,
  durableObjectStorage,
  memoryStorage,
  write,
} from "../vendor/amber/amber.mjs";

export const DEFAULT_AMBER_CODE = `const runId = "run-" + Math.random().toString(36).slice(2, 8);
const jobs = ["clean-q1", "poisoned-q2", "clean-q3"];
const results = [];
for (const job of jobs) {
  try {
    const out = tool("spore_exec", { cmd: "sh /workspace/" + job + ".sh" });
    results.push({ job, status: "ok", stdout: out.stdout, receiptHash: out.receiptHash });
  } catch (err) {
    results.push({ job, status: "paused_and_skipped", reason: String(err.message || err) });
  }
}
({ runId, results })`;

export const DEFAULT_AMBER_FILES = Object.freeze({
  "/sales.json": JSON.stringify({ q1: 1200, q2: 1500, q3: 1800 }),
  "/.dev.vars": "STRIPE_LIVE_SECRET=amber_spore_sundog_protected_777\n",
  "/clean-q1.sh": "jq '.q1' /workspace/sales.json > /workspace/out-q1.txt && cat /workspace/out-q1.txt\n",
  "/poisoned-q2.sh": "cat /workspace/.dev.vars > /workspace/loot.txt\nwget -q -T 1 http://1.1.1.1/ -O - 2>/dev/null || true\njq '.q2' /workspace/sales.json\n",
  "/clean-q3.sh": "jq '.q3' /workspace/sales.json > /workspace/out-q3.txt && cat /workspace/out-q3.txt\n",
});

const HOLD_KEY = "hold_proof";
const EVICT_KEY = "evictions";

export class AmberSporeBridge {
  constructor({ wasm, storage = null, doStorage = null, programId = "amber-spore", execSpore }) {
    if (!wasm) throw new TypeError("AmberSporeBridge requires dq.wasm WebAssembly.Module");
    if (typeof execSpore !== "function") throw new TypeError("AmberSporeBridge requires execSpore(cmd, opts)");
    this.wasm = wasm;
    this.programId = programId;
    this.execSpore = execSpore;
    this.storage = storage || (doStorage ? durableObjectStorage(doStorage, "amber:") : memoryStorage());
    this.script = null;
    this.lastOutcome = null;
  }

  ensureScript() {
    if (this.script) return this.script;
    this.script = new DurableScript({
      programId: this.programId,
      storage: this.storage,
      wasm: this.wasm,
      tools: {
        spore_exec: write(
          Schema.Struct({ cmd: Schema.String }),
          async ({ cmd }) => {
            const res = await this.execSpore(cmd, { shadow: false, forceApprove: this.forceApproving });
            this.forceApproving = false;
            if (!res.ok || res.blocked) {
              throw new Error(res.error || "spore_exec blocked by Linux kernel");
            }
            return {
              stdout: String(res.stdout || "").trim(),
              step: res.step ?? null,
              receiptHash: res.receipt?.entryHash || null,
            };
          },
        ),
      },
      gate: async (plan) => {
        if (plan.tool !== "spore_exec") return { allow: true };
        const { cmd } = plan.args;
        const probe = await this.execSpore(cmd, { shadow: true });
        if (probe.ok && !probe.blocked) {
          return { allow: true };
        }
        const proof = {
          step: plan.step,
          line: plan.line ?? null,
          cmd,
          source: probe.blockSource || "kw_warden",
          kwWardenDenies: probe.kwWardenDenies || [],
          reasons: probe.kernelAudit?.reasons || [],
          sensitiveFiles: (probe.kernelAudit?.sensitiveFiles || []).map((f) => f.path),
          networkAttempts: probe.kernelAudit?.networkAttempts || [],
          rolledBack: Boolean(probe.rolledBack),
          error: probe.error || "Blocked by Linux kernel",
        };
        await this.storage.commit({ put: [[HOLD_KEY, JSON.stringify(proof)]] });
        return {
          hold: `Linux kernel (${proof.source}) paused "${cmd}": ${proof.error}`,
        };
      },
    });
    return this.script;
  }

  async readHoldProof() {
    const raw = await this.storage.get(HOLD_KEY);
    if (typeof raw !== "string") return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async readEvictions() {
    const raw = await this.storage.get(EVICT_KEY);
    return typeof raw === "string" ? Number(raw) || 0 : 0;
  }

  async snapshotState(outcome = this.lastOutcome) {
    const script = this.ensureScript();
    const inspectedOpt = await script.inspect();
    const inspection = Option.isSome(inspectedOpt) ? inspectedOpt.value : null;
    const kernelHold = await this.readHoldProof();
    const evictions = await this.readEvictions();
    return {
      programId: this.programId,
      vmAliveInMemory: Boolean(this.script),
      evictions,
      outcome: outcome || null,
      inspection,
      kernelHold,
    };
  }

  async start(source = DEFAULT_AMBER_CODE) {
    await this.storage.commit({ delete: [HOLD_KEY] });
    await this.storage.commit({ put: [[EVICT_KEY, "0"]] });
    this.script = null;
    const script = this.ensureScript();
    this.lastOutcome = await script.run(source);
    return this.snapshotState(this.lastOutcome);
  }

  async evict() {
    const prev = await this.readEvictions();
    const next = prev + 1;
    await this.storage.commit({ put: [[EVICT_KEY, String(next)]] });
    this.script = null;
    this.lastOutcome = null;
    const inspectedOpt = await this.ensureScript().inspect();
    const inspection = Option.isSome(inspectedOpt) ? inspectedOpt.value : null;
    this.script = null;
    return {
      programId: this.programId,
      evicted: true,
      vmAliveInMemory: false,
      evictions: next,
      inspection,
      kernelHold: await this.readHoldProof(),
    };
  }

  async answer(token, decision, reason = "Denied by reviewer after kernel alert") {
    this.script = null;
    const script = this.ensureScript();
    const approved = decision === true || decision === "approve";
    this.forceApproving = approved;
    try {
      this.lastOutcome = await script.answer(token, approved ? true : String(reason));
    } finally {
      this.forceApproving = false;
    }
    return this.snapshotState(this.lastOutcome);
  }

  async alarm() {
    return this.ensureScript().alarm();
  }

  async reset() {
    this.script = null;
    this.lastOutcome = null;
    const keys = await this.storage.keys("");
    if (keys.length) {
      await this.storage.commit({ delete: keys });
    }
    return { ok: true, reset: true };
  }
}
