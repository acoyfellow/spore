export const spec = {
  id: "workspace-core-loop",
  maxStates: 2500,
  validConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: false,
    allowTraversalWrite: false,
  },
  brokenConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: true,
    allowTraversalWrite: false,
  },
  expectedBrokenInvariant: "PrunedRewindPreservesWorkspace",

  init() {
    return {
      step: 0,
      fileCount: 0,
      retainedSteps: [],
      lastRewindOk: true,
      traversalAccepted: false,
      wipedByPrunedRewind: false,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (s.step < cfg.maxSnapshots + 2) {
      const nextStep = s.step + 1;
      const retained = [...s.retainedSteps, nextStep].slice(-cfg.maxSnapshots);
      out.push({
        action: "write_and_commit",
        next: {
          ...s,
          step: nextStep,
          fileCount: Math.min(3, s.fileCount + 1),
          retainedSteps: retained,
          lastRewindOk: true,
        },
      });
    }
    if (s.retainedSteps.length > 0) {
      const target = s.retainedSteps[0];
      out.push({
        action: "rewind_retained",
        next: {
          ...s,
          step: target,
          retainedSteps: s.retainedSteps.filter((n) => n <= target),
          lastRewindOk: true,
        },
      });
    }
    if (s.step > cfg.maxSnapshots && !s.retainedSteps.includes(1)) {
      out.push({
        action: "rewind_pruned",
        next: cfg.wipeOnPrunedRewind
          ? { ...s, fileCount: 0, lastRewindOk: false, wipedByPrunedRewind: true }
          : { ...s, lastRewindOk: false },
      });
    }
    out.push({
      action: "attempt_traversal_path",
      next: cfg.allowTraversalWrite ? { ...s, traversalAccepted: true } : { ...s },
    });
    return out;
  },

  invariants: {
    PrunedRewindPreservesWorkspace(s) {
      return !s.wipedByPrunedRewind;
    },
    TraversalAlwaysRejected(s) {
      return !s.traversalAccepted;
    },
    RetainedStepsBounded(s, cfg) {
      return s.retainedSteps.length <= cfg.maxSnapshots;
    },
    FileCountNonNegative(s) {
      return s.fileCount >= 0;
    },
  },
};

export default spec;
