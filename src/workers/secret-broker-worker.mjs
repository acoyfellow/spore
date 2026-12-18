import { createSecretBroker } from "../secret-broker.mjs";

const cachedBrokers = new WeakMap();

function loadBrokerForEnv(env) {
  const existing = cachedBrokers.get(env);
  if (existing) {
    return existing;
  }
  const trustedPublicKeyJwk = env?.BROKER_TRUSTED_PUBLIC_JWK
    ? JSON.parse(String(env.BROKER_TRUSTED_PUBLIC_JWK))
    : null;
  const allowedHostsBySlot = env?.BROKER_ALLOWED_HOSTS_JSON
    ? JSON.parse(String(env.BROKER_ALLOWED_HOSTS_JSON))
    : {};
  const secrets = {};
  for (const [key, value] of Object.entries(env || {})) {
    if (key.startsWith("SECRET_SLOT_") && typeof value === "string" && value.length > 0) {
      const slot = key.slice("SECRET_SLOT_".length).toLowerCase();
      secrets[slot] = value;
    }
  }
  const broker = createSecretBroker({
    secrets,
    trustedPublicKeyJwk,
    allowedHostsBySlot,
  });
  cachedBrokers.set(env, broker);
  return broker;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const broker = loadBrokerForEnv(env);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json(
        {
          ok: true,
          service: "spore-secret-broker",
          untrustedCodeExecuted: false,
          zeroContainers: true,
          configuredSlots: broker.listSlots(),
          trustedKeyConfigured: Boolean(env?.BROKER_TRUSTED_PUBLIC_JWK),
        },
        { headers: { "cache-control": "no-store" } }
      );
    }

    if (url.pathname === "/broker/invoke" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return Response.json(
          { ok: false, code: "INVALID_JSON_BODY", error: "JSON body required" },
          { status: 400, headers: { "cache-control": "no-store" } }
        );
      }
      const result = await broker.invoke({
        passport: body.passport,
        capability: body.capability,
        targetUrl: body.targetUrl,
        payload: body.payload,
        ifcMask: body.ifcMask,
      });
      return Response.json(result, {
        status: result.status || (result.ok ? 200 : 403),
        headers: { "cache-control": "no-store" },
      });
    }

    return Response.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "cache-control": "no-store" } }
    );
  },
};
