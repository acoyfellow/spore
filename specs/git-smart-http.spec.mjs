export const spec = {
  id: "git-smart-http",
  maxStates: 2000,
  validConfig: {
    acceptCorruptPack: false,
    requireOldOidMatch: true,
    crewMayPushMain: false,
  },
  brokenConfig: {
    acceptCorruptPack: true,
    requireOldOidMatch: true,
    crewMayPushMain: false,
  },
  crewBrokenConfig: {
    acceptCorruptPack: false,
    requireOldOidMatch: true,
    crewMayPushMain: true,
  },
  expectedBrokenInvariant: "CorruptPackNeverAdvancesHead",

  init() {
    return {
      headOid: "0",
      fileCount: 0,
      corruptAccepted: false,
      stalePushAccepted: false,
      crewMovedMain: false,
      crewFeatureRefs: 0,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (s.headOid === "0") {
      out.push({
        action: "push_initial_valid_pack",
        next: { ...s, headOid: "c1", fileCount: 1 },
      });
    } else if (s.headOid === "c1") {
      out.push({
        action: "push_update_valid_pack",
        next: { ...s, headOid: "c2", fileCount: 2 },
      });
    }
    out.push({
      action: "push_corrupt_pack",
      next: cfg.acceptCorruptPack
        ? { ...s, headOid: "corrupt", corruptAccepted: true }
        : { ...s },
    });
    if (s.headOid !== "0") {
      out.push({
        action: "push_stale_old_oid",
        next: cfg.requireOldOidMatch
          ? { ...s }
          : { ...s, headOid: "stale", stalePushAccepted: true },
      });
      out.push({
        action: "delete_ref_zero_oid",
        next: { ...s, headOid: "0", fileCount: 0 },
      });
    }
    out.push({
      action: "crew_push_main",
      next: cfg.crewMayPushMain
        ? { ...s, headOid: "crew", crewMovedMain: true }
        : { ...s },
    });
    if (s.crewFeatureRefs < 2) {
      out.push({
        action: "crew_push_feature_ref",
        next: { ...s, crewFeatureRefs: s.crewFeatureRefs + 1 },
      });
    }
    return out;
  },

  invariants: {
    CorruptPackNeverAdvancesHead(s) {
      return !s.corruptAccepted && s.headOid !== "corrupt";
    },
    StaleRefUpdateRejected(s) {
      return !s.stalePushAccepted && s.headOid !== "stale";
    },
    ZeroHeadMatchesEmptyRepo(s) {
      return s.headOid !== "0" || s.fileCount === 0;
    },
    CrewNeverMovesMain(s) {
      return !s.crewMovedMain && s.headOid !== "crew";
    },
  },
};

export default spec;
