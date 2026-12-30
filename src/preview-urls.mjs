const SPORE_PATHS = String.raw`^/(?:apps|live|box|_scout|cdn-cgi|api/preview)/|^/api/exec(?:[/?#]|$)`;
const URL_ATTRIBUTE = /(<(?:script|link|img|source|video|audio)\b[^>]*?\s(?:src|href|poster)=)(["'])(\/(?!\/)[^"']*)\2/gi;

const PAGE_SCRIPT = String.raw`(function (base, sporePaths) {
  var spore = new RegExp(sporePaths);
  var root = function (value) {
    return value.charAt(0) === "/" && value.charAt(1) !== "/" && value !== base && !value.startsWith(base + "/") && !spore.test(value) ? base + value : value;
  };
  var move = function (value) { return typeof value === "string" ? root(value) : value; };
  var moveElement = function (value) {
    var url = String(value);
    var origin = location.protocol + "//" + location.host;
    return url.startsWith(origin + "/") ? origin + root(url.slice(origin.length)) : root(url);
  };
  var nativeFetch = window.fetch;
  window.fetch = function (input, init) { return nativeFetch.call(window, move(input), init); };
  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    args[1] = move(url);
    return nativeOpen.apply(this, args);
  };
  var nativeBeacon = navigator.sendBeacon;
  if (nativeBeacon) { navigator.sendBeacon = function (url, data) { return nativeBeacon.call(navigator, move(url), data); }; }
  var wrap = function (name, change) {
    if (!window[name]) { return; }
    window[name] = new Proxy(window[name], { construct: function (target, args, self) {
      args[0] = change(args[0]);
      return Reflect.construct(target, args, self);
    } });
  };
  wrap("Request", move);
  wrap("EventSource", move);
  wrap("WebSocket", function (value) {
    var url = new URL(value, location.href);
    if (url.host !== location.host) { return value; }
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    return url.origin + root(url.pathname + url.search);
  });
  [["HTMLScriptElement", "src"], ["HTMLLinkElement", "href"], ["HTMLImageElement", "src"]].forEach(function (pair) {
    var proto = window[pair[0]].prototype;
    var property = Object.getOwnPropertyDescriptor(proto, pair[1]);
    Object.defineProperty(proto, pair[1], Object.assign({}, property, { set: function (value) { property.set.call(this, moveElement(value)); } }));
    proto.setAttribute = function (name, value) {
      return Element.prototype.setAttribute.call(this, name, String(name).toLowerCase() === pair[1] ? moveElement(value) : value);
    };
  });
  var rewrite = function (element, name) {
    var value = element && element.getAttribute(name);
    if (value && root(value) !== value) { element.setAttribute(name, root(value)); }
  };
  var onClick = function (event) {
    if (!event.defaultPrevented && event.target && event.target.closest) { rewrite(event.target.closest("a[href]"), "href"); }
  };
  window.addEventListener("click", onClick);
  window.addEventListener("auxclick", onClick);
  window.addEventListener("submit", function (event) {
    if (!event.defaultPrevented) { rewrite(event.target, "action"); }
  });
})`;

export function cspAllowsInlineScript(cspHeader) {
  const raw = String(cspHeader || "").trim();
  if (!raw) {return true;}
  const policies = raw.split(",").map((p) => p.trim()).filter(Boolean);
  for (const policy of policies) {
    const dirs = policy.split(";").map((d) => d.trim()).filter(Boolean);
    let scriptSrc = "";
    let defaultSrc = "";
    for (const d of dirs) {
      const lower = d.toLowerCase();
      if (lower.startsWith("script-src ") || lower === "script-src") {scriptSrc = lower;}
      else if (lower.startsWith("default-src ") || lower === "default-src") {defaultSrc = lower;}
    }
    const effective = scriptSrc || defaultSrc;
    if (effective && !effective.includes("'unsafe-inline'")) {
      return false;
    }
  }
  return true;
}

export function readPreflight(request) {
  const method = request?.headers?.get?.("access-control-request-method");
  if (request?.method !== "OPTIONS" || !method) {return null;}
  const headers = { "Access-Control-Allow-Methods": method, "Access-Control-Max-Age": "600", Vary: "Access-Control-Request-Method, Access-Control-Request-Headers" };
  const requested = request.headers.get("access-control-request-headers");
  if (requested) {headers["Access-Control-Allow-Headers"] = requested;}
  return headers;
}

export function rebasePreviewHtml(html, appBase, { inlineScript = true } = {}) {
  const escaped = appBase.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const spore = new RegExp(SPORE_PATHS);
  const rebased = html.replace(URL_ATTRIBUTE, (match, head, quote, url) =>
    url.startsWith(`${appBase}/`) || spore.test(url) ? match : `${head}${quote}${escaped}${url}${quote}`);
  const args = [appBase, SPORE_PATHS].map((value) => JSON.stringify(value).replaceAll("<", String.raw`\u003c`));
  const script = inlineScript ? `<script data-spore-preview-urls>${PAGE_SCRIPT}(${args.join(", ")});</script>` : "";
  const added = `<meta name="spore-app-base" content="${escaped}">${script}`;
  const start = /<head(?:\s[^>]*)?>/i.exec(rebased) || /<html(?:\s[^>]*)?>/i.exec(rebased) || /^\s*<!doctype[^>]*>/i.exec(rebased);
  const at = start ? start.index + start[0].length : 0;
  return rebased.slice(0, at) + added + rebased.slice(at);
}
