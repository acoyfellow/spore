import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";
import { IFC_LABELS, ifcLabelNames, ifcMaskHex } from "./ifc-lattice.mjs";
import { exportPublicKeyJwk, generateSigningKeyPair, importPublicKeyJwk } from "./receipt-chain.mjs";

const ENC = new TextEncoder();
const ED25519 = { name: "Ed25519" };

export const BROKER_CAPABILITIES = Object.freeze([
  "proxyAuthorizedFetch",
  "signWebhook",
  "mintShortLivedToken",
]);

const SECRET_ENV_KEY_RE =
  /(?:^|_)(?:SECRET|TOKEN|API_KEY|PRIVATE_KEY|PASSWORD|PASSWD|CLIENT_SECRET|SIGNING_KEY|CREDENTIAL|BEARER|OAUTH_SECRET|STRIPE_KEY|STRIPE_SECRET|GH_TOKEN|GITHUB_TOKEN|CF_API_TOKEN)(?:$|_)/i;

const SECRET_VALUE_PREFIXES = Object.freeze([
  "sk_live_",
  "sk_test_",
  "rk_live_",
  "ghp_",
  "gho_",
  "ghs_",
  "github_pat_",
  "xoxb-",
  "xoxp-",
  "AKIA",
  ["-----BEGIN", "PRIVATE KEY-----"].join(" "),
  ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "),
]);

const TAINT_BLOCK_MASK =
  IFC_LABELS.UNTRUSTED_WEB | IFC_LABELS.UNTRUSTED_MAIL | IFC_LABELS.UNTRUSTED_CHAT;

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function isBlockedBrokerHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) {
    return true;
  }
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "metadata.goog" ||
    host === "instance-data"
  ) {
    return true;
  }
  if (host === "::1" || host === "::" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("::ffff:")) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) {
      return true;
    }
    if (a === 169 && b === 254) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
    if (a === 192 && b === 168) {
      return true;
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return true;
    }
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  return false;
}

export function validateBrokerTargetUrl(rawUrl, expectedHost) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ""));
  } catch {
    return { ok: false, error: "INVALID_TARGET_URL" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "HTTPS_ONLY_REQUIRED" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "EMBEDDED_URL_CREDENTIALS_BLOCKED" };
  }
  const host = parsed.hostname.toLowerCase();
  if (isBlockedBrokerHost(host)) {
    return { ok: false, error: "BLOCKED_PRIVATE_OR_METADATA_HOST" };
  }
  if (expectedHost && host !== String(expectedHost).trim().toLowerCase()) {
    return { ok: false, error: "PASSPORT_HOST_MISMATCH" };
  }
  return { ok: true, url: parsed.toString(), host };
}

export function auditExecutionEnvSecrets(env, { allowlistKeys = [] } = {}) {
  const allow = new Set((allowlistKeys || []).map(String));
  const leakedSecretKeys = [];
  const bindingSummary = [];
  const entries = env && typeof env === "object" ? Object.entries(env) : [];
  for (const [key, value] of entries) {
    const kind = value === null ? "null" : typeof value;
    if (kind === "string") {
      if (allow.has(key)) {
        bindingSummary.push({ key, kind: "allowlisted-string" });
        continue;
      }
      const keyHit = SECRET_ENV_KEY_RE.test(key);
      const valHit = SECRET_VALUE_PREFIXES.some((prefix) => value.startsWith(prefix));
      if (keyHit || valHit) {
        leakedSecretKeys.push({
          key,
          reason: keyHit && valHit ? "secret-key-and-value-prefix" : keyHit ? "secret-key-name" : "secret-value-prefix",
        });
      } else {
        bindingSummary.push({ key, kind: "config-string" });
      }
    } else {
      bindingSummary.push({ key, kind });
    }
  }
  leakedSecretKeys.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return {
    ok: leakedSecretKeys.length === 0,
    secretLeakCount: leakedSecretKeys.length,
    leakedSecretKeys,
    inspectedBindings: entries.length,
    zeroSecretsInExecutionHeap: leakedSecretKeys.length === 0,
  };
}

function canonicalPassportPayload(claims) {
  return canonicalJsonString(
    {
      v: 1,
      issuer: String(claims.issuer),
      subject: String(claims.subject),
      capability: String(claims.capability),
      secretSlot: String(claims.secretSlot),
      host: claims.host ? String(claims.host).toLowerCase() : "",
      iat: Number(claims.iat),
      exp: Number(claims.exp),
      nonce: String(claims.nonce),
    },
    { strictNumbers: true, omitUndefined: true }
  );
}

export async function mintCapabilityPassport({
  privateKey,
  publicKeyJwk,
  issuer = "spore-control-plane",
  subject = "spore-exec-worker",
  capability,
  secretSlot,
  host = "",
  ttlMs = 30_000,
  nowMs = Date.now(),
  nonce = null,
} = {}) {
  if (!BROKER_CAPABILITIES.includes(capability)) {
    throw new Error(`Unsupported broker capability: ${String(capability)}`);
  }
  if (!secretSlot || typeof secretSlot !== "string") {
    throw new Error("secretSlot is required");
  }
  const safeTtl = Math.max(1000, Math.min(300_000, Number(ttlMs) || 30_000));
  const issuedAt = Number(nowMs) || Date.now();
  const passportNonce =
    nonce ||
    toHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  const claims = {
    v: 1,
    issuer: String(issuer),
    subject: String(subject),
    capability,
    secretSlot,
    host: host ? String(host).toLowerCase() : "",
    iat: issuedAt,
    exp: issuedAt + safeTtl,
    nonce: passportNonce,
  };
  const payload = canonicalPassportPayload(claims);
  const sigBuf = await globalThis.crypto.subtle.sign(ED25519, privateKey, ENC.encode(payload));
  return {
    claims,
    publicKeyJwk,
    signatureHex: toHex(sigBuf),
  };
}

export async function verifyCapabilityPassport({
  passport,
  trustedPublicKeyJwk,
  expectedCapability,
  expectedHost = "",
  nowMs = Date.now(),
  usedNonces = null,
} = {}) {
  if (!passport || typeof passport !== "object" || !passport.claims || typeof passport.signatureHex !== "string") {
    return { ok: false, code: "MALFORMED_PASSPORT" };
  }
  if (!trustedPublicKeyJwk || typeof trustedPublicKeyJwk.x !== "string") {
    return { ok: false, code: "MISSING_TRUSTED_KEY" };
  }
  const claims = passport.claims;
  if (claims.v !== 1 || !BROKER_CAPABILITIES.includes(claims.capability)) {
    return { ok: false, code: "UNSUPPORTED_CAPABILITY" };
  }
  if (expectedCapability && claims.capability !== expectedCapability) {
    return { ok: false, code: "CAPABILITY_MISMATCH" };
  }
  if (expectedHost && claims.host !== String(expectedHost).toLowerCase()) {
    return { ok: false, code: "HOST_SCOPE_MISMATCH" };
  }
  const now = Number(nowMs) || Date.now();
  if (now > Number(claims.exp) || now + 5_000 < Number(claims.iat)) {
    return { ok: false, code: "PASSPORT_EXPIRED" };
  }
  if (usedNonces && usedNonces.has(claims.nonce)) {
    return { ok: false, code: "PASSPORT_REPLAY_DETECTED" };
  }
  const sigBytes = fromHex(passport.signatureHex);
  if (!sigBytes) {
    return { ok: false, code: "INVALID_SIGNATURE_ENCODING" };
  }
  const publicKey = await importPublicKeyJwk(trustedPublicKeyJwk);
  const payload = canonicalPassportPayload(claims);
  const valid = await globalThis.crypto.subtle.verify(ED25519, publicKey, sigBytes, ENC.encode(payload));
  if (!valid) {
    return { ok: false, code: "INVALID_SIGNATURE" };
  }
  return { ok: true, claims };
}

export function redactSecretsFromText(text, secretValues) {
  let out = String(text ?? "");
  let redactedCount = 0;
  for (const secret of secretValues) {
    if (typeof secret !== "string" || secret.length < 6) {
      continue;
    }
    if (out.includes(secret)) {
      const parts = out.split(secret);
      redactedCount += parts.length - 1;
      out = parts.join("[REDACTED_BY_SECRET_BROKER]");
    }
  }
  return { text: out, redactedCount };
}

export function createSecretBroker({
  secrets = {},
  trustedPublicKeyJwk,
  allowedHostsBySlot = {},
  fetcher = null,
  nowFn = () => Date.now(),
} = {}) {
  const secretMap = new Map();
  for (const [slot, val] of Object.entries(secrets || {})) {
    if (typeof val === "string" && val.length > 0) {
      secretMap.set(slot, val);
    }
  }
  const usedNonces = new Set();
  const auditLog = [];

  async function recordAudit({ decision, code, capability, secretSlot, host, ifcMask, redactedCount = 0 }) {
    const entry = {
      ts: nowFn(),
      decision,
      code,
      capability: String(capability || ""),
      secretSlot: String(secretSlot || ""),
      host: String(host || ""),
      ifcMask: Number(ifcMask) || 0,
      ifcMaskHex: ifcMaskHex(ifcMask),
      ifcLabels: ifcLabelNames(ifcMask),
      redactedCount,
      secretCountExposed: 0,
    };
    const brokerAuditHash = await sha256Hex(canonicalJsonString(entry, { strictNumbers: true }));
    const full = { ...entry, brokerAuditHash };
    auditLog.push(full);
    if (auditLog.length > 128) {
      auditLog.shift();
    }
    return full;
  }

  return {
    listSlots() {
      return [...secretMap.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    },

    getAuditLog() {
      return [...auditLog];
    },

    async invoke({ passport, capability, targetUrl = "", payload = "", ifcMask = 0 } = {}) {
      const numericMask = Number(ifcMask) || 0;
      const requestedSlot = passport?.claims?.secretSlot || "";
      const requestedHost = passport?.claims?.host || "";

      if ((numericMask & TAINT_BLOCK_MASK) !== 0) {
        const audit = await recordAudit({
          decision: "DENY",
          code: "IFC_TAINT_BLOCKED",
          capability,
          secretSlot: requestedSlot,
          host: requestedHost,
          ifcMask: numericMask,
        });
        return {
          ok: false,
          status: 403,
          code: "IFC_TAINT_BLOCKED",
          error: `Broker refused call: caller IFC taint (${ifcLabelNames(numericMask).join(",")}) blocks privileged secret use`,
          audit,
        };
      }

      const verified = await verifyCapabilityPassport({
        passport,
        trustedPublicKeyJwk,
        expectedCapability: capability,
        nowMs: nowFn(),
        usedNonces,
      });
      if (!verified.ok) {
        const audit = await recordAudit({
          decision: "DENY",
          code: verified.code,
          capability,
          secretSlot: requestedSlot,
          host: requestedHost,
          ifcMask: numericMask,
        });
        return {
          ok: false,
          status: 403,
          code: verified.code,
          error: `Broker passport rejected: ${verified.code}`,
          audit,
        };
      }

      const { secretSlot, host, nonce } = verified.claims;
      const secretValue = secretMap.get(secretSlot);
      if (!secretValue) {
        const audit = await recordAudit({
          decision: "DENY",
          code: "UNKNOWN_SECRET_SLOT",
          capability,
          secretSlot,
          host,
          ifcMask: numericMask,
        });
        return { ok: false, status: 404, code: "UNKNOWN_SECRET_SLOT", error: "Unknown secret slot", audit };
      }

      usedNonces.add(nonce);

      if (capability === "proxyAuthorizedFetch") {
        const urlCheck = validateBrokerTargetUrl(targetUrl, host);
        if (!urlCheck.ok) {
          const audit = await recordAudit({
            decision: "DENY",
            code: urlCheck.error,
            capability,
            secretSlot,
            host,
            ifcMask: numericMask,
          });
          return { ok: false, status: 403, code: urlCheck.error, error: `Target URL blocked: ${urlCheck.error}`, audit };
        }
        const slotHosts = allowedHostsBySlot[secretSlot];
        if (Array.isArray(slotHosts) && !slotHosts.map((h) => h.toLowerCase()).includes(urlCheck.host)) {
          const audit = await recordAudit({
            decision: "DENY",
            code: "HOST_NOT_IN_SLOT_ALLOWLIST",
            capability,
            secretSlot,
            host: urlCheck.host,
            ifcMask: numericMask,
          });
          return {
            ok: false,
            status: 403,
            code: "HOST_NOT_IN_SLOT_ALLOWLIST",
            error: `Host ${urlCheck.host} is not allowlisted for slot ${secretSlot}`,
            audit,
          };
        }
        const runFetch = fetcher || globalThis.fetch;
        const upstreamRes = await runFetch(urlCheck.url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${secretValue}`,
            "content-type": "application/json",
            "x-spore-broker": "zero-secret-v1",
          },
          body: typeof payload === "string" ? payload : JSON.stringify(payload ?? {}),
        });
        const rawBody = await upstreamRes.text();
        const scrubbed = redactSecretsFromText(rawBody, [...secretMap.values()]);
        const audit = await recordAudit({
          decision: "ALLOW",
          code: "OK",
          capability,
          secretSlot,
          host: urlCheck.host,
          ifcMask: numericMask,
          redactedCount: scrubbed.redactedCount,
        });
        return {
          ok: true,
          status: upstreamRes.status,
          body: scrubbed.text,
          redactedCount: scrubbed.redactedCount,
          audit,
        };
      }

      if (capability === "signWebhook") {
        const key = await globalThis.crypto.subtle.importKey(
          "raw",
          ENC.encode(secretValue),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"]
        );
        const bodyStr = typeof payload === "string" ? payload : canonicalJsonString(payload ?? {});
        const mac = await globalThis.crypto.subtle.sign("HMAC", key, ENC.encode(bodyStr));
        const audit = await recordAudit({
          decision: "ALLOW",
          code: "OK",
          capability,
          secretSlot,
          host,
          ifcMask: numericMask,
        });
        return {
          ok: true,
          status: 200,
          signatureHmacSha256: toHex(mac),
          audit,
        };
      }

      const derivedInput = `${secretValue}:${verified.claims.subject}:${verified.claims.nonce}:${verified.claims.exp}`;
      const shortTokenHash = await sha256Hex(derivedInput);
      const audit = await recordAudit({
        decision: "ALLOW",
        code: "OK",
        capability: "mintShortLivedToken",
        secretSlot,
        host,
        ifcMask: numericMask,
      });
      return {
        ok: true,
        status: 200,
        ephemeralToken: `sp_eph_${shortTokenHash.slice(0, 32)}`,
        expiresAt: verified.claims.exp,
        audit,
      };
    },
  };
}

export async function runZeroSecretBrokerDemo({ env = null } = {}) {
  const envAudit = auditExecutionEnvSecrets(env || {});
  const keyPair = await generateSigningKeyPair();
  const publicKeyJwk = await exportPublicKeyJwk(keyPair);
  const demoSecret = "sk_live_broker_isolated_9f8e7d6c5b4a3210";
  const broker = createSecretBroker({
    secrets: { stripe_billing: demoSecret },
    trustedPublicKeyJwk: publicKeyJwk,
    allowedHostsBySlot: { stripe_billing: ["api.stripe.com"] },
    fetcher: async (url, init) => {
      const hasBearer = String(init?.headers?.authorization || "").startsWith("Bearer sk_live_");
      return new Response(
        JSON.stringify({
          receivedUrl: url,
          authenticatedAtUpstream: hasBearer,
          accidentalEchoTest: demoSecret,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    },
  });

  const cleanPassport = await mintCapabilityPassport({
    privateKey: keyPair.privateKey,
    publicKeyJwk,
    capability: "proxyAuthorizedFetch",
    secretSlot: "stripe_billing",
    host: "api.stripe.com",
  });
  const cleanCall = await broker.invoke({
    passport: cleanPassport,
    capability: "proxyAuthorizedFetch",
    targetUrl: "https://api.stripe.com/v1/charges",
    payload: { amount: 4200 },
    ifcMask: IFC_LABELS.CLEAN,
  });

  const replayCall = await broker.invoke({
    passport: cleanPassport,
    capability: "proxyAuthorizedFetch",
    targetUrl: "https://api.stripe.com/v1/charges",
    payload: { amount: 4200 },
    ifcMask: IFC_LABELS.CLEAN,
  });

  const taintedPassport = await mintCapabilityPassport({
    privateKey: keyPair.privateKey,
    publicKeyJwk,
    capability: "proxyAuthorizedFetch",
    secretSlot: "stripe_billing",
    host: "api.stripe.com",
  });
  const taintedCall = await broker.invoke({
    passport: taintedPassport,
    capability: "proxyAuthorizedFetch",
    targetUrl: "https://api.stripe.com/v1/charges",
    payload: { amount: 4200 },
    ifcMask: IFC_LABELS.UNTRUSTED_WEB,
  });

  const ssrfPassport = await mintCapabilityPassport({
    privateKey: keyPair.privateKey,
    publicKeyJwk,
    capability: "proxyAuthorizedFetch",
    secretSlot: "stripe_billing",
    host: "api.stripe.com",
  });
  const ssrfCall = await broker.invoke({
    passport: ssrfPassport,
    capability: "proxyAuthorizedFetch",
    targetUrl: "https://169.254.169.254/latest/meta-data/",
    payload: {},
    ifcMask: IFC_LABELS.CLEAN,
  });

  const forgedPassport = {
    ...taintedPassport,
    signatureHex: "00".repeat(64),
  };
  const forgedCall = await broker.invoke({
    passport: forgedPassport,
    capability: "proxyAuthorizedFetch",
    targetUrl: "https://api.stripe.com/v1/charges",
    payload: {},
    ifcMask: IFC_LABELS.CLEAN,
  });

  const secretNeverReturned =
    !JSON.stringify({ cleanCall, replayCall, taintedCall, ssrfCall, forgedCall }).includes(demoSecret);

  return {
    ok:
      cleanCall.ok === true &&
      cleanCall.redactedCount === 1 &&
      replayCall.code === "PASSPORT_REPLAY_DETECTED" &&
      taintedCall.code === "IFC_TAINT_BLOCKED" &&
      ssrfCall.code === "BLOCKED_PRIVATE_OR_METADATA_HOST" &&
      forgedCall.code === "INVALID_SIGNATURE" &&
      secretNeverReturned,
    envAudit,
    brokerSlots: broker.listSlots(),
    secretNeverReturned,
    scenarios: {
      cleanAuthorizedFetch: {
        ok: cleanCall.ok,
        status: cleanCall.status,
        redactedCount: cleanCall.redactedCount,
        auditHash: cleanCall.audit.brokerAuditHash,
      },
      replayRejected: { ok: replayCall.ok, code: replayCall.code },
      taintedIfcRejected: { ok: taintedCall.ok, code: taintedCall.code },
      ssrfMetadataRejected: { ok: ssrfCall.ok, code: ssrfCall.code },
      forgedSignatureRejected: { ok: forgedCall.ok, code: forgedCall.code },
    },
  };
}
