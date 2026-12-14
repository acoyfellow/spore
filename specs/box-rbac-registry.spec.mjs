export const spec = {
  id: "box-rbac-registry",
  maxStates: 2000,
  validConfig: {
    leakPrivateToOutsider: false,
    allowOutsiderManage: false,
  },
  brokenConfig: {
    leakPrivateToOutsider: true,
    allowOutsiderManage: false,
  },
  expectedBrokenInvariant: "PrivateBoxesHiddenFromOutsiders",

  init() {
    return {
      exists: false,
      owner: "alice",
      visibility: "private",
      invitedBob: false,
      outsiderCanRead: false,
      outsiderCanManage: false,
      anon: false,
      idleDays: 0,
      expired: false,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.exists) {
      out.push({
        action: "create_box_default_private",
        next: {
          exists: true,
          owner: "alice",
          visibility: "private",
          invitedBob: false,
          outsiderCanRead: cfg.leakPrivateToOutsider,
          outsiderCanManage: cfg.allowOutsiderManage,
          anon: false,
          idleDays: 0,
          expired: false,
        },
      });
      return out;
    }
    if (s.visibility === "private") {
      out.push({
        action: "owner_publish",
        next: { ...s, visibility: "public", outsiderCanRead: true },
      });
    } else {
      out.push({
        action: "owner_make_private",
        next: { ...s, visibility: "private", outsiderCanRead: cfg.leakPrivateToOutsider },
      });
    }
    if (!s.invitedBob) {
      out.push({
        action: "owner_invite_bob",
        next: { ...s, invitedBob: true },
      });
    } else {
      out.push({
        action: "owner_revoke_bob",
        next: { ...s, invitedBob: false },
      });
    }
    out.push({
      action: "owner_delete_box",
      next: {
        exists: false,
        owner: "alice",
        visibility: "private",
        invitedBob: false,
        outsiderCanRead: false,
        outsiderCanManage: false,
      },
    });
    return out;
  },

  invariants: {
    PrivateBoxesHiddenFromOutsiders(s) {
      return !(s.exists && s.visibility === "private" && s.outsiderCanRead);
    },
    OutsidersNeverManageBox(s) {
      return !(s.exists && s.outsiderCanManage);
    },
    ValidVisibilityDomain(s) {
      return s.visibility === "private" || s.visibility === "public";
    },
    RegisteredNeverExpires(s) {
      return s.anon || !s.expired;
    },
    AnonExpiresOnlyAfterIdleTtl(s) {
      return !s.expired || (s.anon && s.idleDays >= 7);
    },
    DeletedBoxHasNoReaders(s) {
      return s.exists || (!s.outsiderCanRead && !s.outsiderCanManage);
    },
  },
};

export default spec;
