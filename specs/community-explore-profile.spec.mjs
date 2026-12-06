export const spec = {
  id: "community-explore-profile",
  maxStates: 2500,
  validConfig: {
    allowHandleHijack: false,
    allowNegativeStars: false,
  },
  brokenConfig: {
    allowHandleHijack: true,
    allowNegativeStars: false,
  },
  expectedBrokenInvariant: "HandleOwnershipExclusive",

  init() {
    return {
      aliceHandle: null,
      bobHandle: null,
      hijacked: false,
      aliceStarred: false,
      starCount: 0,
      forkCount: 0,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (s.aliceHandle !== "alpha") {
      out.push({
        action: "alice_claims_alpha",
        next: s.bobHandle === "alpha"
          ? cfg.allowHandleHijack
            ? { ...s, aliceHandle: "alpha", bobHandle: null, hijacked: true }
            : { ...s }
          : { ...s, aliceHandle: "alpha" },
      });
    }
    if (s.aliceHandle === "alpha" && s.bobHandle !== "beta") {
      out.push({
        action: "alice_moves_to_beta",
        next: { ...s, aliceHandle: "beta" },
      });
    }
    if (s.bobHandle !== "alpha") {
      out.push({
        action: "bob_claims_alpha",
        next: s.aliceHandle === "alpha"
          ? cfg.allowHandleHijack
            ? { ...s, bobHandle: "alpha", aliceHandle: null, hijacked: true }
            : { ...s }
          : { ...s, bobHandle: "alpha" },
      });
    }
    if (!s.aliceStarred) {
      out.push({
        action: "alice_stars_box",
        next: { ...s, aliceStarred: true, starCount: s.starCount + 1 },
      });
    } else {
      out.push({
        action: "alice_unstars_box",
        next: {
          ...s,
          aliceStarred: false,
          starCount: cfg.allowNegativeStars ? s.starCount - 2 : Math.max(0, s.starCount - 1),
        },
      });
    }
    if (s.forkCount < 2) {
      out.push({
        action: "record_fork",
        next: { ...s, forkCount: s.forkCount + 1 },
      });
    }
    return out;
  },

  invariants: {
    HandleOwnershipExclusive(s) {
      if (s.hijacked) {
        return false;
      }
      return !(s.aliceHandle !== null && s.aliceHandle === s.bobHandle);
    },
    StarCountMatchesViewerState(s) {
      return s.starCount >= 0 && (s.aliceStarred ? s.starCount >= 1 : s.starCount === 0);
    },
    ForkCountNonNegative(s) {
      return s.forkCount >= 0;
    },
  },
};

export default spec;
