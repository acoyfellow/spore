import {accountHandler} from "../src/mcp-account.mjs";
import {validReservation} from "../src/spores/fork.mjs";
import {classifyMcpToolAction} from "../src/mcp.mjs";
export const spec = {
  id: "workspace-core-loop",
  maxStates: 2500,
  validConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: false,
    allowTraversalWrite: false,
    crewCommitGuardsRefs: true,
    githubPublishRequiresOwner: true,
  },
  brokenConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: true,
    allowTraversalWrite: false,
    crewCommitGuardsRefs: true,
    githubPublishRequiresOwner: true,
  },
  crewCommitBrokenConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: false,
    allowTraversalWrite: false,
    crewCommitGuardsRefs: false,
    githubPublishRequiresOwner: true,
  },
  githubPublishBrokenConfig: {
    maxSnapshots: 3,
    wipeOnPrunedRewind: false,
    allowTraversalWrite: false,
    crewCommitGuardsRefs: true,
    githubPublishRequiresOwner: false,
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
      crewCommitMovedProtectedRef: false,
      crewCommitLandedOnTrunk: false,
      crewPublishedWithoutOwner: false,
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
    for (const target of ["branch_box_feature_ref", "branch_box_main_ref", "trunk_box_feature_ref"]) {
      const protectedRef = target === "branch_box_main_ref";
      const trunkBox = target === "trunk_box_feature_ref";
      const accepted = !cfg.crewCommitGuardsRefs || (!protectedRef && !trunkBox);
      out.push({
        action: `crew_git_commit_${target}`,
        next: accepted
          ? {
              ...s,
              crewCommitMovedProtectedRef: s.crewCommitMovedProtectedRef || protectedRef,
              crewCommitLandedOnTrunk: s.crewCommitLandedOnTrunk || trunkBox,
            }
          : { ...s },
      });
    }
    out.push({
      action: "crew_github_publish_without_owner",
      next: cfg.githubPublishRequiresOwner ? { ...s } : { ...s, crewPublishedWithoutOwner: true },
    });
    out.push({
      action: "attempt_traversal_path",
      next: cfg.allowTraversalWrite ? { ...s, traversalAccepted: true } : { ...s },
    });
    return out;
  },

  invariants: {
    AccountToolsExcludeAnonymousAndScopedCrew() {
      return !accountHandler({}) && !accountHandler({identity:{authenticated:true,user:{email:"crew@example.test"},authMode:"crew-passport"}});
    },
    ForkCommandsKeepDestinationOrder() {
      const valid=boxes=>validReservation(['a','b'],boxes,'u','u--src');
      return valid(['u--a','u--b']) && !valid(['u--b','u--a']) && !valid(['u--a','v--b']) && !valid(['u--a','u--b','u--c']);
    },
    PrunedRewindPreservesWorkspace(s) {
      return !s.wipedByPrunedRewind;
    },
    TraversalAlwaysRejected(s) {
      return !s.traversalAccepted;
    },
    RetainedStepsBounded(s, cfg) {
      return s.retainedSteps.length <= cfg.maxSnapshots;
    },
    CrewCommitNeverMovesMainOrTrunk(s) {
      return !s.crewCommitMovedProtectedRef && !s.crewCommitLandedOnTrunk;
    },
    CrewGithubPublishRequiresOwner(s) {
      return !s.crewPublishedWithoutOwner && classifyMcpToolAction("github_publish") === "write" && classifyMcpToolAction("github_sync_status") === "read";
    },
    FileCountNonNegative(s) {
      return s.fileCount >= 0;
    },
  },
};

export default spec;
