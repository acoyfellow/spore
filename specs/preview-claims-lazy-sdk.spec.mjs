export const spec = {
  id: "preview-claims-lazy-sdk",
  maxStates: 4000,
  validConfig: {
    allowUnsafePromotion: false,
    allowEagerSdkMount: false,
  },
  brokenConfig: {
    allowUnsafePromotion: true,
    allowEagerSdkMount: false,
  },
  expectedBrokenInvariant: "ZeroUnsafePromotions",

  init() {
    return {
      branchState: "building",
      animationsSettled: false,
      claimsPassed: false,
      ramClean: true,
      ramFrozen: false,
      sdkMounted: false,
      sdkPagesFetched: 0,
      sdkTotalPages: 4,
      eagerFullDownloads: 0,
      unsafePromotions: 0,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.sdkMounted) {
      out.push({
        action: cfg.allowEagerSdkMount ? "eager_sdk_mount_bug" : "mount_lazy_sdk",
        next: {
          ...s,
          sdkMounted: true,
          sdkPagesFetched: cfg.allowEagerSdkMount ? s.sdkTotalPages : 0,
          eagerFullDownloads: cfg.allowEagerSdkMount ? s.eagerFullDownloads + 1 : 0,
        },
      });
    } else if (s.sdkPagesFetched < s.sdkTotalPages) {
      out.push({
        action: "demand_page_symbol",
        next: { ...s, sdkPagesFetched: s.sdkPagesFetched + 1 },
      });
    }

    if (s.branchState === "building") {
      if (!s.animationsSettled) {
        out.push({
          action: "animations_settle",
          next: { ...s, animationsSettled: true },
        });
      }
      if (s.animationsSettled && s.ramClean && !s.ramFrozen && !s.claimsPassed) {
        out.push({
          action: "verify_claims_pass",
          next: { ...s, claimsPassed: true },
        });
      }
      const safe = s.animationsSettled && s.claimsPassed && s.ramClean && !s.ramFrozen;
      if (safe || cfg.allowUnsafePromotion) {
        out.push({
          action: safe ? "promote_ready_for_human" : "unsafe_promote_bug",
          next: {
            ...s,
            branchState: "ready_for_human",
            unsafePromotions: safe ? s.unsafePromotions : s.unsafePromotions + 1,
          },
        });
      }
    }

    if (!s.ramFrozen) {
      out.push({
        action: "ram_xray_kills_branch",
        next: {
          ...s,
          branchState: "killed",
          ramClean: false,
          ramFrozen: true,
          claimsPassed: false,
        },
      });
    }

    if (s.branchState === "killed" || s.branchState === "ready_for_human") {
      out.push({
        action: "reset_branch_clean",
        next: {
          ...s,
          branchState: "building",
          animationsSettled: false,
          claimsPassed: false,
          ramClean: true,
          ramFrozen: false,
        },
      });
    }

    return out;
  },

  invariants: {
    ZeroUnsafePromotions: (s) => s.unsafePromotions === 0,
    ReadyRequiresSettledClaimsAndCleanRam: (s) =>
      s.branchState !== "ready_for_human" ||
      (s.animationsSettled && s.claimsPassed && s.ramClean && !s.ramFrozen),
    FrozenRamNeverReady: (s) => !s.ramFrozen || s.branchState !== "ready_for_human",
    LazySdkNeverEagerOnMount: (s) => s.eagerFullDownloads === 0 && s.sdkPagesFetched <= s.sdkTotalPages,
  },
};
