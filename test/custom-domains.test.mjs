import test from "node:test";
import assert from "node:assert/strict";
import { resolveCustomDomainMount, hasStrictScriptCsp , resolvePublicAppOrigin } from "../src/custom-domains.mjs";
import { isolatePreview } from "../src/spores/preview-policy.mjs";

test("resolveCustomDomainMount maps tiny-multimodal and spoken-digits-2k on customer0.dev", () => {
  assert.deepEqual(resolveCustomDomainMount("tiny-multimodal.customer0.dev", "/"), {
    kind: "apps",
    owner: "acoyfellow",
    name: "tiny-multimodal",
    subpath: "/",
    customDomain: true,
    hostname: "tiny-multimodal.customer0.dev",
  });
  assert.deepEqual(resolveCustomDomainMount("spoken-digits-2k.customer0.dev", "/model.bin"), {
    kind: "apps",
    owner: "acoyfellow",
    name: "spoken-digits-2k",
    subpath: "/model.bin",
    customDomain: true,
    hostname: "spoken-digits-2k.customer0.dev",
  });
});

test("resolveCustomDomainMount maps trycosmic.dev to acoyfellow/cosmic", () => {
  const m = resolveCustomDomainMount("trycosmic.dev", "/components");
  assert.deepEqual(m, {
    kind: "apps",
    owner: "acoyfellow",
    name: "cosmic",
    subpath: "/components",
    customDomain: true,
    hostname: "trycosmic.dev",
  });
});

test("resolveCustomDomainMount ignores spore.customer0.dev and localhost", () => {
  assert.equal(resolveCustomDomainMount("spore.customer0.dev", "/"), null);
  assert.equal(resolveCustomDomainMount("localhost", "/"), null);
  assert.equal(resolveCustomDomainMount("demo.workers.dev", "/"), null);
});

test("resolveCustomDomainMount supports SPORE_CUSTOM_DOMAINS env overrides", () => {
  const env = { SPORE_CUSTOM_DOMAINS: JSON.stringify({ "demo.example.com": { owner: "alice", name: "app1" } }) };
  const m = resolveCustomDomainMount("demo.example.com", "/about", env);
  assert.equal(m.owner, "alice");
  assert.equal(m.name, "app1");
  assert.equal(m.subpath, "/about");
  assert.equal(m.customDomain, true);
});

test("isolatePreview skips sandbox on customDomain while keeping it on shared spore host", () => {
  const shared = isolatePreview(new Response("<h1>hi</h1>", { headers: { "content-type": "text/html" } }));
  assert.ok(shared.headers.get("content-security-policy").includes("sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-modals allow-pointer-lock"));
  assert.ok(!shared.headers.get("content-security-policy").includes("allow-same-origin"));

  const custom = isolatePreview(new Response("<h1>hi</h1>", { headers: { "content-type": "text/html" } }), { customDomain: true });
  assert.equal(custom.headers.get("content-security-policy"), null);
});

test("hasStrictScriptCsp detects strict script-src without unsafe-inline", () => {
  assert.equal(hasStrictScriptCsp(new Headers({ "content-security-policy": "default-src 'self'; script-src 'self' https://cosmic.customer0.dev" })), true);
  assert.equal(hasStrictScriptCsp(new Headers({ "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'" })), false);
  assert.equal(hasStrictScriptCsp(new Headers()), false);
});

test("resolveCustomDomainMount maps wildcard <box>--<owner>-spore.customer0.dev", () => {
  assert.deepEqual(resolveCustomDomainMount("code-vad-wasm--acoyfellow-spore.customer0.dev", "/app.wasm"), {
    kind: "apps",
    owner: "acoyfellow",
    name: "code-vad-wasm",
    subpath: "/app.wasm",
    customDomain: true,
    hostname: "code-vad-wasm--acoyfellow-spore.customer0.dev",
  });
  assert.equal(resolveCustomDomainMount("lobe.customer0.dev", "/"), null);
  assert.equal(resolvePublicAppOrigin("acoyfellow", "code-vad-wasm"), "https://code-vad-wasm.customer0.dev");
  assert.equal(resolvePublicAppOrigin("acoyfellow", "other-app"), null);
  assert.equal(resolvePublicAppOrigin("acoyfellow", "other-app", null, { allowWildcard: true }), "https://other-app--acoyfellow-spore.customer0.dev");
  assert.equal(resolvePublicAppOrigin("acoyfellow", "tiny-multimodal"), "https://tiny-multimodal.customer0.dev");
  assert.equal(resolvePublicAppOrigin("acoyfellow", "a".repeat(60)), null);
});

test("isolatePreview strips frame-ancestors from app CSP so /preview iframe never breaks", () => {
  const res = isolatePreview(
    new Response("<h1>hi</h1>", {
      headers: {
        "content-type": "text/html",
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'; script-src 'self'",
      },
    })
  );
  const csp = res.headers.get("content-security-policy") || "";
  assert.equal(/frame-ancestors/i.test(csp), false);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /sandbox allow-scripts/);
});
