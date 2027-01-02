const DEFAULT_CUSTOM_DOMAINS = Object.freeze({
  "trycosmic.dev": Object.freeze({ owner: "acoyfellow", name: "cosmic" }),
  "tiny-multimodal.customer0.dev": Object.freeze({ owner: "acoyfellow", name: "tiny-multimodal" }),
  "spoken-digits-2k.customer0.dev": Object.freeze({ owner: "acoyfellow", name: "spoken-digits-2k" }),
});

function parseEnvDomains(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function resolveCustomDomainMount(hostname, pathname, env = null) {
  const host = String(hostname || "").trim().toLowerCase().replace(/:\d+$/, "");
  if (!host || host === "localhost" || host === "127.0.0.1" || host.endsWith(".workers.dev") || host === "spore.customer0.dev") {
    return null;
  }
  const envMap = parseEnvDomains(env?.SPORE_CUSTOM_DOMAINS);
  const entry = (envMap && envMap[host]) || DEFAULT_CUSTOM_DOMAINS[host];
  if (!entry || !entry.owner || !entry.name) return null;
  const subpath = pathname && pathname.startsWith("/") ? pathname : "/" + String(pathname || "");
  return {
    kind: "apps",
    owner: String(entry.owner),
    name: String(entry.name),
    subpath,
    customDomain: true,
    hostname: host,
  };
}

export function hasStrictScriptCsp(headers) {
  if (!headers) return false;
  const csp = typeof headers.get === "function" ? headers.get("content-security-policy") || "" : String(headers["content-security-policy"] || "");
  if (!csp) return false;
  const m = csp.match(/script-src\s+([^;,]+)/i);
  if (!m) return false;
  return !m[1].includes("'unsafe-inline'");
}
