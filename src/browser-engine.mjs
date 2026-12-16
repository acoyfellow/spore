import { IFC_LABELS } from "./ifc-lattice.mjs";

const SLASHES = String.fromCharCode(47, 47);
const FAKE_HOST = "https:" + SLASHES + "fake.host";
const ACTIONS = Object.freeze(["goto", "click", "type", "eval", "screenshot", "a11y", "console"]);
const FIDELITIES = Object.freeze(["fast", "visual"]);
const SEMANTIC_REF_RE = /^@e([1-9]\d{0,3})$/;
const MAX_REFS = 80;
const MAX_SELECTOR = 512;
const MAX_EXPRESSION = 4096;
const MAX_TEXT = 8192;
const MAX_TEXT_OUT = 20000;
const VIEWPORT_LIMITS = Object.freeze({ minW: 320, maxW: 1920, minH: 240, maxH: 1200 });
const DEFAULT_VIEWPORT = Object.freeze({ width: 1280, height: 800 });
const PRIVATE_HOST = /^(127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
const PRIVATE_V6 = /^(::1?|::ffff:|0*:0*:0*:0*:0*:ffff:|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/;
const NUMERIC_OBFUSCATED_HOST = /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i;
const OCTAL_IPV4_PART = /^0[0-7]+$/;
const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "169.254.169.254",
]);

function stripHtmlToText(html) {
  return String(html || "")
    .replaceAll(/<script[\s\S]*?<\/script>/gi, " ")
    .replaceAll(/<style[\s\S]*?<\/style>/gi, " ")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function extractTitle(html) {
  const match = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? stripHtmlToText(match[1]).slice(0, 200) : "(untitled)";
}

function extractLinks(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const pattern = /href=["']([^"']+)["']/gi;
  let match = pattern.exec(String(html || ""));
  while (match && out.length < 40) {
    try {
      const resolved = new URL(match[1], baseUrl);
      const href = resolved.toString();
      if (validateBrowserUrl(href).ok && !seen.has(href)) {
        seen.add(href);
        out.push({ role: "link", name: stripHtmlToText(match[1]).slice(0, 120), href });
      }
    } catch {
      match = pattern.exec(String(html || ""));
      continue;
    }
    match = pattern.exec(String(html || ""));
  }
  return out;
}

function readHtmlAttr(attrs, name) {
  const rx = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = String(attrs || "").match(rx);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
}

export function extractSemanticRefsFromHtml(html, baseUrl) {
  const refs = [];
  const src = String(html || "");
  const rx = /<(a|button|input|textarea|select)\b([^>]*)>([\s\S]*?)<\/\1>|<(input)\b([^>]*)\/?>/gi;
  let match = rx.exec(src);
  while (match && refs.length < MAX_REFS) {
    const tag = String(match[1] || match[4] || "").toLowerCase();
    const attrs = String(match[2] || match[5] || "");
    const inner = stripHtmlToText(match[3] || "").slice(0, 120);
    const idAttr = readHtmlAttr(attrs, "id");
    const nameAttr = readHtmlAttr(attrs, "name");
    const ariaLabel = readHtmlAttr(attrs, "aria-label");
    const placeholder = readHtmlAttr(attrs, "placeholder");
    const inputType = tag === "input" ? (readHtmlAttr(attrs, "type") || "text").toLowerCase() : "";
    if (tag === "input" && inputType === "hidden") {
      match = rx.exec(src);
      continue;
    }
    let href;
    if (tag === "a") {
      const rawHref = readHtmlAttr(attrs, "href");
      if (!rawHref) {
        match = rx.exec(src);
        continue;
      }
      try {
        const resolved = new URL(rawHref, baseUrl || "https:" + SLASHES + "example.com").toString();
        if (!validateBrowserUrl(resolved, { allowHttp: true }).ok) {
          match = rx.exec(src);
          continue;
        }
        href = resolved;
      } catch {
        match = rx.exec(src);
        continue;
      }
    }
    const role =
      tag === "a"
        ? "link"
        : tag === "button" || (tag === "input" && (inputType === "submit" || inputType === "button"))
          ? "button"
          : tag === "select"
            ? "combobox"
            : "textbox";
    const label = ariaLabel || inner || placeholder || nameAttr || idAttr || href || tag;
    const selector = idAttr
      ? `#${idAttr}`
      : nameAttr
        ? `${tag}[name="${nameAttr.replaceAll('"', String.raw`\"`)}"]`
        : `${tag}:nth-of-type(${refs.length + 1})`;
    const ref = `@e${refs.length + 1}`;
    const entry = {
      ref,
      role,
      tag,
      name: String(label).slice(0, 120),
      selector,
    };
    if (href) {entry.href = href;}
    if (inputType) {entry.inputType = inputType;}
    refs.push(entry);
    match = rx.exec(src);
  }
  return refs;
}

export function formatBrowserSnapshotText({
  url = "",
  title = "",
  fidelity = "fast",
  refs = [],
  text = "",
  taint = "UNTRUSTED_WEB",
} = {}) {
  const lines = [
    `URL: ${String(url || "")}`,
    `TITLE: ${String(title || "")}`,
    `FIDELITY: ${String(fidelity || "fast")}`,
    `TAINT: ${String(taint || "UNTRUSTED_WEB")}`,
    `ELEMENTS (${Array.isArray(refs) ? refs.length : 0}):`,
  ];
  const list = Array.isArray(refs) ? refs : [];
  for (const item of list) {
    const roleLabel = item.inputType ? `${item.role}:${item.inputType}` : item.role || item.tag || "node";
    const namePart = item.name ? ` "${String(item.name).replaceAll(/\s+/g, " ").slice(0, 100)}"` : "";
    const hrefPart = item.href ? ` (${item.href})` : "";
    lines.push(`${item.ref} [${roleLabel}]${namePart}${hrefPart}`);
  }
  const cleanText = String(text || "").trim().slice(0, 4000);
  if (cleanText) {
    lines.push("TEXT:");
    lines.push(cleanText);
  }
  return lines.join("\n") + "\n";
}

export function validateBrowserUrl(raw, { allowHttp = false } = {}) {
  const text = String(raw ?? "").trim();
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, error: "Invalid URL." };
  }
  const httpsOk = parsed.protocol === "https:";
  const httpOk = allowHttp === true && parsed.protocol === "http:";
  if (!httpsOk && !httpOk) {
    return { ok: false, error: "Only public https URLs are allowed." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in URL are blocked." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isV6 = host.includes(":");
  const hasOctalOctet = !isV6 && host.split(".").some((part) => OCTAL_IPV4_PART.test(part));
  const blocked =
    host === "" ||
    BLOCKED_EXACT_HOSTS.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    NUMERIC_OBFUSCATED_HOST.test(host) ||
    hasOctalOctet ||
    PRIVATE_HOST.test(host) ||
    (isV6 && PRIVATE_V6.test(host));
  if (blocked) {
    return { ok: false, error: "Private or loopback addresses are blocked." };
  }
  return { ok: true, url: parsed.toString() };
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {return fallback;}
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function clampViewport(viewport) {
  const source = viewport && typeof viewport === "object" ? viewport : {};
  return {
    width: clamp(source.width, VIEWPORT_LIMITS.minW, VIEWPORT_LIMITS.maxW, DEFAULT_VIEWPORT.width),
    height: clamp(source.height, VIEWPORT_LIMITS.minH, VIEWPORT_LIMITS.maxH, DEFAULT_VIEWPORT.height),
  };
}

export function validateBrowserAction(input) {
  const source = input && typeof input === "object" ? input : {};
  const action = source.action;
  if (!ACTIONS.includes(action)) {
    return { ok: false, error: "Unknown browser action." };
  }
  const rawFidelity = source.fidelity === undefined || source.fidelity === null || source.fidelity === "" ? "fast" : String(source.fidelity).toLowerCase();
  if (!FIDELITIES.includes(rawFidelity)) {
    return { ok: false, error: "fidelity must be 'fast' or 'visual'." };
  }
  const value = { action, fidelity: rawFidelity, viewport: clampViewport(source.viewport) };
  if (source.url !== undefined && source.url !== null && source.url !== "") {
    const checked = validateBrowserUrl(source.url, { allowHttp: source.allowHttp === true });
    if (!checked.ok) {return checked;}
    value.url = checked.url;
  }
  if (source.ref !== undefined && source.ref !== null && source.ref !== "") {
    const ref = String(source.ref).trim();
    if (!SEMANTIC_REF_RE.test(ref)) {
      return { ok: false, error: "ref must match @e1..@e9999." };
    }
    value.ref = ref;
  }
  if (source.selector !== undefined && source.selector !== null && source.selector !== "") {
    const selector = String(source.selector);
    if (selector.length === 0 || selector.length > MAX_SELECTOR) {
      return { ok: false, error: "Selector must be 1-" + MAX_SELECTOR + " characters." };
    }
    value.selector = selector;
    if (!value.ref && SEMANTIC_REF_RE.test(selector.trim())) {
      value.ref = selector.trim();
    }
  } else if (value.ref) {
    value.selector = value.ref;
  }
  if (source.expression !== undefined) {
    const expression = String(source.expression);
    if (expression.length === 0 || expression.length > MAX_EXPRESSION) {
      return { ok: false, error: "Expression must be 1-" + MAX_EXPRESSION + " characters." };
    }
    value.expression = expression;
  }
  if (source.text !== undefined) {
    const text = String(source.text);
    if (text.length > MAX_TEXT) {
      return { ok: false, error: "Text exceeds " + MAX_TEXT + " characters." };
    }
    value.text = text;
  }
  if (action === "goto" && !value.url) {return { ok: false, error: "goto requires url." };}
  if ((action === "click" || action === "type") && !value.selector) {
    return { ok: false, error: action + " requires selector or ref (@eN)." };
  }
  if (action === "type" && value.text === undefined) {return { ok: false, error: "type requires text." };}
  if (action === "eval" && !value.expression) {return { ok: false, error: "eval requires expression." };}
  return { ok: true, value };
}

function openWebSocketSession(socket) {
  let nextId = 0;
  let pageSessionId = null;
  let pageTargetId = null;
  let browserContextId = null;
  let closedIntentionally = false;
  let abnormalDisconnect = false;
  const pending = new Map();
  const waiters = new Map();
  const consoleLogs = [];
  socket.accept();
  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (message.id !== undefined && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) {reject(new Error(String(message.error.message || "CDP error")));}
      else {resolve(message.result || {});}
      return;
    }
    if (message.method && waiters.has(message.method)) {
      const list = waiters.get(message.method);
      waiters.delete(message.method);
      for (const fn of list) {fn(message.params || {});}
    }
    if (message.method === "Runtime.consoleAPICalled") {
      const args = message.params?.args || [];
      consoleLogs.push(args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" "));
    }
  });
  const rejectAll = () => {
    if (!closedIntentionally) {
      abnormalDisconnect = true;
    }
    for (const { reject } of pending.values()) {reject(new Error("CDP socket closed"));}
    pending.clear();
  };
  socket.addEventListener("close", rejectAll);
  socket.addEventListener("error", rejectAll);
  const rawSend = (method, params = {}, sid = null) => {
    nextId += 1;
    const id = nextId;
    const payload = sid ? { id, method, params, sessionId: sid } : { id, method, params };
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify(payload));
    });
  };
  return {
    consoleLogs,
    get browserContextId() {
      return browserContextId;
    },
    get abnormalDisconnect() {
      return abnormalDisconnect;
    },
    async attachPageTarget() {
      try {
        const ctx = await rawSend("Target.createBrowserContext", { disposeOnDetach: true });
        if (ctx?.browserContextId) {
          browserContextId = ctx.browserContextId;
        }
      } catch {
        browserContextId = null;
      }
      const createParams = browserContextId
        ? { url: "about:blank", browserContextId }
        : { url: "about:blank" };
      const created = await rawSend("Target.createTarget", createParams);
      if (!created?.targetId) {throw new Error("Target.createTarget returned no targetId");}
      pageTargetId = created.targetId;
      const attached = await rawSend("Target.attachToTarget", { targetId: created.targetId, flatten: true });
      if (!attached?.sessionId) {throw new Error("Target.attachToTarget returned no sessionId");}
      pageSessionId = attached.sessionId;
    },
    waitForEvent(method, timeoutMs = 5000) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          const list = waiters.get(method) || [];
          waiters.set(method, list.filter((fn) => fn !== done));
          resolve(false);
        }, timeoutMs);
        const done = () => {
          clearTimeout(timer);
          resolve(true);
        };
        const list = waiters.get(method) || [];
        list.push(done);
        waiters.set(method, list);
      });
    },
    send(method, params = {}) {
      return rawSend(method, params, pageSessionId);
    },
    async close() {
      closedIntentionally = true;
      try {
        if (pageTargetId) {
          await rawSend("Target.closeTarget", { targetId: pageTargetId }).catch(() => {});
        }
        if (browserContextId) {
          await rawSend("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
        }
      } finally {
        socket.close();
      }
    },
  };
}

async function acquireSession(browser) {
  let acquired = await browser.fetch(FAKE_HOST + "/v1/acquire");
  if (acquired.status === 405) {
    acquired = await browser.fetch(FAKE_HOST + "/v1/acquire", { method: "POST" });
  }
  if (!acquired.ok) {throw new Error("Browser acquire failed: " + acquired.status);}
  const body = await acquired.json();
  const sessionId = body.sessionId;
  if (!sessionId) {throw new Error("Browser acquire returned no sessionId");}
  try {
    if (Object.hasOwn(browser, "runCdp") && typeof browser.runCdp === "function") {
      const adapter = await browser.runCdp({ sessionId });
      return { sessionId, cdp: adapter };
    }
    let response = await browser.fetch(
      FAKE_HOST + "/v1/devtools/browser/" + encodeURIComponent(sessionId),
      { headers: { Upgrade: "websocket", "cf-brapi-client": "spore-browser@1.0.0" } },
    );
    if (!response.webSocket) {
      response = await browser.fetch(
        FAKE_HOST + "/v1/connectDevtools?browser_session=" + encodeURIComponent(sessionId),
        { headers: { Upgrade: "websocket" } },
      );
    }
    if (!response.webSocket) {throw new Error("Browser devtools socket unavailable");}
    const cdp = openWebSocketSession(response.webSocket);
    await cdp.attachPageTarget();
    return { sessionId, cdp };
  } catch (error) {
    await releaseSession(browser, sessionId);
    throw error;
  }
}

async function releaseSession(browser, sessionId) {
  try {
    await browser.fetch(FAKE_HOST + "/v1/release?browser_session=" + encodeURIComponent(sessionId), {
      method: "POST",
    });
  } catch {
    return;
  }
}

async function evaluateValue(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(String(result.exceptionDetails.text || "Evaluation failed"));
  }
  return result.result?.value;
}

async function findNodeId(cdp, selector) {
  const doc = await cdp.send("DOM.getDocument", { depth: 0 });
  const found = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector });
  if (!found.nodeId) {throw new Error("Selector matched nothing");}
  return found.nodeId;
}

const COLLECT_CDP_REFS_EXPR = `(function(){
  if (typeof document === "undefined" || !document.querySelectorAll) return [];
  var nodes = document.querySelectorAll('a[href],button,input:not([type="hidden"]),textarea,select,[role="button"],[role="link"],[role="textbox"]');
  var out = [];
  for (var i = 0; i < nodes.length && out.length < ${MAX_REFS}; i++) {
    var el = nodes[i];
    var ref = "@e" + (out.length + 1);
    try { el.setAttribute("data-spore-ref", ref); } catch (e) {}
    var tag = (el.tagName || "").toLowerCase();
    var role = el.getAttribute("role") || (tag === "a" ? "link" : (tag === "button" ? "button" : (tag === "select" ? "combobox" : "textbox")));
    var name = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || el.getAttribute("href") || tag || "").trim().slice(0, 120);
    var item = { ref: ref, role: role, tag: tag, name: name, selector: '[data-spore-ref="' + ref + '"]' };
    if (tag === "a" && el.href) item.href = String(el.href);
    if (tag === "input" && el.type) item.inputType = String(el.type).toLowerCase();
    out.push(item);
  }
  return out;
})()`;

async function collectCdpSemanticRefs(cdp) {
  try {
    const raw = await evaluateValue(cdp, COLLECT_CDP_REFS_EXPR);
    if (Array.isArray(raw)) {
      return raw.slice(0, MAX_REFS);
    }
  } catch {
    return [];
  }
  return [];
}

async function resolveCdpSelector(cdp, selector) {
  const trimmed = String(selector || "").trim();
  if (SEMANTIC_REF_RE.test(trimmed)) {
    await collectCdpSemanticRefs(cdp);
    return `[data-spore-ref="${trimmed}"]`;
  }
  return selector;
}

async function clickNode(cdp, selector) {
  const target = await resolveCdpSelector(cdp, selector);
  const nodeId = await findNodeId(cdp, target);
  const box = await cdp.send("DOM.getBoxModel", { nodeId });
  const quad = box.model.content;
  const x = (quad[0] + quad[2] + quad[4] + quad[6]) / 4;
  const y = (quad[1] + quad[3] + quad[5] + quad[7]) / 4;
  for (const type of ["mousePressed", "mouseReleased"]) {
    await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
}

async function typeIntoNode(cdp, selector, text) {
  const target = await resolveCdpSelector(cdp, selector);
  const nodeId = await findNodeId(cdp, target);
  await cdp.send("DOM.focus", { nodeId });
  await cdp.send("Input.insertText", { text });
}

function flattenAxTree(tree) {
  const nodes = Array.isArray(tree?.nodes) ? tree.nodes : [];
  return nodes
    .filter((node) => !node.ignored)
    .slice(0, 200)
    .map((node) => ({ role: String(node.role?.value ?? ""), name: String(node.name?.value ?? "") }));
}

async function clearBrowserSessionState(cdp) {
  try {
    await cdp.send("Network.clearBrowserCookies");
  } catch {}
  try {
    await cdp.send("Network.clearBrowserCache");
  } catch {}
}

async function driveCdp(cdp, request, settleMs = 0) {
  const { action, url, selector, text, expression, viewport, fidelity, allowHttp } = request;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await clearBrowserSessionState(cdp);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  try {
    if (url) {
      const loadPromise = typeof cdp.waitForEvent === "function" ? cdp.waitForEvent("Page.loadEventFired", 5000) : null;
      await cdp.send("Page.navigate", { url });
      if (loadPromise) {await loadPromise;}
      const waitMs = Math.max(0, Math.min(12000, Number(settleMs) || 0));
      if (waitMs > 0) {
        await new Promise((resolve) => {
          setTimeout(resolve, waitMs);
        });
      }
    }
    if (action === "click") {await clickNode(cdp, selector);}
    if (action === "type") {await typeIntoNode(cdp, selector, text);}
    const pageUrl = String((await evaluateValue(cdp, "location.href")) ?? url ?? "");
    if (pageUrl && pageUrl !== "about:blank") {
      const postNavCheck = validateBrowserUrl(pageUrl, { allowHttp: allowHttp === true });
      if (!postNavCheck.ok) {
        throw new Error(`Post-navigation URL blocked (unsafe browser navigation target): ${postNavCheck.error}`);
      }
    }
    const evalValue = action === "eval" ? await evaluateValue(cdp, expression) : undefined;
    const title = String((await evaluateValue(cdp, "document.title")) ?? "");
    const pageText = String(
      (await evaluateValue(cdp, "document.body ? document.body.innerText : ''")) ?? "",
    );
    const refs = await collectCdpSemanticRefs(cdp);
    const clippedText = pageText.slice(0, MAX_TEXT_OUT);
    const snapshot = {
      title,
      text: clippedText,
      url: pageUrl,
      fidelity,
      isolatedContext: Boolean(cdp.browserContextId),
      refs,
      refCount: refs.length,
      snapshotText: formatBrowserSnapshotText({
        url: pageUrl,
        title,
        fidelity,
        refs,
        text: clippedText,
      }),
      screenshotBase64: null,
      a11y: [],
      evalValue,
    };
    if (action === "screenshot" || fidelity === "visual") {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      snapshot.screenshotBase64 = String(shot.data || "");
    }
    if (action === "a11y") {
      snapshot.a11y = flattenAxTree(await cdp.send("Accessibility.getFullAXTree"));
    }
    snapshot.nextSnapshot = {
      url: snapshot.url,
      title: snapshot.title,
      fidelity: snapshot.fidelity,
      refCount: snapshot.refCount,
      refs: snapshot.refs,
      snapshotText: snapshot.snapshotText,
      hasScreenshot: Boolean(snapshot.screenshotBase64),
    };
    return snapshot;
  } finally {
    await clearBrowserSessionState(cdp);
  }
}

async function runFallback(request) {
  if (!request.url) {throw new Error("Fallback engine requires url.");}
  const response = await fetch(request.url, { credentials: "omit", redirect: "manual", headers: { Accept: "text/html" } });
  const html = await response.text();
  let finalUrl = request.url;
  let finalHtml = html;
  let refs = extractSemanticRefsFromHtml(finalHtml, finalUrl);
  let targetMatched = null;
  if (request.action === "click" && request.ref) {
    const found = refs.find((r) => r.ref === request.ref);
    if (!found) {throw new Error(`Semantic ref ${request.ref} matched nothing`);}
    targetMatched = found;
    if (found.href && validateBrowserUrl(found.href, { allowHttp: request.allowHttp === true }).ok) {
      const nextRes = await fetch(found.href, { credentials: "omit", redirect: "manual", headers: { Accept: "text/html" } });
      finalUrl = found.href;
      finalHtml = await nextRes.text();
      refs = extractSemanticRefsFromHtml(finalHtml, finalUrl);
    }
  } else if (request.action === "type" && request.ref) {
    const found = refs.find((r) => r.ref === request.ref);
    if (!found) {throw new Error(`Semantic ref ${request.ref} matched nothing`);}
    targetMatched = { ...found, value: request.text };
  }
  const title = extractTitle(finalHtml);
  const text = stripHtmlToText(finalHtml).slice(0, MAX_TEXT_OUT);
  const snapshotText = formatBrowserSnapshotText({
    url: finalUrl,
    title,
    fidelity: request.fidelity,
    refs,
    text,
  });
  return {
    title,
    text,
    url: finalUrl,
    fidelity: request.fidelity,
    refs,
    refCount: refs.length,
    targetMatched,
    snapshotText,
    screenshotBase64: null,
    a11y: extractLinks(finalHtml, finalUrl),
    evalValue: undefined,
    nextSnapshot: {
      url: finalUrl,
      title,
      fidelity: request.fidelity,
      refCount: refs.length,
      refs,
      snapshotText,
      hasScreenshot: false,
    },
  };
}

export async function runCdpBrowserAction({
  env,
  action,
  url,
  selector,
  ref,
  text,
  expression,
  viewport,
  fidelity,
  lattice,
  allowHttp,
  settleMs,
}) {
  const started = Date.now();
  const checked = validateBrowserAction({ action, url, selector, ref, text, expression, viewport, fidelity, allowHttp });
  if (!checked.ok) {return { ok: false, error: checked.error, tainted: false, zeroContainers: true };}
  const request = checked.value;
  if (lattice) {lattice.join(IFC_LABELS.UNTRUSTED_WEB, "browser:" + request.action);}
  const base = { action: request.action, fidelity: request.fidelity, tainted: true, zeroContainers: true };
  if (env?.BROWSER?.fetch) {
    let session;
    try {
      session = await acquireSession(env.BROWSER);
      const snapshot = await driveCdp(session.cdp, request, settleMs);
      const consoleLogs = [...(session.cdp.consoleLogs || [])];
      return {
        ok: true,
        engine: "cf-browser-rendering",
        ...base,
        ...snapshot,
        consoleLogs,
        ms: Date.now() - started,
      };
    } catch (error) {
      return {
        ok: false,
        engine: "cf-browser-rendering",
        ...base,
        error: String(error?.message || error),
        ms: Date.now() - started,
      };
    } finally {
      if (session) {
        try {
          await session.cdp.close?.();
        } catch {
          session.closeFailed = true;
        }
        await releaseSession(env.BROWSER, session.sessionId);
      }
    }
  }
  try {
    const snapshot = await runFallback(request);
    return {
      ok: true,
      engine: "edge-fetch-fallback",
      ...base,
      ...snapshot,
      consoleLogs: [],
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      engine: "edge-fetch-fallback",
      ...base,
      error: String(error?.message || error),
      ms: Date.now() - started,
    };
  }
}

export function buildPlan9BrowserFiles(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const a11y = Array.isArray(source.a11y) ? source.a11y : [];
  const refs = Array.isArray(source.refs) ? source.refs : [];
  const logs = Array.isArray(source.consoleLogs) ? source.consoleLogs : [];
  const snapshotText =
    typeof source.snapshotText === "string" && source.snapshotText.length > 0
      ? source.snapshotText
      : formatBrowserSnapshotText({
          url: source.url,
          title: source.title,
          fidelity: source.fidelity || "fast",
          refs,
          text: source.text,
        });
  return {
    "/workspace/browser/url": String(source.url ?? ""),
    "/workspace/browser/title": String(source.title ?? ""),
    "/workspace/browser/text": String(source.text ?? ""),
    "/workspace/browser/a11y.json": JSON.stringify(a11y),
    "/workspace/browser/refs.json": JSON.stringify(refs, null, 2),
    "/workspace/browser/snapshot.txt": snapshotText,
    "/workspace/browser/console.log": logs.join("\n"),
    "/workspace/browser/taint": "UNTRUSTED_WEB",
  };
}
