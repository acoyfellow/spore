export const spec = {
  id: "git-smart-http",
  maxStates: 2000,
  validConfig: {
    acceptCorruptPack: false,
    requireOldOidMatch: true,
  },
  brokenConfig: {
    acceptCorruptPack: true,
    requireOldOidMatch: true,
  },
  expectedBrokenInvariant: "CorruptPackNeverAdvancesHead",

  init() {
    return {
      headOid: "0",
      fileCount: 0,
      corruptAccepted: false,
      stalePushAccepted: false,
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
  },
};

export default spec;
