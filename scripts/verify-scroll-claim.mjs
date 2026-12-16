import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluatePreviewClaims } from "../src/preview-claims.mjs";

const SLASH = String.fromCharCode(47);
const DEFAULT_ORIGIN = `https:${SLASH}${SLASH}spore.customer0.dev`;
const DEFAULT_ROUTES = [
  "/acoyfellow/r36s/blob/main/index.html",
  "/acoyfellow/r36s/blob/main/LICENSES.md",
];

export async function runLiveScrollClaimCheck({
  origin = DEFAULT_ORIGIN,
  routes = DEFAULT_ROUTES,
  selector = ".sp-code-scroll",
  wheelDeltaY = 500,
  wheelDeltaX = 250,
} = {}) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    for (const route of routes) {
      const targetUrl = `${origin.replace(/\/+$/, "")}${route}`;
      const consoleErrors = [];
      const onConsole = (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
        }
      };
      page.on("console", onConsole);
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForSelector(`${selector} .sp-code-pre`, { timeout: 25000 });
      await page.waitForTimeout(1000);

      const geom = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) {
          return null;
        }
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          overflowY: st.overflowY,
          overflowX: st.overflowX,
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          title: document.title || "",
          pathname: location.pathname || "/",
          horizontalOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth)),
        };
      }, selector);

      let wheelMovedY = 0;
      let wheelMovedX = 0;
      if (geom && geom.rect.w > 20 && geom.rect.h > 20) {
        await page.mouse.move(
          geom.rect.x + Math.min(250, Math.floor(geom.rect.w / 2)),
          geom.rect.y + Math.min(200, Math.floor(geom.rect.h / 2)),
        );
        await page.mouse.wheel(0, wheelDeltaY);
        await page.waitForTimeout(180);
        await page.mouse.wheel(wheelDeltaX, 0);
        await page.waitForTimeout(180);
        const after = await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          return el ? { scrollTop: el.scrollTop, scrollLeft: el.scrollLeft } : { scrollTop: 0, scrollLeft: 0 };
        }, selector);
        wheelMovedY = Math.round(after.scrollTop);
        wheelMovedX = Math.round(after.scrollLeft);
      }

      page.off("console", onConsole);

      const scrollCheck = geom
        ? {
            found: true,
            clientHeight: geom.clientHeight,
            scrollHeight: geom.scrollHeight,
            clientWidth: geom.clientWidth,
            scrollWidth: geom.scrollWidth,
            maxScrollY: Math.max(0, geom.scrollHeight - geom.clientHeight),
            maxScrollX: Math.max(0, geom.scrollWidth - geom.clientWidth),
            overflowY: geom.overflowY,
            overflowX: geom.overflowX,
            wheelMovedY,
            wheelMovedX,
          }
        : { found: false, maxScrollY: 0, maxScrollX: 0, wheelMovedY: 0, wheelMovedX: 0 };

      const snap = {
        box: "r36s",
        navigation: {
          pathname: geom?.pathname || route,
          search: "",
          hash: "",
          title: geom?.title || "",
          historyDepth: 1,
          modals: [],
          focusedTag: "",
        },
        animation: { activeAnimations: 0, pendingTransitions: 0, inFlightFetches: 0, settled: true },
        layout: {
          horizontalOverflowPx: geom?.horizontalOverflowPx ?? 0,
          minTouchTargetPx: 32,
          undersizedTargets: 0,
          scrollChecks: { [selector]: scrollCheck },
        },
        diagnostics: { consoleErrors: consoleErrors.length, duplicateFetches: 0 },
        text: "",
        html: "",
        ramClean: true,
        ramFrozen: false,
      };

      const verdict = await evaluatePreviewClaims(
        [
          { kind: "route_is", route },
          { kind: "no_horizontal_overflow", maxPx: 1 },
          { kind: "scrollable_container", selector, axis: "y", minScrollDeltaPx: 50 },
        ],
        snap,
        { requireSettled: true, requireRamClean: true },
      );

      results.push({
        route,
        ok: verdict.ok,
        gateState: verdict.gateState,
        scrollCheck,
        contradictions: verdict.contradictions,
      });
    }
  } finally {
    await browser.close();
  }
  return {
    ok: results.every((r) => r.ok),
    origin,
    results,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const originArg = process.argv.find((a) => a.startsWith("--origin="))?.slice("--origin=".length) || DEFAULT_ORIGIN;
  const report = await runLiveScrollClaimCheck({ origin: originArg });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}
