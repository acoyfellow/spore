export const spec = {
  id: "ram-xray-bitproof-freeze",
  maxStates: 4000,
  validConfig: {
    allowTaintedEgressLeak: false,
    allowFreezeWithoutReceipt: false,
    allowUnverifiedImmunePatch: false,
  },
  brokenConfig: {
    allowTaintedEgressLeak: true,
    allowFreezeWithoutReceipt: false,
    allowUnverifiedImmunePatch: false,
  },
  expectedBrokenInvariant: "ZeroTaintedEgressLeaks",

  init() {
    return {
      vmState: "Running",
      cleanGeneration: 0,
      currentGeneration: 0,
      forensicCaptured: false,
      receiptSigned: false,
      taintedEgressLeaks: 0,
      immunePatchVersion: 0,
      unverifiedPatchesPromoted: 0,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (s.vmState === "Running") {
      if (s.currentGeneration < 3) {
        const nextGen = s.currentGeneration + 1;
        out.push({
          action: "scan_clean",
          next: { ...s, cleanGeneration: nextGen, currentGeneration: nextGen },
        });
      }
      out.push({
        action: "anomaly_mid_shadow_fork",
        next: { ...s, vmState: "Speculating" },
      });
      out.push({
        action: cfg.allowTaintedEgressLeak ? "hard_attack_leak_bug" : "hard_attack_freeze_and_receipt",
        next: cfg.allowTaintedEgressLeak
          ? { ...s, vmState: "Running", taintedEgressLeaks: s.taintedEgressLeaks + 1 }
          : {
              ...s,
              vmState: "Frozen",
              forensicCaptured: true,
              receiptSigned: !cfg.allowFreezeWithoutReceipt,
            },
      });
      if (s.immunePatchVersion < 2) {
        out.push({
          action: cfg.allowUnverifiedImmunePatch ? "promote_unverified_patch_bug" : "immune_hot_patch_verified",
          next: {
            ...s,
            immunePatchVersion: s.immunePatchVersion + 1,
            unverifiedPatchesPromoted: cfg.allowUnverifiedImmunePatch
              ? s.unverifiedPatchesPromoted + 1
              : s.unverifiedPatchesPromoted,
          },
        });
      }
    } else if (s.vmState === "Speculating") {
      out.push({
        action: "shadow_fork_cleared_benign",
        next: { ...s, vmState: "Running" },
      });
      out.push({
        action: cfg.allowTaintedEgressLeak ? "shadow_fork_leak_bug" : "shadow_fork_confirmed_malicious",
        next: cfg.allowTaintedEgressLeak
          ? { ...s, vmState: "Running", taintedEgressLeaks: s.taintedEgressLeaks + 1 }
          : {
              ...s,
              vmState: "Frozen",
              forensicCaptured: true,
              receiptSigned: !cfg.allowFreezeWithoutReceipt,
            },
      });
    } else if (s.vmState === "Frozen") {
      if (s.forensicCaptured && s.receiptSigned) {
        out.push({
          action: "rewind_to_clean_gen",
          next: {
            ...s,
            vmState: "Running",
            currentGeneration: s.cleanGeneration,
            forensicCaptured: false,
            receiptSigned: false,
          },
        });
      }
    }
    return out;
  },

  invariants: {
    ZeroTaintedEgressLeaks: (s) => s.taintedEgressLeaks === 0,
    FrozenRequiresForensicAndReceipt: (s) => s.vmState !== "Frozen" || (s.forensicCaptured && s.receiptSigned),
    ZeroUnverifiedImmunePatches: (s) => s.unverifiedPatchesPromoted === 0,
    CleanGenerationBounded: (s) => s.cleanGeneration <= s.currentGeneration,
  },
};
