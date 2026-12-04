const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];
const HOSTNAME_LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const IPV4_LITERAL = /^[0-9]{1,3}(\.[0-9]{1,3}){3}$/;
const CONTROL_PLANE_HEADER = "x-spore-control-plane";
const CONTROL_PLANE_VALUE = "thin-proxy";
const STRIPPED_REQUEST_HEADERS = ["host", "cookie", "cf-connecting-ip", "cf-ray", "cf-ipcountry", "x-real-ip"];

function isIpLiteral(hostname) {
  if (hostname.startsWith("[")) return true;
  if (hostname.includes(":")) return true;
  return IPV4_LITERAL.test(hostname);
}

export function isValidCellUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.includes("@")) return false;

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }

  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  if (url.pathname !== "" && url.pathname !== "/") return false;
  if (url.search || url.hash) return false;

  const hostname = url.hostname.toLowerCase();
  if (!hostname || hostname.length > 253) return false;
  if (isIpLiteral(hostname)) return false;
  if (hostname === "localhost") return false;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) return false;

  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!HOSTNAME_LABEL.test(label)) return false;
  }

  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/.test(tld)) return false;
  return true;
}

export function buildProxiedUrl(request, cellUrl) {
  const incoming = new URL(request.url);
  const target = new URL(cellUrl);
  return target.origin + incoming.pathname + incoming.search;
}

export function buildProxiedHeaders(request, extraHeaders) {
  const incoming = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of STRIPPED_REQUEST_HEADERS) headers.delete(name);
  headers.set(CONTROL_PLANE_HEADER, CONTROL_PLANE_VALUE);
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", "https");
  if (extraHeaders && typeof extraHeaders === "object") {
    for (const [name, value] of Object.entries(extraHeaders)) {
      if (value === undefined || value === null) continue;
      headers.set(String(name).toLowerCase(), String(value));
    }
  }
  return headers;
}

export async function proxyRequestToUserCell(request, cellUrl, extraHeaders, fetchImpl = fetch) {
  if (!isValidCellUrl(cellUrl)) throw new TypeError("proxyRequestToUserCell needs a valid https cellUrl");

  const method = String(request.method || "GET").toUpperCase();
  const outboundUrl = buildProxiedUrl(request, cellUrl);
  const headers = buildProxiedHeaders(request, extraHeaders);
  const init = { method, headers, redirect: "manual" };

  const forwardsBody = method !== "GET" && method !== "HEAD" && request.body !== null;
  if (forwardsBody) {
    init.body = request.body;
    init.duplex = "half";
  }

  return fetchImpl(outboundUrl, init);
}
