import { serveBoxLivePreview } from "./box-preview.mjs";

const SLASH = String.fromCharCode(47);
const SLASHES = String.fromCharCode(47, 47);
const FAKE_HOST = "https:" + SLASHES + "fake.host";
const HTTP_P = "http:" + SLASHES;
const MAX_FINDINGS = 40;

const DEFAULT_VIEWPORTS = Object.freeze([
  Object.freeze({ name: "desktop", width: 1280, height: 900 }),
  Object.freeze({ name: "mobile", width: 390, height: 844 }),
]);

export function computeScoutGrade(findings) {
  const list = Array.isArray(findings) ? findings : [];
  let high = 0;
  let medium = 0;
  let hasCrash = false;
  for (const item of list) {
    if (!item || typeof item !== "object") {continue;}
    if (item.category === "runtime" || item.category === "network") {
      hasCrash = true;
    }
    if (item.severity === "high") {
      high += 1;
    } else {
      medium += 1;
    }
  }
  const score = Math.max(0, Math.min(100, 100 - high * 25 - medium * 8));
  let grade = "A";
  if (hasCrash || score < 50) {
    grade = "F";
  } else if (high > 0 || medium > 5) {
    grade = "D";
  } else if (medium > 2) {
    grade = "C";
  } else if (medium > 0) {
    grade = "B";
  }
  return { grade, score, high, medium, total: list.length };
}

export function buildScoutReport(findings, meta = {}) {
  const deduped = [];
  const seen = new Set();
  for (const raw of Array.isArray(findings) ? findings : []) {
    if (!raw || typeof raw !== "object") {continue;}
    const key = `${raw.rule || ""}|${raw.selector || ""}|${raw.title || ""}`;
    if (seen.has(key)) {continue;}
    seen.add(key);
    deduped.push({
      severity: raw.severity === "high" ? "high" : "medium",
      category: String(raw.category || "a11y"),
      rule: String(raw.rule || "scout"),
      title: String(raw.title || "Issue detected"),
      selector: String(raw.selector || "document"),
      detail: String(raw.detail || ""),
      fix: String(raw.fix || ""),
      ...(raw.viewport ? { viewport: String(raw.viewport) } : {}),
    });
    if (deduped.length >= MAX_FINDINGS) {break;}
  }
  const summary = computeScoutGrade(deduped);
  return {
    ok: true,
    zeroInference: true,
    box: String(meta.box || "default"),
    engine: String(meta.engine || "static-deterministic"),
    targetUrl: String(meta.targetUrl || ""),
    httpStatus: Number(meta.httpStatus || 200),
    grade: summary.grade,
    score: summary.score,
    summary,
    viewports: Array.isArray(meta.viewports) ? meta.viewports : [],
    findings: deduped,
    durationMs: Math.max(0, Math.round(Number(meta.durationMs || 0))),
    ...(meta.scoutVersion ? { scoutVersion: String(meta.scoutVersion) } : {}),
    ...(typeof meta.scoutLayers === "number" ? { scoutLayers: meta.scoutLayers } : {}),
    ...(meta.scoutGrade ? { scoutGrade: String(meta.scoutGrade) } : {}),
    ...(meta.reportUrl ? { reportUrl: String(meta.reportUrl) } : {}),
    ...(meta.shotUrl ? { shotUrl: String(meta.shotUrl) } : {}),
    ...(meta.badgeUrl ? { badgeUrl: String(meta.badgeUrl) } : {}),
    ...(meta.slug ? { slug: String(meta.slug) } : {}),
    ...(typeof meta.cached === "boolean" ? { cached: meta.cached } : {}),
    ...(meta.metrics ? { metrics: meta.metrics } : {}),
    ...(Array.isArray(meta.layers) ? { layers: meta.layers } : {}),
  };
}

function parseAttrMap(rawAttrs) {
  const attrs = {};
  const pattern = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match = pattern.exec(String(rawAttrs || ""));
  while (match) {
    const key = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = value;
    match = pattern.exec(String(rawAttrs || ""));
  }
  return attrs;
}

export function auditStaticHtmlDeterministic(html, opts = {}) {
  const source = String(html || "");
  const findings = [];
  if (!source.trim()) {
    findings.push({
      severity: "high",
      category: "runtime",
      rule: "empty-document",
      title: "Preview returned an empty HTML response",
      selector: "document",
      detail: "No markup was returned by the preview entrypoint.",
      fix: "Return a valid HTML document from index.html or worker.js.",
    });
    return findings;
  }

  const labelForIds = new Set();
  const labelForRe = /<label\b[^>]*\bfor\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let m = labelForRe.exec(source);
  while (m) {
    const id = (m[1] || m[2] || "").trim();
    if (id) {labelForIds.add(id);}
    m = labelForRe.exec(source);
  }

  if (/<html\b/i.test(source) && !/<html\b[^>]*\blang\s*=/i.test(source)) {
    findings.push({
      severity: "medium",
      category: "a11y",
      rule: "wcag-3.1.1-html-lang",
      title: "Document <html> is missing a lang attribute",
      selector: "html",
      detail: "Screen readers rely on <html lang='en'> to select pronunciation rules.",
      fix: "Add lang=\"en\" to the <html> element.",
    });
  }

  if (/<head\b/i.test(source) && !/<title\b[^>]*>[\s\S]*?\S[\s\S]*?<\/title>/i.test(source)) {
    findings.push({
      severity: "medium",
      category: "a11y",
      rule: "wcag-2.4.2-page-title",
      title: "Document is missing a non-empty <title>",
      selector: "head > title",
      detail: "Pages should declare a descriptive <title>.",
      fix: "Add a descriptive <title> inside <head>.",
    });
  }

  const controlRe = /<(input|textarea|select)\b([^>]*)>/gi;
  m = controlRe.exec(source);
  while (m && findings.length < MAX_FINDINGS) {
    const tag = m[1].toLowerCase();
    const attrs = parseAttrMap(m[2]);
    const inputType = String(attrs.type || "").toLowerCase();
    if (tag === "input" && (inputType === "hidden" || inputType === "submit" || inputType === "button")) {
      m = controlRe.exec(source);
      continue;
    }
    const id = String(attrs.id || "").trim();
    const hasLabel =
      Boolean(attrs["aria-label"] && attrs["aria-label"].trim()) ||
      Boolean(attrs["aria-labelledby"] && attrs["aria-labelledby"].trim()) ||
      Boolean(id && labelForIds.has(id));
    if (!hasLabel) {
      const sel = id ? `${tag}#${id}` : tag;
      findings.push({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.3.1-form-label",
        title: `Form control missing accessible label (${sel})`,
        selector: sel,
        detail: "Placeholder alone is not an accessible label.",
        fix: `Add aria-label or an associated <label for="${id || "field"}"> on ${sel}.`,
      });
    }
    m = controlRe.exec(source);
  }

  const imgRe = /<img\b([^>]*)>/gi;
  m = imgRe.exec(source);
  while (m && findings.length < MAX_FINDINGS) {
    const attrs = parseAttrMap(m[1]);
    if (!("alt" in attrs) && attrs["aria-hidden"] !== "true" && attrs.role !== "presentation") {
      const src = String(attrs.src || "").slice(0, 60);
      findings.push({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.1.1-img-alt",
        title: "Image missing alt attribute",
        selector: src ? `img[src="${src}"]` : "img",
        detail: "Every informative image requires an alt description (or alt='' if decorative).",
        fix: "Add alt=\"...\" to the <img> element.",
      });
    }
    m = imgRe.exec(source);
  }

  const emptyBtnRe = /<button\b([^>]*)>\s*<\/button>/gi;
  m = emptyBtnRe.exec(source);
  while (m && findings.length < MAX_FINDINGS) {
    const attrs = parseAttrMap(m[1]);
    if (!attrs["aria-label"] && !attrs["aria-labelledby"] && !attrs.title) {
      const id = String(attrs.id || "").trim();
      const sel = id ? `button#${id}` : "button";
      findings.push({
        severity: "high",
        category: "a11y",
        rule: "wcag-4.1.2-button-name",
        title: `Button has no accessible name (${sel})`,
        selector: sel,
        detail: "Empty icon or action buttons need visible text or aria-label.",
        fix: `Add visible text or aria-label="..." to ${sel}.`,
      });
    }
    m = emptyBtnRe.exec(source);
  }

  if (opts.checkMixedContent !== false) {
    const mixedRe = new RegExp(`(?:src|href)=["'](${HTTP_P.replaceAll(".", String.raw`\.`)}(?!127\\.0\\.0\\.1|localhost)[^"']+)["']`, "gi");
    m = mixedRe.exec(source);
    if (m) {
      findings.push({
        severity: "medium",
        category: "network",
        rule: "mixed-content-http",
        title: "Insecure http: asset or link detected",
        selector: m[1].slice(0, 80),
        detail: `Found insecure URL ${m[1].slice(0, 80)} in preview HTML.`,
        fix: "Upgrade asset and link URLs to https:.",
      });
    }
  }

  return findings;
}

export const SCOUT_BROWSER_AUDIT_EXPR = `(function(viewportName){
  var findings = [];
  var seen = {};
  function add(f){
    var key = (f.rule||"")+"|"+(f.selector||"")+"|"+(f.title||"");
    if (seen[key] || findings.length >= 30) return;
    seen[key] = 1;
    if (viewportName) f.viewport = viewportName;
    findings.push(f);
  }
  function cssSel(el){
    if (!el || !el.tagName) return "document";
    var t = el.tagName.toLowerCase();
    if (el.id) return t + "#" + el.id;
    var cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0,2).join(".") : "";
    return cls ? (t + "." + cls) : t;
  }
  function isVis(el){
    var st = getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  }
  function parseRgb(str){
    var m = String(str||"").match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?/i);
    if (!m) return null;
    return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), m[4] === undefined ? 1 : parseFloat(m[4])];
  }
  function lum(rgb){
    var c = rgb.slice(0,3).map(function(v){
      v = v / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function resolvedBg(el){
    var cur = el;
    while (cur && cur.nodeType === 1) {
      var bg = parseRgb(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] > 0.85) return bg;
      cur = cur.parentElement;
    }
    return [255, 255, 255, 1];
  }
  if (document.documentElement) {
    var ov = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (ov > 2) {
      add({
        severity: "high",
        category: "layout",
        rule: "horizontal-overflow",
        title: "Horizontal overflow (" + Math.round(ov) + "px)",
        selector: "html",
        detail: "scrollWidth (" + document.documentElement.scrollWidth + "px) exceeds clientWidth (" + document.documentElement.clientWidth + "px).",
        fix: "Constrain wide children with min-w-0, max-w-full, or overflow-x-auto."
      });
    }
  }
  var controls = document.querySelectorAll("input,textarea,select");
  for (var i = 0; i < controls.length; i++) {
    var c = controls[i];
    if (c.type === "hidden" || !isVis(c)) continue;
    var hasLbl = !!(c.getAttribute("aria-label") || c.getAttribute("aria-labelledby") || c.closest("label") || (c.id && document.querySelector('label[for="' + c.id.replace(/"/g, "") + '"]')));
    if (!hasLbl) {
      var s = cssSel(c);
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.3.1-form-label",
        title: "Form control missing label (" + s + ")",
        selector: s,
        detail: "Visible input lacks <label>, aria-label, or aria-labelledby.",
        fix: "Add aria-label or a linked <label for>."
      });
    }
  }
  var imgs = document.querySelectorAll("img");
  for (var j = 0; j < imgs.length; j++) {
    var im = imgs[j];
    if (!isVis(im)) continue;
    if (im.complete && im.naturalWidth === 0) {
      add({
        severity: "high",
        category: "runtime",
        rule: "broken-image",
        title: "Broken image failed to load",
        selector: cssSel(im),
        detail: "Image naturalWidth is 0 for " + (im.getAttribute("src") || "(empty src)"),
        fix: "Fix the image src URL or remove the broken <img>."
      });
    } else if (!im.hasAttribute("alt") && im.getAttribute("aria-hidden") !== "true") {
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-1.1.1-img-alt",
        title: "Image missing alt attribute",
        selector: cssSel(im),
        detail: "Informative images require alt text.",
        fix: "Add alt='...' to the <img>."
      });
    }
  }
  var interactive = document.querySelectorAll("button,a[href]");
  for (var k = 0; k < interactive.length; k++) {
    var el = interactive[k];
    if (!isVis(el)) continue;
    var r = el.getBoundingClientRect();
    var text = (el.innerText || el.textContent || "").trim();
    var name = text || el.getAttribute("aria-label") || el.getAttribute("title") || "";
    if (!name) {
      add({
        severity: "high",
        category: "a11y",
        rule: "wcag-4.1.2-empty-control",
        title: "Interactive control missing accessible name",
        selector: cssSel(el),
        detail: "Visible button/link has no text or aria-label.",
        fix: "Add visible text or aria-label."
      });
    }
    if (r.width < 24 || r.height < 24) {
      add({
        severity: "medium",
        category: "a11y",
        rule: "wcag-2.5.8-target-size",
        title: "Undersized touch target (" + Math.round(r.width) + "x" + Math.round(r.height) + "px < 24px)",
        selector: cssSel(el),
        detail: "Control '" + name.slice(0, 32) + "' is smaller than WCAG 2.2 AA 24x24px minimum.",
        fix: "Add min-h-6 / min-w-6 or padding to reach >= 24x24px."
      });
    }
    if (text) {
      var fg = parseRgb(getComputedStyle(el).color);
      var bg = resolvedBg(el);
      if (fg && bg) {
        var l1 = Math.max(lum(fg), lum(bg));
        var l2 = Math.min(lum(fg), lum(bg));
        var ratio = (l1 + 0.05) / (l2 + 0.05);
        if (ratio < 4.5) {
          add({
            severity: "medium",
            category: "a11y",
            rule: "wcag-1.4.3-contrast",
            title: "Low contrast " + ratio.toFixed(2) + ":1 (min 4.5:1)",
            selector: cssSel(el),
            detail: "Text '" + text.slice(0, 28) + "' contrast is " + ratio.toFixed(2) + ":1.",
            fix: "Darken foreground or increase background contrast to >= 4.5:1."
          });
        }
      }
    }
  }
  return findings;
})`;

const SCOUT_INTERNAL_HOST = "https:" + SLASHES + "scout.internal";

function buildInlinePreviewSensorCode(boxName) {
  const safeBox = JSON.stringify(String(boxName || "default"));
  return `(function(){
var box=${safeBox};
var runtimeFindings=[];
var timer=null;
function pushRt(category,rule,title,detail,fix){
  if(runtimeFindings.length>=15)return;
  runtimeFindings.push({severity:"high",category:category,rule:rule,title:title,selector:"window",detail:String(detail||"").slice(0,220),fix:fix});
  schedule();
}
window.addEventListener("error",function(e){pushRt("runtime","uncaught-error","Uncaught exception",e&&e.message||"Runtime error","Fix the uncaught JS error in your preview.");});
window.addEventListener("unhandledrejection",function(e){pushRt("runtime","unhandled-rejection","Unhandled promise rejection",e&&e.reason&&e.reason.message||e&&e.reason||"Rejection","Handle the rejected promise cleanly.");});
var origErr=console.error;
console.error=function(){
  try{pushRt("runtime","console-error","console.error logged",Array.prototype.slice.call(arguments).join(" "),"Resolve the error logged to console.error.");}catch(_){}
  return origErr.apply(console,arguments);
};
if(typeof window.fetch==="function"){
  var origFetch=window.fetch;
  window.fetch=function(){
    var target=arguments[0]&&typeof arguments[0]==="string"?arguments[0]:(arguments[0]&&arguments[0].url||"");
    return origFetch.apply(window,arguments).then(function(res){
      if(res&&res.status>=400){pushRt("network","http-error","HTTP "+res.status+" on "+String(target).slice(0,60),res.status+" "+res.statusText,"Fix the failing endpoint or URL.");}
      return res;
    }).catch(function(err){
      var msg=err&&err.message?err.message:String(err||"Failed to fetch");
      pushRt("network","fetch-network-error","Network/CORS error on "+String(target).slice(0,60),msg,"Check CORS headers, sandbox bridge, or endpoint availability.");
      throw err;
    });
  };
}
function runScan(){
  try{
    var domFindings=(${SCOUT_BROWSER_AUDIT_EXPR})("live-preview");
    var all=runtimeFindings.concat(domFindings);
    var high=0,med=0,crash=false;
    for(var i=0;i<all.length;i++){
      if(all[i].category==="runtime"||all[i].category==="network")crash=true;
      if(all[i].severity==="high")high++;else med++;
    }
    var score=Math.max(0,Math.min(100,100-high*25-med*8));
    var grade=crash||score<50?"F":(high>0||med>5?"D":(med>2?"C":(med>0?"B":"A")));
    if(window.parent&&window.parent!==window){
      window.parent.postMessage({type:"spore:scout",box:box,report:{ok:true,zeroInference:true,box:box,engine:"live-preview-sensor",grade:grade,score:score,summary:{grade:grade,score:score,high:high,medium:med,total:all.length},findings:all}},"*");
    }
  }catch(_){}
}
function schedule(){
  if(timer)clearTimeout(timer);
  timer=setTimeout(runScan,220);
}
window.addEventListener("message",function(ev){if(ev&&ev.data&&ev.data.type==="spore:scout:rescan")runScan();});
if(document.readyState==="complete"){schedule();}else{window.addEventListener("load",schedule);}
setTimeout(runScan,900);
})();`;
}

export function injectPreviewScoutSensor(html, boxName, opts = {}) {
  const source = String(html || "");
  const includeInline = opts?.inline !== false;
  const includeExternal = Boolean(opts?.useExternalSensor);
  if (includeInline && source.includes("data-spore-scout-sensor")) {return source;}
  if (!includeInline && includeExternal && source.includes("data-spore-scout-live-sensor")) {return source;}
  const safeBox = String(boxName || "default");
  const inlineTag = includeInline
    ? `<script data-spore-scout-sensor="1">${buildInlinePreviewSensorCode(safeBox)}<${SLASH}script>`
    : "";
  const externalTag = includeExternal
    ? `<script src="/_scout/sensor.js?box=${encodeURIComponent(safeBox)}" defer data-spore-scout-live-sensor="1"><${SLASH}script>`
    : "";
  const sensor = `${inlineTag}${externalTag}`;
  if (!sensor) {return source;}
  const closeBody = source.lastIndexOf(`<${SLASH}body>`);
  if (closeBody !== -1) {
    return `${source.slice(0, closeBody)}${sensor}${source.slice(closeBody)}`;
  }
  return `${source}${sensor}`;
}

export async function serveScoutSensorScript(env, { boxName = "default" } = {}) {
  const safeBox = String(boxName || "default");
  const scout = env?.SCOUT;
  if (scout) {
    try {
      if (typeof scout.fetch === "function") {
        const reqUrl = `${SCOUT_INTERNAL_HOST}/sensor.js?appName=spore&mode=preview&previewRef=${encodeURIComponent(safeBox)}`;
        const upstream = await scout.fetch(new Request(reqUrl, { method: "GET" }));
        if (upstream && upstream.ok) {
          const code = await upstream.text();
          const version = upstream.headers.get("x-scout-version") || "live";
          return new Response(code, {
            status: 200,
            headers: {
              "content-type": "application/javascript; charset=utf-8",
              "cache-control": "public, max-age=60, stale-while-revalidate=300",
              "access-control-allow-origin": "*",
              "cross-origin-resource-policy": "cross-origin",
              "x-scout-source": "service-binding",
              "x-scout-version": version,
            },
          });
        }
      }
      if (typeof scout.sensorScript === "function") {
        const code = await scout.sensorScript({
          appName: "spore",
          previewRef: safeBox,
          mode: "preview",
        });
        if (typeof code === "string" && code.length > 0) {
          return new Response(code, {
            status: 200,
            headers: {
              "content-type": "application/javascript; charset=utf-8",
              "cache-control": "public, max-age=60, stale-while-revalidate=300",
              "access-control-allow-origin": "*",
              "cross-origin-resource-policy": "cross-origin",
              "x-scout-source": "service-binding",
            },
          });
        }
      }
    } catch {
      void 0;
    }
  }
  return new Response(buildInlinePreviewSensorCode(safeBox), {
    status: 200,
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "public, max-age=60",
      "access-control-allow-origin": "*",
      "cross-origin-resource-policy": "cross-origin",
      "x-scout-source": "builtin-fallback",
    },
  });
}

function mapScoutPublicFinding(item) {
  const layer = String(item?.layer || "scout");
  const sev = item?.severity === "critical" || item?.severity === "high" ? "high" : "medium";
  let category = "a11y";
  if (layer.includes("console") || layer.includes("error") || layer.includes("runtime")) {
    category = "runtime";
  } else if (layer.includes("network") || layer.includes("fetch") || layer.includes("http")) {
    category = "network";
  } else if (layer.includes("layout") || layer.includes("overflow") || layer.includes("mobile") || layer.includes("cls")) {
    category = "layout";
  } else if (item?.kind === "perf") {
    category = "perf";
  }
  return {
    severity: sev,
    category,
    rule: String(item?.attribution || layer),
    title: String(item?.title || "Scout finding"),
    selector: String(item?.attribution || "document"),
    detail: String(item?.detail || ""),
    fix: String(item?.fixHint || ""),
  };
}

export async function runScoutServiceBinding(scoutService, targetUrl, opts = {}) {
  if (!scoutService || typeof scoutService.scan !== "function") {return null;}
  const scanOpts = {
    refresh: Boolean(opts.refresh),
    persist: opts.persist !== false,
  };
  const [scanRes, verRes] = await Promise.all([
    scoutService.scan(targetUrl, scanOpts),
    typeof scoutService.version === "function"
      ? scoutService.version().catch(() => null)
      : Promise.resolve(null),
  ]);
  if (!scanRes || scanRes.ok !== true || !scanRes.report) {return null;}
  const rep = scanRes.report;
  const rawFindings = Array.isArray(rep.findings) ? rep.findings : [];
  const bugFindings = rawFindings.filter((f) => f && f.kind !== "perf").map(mapScoutPublicFinding);
  const viewports = [
    { name: "desktop", width: 1280, height: 800, findings: bugFindings.length },
    {
      name: "mobile",
      width: 390,
      height: 844,
      findings: Number(rep.metrics?.mobileOverflowPx || 0) > 2 ? 1 : 0,
    },
  ];
  return {
    findings: bugFindings,
    viewports,
    scoutVersion: verRes?.version || "live",
    scoutLayers: Number(verRes?.layerCount || (Array.isArray(rep.layers) ? rep.layers.length : 0)),
    scoutGrade: String(rep.grade || "A"),
    reportUrl: scanRes.reportUrl ? String(scanRes.reportUrl) : "",
    shotUrl: scanRes.shotUrl ? String(scanRes.shotUrl) : "",
    badgeUrl: scanRes.badgeUrl ? String(scanRes.badgeUrl) : "",
    slug: scanRes.slug ? String(scanRes.slug) : "",
    cached: Boolean(scanRes.cached),
    metrics: rep.metrics || null,
    layers: Array.isArray(rep.layers) ? rep.layers : [],
  };
}

function openCdpSocket(webSocket) {
  webSocket.accept();
  let nextId = 1;
  let targetSessionId = null;
  const pending = new Map();
  const runtimeIssues = [];

  webSocket.addEventListener("message", (event) => {
    let msg;
    try {
      msg = JSON.parse(String(event.data || ""));
    } catch {
      return;
    }
    if (msg.id && pending.has(msg.id)) {
      const slot = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {slot.reject(new Error(msg.error.message || "CDP error"));}
      else {slot.resolve(msg.result || {});}
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const detail = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || "Uncaught exception";
      runtimeIssues.push({
        severity: "high",
        category: "runtime",
        rule: "uncaught-exception",
        title: "Uncaught page exception",
        selector: "window",
        detail: String(detail).slice(0, 220),
        fix: "Fix the uncaught JavaScript error thrown during page load.",
      });
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ").trim();
      runtimeIssues.push({
        severity: "high",
        category: "runtime",
        rule: "console-error",
        title: "console.error during render",
        selector: "console",
        detail: String(txt || "console.error").slice(0, 220),
        fix: "Resolve the error logged to console.error.",
      });
    }
  });

  const send = (method, params = {}, useSession = true) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }
      }, 4_500);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      const payload = { id, method, params };
      if (useSession && targetSessionId) {payload.sessionId = targetSessionId;}
      webSocket.send(JSON.stringify(payload));
    });

  return {
    runtimeIssues,
    async attach() {
      const created = await send("Target.createTarget", { url: "about:blank" }, false);
      if (!created?.targetId) {throw new Error("No headless browser page target");}
      const attached = await send("Target.attachToTarget", { targetId: created.targetId, flatten: true }, false);
      targetSessionId = attached.sessionId;
      await send("Page.enable");
      await send("Runtime.enable");
    },
    send,
    close() {
      try {
        webSocket.close();
      } catch {
        return;
      }
    },
  };
}

async function runHeadlessBrowserScout(browser, targetUrl, viewports) {
  const acq = await browser.fetch(`${FAKE_HOST}/v1/acquire`);
  if (!acq.ok) {throw new Error(`Browser acquire failed (${acq.status})`);}
  const { sessionId } = await acq.json();
  if (!sessionId) {throw new Error("Browser acquire returned no sessionId");}
  let cdp = null;
  try {
    let wsRes = await browser.fetch(
      `${FAKE_HOST}/v1/devtools/browser/${encodeURIComponent(sessionId)}`,
      { headers: { Upgrade: "websocket", "cf-brapi-client": "spore-scout@1.0.0" } }
    );
    if (!wsRes.webSocket) {
      wsRes = await browser.fetch(
        `${FAKE_HOST}/v1/connectDevtools?browser_session=${encodeURIComponent(sessionId)}`,
        { headers: { Upgrade: "websocket" } }
      );
    }
    if (!wsRes.webSocket) {throw new Error("Browser devtools socket unavailable");}
    cdp = openCdpSocket(wsRes.webSocket);
    await cdp.attach();
    const findings = [];
    const checkedViewports = [];
    for (const vp of viewports) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.width <= 480,
      });
      await cdp.send("Page.navigate", { url: targetUrl });
      await new Promise((resolve) => {
        setTimeout(resolve, 950);
      });
      const evalRes = await cdp.send("Runtime.evaluate", {
        expression: `(${SCOUT_BROWSER_AUDIT_EXPR})(${JSON.stringify(vp.name)})`,
        returnByValue: true,
        awaitPromise: true,
      });
      const list = Array.isArray(evalRes?.result?.value) ? evalRes.result.value : [];
      for (const item of list) {findings.push(item);}
      checkedViewports.push({ name: vp.name, width: vp.width, height: vp.height, findings: list.length });
    }
    for (const rt of cdp.runtimeIssues) {findings.push(rt);}
    return { findings, viewports: checkedViewports };
  } finally {
    if (cdp) {cdp.close();}
    try {
      await browser.fetch(`${FAKE_HOST}/v1/release?browser_session=${encodeURIComponent(sessionId)}`, { method: "POST" });
    } catch {
      void 0;
    }
  }
}

export function decodeExportedFileMap(rawFiles) {
  const fileMap = new Map();
  if (!rawFiles || typeof rawFiles !== "object") {return fileMap;}
  for (const [k, v] of Object.entries(rawFiles)) {
    if (typeof v === "string") {
      fileMap.set(k, v);
    } else if (v && typeof v === "object" && typeof v.b64 === "string") {
      const bin = atob(v.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {bytes[i] = bin.charCodeAt(i);}
      fileMap.set(k, bytes);
    }
  }
  return fileMap;
}

export async function runSporeScoutCheck({
  env,
  boxName,
  owner = "",
  fileMap,
  origin,
  subpath = "/",
  targetUrl = "",
  preferBrowser = true,
  isPrivate = false,
  refresh = false,
  persist = true,
}) {
  const startedAt = Date.now();
  const safeBox = String(boxName || "default");
  const safeOwner = String(owner || "").trim().replace(/^@+/, "");
  const cleanOrigin = String(origin || `https:${SLASHES}spore.customer0.dev`).replace(/\/+$/, "");
  const cleanSub = String(subpath || "/").startsWith(SLASH) ? String(subpath) : `${SLASH}${subpath}`;
  const defaultPreviewPath = safeOwner
    ? `/apps/${encodeURIComponent(safeOwner)}/${encodeURIComponent(safeBox)}${cleanSub}`
    : `/app/${encodeURIComponent(safeBox)}${cleanSub}`;
  const previewUrl = targetUrl || `${cleanOrigin}${defaultPreviewPath}`;

  let previewHtml = "";
  let httpStatus = 200;
  let contentType = "text/html";
  if (fileMap) {
    const req = new Request(previewUrl, { method: "GET" });
    const res = await serveBoxLivePreview({ env, boxName: safeBox, fileMap, request: req, subpath: cleanSub });
    httpStatus = res.status;
    contentType = res.headers.get("content-type") || "";
    if (contentType.includes("text/html") || contentType.includes("text/plain")) {
      previewHtml = await res.text();
    }
  }

  const staticFindings = contentType.includes("text/html")
    ? auditStaticHtmlDeterministic(previewHtml, { checkMixedContent: !previewUrl.startsWith(HTTP_P) })
    : [];

  if (httpStatus >= 400) {
    staticFindings.unshift({
      severity: "high",
      category: "network",
      rule: "preview-http-error",
      title: `Preview returned HTTP ${httpStatus}`,
      selector: previewUrl,
      detail: `GET ${cleanSub} responded with status ${httpStatus}.`,
      fix: "Fix the preview route or entrypoint so it returns HTTP 200.",
    });
  }

  if (!isPrivate && preferBrowser && env?.SCOUT && typeof env.SCOUT.scan === "function" && previewUrl.startsWith("https:")) {
    try {
      const bound = await runScoutServiceBinding(env.SCOUT, previewUrl, { refresh, persist });
      const hitAuthGate =
        bound &&
        httpStatus === 200 &&
        Array.isArray(bound.findings) &&
        bound.findings.some((f) => String(f?.title || "").includes("401") || String(f?.detail || "").includes("401"));
      if (bound && !hitAuthGate) {
        return buildScoutReport([...staticFindings, ...bound.findings], {
          box: safeBox,
          engine: "scout-service-binding",
          targetUrl: previewUrl,
          httpStatus,
          viewports: bound.viewports,
          durationMs: Date.now() - startedAt,
          scoutVersion: bound.scoutVersion,
          scoutLayers: bound.scoutLayers,
          scoutGrade: bound.scoutGrade,
          reportUrl: bound.reportUrl,
          shotUrl: bound.shotUrl,
          badgeUrl: bound.badgeUrl,
          slug: bound.slug,
          cached: bound.cached,
          metrics: bound.metrics,
          layers: bound.layers,
        });
      }
    } catch {
      void 0;
    }
  }

  if (!isPrivate && preferBrowser && env?.BROWSER && typeof env.BROWSER.fetch === "function" && previewUrl.startsWith("https:")) {
    try {
      const headless = await runHeadlessBrowserScout(env.BROWSER, previewUrl, DEFAULT_VIEWPORTS);
      return buildScoutReport([...staticFindings, ...headless.findings], {
        box: safeBox,
        engine: "browser-rendering",
        targetUrl: previewUrl,
        httpStatus,
        viewports: headless.viewports,
        durationMs: Date.now() - startedAt,
      });
    } catch {
      return buildScoutReport(staticFindings, {
        box: safeBox,
        engine: "static-deterministic",
        targetUrl: previewUrl,
        httpStatus,
        viewports: [{ name: "static-html", width: 0, height: 0, findings: staticFindings.length }],
        durationMs: Date.now() - startedAt,
      });
    }
  }

  return buildScoutReport(staticFindings, {
    box: safeBox,
    engine: "static-deterministic",
    targetUrl: previewUrl,
    httpStatus,
    viewports: [{ name: "static-html", width: 0, height: 0, findings: staticFindings.length }],
    durationMs: Date.now() - startedAt,
  });
}

function normalizeEntityCopy(text) {
  return String(text || "")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll(/\s+/g, " ")
    .trim();
}

export function extractScoutEntityFields(html, route = "/") {
  const source = String(html || "");
  const references = [];
  const canonicals = [];
  const refBlockRe = new RegExp(
    String.raw`<([a-z0-9-]+)[^>]*\bdata-scout-entity="([^"]+)"[^>]*>([\s\S]*?)<\/\1>`,
    "gi"
  );
  const fieldRe = new RegExp(
    String.raw`<([a-z0-9-]+)[^>]*\bdata-scout-field="([^"]+)"[^>]*>([\s\S]*?)<\/\1>`,
    "gi"
  );
  for (const m of source.matchAll(refBlockRe)) {
    const entityId = m[2].trim();
    const inner = m[3];
    for (const fm of inner.matchAll(fieldRe)) {
      references.push({
        route,
        entityId,
        field: fm[2].trim(),
        value: normalizeEntityCopy(fm[3]),
      });
    }
  }
  const canBlockRe = new RegExp(
    String.raw`<([a-z0-9-]+)[^>]*\bdata-scout-canonical-entity="([^"]+)"[^>]*>([\s\S]*?)<\/\1>`,
    "gi"
  );
  const canFieldRe = new RegExp(
    String.raw`<([a-z0-9-]+)[^>]*\bdata-scout-canonical-field="([^"]+)"[^>]*>([\s\S]*?)<\/\1>`,
    "gi"
  );
  for (const m of source.matchAll(canBlockRe)) {
    const entityId = m[2].trim();
    const inner = m[3];
    for (const fm of inner.matchAll(canFieldRe)) {
      canonicals.push({
        route,
        entityId,
        field: fm[2].trim(),
        value: normalizeEntityCopy(fm[3]),
      });
    }
  }
  return { references, canonicals };
}

export function auditCrossRouteEntityParity(routeSnapshots) {
  const pages = Array.isArray(routeSnapshots) ? routeSnapshots : [];
  const canonicalMap = new Map();
  const refs = [];
  for (const page of pages) {
    const { references, canonicals } = extractScoutEntityFields(page?.html || "", page?.route || "/");
    refs.push(...references);
    for (const c of canonicals) {
      canonicalMap.set(`${c.entityId}::${c.field}`, c);
    }
  }
  const findings = [];
  for (const ref of refs) {
    const key = `${ref.entityId}::${ref.field}`;
    const canonical = canonicalMap.get(key);
    if (!canonical) {continue;}
    if (ref.value !== canonical.value) {
      findings.push({
        severity: "high",
        category: "parity",
        rule: "ENTITY_COPY_DRIFT",
        title: `${ref.entityId} ${ref.field} drifted between ${ref.route} and ${canonical.route}`,
        selector: `[data-scout-entity="${ref.entityId}"] [data-scout-field="${ref.field}"]`,
        detail: `Listing (${ref.route}) shows "${ref.value.slice(0, 120)}" but canonical (${canonical.route}) shows "${canonical.value.slice(0, 120)}".`,
        fix: "Read both surfaces from one shared canonical entity description source.",
      });
    }
  }
  return {
    ok: findings.length === 0,
    checkedReferences: refs.length,
    canonicalEntities: canonicalMap.size,
    findings,
  };
}
