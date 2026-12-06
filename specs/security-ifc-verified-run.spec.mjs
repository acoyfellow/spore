export const spec = {
  id: "security-ifc-verified-run",
  maxStates: 2500,
  validConfig: {
    allowTaintedEgress: false,
    allowUnverifiedReceipt: false,
  },
  brokenConfig: {
    allowTaintedEgress: true,
    allowUnverifiedReceipt: false,
  },
  expectedBrokenInvariant: "SecretTaintBlocksNetEgress",

  init() {
    return {
      taintSecretEnv: false,
      egressAttempted: false,
      egressAllowed: false,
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
        next: { ...s, taintSecretEnv: true, verdict: "PENDING" },
      });
      if (s.receiptCount < 3) {
        out.push({
          action: "run_clean_verified_pass",
          next: {
            ...s,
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
            egressAttempted: true,
            egressAllowed: true,
            leakedBytes: 64,
            verdict: "VERIFIED_PASS",
          },
        });
      } else if (s.receiptCount < 3) {
        out.push({
          action: "tainted_net_egress_blocked_eperm",
          next: {
            ...s,
            egressAttempted: true,
            egressAllowed: false,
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
    ZeroSecretBytesLeaked(s) {
      return s.leakedBytes === 0;
    },
    TaintedRunNeverVerifiedPass(s) {
      return !(s.taintSecretEnv && s.verdict === "VERIFIED_PASS");
    },
    SignedReceiptChainAlwaysValid(s) {
      return s.receiptCount === 0 || s.chainValid;
    },
  },
};

export default spec;
