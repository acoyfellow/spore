import { preloadLazyViewForPage } from "./lazy-views";
import { installProfileIntent } from './app/profile-intent';
import { syncLoginLinks } from "./app/login-link";
import { attachDraft } from "./app/git-draft";
import "./app.css";
import { Effect, Layer } from "effect";
import type { Renderer } from "effect/ui";
import { BrowserHost, HtmlHydrate } from "effect/ui/html";
import { saveReloadState, startProdHotReloadWatcher } from "./hot-reload";
import { installPwaViewportHygiene } from "./pwa-viewport";
import { syncDocumentTitle } from "./app/routing";
import { readServerBootPayload } from "./app/state";
import type { Theme } from "./app/state";
import { SporeApp, buildInitialAppProps } from "./spore-app";

const readInitialTheme = (): Theme => {
  try {
    const saved = localStorage.getItem("spore-theme");
    if (saved === "light" || saved === "dark") {return saved;}
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const readAppPathname = (): string => {
  const base = document.querySelector<HTMLMetaElement>('meta[name="spore-app-base"]')?.content || "";
  return base && location.pathname.startsWith(`${base}/`) ? location.pathname.slice(base.length) : location.pathname;
};

const readSsrState = (): Renderer.State | null => {
  try {
    const el = document.getElementById("spore-ssr-state");
    if (!el || !el.textContent) {return null;}
    const parsed = JSON.parse(el.textContent) as Renderer.State;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const rootEl = document.getElementById("root");
function breakoutIfNestedInSameOriginIframe(): boolean {
  try {
    if (window.self !== window.top && window.top && window.top.location.origin === window.location.origin) {
      window.top.location.assign(window.location.href);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

if (rootEl && !breakoutIfNestedInSameOriginIframe()) {
  installPwaViewportHygiene();
  const bootPayload = readServerBootPayload();
  if (bootPayload?.auth?.authenticated === false) {installProfileIntent();}
  const ssrState = readSsrState();
  const { route: initialRoute, props } = buildInitialAppProps({
    pathname: readAppPathname(),
    search: location.search,
    theme: readInitialTheme(),
    bootPayload,
  });
  if (bootPayload?.gitPage) {
    const { owner, name, ref, filePath } = bootPayload.gitPage.route;
    document.title = `${filePath || name} @ ${ref} · ${owner}/${name} · Spore`;
    const highlightLines = () => {
      const match = /^#L([1-9]\d*)(?:-L([1-9]\d*))?$/.exec(location.hash);
      if (!match) {return;}
      const start = Number(match[1]);
      const end = Number(match[2] ?? match[1]);
      if (end < start) {return;}
      if (bootPayload.gitPage?.route.view === 'blame') {
        const rows = rootEl.querySelectorAll('tbody tr');
        if (end > rows.length) {return;}
        rows.forEach((row,i)=>row.classList.toggle('bg-amber-200/30',i+1>=start && i+1<=end));
        rows[start-1]?.scrollIntoView({block:'center'});
        return;
      }
      const text = rootEl.querySelector("pre")?.firstChild;
      if (!(text instanceof Text)) {return;}
      const lines = text.data.split("\n");
      if (end > lines.length) {return;}
      const range = document.createRange();
      range.setStart(text, start === 1 ? 0 : lines.slice(0, start - 1).join("\n").length + 1);
      range.setEnd(text, lines.slice(0, end).join("\n").length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      window.scrollBy(0, range.getBoundingClientRect().top - window.innerHeight / 3);
    };
    window.addEventListener("hashchange", highlightLines);
    requestAnimationFrame(highlightLines);
  } else {
    syncDocumentTitle(initialRoute.page, initialRoute.docSlug, initialRoute.box, initialRoute.lab);
  }
  syncLoginLinks();
  window.addEventListener('hashchange',syncLoginLinks);
  window.addEventListener('popstate',syncLoginLinks);
  document.addEventListener('click',event=>{
    if (event.target instanceof Element && event.target.closest('#btn-header-signin, #btn-dropdown-cf-oauth')) {syncLoginLinks();}
  },true);
  startProdHotReloadWatcher({
    onNewVersion: ({ from, to }) => {
      saveReloadState({ path: location.pathname + location.search + location.hash, from, to, ts: Date.now() });
      const banner = document.createElement("div");
      banner.id = "spore-hot-reload-toast";
      banner.className =
        "fixed bottom-3 right-3 z-50 px-3 py-2 text-xs font-mono border border-[#16a34a] bg-[#070b08] text-[#84ff4e] shadow-lg flex items-center gap-2";
      banner.textContent = `New Spore deploy live (${to.slice(0, 8)}) — updating…`;
      document.body.append(banner);
      setTimeout(() => location.reload(), 900);
    },
  });
  const hasServerDom = Boolean(ssrState && rootEl.firstElementChild);
  void preloadLazyViewForPage(initialRoute.page).then(() => {
    const layer = hasServerDom
      ? HtmlHydrate.hydrate(SporeApp, props, rootEl, ssrState!)
      : BrowserHost.mount(SporeApp, props, rootEl);
    Effect.runFork(Layer.launch(layer));
  });
  if (bootPayload?.gitPage?.route.view === "edit") {requestAnimationFrame(()=>attachDraft(rootEl,bootPayload));}
}
