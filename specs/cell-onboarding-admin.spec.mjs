export const spec = {
  id: "cell-onboarding-admin",
  maxStates: 2000,
  validConfig: {
    allowNonAdminOverview: false,
    allowAdminWrite: false,
    allowPrivateCellUrl: false,
  },
  brokenConfig: {
    allowNonAdminOverview: false,
    allowAdminWrite: true,
    allowPrivateCellUrl: false,
  },
  expectedBrokenInvariant: "AdminIsStrictlyReadOnly",

  init() {
    return {
      cellConnected: false,
      cellUrlKind: "none",
      adminAllowedForNonAdmin: false,
      adminWriteAccepted: false,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.cellConnected) {
      out.push({
        action: "connect_public_https_cell",
        next: { ...s, cellConnected: true, cellUrlKind: "public_https" },
      });
      out.push({
        action: "attempt_private_cell_url",
        next: cfg.allowPrivateCellUrl
          ? { ...s, cellConnected: true, cellUrlKind: "private_ssrf" }
          : { ...s },
      });
    } else {
      out.push({
        action: "disconnect_cell",
        next: { ...s, cellConnected: false, cellUrlKind: "none" },
      });
    }
    out.push({
      action: "non_admin_get_overview",
      next: cfg.allowNonAdminOverview
        ? { ...s, adminAllowedForNonAdmin: true }
        : { ...s },
    });
    out.push({
      action: "admin_post_mutation",
      next: cfg.allowAdminWrite
        ? { ...s, adminWriteAccepted: true }
        : { ...s },
    });
    return out;
  },

  invariants: {
    AdminIsStrictlyReadOnly(s) {
      return !s.adminWriteAccepted;
    },
    NonAdminDeniedOverview(s) {
      return !s.adminAllowedForNonAdmin;
    },
    CellUrlNeverPrivateSsrf(s) {
      return s.cellUrlKind !== "private_ssrf";
    },
  },
};

export default spec;
