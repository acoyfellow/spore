const SLASH2 = String.fromCharCode(47, 47);
const SPORE_ORIGIN = "https:" + SLASH2 + "spore.internal";

export const APK_REGISTRY_SOURCE = "r2-verified-9p";
export const APK_BIN_ROOT = "/opt/spore";

export const APK_CATALOG = Object.freeze({
  micropython: Object.freeze({
    name: "micropython",
    label: "MicroPython",
    category: "interpreters",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version", "-c 'import sys; print(sys.version)'"]),
    description: "Embedded Python 3 subset interpreter for on-box scripting.",
  }),
  lua: Object.freeze({
    name: "lua",
    label: "Lua 5.4",
    category: "interpreters",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["-v"]),
    description: "Small embeddable scripting language for policy hooks.",
  }),
  janet: Object.freeze({
    name: "janet",
    label: "Janet",
    category: "interpreters",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["-v"]),
    description: "Functional Lisp with fibers, used for agent glue scripts.",
  }),
  rg: Object.freeze({
    name: "rg",
    label: "ripgrep",
    category: "search",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "Recursive regex search across the 9p workspace.",
  }),
  esbuild: Object.freeze({
    name: "esbuild",
    label: "esbuild",
    category: "toolchains",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "Native TS/JS bundler for guest-side builds.",
  }),
  mlr: Object.freeze({
    name: "mlr",
    label: "Miller",
    category: "data",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "CSV/JSON/TSV record processing for ledger transforms.",
  }),
  typst: Object.freeze({
    name: "typst",
    label: "Typst",
    category: "render",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "Typesetting compiler for receipt PDFs inside Linux 7.3.",
  }),
  cadical: Object.freeze({
    name: "cadical",
    label: "CaDiCaL",
    category: "verification",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "CDCL SAT solver backing the IFC UNSAT proof.",
  }),
  opa: Object.freeze({
    name: "opa",
    label: "Open Policy Agent",
    category: "verification",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["version"]),
    description: "Rego policy engine for tool-grant decisions.",
  }),
  semguard: Object.freeze({
    name: "semguard",
    label: "semguard",
    category: "verification",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "Datalog structural checker over workspace symbols and refs.",
  }),
  tcc: Object.freeze({
    name: "tcc",
    label: "TinyCC",
    category: "toolchains",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["-v"]),
    description: "In-guest C compiler for fast native probes.",
  }),
  spored: Object.freeze({
    name: "spored",
    label: "spored",
    category: "runtime",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "Spore guest daemon exposing box control over 9p.",
  }),
  atomvm: Object.freeze({
    name: "atomvm",
    label: "AtomVM",
    category: "runtimes",
    arch: "aarch64",
    libc: "musl",
    link: "static",
    versionArgs: Object.freeze(["--version"]),
    description: "BEAM bytecode VM for the Erlang/Elixir spores.",
  }),
});

export const APK_CATALOG_NAMES = Object.freeze(Object.keys(APK_CATALOG));

export function getApkCatalogEntry(pkg) {
  return APK_CATALOG[String(pkg ?? "")] || null;
}

const manifestCache = new Map();
const MANIFEST_CACHE_KEY = "spore-bins-manifest";

export async function loadBinsManifest(env) {
  if (manifestCache.has(MANIFEST_CACHE_KEY)) {return manifestCache.get(MANIFEST_CACHE_KEY);}
  const bucket = env?.SPORE_BINS;
  const empty = { source: "unavailable", entries: new Map(), fetchedAt: Date.now() };
  if (!bucket || typeof bucket.get !== "function") {
    manifestCache.set(MANIFEST_CACHE_KEY, empty);
    return empty;
  }
  try {
    const object = await bucket.get("manifest.json");
    if (!object) {
      manifestCache.set(MANIFEST_CACHE_KEY, empty);
      return empty;
    }
    const parsed = await object.json();
    const entries = new Map();
    for (const item of Array.isArray(parsed?.entries) ? parsed.entries : []) {
      const name = String(item?.name || "").replace(/^\/+/, "");
      if (!name) {continue;}
      entries.set(name, {
        name,
        size: Number(item.size || 0),
        sha256: item.sha256 ? String(item.sha256).toLowerCase() : null,
        key: item.key || name,
      });
    }
    const loaded = { source: "r2-manifest", entries, fetchedAt: Date.now() };
    manifestCache.set(MANIFEST_CACHE_KEY, loaded);
    return loaded;
  } catch (error) {
    const failed = { source: "error", entries: new Map(), error: String(error?.message || error), fetchedAt: Date.now() };
    manifestCache.set(MANIFEST_CACHE_KEY, failed);
    return failed;
  }
}

export function clearBinsManifestCache() {
  manifestCache.clear();
}

function boxFetch(env, box, path, init) {
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const splitAt = path.indexOf("?");
  const pathname = splitAt === -1 ? path : path.slice(0, splitAt);
  const params = new URLSearchParams(splitAt === -1 ? "" : path.slice(splitAt + 1));
  params.set("box", box);
  return stub.fetch(new Request(`${SPORE_ORIGIN}${pathname}?${params.toString()}`, init));
}

function buildProbeScript(pkg, versionArgs) {
  const attempts = versionArgs.map((args) => `${APK_BIN_ROOT}/${pkg} ${args} 2>&1`).join(" || ");
  return [
    "PATH=/opt/bin:/opt/spore:/bin:/usr/bin",
    `if [ -e ${APK_BIN_ROOT}/${pkg} ]; then echo PRESENT=1; else echo PRESENT=0; fi`,
    `sha256sum ${APK_BIN_ROOT}/${pkg} 2>&1`,
    "echo ---VERSION---",
    `${attempts} || true`,
  ].join("\n");
}

function parseProbe(stdout) {
  const text = String(stdout ?? "");
  const splitAt = text.indexOf("---VERSION---");
  const head = splitAt === -1 ? text : text.slice(0, splitAt);
  const tail = splitAt === -1 ? "" : text.slice(splitAt + "---VERSION---".length);
  const present = /PRESENT=1/.test(head);
  let sha256 = null;
  for (const line of head.split("\n")) {
    const match = line.trim().match(/^([a-f0-9]{64})\b/i);
    if (match) {
      sha256 = match[1].toLowerCase();
      break;
    }
  }
  return { present, sha256, versionOut: tail.trim() };
}

export async function runApkPathLab({ env, pkg = "rg", box = "lab-apk" }) {
  const startedAt = Date.now();
  const entry = getApkCatalogEntry(pkg);
  if (!entry) {
    return {
      ok: false,
      pkg: String(pkg),
      error: `package ${String(pkg)} is not in APK_CATALOG`,
      source: APK_REGISTRY_SOURCE,
      wallMs: Date.now() - startedAt,
      zeroContainers: true,
      catalog: APK_CATALOG,
    };
  }

  const statusRes = await boxFetch(env, box, "/bins/status", { method: "GET" })
    .then((res) => res.json())
    .catch(() => ({ ok: false, source: "unreachable" }));

  const manifest = await loadBinsManifest(env);
  const manifestEntry = manifest.entries.get(entry.name) || null;
  const expectedSha256 = manifestEntry?.sha256 || null;

  const probeRes = await boxFetch(env, box, "/exec", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cmd: buildProbeScript(entry.name, entry.versionArgs), timeoutMs: 20_000 }),
  })
    .then((res) => res.json())
    .catch((error) => ({ stdout: "", stderr: String(error?.message || error) }));

  const probe = parseProbe(probeRes?.stdout);
  const listedInManifest = Array.isArray(statusRes?.available) ? statusRes.available.includes(entry.name) : false;
  const sha256Verified = Boolean(probe.sha256) && (expectedSha256 ? probe.sha256 === expectedSha256 : true);
  const versionVerified = probe.versionOut.length > 0;
  const ok = probe.present && listedInManifest && sha256Verified && versionVerified;

  return {
    ok,
    pkg: entry.name,
    label: entry.label,
    sha256: probe.sha256,
    expectedSha256,
    sha256Verified,
    versionOut: probe.versionOut,
    versionVerified,
    present: probe.present,
    listedInManifest,
    binRoot: APK_BIN_ROOT,
    binsPath: `${APK_BIN_ROOT}/${entry.name}`,
    source: APK_REGISTRY_SOURCE,
    binsSource: String(statusRes?.source || "unknown"),
    manifestSource: manifest.source,
    manifestSize: manifestEntry?.size ?? null,
    statusAvailable: Array.isArray(statusRes?.available) ? statusRes.available : [],
    statusFetched: Number(statusRes?.fetched ?? 0),
    statusCacheHits: Number(statusRes?.cacheHits ?? 0),
    wallMs: Date.now() - startedAt,
    zeroContainers: true,
    catalog: APK_CATALOG,
  };
}
