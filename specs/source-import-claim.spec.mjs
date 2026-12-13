export const spec = {
  id: "source-import-claim",
  maxStates: 3000,
  validConfig: {
    getTriggersClone: false,
    acceptPullRefForClaim: false,
    allowRedirectOnClaim: false,
    allowNonceReplay: false,
    allowUnclaimedWrite: false,
    return200OnAbsentNative: false,
  },
  brokenConfig: {
    getTriggersClone: false,
    acceptPullRefForClaim: true,
    allowRedirectOnClaim: false,
    allowNonceReplay: false,
    allowUnclaimedWrite: false,
    return200OnAbsentNative: false,
  },
  previewBrokenConfig: { eagerFileReads: true },
  expectedBrokenInvariant: "OnlyExactClaimTagSucceeds",

  init() {
    return {
      extState: "absent",
      challenge: "none",
      tagPushed: false,
      pullRefPushed: false,
      upstreamRedirected: false,
      nativeCreated: false,
      claimCount: 0,
      cloneViaGet: false,
      unclaimedWriteAccepted: false,
      spoofedClaimAccepted: false,
      redirectedClaimAccepted: false,
      absentNativeReturned200: false,
      eagerFileReads: false,
    };
  },

  actions(s, cfg) {
    const out = [];

    out.push({
      action: "get_absent_native",
      next: cfg.return200OnAbsentNative
        ? { ...s, absentNativeReturned200: true }
        : { ...s },
    });

    if (s.extState === "absent") {
      out.push({
        action: "get_external_url",
        next: cfg.getTriggersClone
          ? { ...s, extState: "unclaimed", cloneViaGet: true }
          : { ...s, extState: "probed" },
      });
    }

    if (s.extState === "probed") {
      out.push({
        action: "post_import_external",
        next: { ...s, extState: "unclaimed" },
      });
    }

    if (s.extState === "unclaimed") {
      out.push({
        action: "get_embed_listing",
        next: cfg.eagerFileReads ? { ...s, eagerFileReads: true } : { ...s },
      });
      out.push({
        action: "visitor_write_unclaimed",
        next: cfg.allowUnclaimedWrite
          ? { ...s, unclaimedWriteAccepted: true }
          : { ...s },
      });
      out.push({
        action: "ttl_expire_unclaimed",
        next: { ...s, extState: "expired" },
      });
      if (s.challenge === "none") {
        out.push({
          action: "start_claim_challenge",
          next: { ...s, challenge: "issued" },
        });
      }
    }

    if (s.challenge === "issued") {
      if (!s.tagPushed) {
        out.push({
          action: "upstream_push_exact_tag",
          next: { ...s, tagPushed: true },
        });
      }
      if (!s.pullRefPushed) {
        out.push({
          action: "attacker_push_pull_ref",
          next: { ...s, pullRefPushed: true },
        });
      }
      if (!s.upstreamRedirected) {
        out.push({
          action: "upstream_redirect_repo",
          next: { ...s, upstreamRedirected: true },
        });
      }
      if (s.pullRefPushed && !s.tagPushed) {
        out.push({
          action: "verify_with_pull_ref_only",
          next: cfg.acceptPullRefForClaim
            ? { ...s, challenge: "redeemed", nativeCreated: true, claimCount: s.claimCount + 1, spoofedClaimAccepted: true }
            : { ...s },
        });
      }
      if (s.tagPushed && s.upstreamRedirected) {
        out.push({
          action: "verify_across_redirect",
          next: cfg.allowRedirectOnClaim
            ? { ...s, challenge: "redeemed", nativeCreated: true, claimCount: s.claimCount + 1, redirectedClaimAccepted: true }
            : { ...s },
        });
      }
      if (s.tagPushed && !s.upstreamRedirected) {
        out.push({
          action: "verify_exact_tag_no_redirect",
          next: { ...s, challenge: "redeemed", nativeCreated: true, claimCount: s.claimCount + 1 },
        });
      }
    }

    if (s.challenge === "redeemed" && cfg.allowNonceReplay) {
      out.push({
        action: "replay_redeemed_nonce",
        next: { ...s, claimCount: s.claimCount + 1 },
      });
    }

    return out;
  },

  invariants: {
    EmbedListingNeverReadsBlobs(s) {
      return !s.eagerFileReads;
    },
    GetNeverTriggersClone(s) {
      return !s.cloneViaGet;
    },
    UnclaimedIsReadOnly(s) {
      return !s.unclaimedWriteAccepted;
    },
    OnlyExactClaimTagSucceeds(s) {
      return !s.spoofedClaimAccepted;
    },
    ClaimRejectsRedirects(s) {
      return !s.redirectedClaimAccepted;
    },
    NonceSingleUse(s) {
      return s.claimCount <= 1;
    },
    AbsentNativeReturns404(s) {
      return !s.absentNativeReturned200;
    },
  },
};

export default spec;
