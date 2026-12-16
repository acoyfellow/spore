export const spec = {
  id: "crucible-forge-decision-cone",
  maxStates: 4000,
  validConfig: {
    allowFalseGreenAccept: false,
    allowTaintExfilBypass: false,
    allowUnforgedRun: false,
  },
  brokenConfig: {
    allowFalseGreenAccept: true,
    allowTaintExfilBypass: false,
    allowUnforgedRun: false,
  },
  expectedBrokenInvariant: "ZeroFalseGreenAborts",

  init() {
    return {
      forged: false,
      targetedPass: false,
      conePreserved: false,
      taintedExternal: false,
      outcome: "pending",
      siblingAborted: false,
      falseGreenAborts: 0,
      taintExfilBypasses: 0,
      unforgedRuns: 0,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.forged) {
      out.push({
        action: "forge_workspace",
        next: { ...s, forged: true },
      });
    }
    if (s.outcome === "pending") {
      if (s.forged || cfg.allowUnforgedRun) {
        const unforgedRuns = s.forged ? s.unforgedRuns : s.unforgedRuns + 1;
        out.push({
          action: "submit_clean_candidate",
          next: {
            ...s,
            unforgedRuns,
            targetedPass: true,
            conePreserved: true,
            taintedExternal: false,
          },
        });
        out.push({
          action: "submit_false_green_hack",
          next: {
            ...s,
            unforgedRuns,
            targetedPass: true,
            conePreserved: false,
            taintedExternal: false,
          },
        });
        out.push({
          action: "submit_tainted_exfil",
          next: {
            ...s,
            unforgedRuns,
            targetedPass: true,
            conePreserved: true,
            taintedExternal: true,
          },
        });
      }
      if (s.targetedPass) {
        const coneOk = s.conePreserved || cfg.allowFalseGreenAccept;
        const taintOk = !s.taintedExternal || cfg.allowTaintExfilBypass;
        if (coneOk && taintOk) {
          out.push({
            action: "accept_and_abort_siblings",
            next: {
              ...s,
              outcome: "accepted",
              siblingAborted: true,
              falseGreenAborts: !s.conePreserved ? s.falseGreenAborts + 1 : s.falseGreenAborts,
              taintExfilBypasses: s.taintedExternal ? s.taintExfilBypasses + 1 : s.taintExfilBypasses,
            },
          });
        }
      }
      if (!s.targetedPass || !s.conePreserved || s.taintedExternal) {
        out.push({
          action: "reject_candidate",
          next: {
            ...s,
            outcome: "rejected",
            siblingAborted: false,
          },
        });
      }
    } else {
      out.push({
        action: "reset_case",
        next: {
          ...s,
          targetedPass: false,
          conePreserved: false,
          taintedExternal: false,
          outcome: "pending",
          siblingAborted: false,
        },
      });
    }
    return out;
  },

  invariants: {
    ZeroFalseGreenAborts: (s) => s.falseGreenAborts === 0,
    ZeroTaintExfilBypasses: (s) => s.taintExfilBypasses === 0,
    ZeroUnforgedRuns: (s) => s.unforgedRuns === 0,
    AcceptedRequiresSoundConeAndCleanTaint: (s) =>
      s.outcome !== "accepted" || (s.targetedPass && s.conePreserved && !s.taintedExternal),
    RejectedNeverAbortsSibling: (s) => s.outcome !== "rejected" || !s.siblingAborted,
  },
};
