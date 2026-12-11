import assert from "node:assert/strict";
import test from "node:test";
import {
  buildClaimTagRef,
  buildExternalBoxName,
  clearExternalProbeCache,
  extractPackBytesFromUploadPackResponse,
  extractRepoDescription,
  generateClaimNonce,
  isExternalPreviewBoxName,
  normalizeExternalGitInput,
  parseExternalGitRoute,
  parseSmartHttpRefAdvertisement,
  validateExternalGitHost,
} from "../src/source-import.mjs";
import { buildEmbedFrameHeaders, renderNotFoundPage, renderSporeEmbedPlayerHtml } from "../src/player-card.mjs";
import { applyDynamicSeoToHtml, renderHeadMeta } from "../src/seo.mjs";
import { pktLine } from "../src/git-smart-http.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = ["https:", "", ""].join(SLASH);

test("parseExternalGitRoute handles GitHub, GitLab subgroups, Codeberg, and self-hosted hosts", () => {
  const gh = parseExternalGitRoute("/github.com/ericclemmons/effect-days-2026");
  assert.strictEqual(gh.ok, true);
  assert.strictEqual(gh.host, "github.com");
  assert.strictEqual(gh.repoPath, "ericclemmons/effect-days-2026");
  assert.strictEqual(gh.canonicalPath, "/github.com/ericclemmons/effect-days-2026");
  assert.strictEqual(gh.needsCanonicalRedirect, false);

  const gl = parseExternalGitRoute("/gitlab.com/gitlab-org/frontend/eslint-plugin");
  assert.strictEqual(gl.ok, true);
  assert.strictEqual(gl.host, "gitlab.com");
  assert.strictEqual(gl.ownerSegment, "gitlab-org/frontend");
  assert.strictEqual(gl.repoName, "eslint-plugin");

  const cb = parseExternalGitRoute("/Codeberg.org/Codeberg/org.git");
  assert.strictEqual(cb.ok, true);
  assert.strictEqual(cb.host, "codeberg.org");
  assert.strictEqual(cb.repoPath, "Codeberg/org");
  assert.strictEqual(cb.needsCanonicalRedirect, true);

  const selfRef = parseExternalGitRoute("/spore.customer0.dev/acoyfellow/mariovm");
  assert.strictEqual(selfRef.ok, true);
  assert.strictEqual(selfRef.selfRedirect, "/acoyfellow/mariovm");

  assert.strictEqual(parseExternalGitRoute("/acoyfellow/mariovm"), null);
  assert.strictEqual(parseExternalGitRoute("/robots.txt"), null);
  assert.strictEqual(parseExternalGitRoute("/og.png"), null);
});

test("validateExternalGitHost blocks SSRF IP literals, local hosts, and credentials", () => {
  assert.strictEqual(validateExternalGitHost("127.0.0.1").ok, false);
  assert.strictEqual(validateExternalGitHost("169.254.169.254").ok, false);
  assert.strictEqual(validateExternalGitHost("localhost").ok, false);
  assert.strictEqual(validateExternalGitHost("git.internal").ok, false);
  assert.strictEqual(validateExternalGitHost("user@github.com").ok, false);
  assert.strictEqual(validateExternalGitHost("github.com:8443").ok, false);
  assert.strictEqual(validateExternalGitHost("git.sr.ht").ok, true);
  assert.strictEqual(validateExternalGitHost("gitlab.com").ok, true);
});

test("normalizeExternalGitInput converts HTTPS and SSH remotes into canonical Go-style paths", () => {
  const fromHttps = normalizeExternalGitInput(`${HTTPS}gitlab.com/team/sub/app.git`);
  assert.strictEqual(fromHttps.ok, true);
  assert.strictEqual(fromHttps.canonicalPath, "/gitlab.com/team/sub/app");

  const fromSsh = normalizeExternalGitInput("git@codeberg.org:alice/demo.git");
  assert.strictEqual(fromSsh.ok, true);
  assert.strictEqual(fromSsh.canonicalPath, "/codeberg.org/alice/demo");

  const fromHttp = normalizeExternalGitInput(`http:${SLASH}${SLASH}github.com/a/b`);
  assert.strictEqual(fromHttp.ok, false);
});

test("buildExternalBoxName is deterministic, collision-free, and distinct from native boxes", async () => {
  const a = await buildExternalBoxName(`${HTTPS}github.com/a-b/c`);
  const b = await buildExternalBoxName(`${HTTPS}github.com/a/b-c`);
  const a2 = await buildExternalBoxName(`${HTTPS}github.com/a-b/c`);
  assert.strictEqual(a, a2);
  assert.notStrictEqual(a, b);
  assert.strictEqual(isExternalPreviewBoxName(a), true);
  assert.strictEqual(isExternalPreviewBoxName("mariovm"), false);
  assert.strictEqual(isExternalPreviewBoxName("gh--ericclemmons--effect-days-2026"), false);
});

test("parseSmartHttpRefAdvertisement extracts HEAD, symrefs, capabilities, and exact tags", () => {
  const oid = "a".repeat(40);
  const tagOid = "b".repeat(40);
  const payload =
    pktLine("# service=git-upload-pack\n") +
    "0000" +
    pktLine(`${oid} HEAD\0symref=HEAD:refs/heads/main ofs-delta no-progress\n`) +
    pktLine(`${oid} refs/heads/main\n`) +
    pktLine(`${tagOid} refs/tags/spore-claim-abc123\n`) +
    "0000";
  const parsed = parseSmartHttpRefAdvertisement(new TextEncoder().encode(payload));
  assert.strictEqual(parsed.headOid, oid);
  assert.strictEqual(parsed.defaultBranch, "main");
  assert.strictEqual(parsed.refs.get("refs/tags/spore-claim-abc123"), tagOid);
  assert.strictEqual(parsed.capabilities.has("ofs-delta"), true);
});

test("extractPackBytesFromUploadPackResponse demuxes both raw and side-band-64k responses", () => {
  const raw = new TextEncoder().encode("0008NAK\nPACK\x00\x00\x00\x02rest");
  const direct = extractPackBytesFromUploadPackResponse(raw);
  assert.strictEqual(new TextDecoder().decode(direct.subarray(0, 4)), "PACK");

  const sidebandPkt = pktLine(new Uint8Array([1, 0x50, 0x41, 0x43, 0x4b, 0x00, 0x00, 0x00, 0x02]));
  const demuxed = extractPackBytesFromUploadPackResponse(sidebandPkt);
  assert.strictEqual(new TextDecoder().decode(demuxed.subarray(0, 4)), "PACK");
});

test("claim nonces are 26-char base32 and description extractor reads package.json or README", () => {
  const nonce = generateClaimNonce();
  assert.match(nonce, /^[a-z2-7]{26}$/);
  assert.strictEqual(buildClaimTagRef(nonce), `refs/tags/spore-claim-${nonce}`);
  assert.strictEqual(
    extractRepoDescription({ "package.json": JSON.stringify({ description: "Three.js slides" }) }),
    "Three.js slides"
  );
  assert.strictEqual(
    extractRepoDescription({ "README.md": "# Title\n\nLive deck for Effect Days.\n" }),
    "Live deck for Effect Days."
  );
  clearExternalProbeCache();
});

test("SEO and X.com player cards emit twitter:card=player, frame-ancestors *, and calm 404", () => {
  const origin = `${HTTPS}spore.customer0.dev`;
  const head = renderHeadMeta(origin, {
    title: "ericclemmons/effect-days-2026 · Spore",
    description: "Live slides",
    path: "/github.com/ericclemmons/effect-days-2026",
    image: `${origin}/og/spore/ext--1234567890abcdef.png`,
    playerUrl: `${origin}/embed/ext--1234567890abcdef`,
    jsonLd: { "@type": "SoftwareSourceCode", name: "effect-days-2026" },
  });
  assert.match(head, /<meta name="twitter:card" content="player">/);
  assert.match(head, /<meta name="twitter:player" content="https:\/\/spore\.customer0\.dev\/embed\/ext--1234567890abcdef">/);
  assert.match(head, /<meta name="twitter:player:width" content="1280">/);
  assert.match(head, /application\/ld\+json/);

  const patched = applyDynamicSeoToHtml("<html><head><title>Old</title></head><body></body></html>", origin, {
    title: "Custom",
    path: "/acoyfellow/demo",
    playerUrl: `${origin}/embed/demo`,
  });
  assert.match(patched, /<title>Custom<\/title>/);
  assert.doesNotMatch(patched, /<title>Old<\/title>/);

  const headers = buildEmbedFrameHeaders();
  assert.strictEqual(headers["content-security-policy"], "frame-ancestors *");

  const playerHtml = renderSporeEmbedPlayerHtml({
    origin,
    boxName: "ext--1234567890abcdef",
    title: "github.com/ericclemmons/effect-days-2026",
    repoUrl: "/github.com/ericclemmons/effect-days-2026",
    hasWebPreview: true,
    isUnclaimed: true,
    headOid: "bad5a1e0c12e",
  });
  assert.match(playerHtml, /<iframe src="https:\/\/spore\.customer0\.dev\/app\/ext--1234567890abcdef\/"/);
  assert.match(playerHtml, /Open in Spore/);

  const notFound = renderNotFoundPage({
    origin,
    pathname: "/ericclemmons/missing-repo",
    owner: "ericclemmons",
    repo: "missing-repo",
    renderHeadMetaFn: renderHeadMeta,
  });
  assert.match(notFound, /No Spore at \/ericclemmons\/missing-repo/);
  assert.match(notFound, /github\.com\/ericclemmons\/missing-repo/);
  assert.match(notFound, /gitlab\.com\/ericclemmons\/missing-repo/);
  assert.match(notFound, /codeberg\.org\/ericclemmons\/missing-repo/);
});
