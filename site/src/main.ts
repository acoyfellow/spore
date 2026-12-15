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
  const ssrState = readSsrState();
  const { route: initialRoute, props } = buildInitialAppProps({
    pathname: location.pathname,
    search: location.search,
    theme: readInitialTheme(),
    bootPayload,
  });
  syncDocumentTitle(initialRoute.page, initialRoute.docSlug, initialRoute.box, initialRoute.lab);
  startProdHotReloadWatcher({
    onNewVersion: ({ from, to }) => {
      saveReloadState({ path: location.pathname + location.search, from, to, ts: Date.now() });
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
  const layer = hasServerDom
    ? HtmlHydrate.hydrate(SporeApp, props, rootEl, ssrState!)
    : BrowserHost.mount(SporeApp, props, rootEl);
  Effect.runFork(Layer.launch(layer));
}
