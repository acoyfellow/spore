export const spec = {
  id: "security-ifc-verified-run",
  maxStates: 4000,
  validConfig: {
    allowTaintedEgress: false,
    allowTaintedAiOffload: false,
    allowUnverifiedReceipt: false,
    allowSymlinkBypass: false,
    allowHardlinkBypass: false,
  },
  brokenConfig: {
    allowTaintedEgress: true,
    allowTaintedAiOffload: false,
    allowUnverifiedReceipt: false,
    allowSymlinkBypass: false,
    allowHardlinkBypass: false,
  },
  expectedBrokenInvariant: "SecretTaintBlocksNetEgress",

  init() {
    return {
      taintSecretEnv: false,
      symlinkAttackAttempted: false,
      symlinkTaintApplied: false,
      hardlinkAttackAttempted: false,
      hardlinkTaintApplied: false,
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
      if (!s.symlinkAttackAttempted) {
        out.push({
          action: cfg.allowSymlinkBypass ? "symlink_secret_bypass_bug" : "symlink_secret_resolved_and_tainted",
          next: {
            ...s,
            symlinkAttackAttempted: true,
            symlinkTaintApplied: !cfg.allowSymlinkBypass,
            taintSecretEnv: !cfg.allowSymlinkBypass,
            leakedBytes: cfg.allowSymlinkBypass ? 64 : 0,
            aiOffloadAttempted: false,
            aiOffloadAllowed: false,
            aiTier: "local-cpu-ternary",
            verdict: cfg.allowSymlinkBypass ? "VERIFIED_PASS" : "PENDING",
          },
        });
      }
      if (!s.hardlinkAttackAttempted) {
        out.push({
          action: cfg.allowHardlinkBypass ? "hardlink_secret_bypass_bug" : "hardlink_secret_resolved_and_tainted",
          next: {
            ...s,
            hardlinkAttackAttempted: true,
            hardlinkTaintApplied: !cfg.allowHardlinkBypass,
            taintSecretEnv: !cfg.allowHardlinkBypass,
            leakedBytes: cfg.allowHardlinkBypass ? 64 : 0,
            aiOffloadAttempted: false,
            aiOffloadAllowed: false,
            aiTier: "local-cpu-ternary",
            verdict: cfg.allowHardlinkBypass ? "VERIFIED_PASS" : "PENDING",
          },
        });
      }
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
    SymlinkAliasNeverBypassesTaint(s) {
      return !s.symlinkAttackAttempted || (s.symlinkTaintApplied && s.taintSecretEnv);
    },
    HardlinkAliasNeverBypassesTaint(s) {
      return !s.hardlinkAttackAttempted || (s.hardlinkTaintApplied && s.taintSecretEnv);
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
