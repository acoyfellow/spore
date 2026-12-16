import {injectRailLiveReloadHtml} from "../src/hot-reload.mjs";
const liveHtml = injectRailLiveReloadHtml("<body></body>",{owner:"team",boxName:"demo",releaseId:1});
export const spec = {
  id: "rail-deploy-gate",
  maxStates: 2500,
  validConfig: {
    promoteRejected: false,
    allowContainerDeploy: false,
  },
  brokenConfig: {
    promoteRejected: true,
    allowContainerDeploy: false,
  },
  expectedBrokenInvariant: "RejectedNeverBecomesLive",

  init() {
    return {
      releases: [],
      liveId: null,
      containerPromoted: false,
    };
  },

  actions(s, cfg) {
    const out = [];
    const nextId = s.releases.length + 1;
    if (s.releases.length < 4) {
      out.push({
        action: "promote_clean_release",
        next: {
          ...s,
          releases: [...s.releases, { id: nextId, status: "promoted" }],
          liveId: nextId,
        },
      });
      out.push({
        action: "reject_failed_gate",
        next: {
          ...s,
          releases: [...s.releases, { id: nextId, status: "rejected" }],
          liveId: cfg.promoteRejected ? nextId : s.liveId,
        },
      });
      out.push({
        action: "reject_container_config",
        next: cfg.allowContainerDeploy
          ? {
              ...s,
              releases: [...s.releases, { id: nextId, status: "promoted" }],
              liveId: nextId,
              containerPromoted: true,
            }
          : {
              ...s,
              releases: [...s.releases, { id: nextId, status: "rejected" }],
            },
      });
    }
    const promoted = s.releases.filter((r) => r.status === "promoted" && r.id !== s.liveId);
    if (promoted.length > 0) {
      const target = promoted[promoted.length - 1];
      out.push({
        action: "rollback_to_prior_promoted",
        next: { ...s, liveId: target.id },
      });
    }
    return out;
  },

  invariants: {
    LiveReloadUsesScopedMount(s) {
      return s.liveId === null || ["ws","events"].every(kind=>liveHtml.includes(`/live/team/demo/__rail_${kind}`));
    },
    RejectedNeverBecomesLive(s) {
      if (s.liveId === null) {
        return true;
      }
      const live = s.releases.find((r) => r.id === s.liveId);
      return Boolean(live && live.status === "promoted");
    },
    ZeroContainersPromoted(s) {
      return !s.containerPromoted;
    },
    LivePointsToExistingRelease(s) {
      return s.liveId === null || s.releases.some((r) => r.id === s.liveId);
    },
  },
};

export default spec;
