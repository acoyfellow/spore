const SLASH = String.fromCharCode(47);
const EVIL_URL = `https:${SLASH}${SLASH}evil.example`;

export const spec = {
  id: "auth-session",
  maxStates: 2000,
  validConfig: {
    allowOffLoopbackDevLogin: false,
    requirePkceStateMatch: true,
    allowOpenRedirect: false,
    allowRevokedSessionReplay: false,
    allowGitTokenOffGitRoutes: false,
  },
  brokenConfig: {
    allowOffLoopbackDevLogin: true,
    requirePkceStateMatch: true,
    allowOpenRedirect: false,
    allowRevokedSessionReplay: false,
    allowGitTokenOffGitRoutes: false,
  },
  expectedBrokenInvariant: "NoOffLoopbackDevLogin",

  init() {
    return {
      profileRegistered: false,
      oauthStatePending: false,
      sessionActive: false,
      sessionExpired: false,
      accountRevoked: false,
      sessionSource: "none",
      lastOriginLoopback: true,
      nextPath: "/",
      gitTokenOnNonGitRoute: false,
    };
  },

  actions(s, cfg) {
    const out = [];
    if (!s.oauthStatePending) {
      out.push({
        action: "start_oauth_pkce",
        next: { ...s, oauthStatePending: true, nextPath: cfg.allowOpenRedirect ? EVIL_URL : "/explore" },
      });
    }
    if (s.oauthStatePending) {
      out.push({
        action: "oauth_callback_valid",
        next: {
          ...s,
          oauthStatePending: false,
          sessionActive: true,
          sessionExpired: false,
          accountRevoked: false,
          sessionSource: "oauth",
          profileRegistered: true,
        },
      });
      if (!cfg.requirePkceStateMatch) {
        out.push({
          action: "oauth_callback_mismatch_allowed",
          next: {
            ...s,
            oauthStatePending: false,
            sessionActive: true,
            sessionExpired: false,
            sessionSource: "oauth_forged",
          },
        });
      }
    }
    out.push({
      action: "dev_login_loopback",
      next: {
        ...s,
        sessionActive: true,
        sessionExpired: false,
        accountRevoked: false,
        sessionSource: "dev_login",
        profileRegistered: true,
        lastOriginLoopback: true,
      },
    });
    if (cfg.allowOffLoopbackDevLogin) {
      out.push({
        action: "dev_login_remote_bug",
        next: {
          ...s,
          sessionActive: true,
          sessionExpired: false,
          sessionSource: "dev_login",
          lastOriginLoopback: false,
        },
      });
    } else {
      out.push({
        action: "dev_login_remote_rejected",
        next: { ...s },
      });
    }
    out.push({
      action: "git_token_git_route",
      next: { ...s, gitTokenOnNonGitRoute: false },
    });
    out.push({
      action: cfg.allowGitTokenOffGitRoutes ? "git_token_non_git_bug" : "git_token_non_git_rejected",
      next: { ...s, gitTokenOnNonGitRoute: Boolean(cfg.allowGitTokenOffGitRoutes) },
    });
    if (s.sessionActive) {
      out.push({
        action: "expire_session",
        next: { ...s, sessionActive: false, sessionExpired: true, sessionSource: "none" },
      });
      out.push({
        action: "logout",
        next: { ...s, sessionActive: false, sessionExpired: false, sessionSource: "none" },
      });
      out.push({
        action: "delete_account_revoke_session",
        next: {
          ...s,
          sessionActive: Boolean(cfg.allowRevokedSessionReplay),
          sessionExpired: false,
          accountRevoked: true,
          sessionSource: cfg.allowRevokedSessionReplay ? s.sessionSource : "none",
        },
      });
    }
    return out;
  },

  invariants: {
    NoOffLoopbackDevLogin(s) {
      return !(s.sessionActive && s.sessionSource === "dev_login" && !s.lastOriginLoopback);
    },
    ActiveSessionHasProfile(s) {return !s.sessionActive || s.profileRegistered;},
    NoForgedOAuthSession(s) {
      return s.sessionSource !== "oauth_forged";
    },
    SafeRelativeNextPath(s) {
      return typeof s.nextPath === "string" && s.nextPath.startsWith(SLASH) && !s.nextPath.startsWith(`${SLASH}${SLASH}`);
    },
    ExpiredSessionNeverActive(s) {
      return !(s.sessionExpired && s.sessionActive);
    },
    DeletedAccountRevokesPriorSession(s) {
      return !(s.accountRevoked && s.sessionActive);
    },
    NoGitTokenOffGitRoutes(s) {
      return !s.gitTokenOnNonGitRoute;
    },
  },
};

export default spec;
