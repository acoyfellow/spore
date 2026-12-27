import type * as DocsMod from "./docs";
import type * as AdminMod from "./admin";
import type * as DemoMod from "./demo";
import type * as SketchMod from "./sketch";
import type * as DropletMod from "./droplet";
import type * as WaveRenderMod from "./spores/stage-wave-render";
import type * as HomeMod from "./home";
import type * as ExploreMod from "./spores/stage-community";
import type * as ProfileMod from "./spores/stage-profile";
import type * as AccountMod from "./spores/stage-account";
import type * as RepoMod from "./spores/spore-shell";

export interface LazyViewsRegistry {
  docs: typeof DocsMod | null;
  admin: typeof AdminMod | null;
  demo: typeof DemoMod | null;
  sketch: typeof SketchMod | null;
  droplet: typeof DropletMod | null;
  waveRender: typeof WaveRenderMod | null;
  home: typeof HomeMod | null;
  explore: typeof ExploreMod | null;
  profile: typeof ProfileMod | null;
  account: typeof AccountMod | null;
  repo: typeof RepoMod | null;
}

const cache: LazyViewsRegistry = {
  docs: null,
  admin: null,
  demo: null,
  sketch: null,
  droplet: null,
  waveRender: null,
  home: null,
  explore: null,
  profile: null,
  account: null,
  repo: null,
};

const inflight = new Map<keyof LazyViewsRegistry, Promise<void>>();

export function registerSsrLazyViews(mods: LazyViewsRegistry): void {
  cache.docs = mods.docs;
  cache.admin = mods.admin;
  cache.demo = mods.demo;
  cache.sketch = mods.sketch;
  cache.droplet = mods.droplet;
  cache.waveRender = mods.waveRender;
  cache.home = mods.home;
  cache.explore = mods.explore;
  cache.profile = mods.profile;
  cache.account = mods.account;
  cache.repo = mods.repo;
}

export function getDocsMod(): typeof DocsMod | null { return cache.docs; }
export function getAdminMod(): typeof AdminMod | null { return cache.admin; }
export function getDemoMod(): typeof DemoMod | null { return cache.demo; }
export function getSketchMod(): typeof SketchMod | null { return cache.sketch; }
export function getDropletMod(): typeof DropletMod | null { return cache.droplet; }
export function getWaveRenderMod(): typeof WaveRenderMod | null { return cache.waveRender; }
export function getHomeMod(): typeof HomeMod | null { return cache.home; }
export function getExploreMod(): typeof ExploreMod | null { return cache.explore; }
export function getProfileMod(): typeof ProfileMod | null { return cache.profile; }
export function getAccountMod(): typeof AccountMod | null { return cache.account; }
export function getRepoMod(): typeof RepoMod | null { return cache.repo; }

export function preloadLazyViewForPage(page: string): Promise<void> {
  let key: keyof LazyViewsRegistry | null = null;
  if (
    page === "docs" ||
    page === "admin" ||
    page === "demo" ||
    page === "sketch" ||
    page === "home" ||
    page === "explore" ||
    page === "profile" ||
    page === "account" ||
    page === "repo"
  ) {
    key = page;
  } else if (page === "labs" || page === "box" || page === "new" || page === "droplet") {
    key = "droplet";
  } else if (page === "cell" || page === "offline" || page === "waveRender") {
    key = "waveRender";
  }
  if (!key) {
    return Promise.resolve();
  }
  if (cache[key]) {
    return Promise.resolve();
  }
  const existing = inflight.get(key);
  if (existing) {
    return existing;
  }
  const target = key;
  const p = (async () => {
    if (target === "docs") cache.docs = await import("./docs");
    else if (target === "admin") cache.admin = await import("./admin");
    else if (target === "demo") cache.demo = await import("./demo");
    else if (target === "sketch") cache.sketch = await import("./sketch");
    else if (target === "droplet") cache.droplet = await import("./droplet");
    else if (target === "waveRender") cache.waveRender = await import("./spores/stage-wave-render");
    else if (target === "home") cache.home = await import("./home");
    else if (target === "explore") cache.explore = await import("./spores/stage-community");
    else if (target === "profile") cache.profile = await import("./spores/stage-profile");
    else if (target === "account") cache.account = await import("./spores/stage-account");
    else if (target === "repo") cache.repo = await import("./spores/spore-shell");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  })().finally(() => {
    inflight.delete(target);
  });
  inflight.set(target, p);
  return p;
}
