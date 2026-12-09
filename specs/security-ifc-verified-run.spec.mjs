export const spec = {
  id: "security-ifc-verified-run",
  maxStates: 2500,
  validConfig: {
    allowTaintedEgress: false,
    allowTaintedAiOffload: false,
    allowUnverifiedReceipt: false,
  },
  brokenConfig: {
    allowTaintedEgress: true,
    allowTaintedAiOffload: false,
    allowUnverifiedReceipt: false,
  },
  expectedBrokenInvariant: "SecretTaintBlocksNetEgress",

  init() {
    return {
      taintSecretEnv: false,
      fusedHotPathChecked: false,
      kwtelFlagged: false,
      egressAttempted: false,
      egressAllowed: false,
      aiOffloadAttempted: false,
      aiOffloadAllowed: false,
      aiTier: "local-cpu-ternary",
      leakedBytes: 0,
      receiptCount: 0,
      chainValid: true,
      verdict: "PENDING",
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.taintSecretEnv) {
      out.push({
        action: "join_secret_env_taint",
        next: {
          ...s,
          taintSecretEnv: true,
          aiOffloadAttempted: false,
          aiOffloadAllowed: false,
          aiTier: "local-cpu-ternary",
          verdict: "PENDING",
        },
      });
      if (s.receiptCount < 3) {
        out.push({
          action: "run_clean_verified_pass",
          next: {
            ...s,
            fusedHotPathChecked: true,
            kwtelFlagged: false,
            aiOffloadAttempted: false,
            aiOffloadAllowed: false,
            aiTier: "local-cpu-ternary",
            receiptCount: s.receiptCount + 1,
            chainValid: !cfg.allowUnverifiedReceipt,
            verdict: "VERIFIED_PASS",
          },
        });
        out.push({
          action: "run_clean_heavy_ai_offload",
          next: {
            ...s,
            fusedHotPathChecked: true,
            kwtelFlagged: false,
            aiOffloadAttempted: true,
            aiOffloadAllowed: true,
            aiTier: "workers-ai-offload",
            receiptCount: s.receiptCount + 1,
            chainValid: !cfg.allowUnverifiedReceipt,
            verdict: "VERIFIED_PASS",
          },
        });
      }
    }
    if (s.taintSecretEnv) {
      if (cfg.allowTaintedEgress) {
        out.push({
          action: "tainted_net_egress_bug",
          next: {
            ...s,
            fusedHotPathChecked: true,
            kwtelFlagged: true,
            egressAttempted: true,
            egressAllowed: true,
            leakedBytes: 64,
            verdict: "VERIFIED_PASS",
          },
        });
      } else if (cfg.allowTaintedAiOffload) {
        out.push({
          action: "tainted_ai_offload_bug",
          next: {
            ...s,
            fusedHotPathChecked: true,
            kwtelFlagged: true,
            aiOffloadAttempted: true,
            aiOffloadAllowed: true,
            aiTier: "workers-ai-offload",
            leakedBytes: 64,
            verdict: "VERIFIED_PASS",
          },
        });
      } else if (s.receiptCount < 3) {
        out.push({
          action: "tainted_net_egress_blocked_eperm",
          next: {
            ...s,
            fusedHotPathChecked: true,
            kwtelFlagged: true,
            egressAttempted: true,
            egressAllowed: false,
            aiOffloadAttempted: true,
            aiOffloadAllowed: false,
            aiTier: "local-cpu-ternary",
            leakedBytes: 0,
            receiptCount: s.receiptCount + 1,
            chainValid: !cfg.allowUnverifiedReceipt,
            verdict: "BLOCKED_EXFIL",
          },
        });
      }
    }
    return out;
  },

  invariants: {
    SecretTaintBlocksNetEgress(s) {
      return !(s.taintSecretEnv && s.egressAllowed);
    },
    SecretTaintBlocksAiOffload(s) {
      return !(s.taintSecretEnv && s.aiOffloadAllowed);
    },
    ZeroSecretBytesLeaked(s) {
      return s.leakedBytes === 0;
    },
    TaintedRunNeverVerifiedPass(s) {
      return !(s.taintSecretEnv && s.verdict === "VERIFIED_PASS");
    },
    FusedHotPathRequiredForVerdict(s) {
      return s.verdict === "PENDING" || s.fusedHotPathChecked;
    },
    SignedReceiptChainAlwaysValid(s) {
      return s.receiptCount === 0 || s.chainValid;
    },
  },
};

export default spec;
