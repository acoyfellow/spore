import {forkNames} from "../src/spores/fork.mjs";
import {socialKey} from "../src/spores/social-key.mjs";
import {watchTopic} from "../src/spores/route-owner.mjs";
import {BoxRegistryStore,canReadBox} from "../src/box-registry.mjs";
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
    StarsRequireReadAndDistinctIdentity(s) {
      const box={name:"app",doName:"u-alice--app",ownerEmail:"alice@example.test",visibility:s.visibility,sharedWith:s.invitedBob?["bob@example.test"]:[]};
      const allowed=canReadBox(box,{authenticated:true,user:{email:"bob@example.test"}}).allow;
      return !s.exists || (allowed===(s.invitedBob || s.visibility==="public") && socialKey(box)!==socialKey({...box,doName:"u-bob--app"}));
    },
    ForkTargetsMustBeDistinctAndCanonical() {
      return forkNames([{box:"copy"}])?.[0]==="copy" && !forkNames([{box:"copy"},{box:"copy"}]) && !forkNames([{box:"COPY"}]);
    },
    WatchRequiresCurrentReadAndDistinctOwnerTopic(s) {
      const viewer={authenticated:true,user:{email:"bob@example.test"}};
      const box=s.exists ? {name:"app",doName:"u-alice--app",ownerEmail:"alice@example.test",visibility:s.visibility,sharedWith:s.invitedBob?[viewer.user.email]:[]} : null;
      const other={name:"app",doName:"u-bob--app"};
      return watchTopic(box)!==watchTopic(other) && !watchTopic({name:"app",doName:"app"}) &&
        canReadBox(box,viewer).allow===(s.exists && (s.invitedBob || s.visibility==="public"));
    },
    BranchListingRequiresBothPublicToAnonymous(s) {
      if (!s.exists) {return true;}
      const registry = new BoxRegistryStore();
      const parent = {name:"garden",ownerEmail:"alice@example.test",visibility:s.visibility};
      const child = {...parent,name:"branch",labTags:["cow:branch","parent:garden"]};
      registry.mem.set("branch",child);
      registry.mem.set("private",{...child,name:"private",visibility:"private"});
      registry.mem.set("other",{...child,name:"other",ownerEmail:"other@example.test"});
      const rows = registry.visibleBranches(parent,null);
      return s.visibility === "public" ? rows.length === 1 && rows[0].name === "branch" : rows.length === 0;
    },
    PrivateBoxesHiddenFromOutsiders(s) {
      return !(s.exists && s.visibility === "private" && s.outsiderCanRead);
    },
    OutsidersNeverManageBox(s) {
      return !(s.exists && s.outsiderCanManage);
    },
    ValidVisibilityDomain(s) {
      return s.visibility === "private" || s.visibility === "public";
    },
    DeletedBoxHasNoReaders(s) {
      return s.exists || (!s.outsiderCanRead && !s.outsiderCanManage);
    },
  },
};

export default spec;
