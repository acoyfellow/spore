import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isValidAnonymousBoxName } from "../src/box-registry.mjs";
import { buildSkillMd } from "../src/seo.mjs";
import {
  buildTryBoxName,
  buildTryPayload,
  buildTrySeedHtml,
  buildTryUrls,
  createTryRateLimiter,
  randomTrySuffix,
  sanitizeTryBoxName,
  TRY_BOX_PREFIX,
  TRY_CORS_HEADERS,
  TRY_MAX_BOX_NAME_LENGTH,
  TRY_PREVIEW_OWNER,
  TRY_TTL_SECONDS,
  extractTryToken,
  mintTryToken,
  verifyTryToken,
} from "../src/try-ephemeral.mjs";

const root = join(import.meta.dirname, "..");
const indexSource = readFileSync(join(root, "src", "index.mjs"), "utf8");
const ORIGIN = "https://spore.customer0.dev";

test("POST /try payload carries the full ephemeral bootstrap contract", () => {
  const box = "try-1a2b3c4d";
  const payload = buildTryPayload({ origin: ORIGIN, box });
  assert.deepEqual(Object.keys(payload).sort(), [
    "box",
    "claimUrl",
    "execUrl",
    "mcpUrl",
    "ok",
    "previewUrl",
    "ttlSeconds",
  ]);
  assert.equal(payload.ok, true);
  assert.equal(payload.box, box);
  assert.equal(payload.ttlSeconds, 3600);
  assert.equal(payload.ttlSeconds, TRY_TTL_SECONDS);
  assert.equal(payload.mcpUrl, ORIGIN + "/mcp?box=" + box + "&mode=compact");
  assert.equal(payload.previewUrl, ORIGIN + "/apps/" + TRY_PREVIEW_OWNER + "/" + box + "/");
  assert.equal(payload.execUrl, ORIGIN + "/api/exec?box=" + box);
  assert.match(payload.claimUrl, /^https:\/\/spore\.customer0\.dev\/auth\/login\?next=/);
  assert.equal(decodeURIComponent(payload.claimUrl.split("next=")[1]), "/apps/" + TRY_PREVIEW_OWNER + "/" + box + "/");
  for (const value of [payload.mcpUrl, payload.previewUrl, payload.execUrl, payload.claimUrl]) {
    assert.equal(typeof value, "string");
    assert.ok(value.startsWith(ORIGIN));
  }
});

test("POST /try CORS headers are wildcard, preflight-safe, and wired into the route", () => {
  assert.equal(TRY_CORS_HEADERS["access-control-allow-origin"], "*");
  assert.match(TRY_CORS_HEADERS["access-control-allow-methods"], /POST/);
  assert.match(TRY_CORS_HEADERS["access-control-allow-methods"], /OPTIONS/);
  assert.match(TRY_CORS_HEADERS["access-control-allow-headers"], /content-type/);
  assert.equal(TRY_CORS_HEADERS["cache-control"], "no-store");
  assert.match(indexSource, /url\.pathname === "\/try" && request\.method === "POST"/);
  assert.match(indexSource, /url\.pathname === "\/try" && request\.method === "OPTIONS"/);
  assert.match(indexSource, /status: 201,\s*headers: TRY_CORS_HEADERS/);
  assert.match(indexSource, /TRY_RATE_LIMITER\.consume\(extractClientIp\(request\)\)/);
});

test("SKILL.md advertises the zero-signup POST /try bootstrap", () => {
  const skill = buildSkillMd(ORIGIN);
  assert.ok(skill.includes("POST " + ORIGIN + "/try"));
  assert.ok(skill.includes("Zero-Signup Bootstrap"));
  for (const field of ["box", "ttlSeconds", "mcpUrl", "previewUrl", "claimUrl", "execUrl"]) {
    assert.ok(skill.includes(field), "SKILL.md missing " + field);
  }
  assert.match(skill, /try-<random8>/);
});

test("ephemeral box names are sanitized, bounded, and always anon-safe", () => {
  assert.equal(sanitizeTryBoxName("My App!!"), "try-my-app");
  assert.equal(sanitizeTryBoxName("admin-takeover"), "try-admin-takeover");
  assert.equal(sanitizeTryBoxName("u-deadbeef--evil"), "try-u-deadbeef-evil");
  assert.equal(sanitizeTryBoxName("try-already"), "try-already");
  assert.equal(sanitizeTryBoxName("../../etc/passwd"), "try-etc-passwd");
  assert.equal(sanitizeTryBoxName(""), "");
  assert.equal(sanitizeTryBoxName("   "), "");
  assert.equal(sanitizeTryBoxName("!!!"), "");
  assert.equal(sanitizeTryBoxName("a"), "");
  assert.equal(sanitizeTryBoxName(null), "");
  assert.equal(sanitizeTryBoxName("x".repeat(400)).length, TRY_MAX_BOX_NAME_LENGTH);
  for (const raw of ["My App!!", "admin-takeover", "u-deadbeef--evil", "../../etc/passwd", "x".repeat(400), "try-ok.1_2"]) {
    const name = sanitizeTryBoxName(raw);
    assert.equal(name.startsWith(TRY_BOX_PREFIX), true, raw);
    assert.equal(name.length <= TRY_MAX_BOX_NAME_LENGTH, true, raw);
    assert.equal(isValidAnonymousBoxName(name), true, raw);
    assert.equal(name.includes(".."), false, raw);
  }
});

test("generated ephemeral box names are try-<random8> and unique", () => {
  assert.match(randomTrySuffix(), /^[0-9a-f]{8}$/);
  const names = new Set();
  for (let i = 0; i < 40; i += 1) {
    const name = buildTryBoxName();
    assert.match(name, /^try-[0-9a-f]{8}$/);
    assert.equal(isValidAnonymousBoxName(name), true);
    names.add(name);
  }
  assert.equal(names.size, 40);
  assert.equal(buildTryBoxName("My App"), "try-my-app");
});

test("starter page is a live-reloading index.html that names the box", () => {
  const html = buildTrySeedHtml({ box: "try-1a2b3c4d", origin: ORIGIN });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /try-1a2b3c4d/);
  assert.match(html, /\/api\/files\/index\.html\?box=try-1a2b3c4d/);
  assert.match(html, /\/api\/exec\?box=try-1a2b3c4d/);
  assert.doesNotMatch(html, /\$\{/);
  const hostile = buildTrySeedHtml({ box: 'try-"><script>alert(1)</script>', origin: ORIGIN });
  assert.equal(hostile.includes("<script>"), false);
});

test("per-IP rate limiter caps burst spawns and recovers after the window", () => {
  let clock = 1_000_000;
  const limiter = createTryRateLimiter({ windowMs: 60_000, maxPerIp: 3, now: () => clock });
  assert.equal(limiter.consume("1.2.3.4").allowed, true);
  assert.equal(limiter.consume("1.2.3.4").allowed, true);
  const third = limiter.consume("1.2.3.4");
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);
  const blocked = limiter.consume("1.2.3.4");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec > 0, true);
  assert.equal(limiter.consume("5.6.7.8").allowed, true);
  clock += 61_000;
  assert.equal(limiter.consume("1.2.3.4").allowed, true);
  limiter.reset();
  assert.equal(limiter.consume("1.2.3.4").allowed, true);
});

test("try urls keep the anonymous preview route reachable", () => {
  const urls = buildTryUrls({ origin: ORIGIN + "/", box: "try-1a2b3c4d" });
  assert.equal(urls.previewUrl, ORIGIN + "/apps/anon/try-1a2b3c4d/");
  assert.match(indexSource, /mount\.kind === "apps" && owner === TRY_PREVIEW_OWNER/);
  assert.match(indexSource, /ANON_OWNER_SUB/);
});

test("mintTryToken + verifyTryToken + buildTryPayload scope ephemeral pass to one try-* box", async () => {
  const secret = "test-try-secret-0123456789";
  const now = 1_700_000_000_000;
  const token = await mintTryToken({ box: "try-deadbeef", secret, ttlSeconds: 3600, nowMs: now });
  assert.ok(token.startsWith("try1."));
  assert.equal(await verifyTryToken({ token, expectedBox: "try-deadbeef", secret, nowMs: now + 1000 }), true);
  assert.equal(await verifyTryToken({ token, expectedBox: "try-otherbox", secret, nowMs: now + 1000 }), false);
  assert.equal(await verifyTryToken({ token, expectedBox: "try-deadbeef", secret: "wrong-secret", nowMs: now + 1000 }), false);
  assert.equal(await verifyTryToken({ token, expectedBox: "try-deadbeef", secret, nowMs: now + 3_700_000 }), false);
  assert.equal(await verifyTryToken({ token: token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"), expectedBox: "try-deadbeef", secret, nowMs: now + 1000 }), false);
  const payload = buildTryPayload({ origin: "https://spore.customer0.dev", box: "try-deadbeef", tryToken: token });
  assert.equal(payload.tryToken, token);
  assert.ok(payload.execUrl.includes("try_token=" + encodeURIComponent(token)));
  assert.ok(payload.mcpUrl.includes("try_token=" + encodeURIComponent(token)));
  assert.equal(extractTryToken(new Request(payload.execUrl)), token);
  assert.equal(extractTryToken(new Request("https://spore.customer0.dev/api/exec?box=try-deadbeef", { headers: { authorization: "Bearer " + token } })), token);
});
