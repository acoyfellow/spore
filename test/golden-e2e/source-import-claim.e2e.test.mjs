import assert from "node:assert/strict";
import test from "node:test";
import {
  buildClaimTagRef,
  clearExternalProbeCache,
  importExternalGitRepo,
  parseExternalGitRoute,
  probeExternalGitRepo,
  startExternalClaim,
  verifyExternalClaim,
} from "../../src/source-import.mjs";
import { buildPackfile, buildWorkspaceGitObjects, pktLine } from "../../src/git-smart-http.mjs";

import { exploreSpec } from "../../scripts/model-check.mjs";
import { spec } from "../../specs/source-import-claim.spec.mjs";
import {
  buildNamesOnlyWorkspaceMap,
  readEmbedListing,
  renderSporeEmbedPlayerHtml,
  selectPreviewEntries,
  selectPreviewRootEntries,
} from "../../src/player-card.mjs";

const SLASH = String.fromCharCode(47);
const HTTPS = ["https:", "", ""].join(SLASH);

test("source-import-claim: embed discovery lists once and never eagerly reads blobs", async () => {
  const broken = exploreSpec(spec, { ...spec.validConfig, ...spec.previewBrokenConfig });
  assert.equal(broken.violatedInvariant, "EmbedListingNeverReadsBlobs");
  assert.equal(exploreSpec(spec, spec.validConfig).ok, true);
  const calls = [];
  const files = Array.from({ length: 500 }, (_, i) => ({ kind: "file", path: "/lib/" + i + ".ts" }));
  files.push({ kind: "file", path: "/.spore/cow-base.json" }, { kind: "file", path: "/README.md" });
  const stub = {
    fetch(request) {
      calls.push([request.method, request.url]);
      return Response.json({ files });
    },
  };
  const listing = await readEmbedListing(stub, "demo");
  assert.deepEqual(calls, [["GET", HTTPS + "spore.internal/files?box=demo"]]);
  assert.equal(listing.fileNames.length, 501);
  assert.equal(listing.hasWebPreview, false);
  const html = renderSporeEmbedPlayerHtml({ boxName: "demo", ...listing });
  assert.match(html, /let current = "README.md"/);
  assert.doesNotMatch(html, /cow-base/);
  files.push({ kind: "file", path: "/public/index.html" });
  assert.equal((await readEmbedListing(stub, "demo")).hasWebPreview, true);
  assert.equal(selectPreviewRootEntries(files), files);
  const plain = files.filter((f) => !f.path.startsWith("/.spore/"));
  assert.deepEqual(selectPreviewRootEntries(plain), [{ kind: "file", path: "/public/index.html" }]);
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/index.html", method: "GET" }), [{ kind: "file", path: "/public/index.html" }]);
  assert.deepEqual(selectPreviewEntries(plain, { subpath: "/does-not-exist.js", method: "GET" }), []);
  assert.equal(buildNamesOnlyWorkspaceMap(files), null);
  assert.equal(buildNamesOnlyWorkspaceMap(plain).has("public/index.html"), true);
  for (const path of ["/worker.js", "/vite.config.ts"]) {
    const dynamic = [...plain, { kind: "file", path }];
    assert.equal(selectPreviewRootEntries(dynamic), dynamic);
  }
  const empty = renderSporeEmbedPlayerHtml({ boxName: "empty", repoUrl: "/repo/empty" });
  assert.match(empty, /No files to preview yet/);
  assert.match(empty, /Open in Spore/);
  assert.doesNotMatch(empty, /Loading workspace|<iframe/);
});

function makeMemorySporeEnv() {
  const stores = new Map();
  const getBox = (name) => {
    if (!stores.has(name)) {
      stores.set(name, new Map());
    }
    return stores.get(name);
  };
  return {
    stores,
    SPORE: {
      idFromName(name) {
        return name;
      },
      get(id) {
        return {
          async fetch(req) {
            const url = new URL(req.url);
            const box = getBox(id);
            if (url.pathname === "/reset" && req.method === "POST") {
              box.clear();
              return Response.json({ ok: true });
            }
            if (url.pathname.startsWith("/files/")) {
              const filePath = decodeURIComponent(url.pathname.slice("/files/".length));
              if (req.method === "PUT") {
                box.set(filePath, await req.text());
                return Response.json({ ok: true });
              }
              if (req.method === "GET") {
                if (!box.has(filePath)) {
                  return new Response("Not found", { status: 404 });
                }
                return new Response(box.get(filePath), { status: 200 });
              }
            }
            return new Response("Not found", { status: 404 });
          },
        };
      },
    },
  };
}

async function makeMockGitForge({ files, extraRefs = {}, redirectOnInfoRefs = "" }) {
  const built = await buildWorkspaceGitObjects(files);
  const packBytes = await buildPackfile(built.objects);
  const headOid = built.commitOid;
  const refs = {
    HEAD: headOid,
    "refs/heads/main": headOid,
    ...extraRefs,
  };
  const fetchFn = async (url, init) => {
    const u = String(url);
    if (u.includes("/info/refs")) {
      if (redirectOnInfoRefs) {
        return new Response(null, { status: 301, headers: { location: redirectOnInfoRefs } });
      }
      let body = pktLine("# service=git-upload-pack\n") + "0000";
      let first = true;
      for (const [refName, oid] of Object.entries(refs)) {
        if (first) {
          body += pktLine(`${oid} ${refName}\0symref=HEAD:refs/heads/main ofs-delta no-progress\n`);
          first = false;
        } else {
          body += pktLine(`${oid} ${refName}\n`);
        }
      }
      body += "0000";
      return new Response(body, {
        status: 200,
        headers: { "content-type": "application/x-git-upload-pack-advertisement" },
      });
    }
    if (u.includes("/git-upload-pack") && init?.method === "POST") {
      const prefix = new TextEncoder().encode("0008NAK\n");
      const merged = new Uint8Array(prefix.length + packBytes.length);
      merged.set(prefix, 0);
      merged.set(packBytes, prefix.length);
      return new Response(merged, {
        status: 200,
        headers: { "content-type": "application/x-git-upload-pack-result" },
      });
    }
    return new Response("Not found", { status: 404 });
  };
  return { headOid, refs, fetchFn };
}

test("source-import-claim E2E: forge-agnostic Smart HTTP import + Git-tag claim + security rejections", async () => {
  clearExternalProbeCache();
  const env = makeMemorySporeEnv();
  const route = parseExternalGitRoute("/gitlab.com/team/sub/live-deck");
  assert.strictEqual(route.ok, true);

  const forge = await makeMockGitForge({
    files: {
      "index.html": "<!doctype html><html><body><h1>Live Deck</h1></body></html>",
      "README.md": "# Live Deck\n\nRuns inside X timeline.\n",
    },
  });

  const probe = await probeExternalGitRepo(route.canonicalUrl, { fetchFn: forge.fetchFn });
  assert.strictEqual(probe.ok, true);
  assert.strictEqual(probe.headOid, forge.headOid);

  const imported = await importExternalGitRepo({ env, route, fetchFn: forge.fetchFn });
  assert.strictEqual(imported.ok, true);
  assert.strictEqual(imported.readOnly, true);
  assert.strictEqual(imported.hasWebPreview, true);
  assert.strictEqual(imported.fileCount, 2);

  const identityA = { authenticated: true, user: { sub: "user-a", email: "alice@example.com" } };
  const identityB = { authenticated: true, user: { sub: "user-b", email: "bob@example.com" } };

  const started = await startExternalClaim({
    env,
    route,
    identity: identityA,
    ownerHandle: "alice",
    targetName: "live-deck",
  });
  assert.strictEqual(started.ok, true);
  const tagRef = buildClaimTagRef(started.nonce);

  forge.refs[`refs/pull/99/head`] = forge.headOid;
  forge.refs[`refs/merge-requests/1/head`] = forge.headOid;
  const spoofed = await verifyExternalClaim({ env, route, identity: identityA, nonce: started.nonce, fetchFn: forge.fetchFn });
  assert.strictEqual(spoofed.ok, false);
  assert.strictEqual(spoofed.code, "CLAIM_TAG_NOT_FOUND");

  forge.refs[tagRef] = forge.headOid;
  const wrongUser = await verifyExternalClaim({ env, route, identity: identityB, nonce: started.nonce, fetchFn: forge.fetchFn });
  assert.strictEqual(wrongUser.ok, false);
  assert.strictEqual(wrongUser.code, "CHALLENGE_OWNER_MISMATCH");

  const redirectedForge = await makeMockGitForge({
    files: { "index.html": "hi" },
    extraRefs: { [tagRef]: forge.headOid },
    redirectOnInfoRefs: `${HTTPS}evil.example.com/team/sub/live-deck.git/info/refs?service=git-upload-pack`,
  });
  const redirected = await verifyExternalClaim({
    env,
    route,
    identity: identityA,
    nonce: started.nonce,
    fetchFn: redirectedForge.fetchFn,
  });
  assert.strictEqual(redirected.ok, false);
  assert.strictEqual(redirected.code, "UPSTREAM_REDIRECT");

  const claimed = await verifyExternalClaim({
    env,
    route,
    identity: identityA,
    nonce: started.nonce,
    fetchFn: forge.fetchFn,
    registerBox: async ({ name }) => ({ ok: true, box: { name, doName: `u-alice--${name}` } }),
  });
  assert.strictEqual(claimed.ok, true);
  assert.strictEqual(claimed.repoUrl, "/alice/live-deck");
  assert.strictEqual(claimed.upstreamSync, "none");
  assert.strictEqual(env.stores.get("u-alice--live-deck").has(".spore-provenance.json"), true);
  assert.strictEqual(env.stores.get("u-alice--live-deck").has(".spore-import.json"), false);

  const replay = await verifyExternalClaim({ env, route, identity: identityA, nonce: started.nonce, fetchFn: forge.fetchFn });
  assert.strictEqual(replay.ok, false);
  assert.strictEqual(replay.code, "CHALLENGE_REDEEMED");
});
