export const TIER3_THRESHOLD_BYTES = 16 * 1024 * 1024;
export const TIER3_TIER = "3-passthrough";
export const TIER3_TIER_HEADER = "x-spore-tier";
export const TIER3_WASM_CPU_HEADER = "x-spore-wasm-cpu";
export const TIER3_KEY_PREFIX = "tier3";

const INCOMPRESSIBLE_TYPES = Object.freeze([
  "application/octet-stream",
  "application/gzip",
  "application/x-gzip",
  "application/zip",
  "application/x-zstd",
  "application/zstd",
  "application/x-br",
  "application/x-xz",
  "application/pdf",
  "application/wasm",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/ogg",
  "font/woff2",
]);

const INCOMPRESSIBLE_SUFFIXES = Object.freeze([".gz", ".tgz", ".zip", ".zst", ".br", ".xz", ".png", ".jpg", ".jpeg", ".webp", ".mp4", ".wasm", ".woff2"]);

export function normalizeContentType(contentType) {
  return String(contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

export function isIncompressibleType(contentType) {
  const type = normalizeContentType(contentType);
  if (!type) {return false;}
  if (INCOMPRESSIBLE_TYPES.includes(type)) {return true;}
  return type.endsWith("+protobuf") || type.endsWith("+octet-stream");
}

export function shouldBypassWasm(byteLength, contentType = "") {
  const size = Number(byteLength);
  if (!Number.isFinite(size) || size < 0) {
    return isIncompressibleType(contentType);
  }
  return size >= TIER3_THRESHOLD_BYTES;
}

export function tier3Headers(extra = {}) {
  const headers = new Headers({
    "cache-control": "no-store",
    [TIER3_TIER_HEADER]: TIER3_TIER,
    [TIER3_WASM_CPU_HEADER]: "0",
  });
  for (const [name, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null) {headers.set(name, String(value));}
  }
  return headers;
}

function tier3Err(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

export function sanitizeTier3Box(box) {
  const cleaned = String(box ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 64);
  return cleaned || "default";
}

export function tier3ObjectKey(box, key) {
  const raw = String(key ?? "");
  const segments = raw.split("/").filter((part) => part.length > 0 && part !== "." && part !== "..");
  if (segments.length === 0) {
    throw tier3Err("ERR_TIER3_KEY_REQUIRED", "tier3 object key is required");
  }
  return `${TIER3_KEY_PREFIX}/${sanitizeTier3Box(box)}/${segments.join("/")}`;
}

export function resolveTier3Key(box, key) {
  const raw = String(key ?? "").replace(/^\/+/, "");
  if (raw.startsWith(`${TIER3_KEY_PREFIX}/`)) {return raw;}
  return tier3ObjectKey(box, raw);
}

export function isTier3IncompressibleKey(key) {
  const lower = String(key || "").toLowerCase();
  return INCOMPRESSIBLE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function isBucketLike(candidate) {
  return Boolean(
    candidate &&
      typeof candidate.get === "function" &&
      typeof candidate.put === "function" &&
      typeof candidate.head === "function" &&
      typeof candidate.delete === "function"
  );
}

export function resolveTier3Bucket(env, explicit) {
  if (isBucketLike(explicit)) {return explicit;}
  for (const candidate of [env?.R2, env?.TIER3, env?.SPORE_BINS]) {
    if (isBucketLike(candidate)) {return candidate;}
  }
  return null;
}

let tracingPromise = null;

function loadCloudflareTracing() {
  if (!tracingPromise) {
    tracingPromise = import("cloudflare:workers")
      .then((mod) => mod?.tracing || null)
      .catch(() => null);
  }
  return tracingPromise;
}

export async function withSporeSpan(name, attrs, fn) {
  const spanName = String(name || "spore.span");
  const callback = typeof attrs === "function" ? attrs : fn;
  const attributes = typeof attrs === "function" ? {} : attrs && typeof attrs === "object" ? attrs : {};
  if (typeof callback !== "function") {
    throw tier3Err("ERR_TIER3_SPAN_FN", "withSporeSpan requires a callback function");
  }
  const tracing = await loadCloudflareTracing();
  if (tracing && typeof tracing.enterSpan === "function") {
    return tracing.enterSpan(spanName, async (span) => {
      try {
        if (typeof span?.setAttribute === "function") {
          for (const [key, value] of Object.entries(attributes)) {span.setAttribute(key, value);}
        }
        const result = await callback(span);
        if (span && typeof span.setAttribute === "function") {span.setAttribute("spore.span.ok", true);}
        return result;
      } catch (error) {
        if (span && typeof span.setAttribute === "function") {
          span.setAttribute("spore.span.ok", false);
          span.setAttribute("spore.span.error", String(error?.message || error));
        }
        throw error;
      }
    });
  }
  return callback(null);
}

export async function fanoutEphemeralJobs(namespace, jobs, fn) {
  if (!namespace || typeof namespace.newUniqueId !== "function" || typeof namespace.get !== "function") {
    throw tier3Err("ERR_TIER3_NAMESPACE", "fanoutEphemeralJobs requires a namespace with newUniqueId() and get()");
  }
  if (typeof fn !== "function") {
    throw tier3Err("ERR_TIER3_FANOUT_FN", "fanoutEphemeralJobs requires a handler function");
  }
  const list = Array.isArray(jobs)
    ? jobs
    : Array.from({ length: Math.max(0, Number(jobs) || 0) }, (_, index) => index);
  const seen = new Set();
  const seeds = list.map((job, index) => {
    const id = namespace.newUniqueId();
    if (!id) {throw tier3Err("ERR_TIER3_UNIQUE_ID", "namespace.newUniqueId() returned no id");}
    const idText = String(id);
    if (!idText || seen.has(idText)) {
      throw tier3Err("ERR_TIER3_ID_COLLISION", `fanoutEphemeralJobs requires strict newUniqueId() isolation: ${idText || "(empty)"}`);
    }
    seen.add(idText);
    return { job, index, id, idText, stub: namespace.get(id) };
  });
  return Promise.all(
    seeds.map(({ job, index, id, idText, stub }) => fn(job, { index, id, idText, stub, ephemeral: true }))
  );
}

export async function streamTier3Object({ env, bucket, box, key, request, method, contentType, byteLength } = {}) {
  const verb = String(method || request?.method || "GET").toUpperCase();
  return withSporeSpan(
    "spore.tier3.passthrough",
    { "spore.tier3.method": verb, "spore.tier3.key": String(key || "") },
    async () => {
      const store = resolveTier3Bucket(env, bucket);
      if (!store) {
        return Response.json(
          { ok: false, code: "TIER3_BUCKET_MISSING", error: "No R2 bucket binding available for Tier 3 passthrough." },
          { status: 501, headers: tier3Headers() }
        );
      }
      const objectKey = resolveTier3Key(box, key);
      if (verb === "PUT" || verb === "POST") {
        const body = request?.body ?? null;
        if (!body) {
          return Response.json(
            { ok: false, code: "TIER3_EMPTY_BODY", error: "Tier 3 passthrough requires a streaming request body." },
            { status: 400, headers: tier3Headers() }
          );
        }
        const type =
          contentType || normalizeContentType(request?.headers?.get("content-type")) || "application/octet-stream";
        const stored = await store.put(objectKey, body, { httpMetadata: { contentType: type } });
        const bytes = Number(stored?.size ?? byteLength ?? 0);
        return Response.json(
          { ok: true, tier: TIER3_TIER, key: objectKey, bytes, etag: stored?.etag || "" },
          { status: 201, headers: tier3Headers({ "content-length": String(bytes) }) }
        );
      }
      if (verb === "HEAD" || verb === "GET") {
        const object = verb === "HEAD" ? await store.head(objectKey) : await store.get(objectKey);
        if (!object) {
          return new Response(verb === "HEAD" ? null : "Not found", { status: 404, headers: tier3Headers() });
        }
        const headers = tier3Headers({
          "content-type": normalizeContentType(object.httpMetadata?.contentType) || "application/octet-stream",
          "content-length": String(Number(object.size ?? 0)),
          etag: object.etag || undefined,
        });
        if (verb === "HEAD") {return new Response(null, { status: 200, headers });}
        return new Response(object.body, { status: 200, headers });
      }
      if (verb === "DELETE") {
        await store.delete(objectKey);
        return Response.json({ ok: true, tier: TIER3_TIER, key: objectKey, deleted: true }, { headers: tier3Headers() });
      }
      return Response.json(
        { ok: false, code: "TIER3_METHOD_NOT_ALLOWED", error: `Tier 3 passthrough does not support ${verb}.` },
        { status: 405, headers: tier3Headers() }
      );
    }
  );
}
