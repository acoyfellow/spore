import {socialKey} from "../src/spores/social-key.mjs";
import { isolatePreview } from "../src/spores/preview-policy.mjs";
const previewPolicy = isolatePreview(new Response(null)).headers.get("content-security-policy");
import { profilePath, profileQuery, parseCanonicalProfileRoute, gitClonePath, mountPath, repoPath, parseCanonicalOwnerRepoRoute, parseMount, retired } from "../shared/canonical-route.mjs";

export const spec = {
  id: "community-explore-profile",
  maxStates: 2500,
  validConfig: {
    preserveRepoOwner: true,
    allowHandleHijack: false,
    allowNegativeStars: false,
  },
  brokenConfig: {
    preserveRepoOwner: true,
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
      repoRoute: null,
      profileCard: null,
      tab: "overview",
      url: "/team",
    };
  },

  actions(s, cfg) {
    const out = [];
    for (const tab of ["overview", "repositories", "starred"]) {
      if (s.tab !== tab) {
        const url = tab === "overview" ? "/team" : `/team?tab=${tab}`;
        out.push({ action: `navigate_${tab}`, next: { ...s, tab, url } });
      }
    }
    if (!s.profileCard) {
      for (const owner of ["acoyfellow", "team"]) {
        for (const visibility of ["public", "private"]) {
          const curated = owner === "acoyfellow" && visibility === "public";
          const description = curated ? "curated" : "original";
          const search = ["original", description];
          out.push({
            action: `render_${owner}_${visibility}_card`,
            next: { ...s, profileCard: { owner, visibility, description, search } },
          });
        }
      }
    }
    if (!s.repoRoute) {
      for (const owner of ["team","shared"]) {
        const name = "sample";
        const href = repoPath(owner,name);
        out.push({
          action: `open_${owner}_repo`,
          next: { ...s, repoRoute: {clone:gitClonePath(owner,name),app:mountPath(owner,name),owner,name,href,
            path:cfg.preserveRepoOwner ? href : "/spore/sample",metadataOwner:cfg.preserveRepoOwner ? owner : "team"} },
        });
      }
    }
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
    StarsFollowRegistryIdentity(s) {
      const box={name:"docs",doName:"u-alice--docs",ownerHandle:s.aliceHandle || "alice"};
      return socialKey(box)===socialKey({...box,ownerHandle:"renamed"}) &&
        socialKey(box)!==socialKey({...box,doName:"u-bob--docs"}) && socialKey(box)!==box.name;
    },
    WorkspaceDraftScope(s) {
      if (!s.repoRoute) {return true;}
      const {owner,metadataOwner,name} = s.repoRoute;
      const key = (viewer,handle,path) => JSON.stringify([true,viewer,handle,name,path]);
      const saved = key("alice",owner,"dir/a");
      return saved === key("alice",metadataOwner,"dir/a") &&
        saved !== key("bob",owner,"dir/a") && saved !== key("alice",owner,"a");
    },
    PreviewHasOpaqueOrigin(s) {
      return !s.repoRoute || (previewPolicy.startsWith("sandbox ") && !previewPolicy.includes("allow-same-origin"));
    },
    CanonicalPathsOnly(s) {
      const route = s.repoRoute;
      if (!route) {return true;}
      return parseCanonicalOwnerRepoRoute(route.href)?.owner === route.owner &&
        parseMount(route.app)?.owner === route.owner && !retired(route.app) &&
        retired(`/repo/${route.name}`) && retired(route.href, "?file=old");
    },
    RenamePreservesProfileFilters(s) {
      const q=profileQuery(`?tab=${s.tab}&q=docs&visibility=private&sort=name`);
      const next=new URL(profilePath("renamed",q),"https://example.org");
      return parseCanonicalProfileRoute(next.pathname)?.handle==="renamed" && !parseCanonicalProfileRoute("/apps") &&
        JSON.stringify(profileQuery(next.search))===JSON.stringify(q);
    },
    ProfileTabRestorable(s) {
      const url = new URL(s.url, "https://example.org");
      return url.pathname === "/team" && (url.searchParams.get("tab") || "overview") === s.tab;
    },
    SharedDestinationPreservesOwner(s) {
      const repo = s.repoRoute;
      if (!repo) {return true;}
      return repo.owner === repo.metadataOwner && repo.clone === `${repo.href}.git` && repo.app === `/apps${repo.href}/`;
    },
    ProfileCopyPreservesScopeAndSearch(s) {
      const card = s.profileCard;
      if (!card) {return true;}
      const expected = card.owner === "acoyfellow" && card.visibility === "public" ? "curated" : "original";
      return card.description === expected && card.search.includes("original") && card.search.includes(expected);
    },
    ProfileLinkMatchesRepoOwner(s) {
      const route = s.repoRoute;
      return !route || (route.href === route.path && route.path === "/" + route.owner + "/" + route.name);
    },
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
