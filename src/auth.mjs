function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export function extractAuthToken(request) {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const hdr = request.headers.get("x-spore-token");
  if (hdr) return hdr.trim();
  try {
    const u = new URL(request.url);
    const q = u.searchParams.get("token");
    if (q) return q.trim();
  } catch {}
  return "";
}

export function checkSporeAuth(request, env) {
  const expected = env && typeof env.SPORE_AUTH_TOKEN === "string" ? env.SPORE_AUTH_TOKEN.trim() : "";
  if (!expected) return { ok: true, mode: "open" };
  const provided = extractAuthToken(request);
  if (provided && timingSafeEqualStr(provided, expected)) {
    return { ok: true, mode: "token" };
  }
  return { ok: false, status: 401, mode: "token" };
}

export async function resolveScopedBoxName(rawBox, request, env) {
  const clean = String(rawBox || "default").trim() || "default";
  if (env && env.SPORE_ACCESS_SCOPE === "off") return clean;
  const email = (request?.headers?.get("cf-access-authenticated-user-email") || "").trim().toLowerCase();
  if (!email) return clean;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  const hex = Array.from(new Uint8Array(digest))
    .slice(0, 4)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `u-${hex}--${clean}`;
}
