const DEFAULT_CUSTOM_DOMAINS = Object.freeze({
  "trycosmic.dev": Object.freeze({ owner: "acoyfellow", name: "cosmic" }),
  "tiny-multimodal.customer0.dev": Object.freeze({ owner: "acoyfellow", name: "tiny-multimodal" }),
  "spoken-digits-2k.customer0.dev": Object.freeze({ owner: "acoyfellow", name: "spoken-digits-2k" }),
  "code-vad-wasm.customer0.dev": Object.freeze({ owner: "acoyfellow", name: "code-vad-wasm" }),
});

const WILDCARD_APP_SUFFIX = "-spore.customer0.dev";
const WILDCARD_APP_RE = /^([a-z0-9][a-z0-9-]{0,47})--([a-z0-9][a-z0-9-]{0,31})-spore\.customer0\.dev$/;
const DNS_PART_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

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
  const subpath = pathname && pathname.startsWith("/") ? pathname : "/" + String(pathname || "");
  const envMap = parseEnvDomains(env?.SPORE_CUSTOM_DOMAINS);
  const entry = (envMap && envMap[host]) || DEFAULT_CUSTOM_DOMAINS[host];
  if (entry && entry.owner && entry.name) {
    return {
      kind: "apps",
      owner: String(entry.owner),
      name: String(entry.name),
      subpath,
      customDomain: true,
      hostname: host,
    };
  }
  const wild = WILDCARD_APP_RE.exec(host);
  if (wild) {
    return {
      kind: "apps",
      owner: wild[2],
      name: wild[1],
      subpath,
      customDomain: true,
      hostname: host,
    };
  }
  return null;
}

export function resolvePublicAppOrigin(owner, box, env = null, { allowWildcard = false } = {}) {
  const cleanOwner = String(owner || "").trim().toLowerCase();
  const cleanBox = String(box || "").trim().toLowerCase();
  if (!cleanOwner || !cleanBox) return null;
  const envMap = parseEnvDomains(env?.SPORE_CUSTOM_DOMAINS);
  const combined = { ...DEFAULT_CUSTOM_DOMAINS, ...(envMap || {}) };
  for (const [host, entry] of Object.entries(combined)) {
    if (
      entry &&
      String(entry.owner || "").trim().toLowerCase() === cleanOwner &&
      String(entry.name || "").trim().toLowerCase() === cleanBox
    ) {
      return `https:${String.fromCharCode(47, 47)}${host}`;
    }
  }
  if (!allowWildcard && String(env?.SPORE_WILDCARD_APP_REDIRECT || "") !== "1") return null;
  if (!DNS_PART_RE.test(cleanBox) || !DNS_PART_RE.test(cleanOwner)) return null;
  const label = `${cleanBox}--${cleanOwner}-spore`;
  if (label.length > 63) return null;
  return `https:${String.fromCharCode(47, 47)}${cleanBox}--${cleanOwner}${WILDCARD_APP_SUFFIX}`;
}

export function hasStrictScriptCsp(headers) {
  if (!headers) return false;
  const csp = typeof headers.get === "function" ? headers.get("content-security-policy") || "" : String(headers["content-security-policy"] || "");
  if (!csp) return false;
  const m = csp.match(/script-src\s+([^;,]+)/i);
  if (!m) return false;
  return !m[1].includes("'unsafe-inline'");
}
