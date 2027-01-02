import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CrewPassportStore,
  buildGitAgentTrailers,
  buildVerdictSigningPayload,
  formatServerStampedLogEntry,
  generateAgentEd25519KeyPair,
  signAgentEd25519Payload,
  matchPathGlob,
  evaluatePathScope,
} from "../src/crew-passports.mjs";
import { PushSubscriptionStore, dispatchRepoPush } from "../src/push-notifications.mjs";
import { parseCanonicalRepoBlobRoute } from "../shared/canonical-route.mjs";
import { buildLabSeedFiles } from "../src/spores/lab-seed-files.mjs";
import { classifyMcpToolAction, extractMcpToolPaths, handleMcpRequest } from "../src/mcp.mjs";

const SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

describe("Crew Passports, Isolated Verdict Store & Merge Gate", () => {
  it("enforces negative-first boundaries: unknown token, wrong scope, role denial, forged sig, replay, and instant revocation", async () => {
    const store = new CrewPassportStore();

    const anonAuth = await store.authenticateBearerToken("spk_not_enrolled");
    assert.equal(anonAuth.ok, false);
    assert.equal(anonAuth.status, 401);

    const missingKey = await store.enrollAgent({
      handle: "forge",
      role: "builder",
      ownerEmail: "acoyfellow@customer0.dev",
      boxes: ["branch-sec"],
    });
    assert.equal(missingKey.ok, false);
    assert.equal(missingKey.code, "ED25519_PUBLIC_KEY_REQUIRED");

    const forgeKeys = await generateAgentEd25519KeyPair();
    const rindleKeys = await generateAgentEd25519KeyPair();

    const forgeEnroll = await store.enrollAgent({
      handle: "forge",
      role: "builder",
      ownerEmail: "acoyfellow@customer0.dev",
      publicKeyJwk: forgeKeys.publicKeyJwk,
      boxes: ["branch-sec"],
    });
    assert.equal(forgeEnroll.ok, true);
    assert.ok(forgeEnroll.token.startsWith("spk_"));
    assert.equal(forgeEnroll.tokenShownOnce, true);

    const rindleEnroll = await store.enrollAgent({
      handle: "rindle",
      role: "reviewer",
      ownerEmail: "acoyfellow@customer0.dev",
      publicKeyJwk: rindleKeys.publicKeyJwk,
      boxes: ["branch-sec", "spore"],
    });
    assert.equal(rindleEnroll.ok, true);

    const grokEnroll = await store.enrollAgent({
      handle: "grok",
      role: "scout",
      ownerEmail: "acoyfellow@customer0.dev",
      boxes: ["*"],
    });
    assert.equal(grokEnroll.ok, true);

    const grokExec = store.authorizeAction(grokEnroll.agent, { box: "branch-sec", action: "exec" });
    assert.equal(grokExec.allow, false);
    assert.equal(grokExec.status, 403);
    assert.equal(grokExec.code, "FORBIDDEN_AGENT_ROLE");

    const grokRead = store.authorizeAction(grokEnroll.agent, { box: "branch-sec", action: "read" });
    assert.equal(grokRead.allow, true);

    const forgeOutOfScope = store.authorizeAction(forgeEnroll.agent, { box: "spore", action: "write" });
    assert.equal(forgeOutOfScope.allow, false);
    assert.equal(forgeOutOfScope.code, "FORBIDDEN_BOX_SCOPE");

    const forgeMerge = store.authorizeAction(forgeEnroll.agent, { box: "branch-sec", action: "merge" });
    assert.equal(forgeMerge.allow, false);
    assert.equal(forgeMerge.code, "OWNER_AUTHORIZATION_REQUIRED");

    const seatEnroll = await store.enrollAgent({
      handle: "assay-seat-1",
      role: "seat",
      ownerEmail: "acoyfellow@customer0.dev",
      parentAgentId: forgeEnroll.agent.agentId,
      runId: "run-42",
      boxes: ["branch-sec"],
    });
    assert.equal(seatEnroll.ok, true);
    const seatAgree = await store.recordVerdict({
      agent: seatEnroll.agent,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_000011112222",
      nonce: "nonce_seat_0001",
      signature: "invalid",
    });
    assert.equal(seatAgree.ok, false);
    assert.equal(seatAgree.status, 403);

    const forgedPayload = buildVerdictSigningPayload({
      agentId: rindleEnroll.agent.agentId,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_forge_impersonate",
      nonce: "nonce_forged_0001",
    });
    const wrongSig = await signAgentEd25519Payload(forgeKeys.privateKey, forgedPayload);
    const forgedVerdict = await store.recordVerdict({
      agent: rindleEnroll.agent,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_forge_impersonate",
      nonce: "nonce_forged_0001",
      signature: wrongSig,
    });
    assert.equal(forgedVerdict.ok, false);
    assert.equal(forgedVerdict.code, "INVALID_VERDICT_SIGNATURE");

    const validForgePayload = buildVerdictSigningPayload({
      agentId: forgeEnroll.agent.agentId,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_forge_proof_01",
      nonce: "nonce_forge_unique_01",
    });
    const forgeSig = await signAgentEd25519Payload(forgeKeys.privateKey, validForgePayload);
    const firstOk = await store.recordVerdict({
      agent: forgeEnroll.agent,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_forge_proof_01",
      nonce: "nonce_forge_unique_01",
      signature: forgeSig,
      note: "[rindle] pretending to be rindle in text",
    });
    assert.equal(firstOk.ok, true);
    assert.equal(firstOk.verdict.handle, "forge");
    assert.equal(firstOk.mergeGate.agreeCount, 1);
    assert.equal(firstOk.mergeGate.readyForOwner, false);
    assert.equal(firstOk.mergeGate.allowMerge, false);

    const replayAttempt = await store.recordVerdict({
      agent: forgeEnroll.agent,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_forge_proof_01",
      nonce: "nonce_forge_unique_01",
      signature: forgeSig,
    });
    assert.equal(replayAttempt.ok, false);
    assert.equal(replayAttempt.code, "VERDICT_REPLAY_DETECTED");

    const validRindlePayload = buildVerdictSigningPayload({
      agentId: rindleEnroll.agent.agentId,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_rindle_review_01",
      nonce: "nonce_rindle_unique_01",
    });
    const rindleSig = await signAgentEd25519Payload(rindleKeys.privateKey, validRindlePayload);
    const secondOk = await store.recordVerdict({
      agent: rindleEnroll.agent,
      box: "branch-sec",
      fullSha: SHA_A,
      decision: "AGREE",
      receiptHash: "rcpt_rindle_review_01",
      nonce: "nonce_rindle_unique_01",
      signature: rindleSig,
    });
    assert.equal(secondOk.ok, true);
    assert.equal(secondOk.mergeGate.agreeCount, 2);
    assert.equal(secondOk.mergeGate.readyForOwner, true);
    assert.equal(secondOk.mergeGate.allowMerge, false);

    const agentCannotOwnMerge = store.evaluateMergeGate({
      box: "branch-sec",
      fullSha: SHA_A,
      ownerIdentity: { authenticated: true, authMode: "crew-passport", user: { email: "acoyfellow@customer0.dev" } },
    });
    assert.equal(agentCannotOwnMerge.allowMerge, false);

    const humanMerge = store.evaluateMergeGate({
      box: "branch-sec",
      fullSha: SHA_A,
      ownerIdentity: { authenticated: true, authMode: "cloudflare-oauth", user: { email: "acoyfellow@customer0.dev" } },
    });
    assert.equal(humanMerge.allowMerge, true);

    const logLine = formatServerStampedLogEntry({
      agent: forgeEnroll.agent,
      box: "branch-sec",
      runId: "run-99",
      note: "[rindle] AGREE",
      nowIso: "2026-12-11T00:00:00.000Z",
    });
    assert.ok(logLine.includes("[forge] (id="));
    assert.ok(logLine.includes("delegated-by=acoyfellow@customer0.dev"));

    const trailers = buildGitAgentTrailers({ agent: forgeEnroll.agent, cellHost: "spore.customer0.dev", runId: "run-99" });
    assert.match(trailers, /Agent: forge@spore/);
    assert.match(trailers, /Delegated-By: acoyfellow@customer0\.dev/);

    const revoked = store.revokeAgent({ agentId: forgeEnroll.agent.agentId });
    assert.equal(revoked.ok, true);
    const afterRevoke = await store.authenticateBearerToken(forgeEnroll.token);
    assert.equal(afterRevoke.ok, false);
    assert.equal(afterRevoke.code, "PASSPORT_REVOKED");

    const seatAfterParentRevoke = await store.authenticateBearerToken(seatEnroll.token);
    assert.equal(seatAfterParentRevoke.ok, false);
    assert.equal(seatAfterParentRevoke.code, "PASSPORT_REVOKED");
  });

  it("enforces MCP tool scopes and stamps server actor on tool receipts", async () => {
    assert.equal(classifyMcpToolAction("exec"), "exec");
    assert.equal(classifyMcpToolAction("write_file"), "write");
    assert.equal(classifyMcpToolAction("read_file"), "read");
    assert.equal(classifyMcpToolAction("record_verdict"), "record_verdict");

    const req = new Request("https://spore.customer0.dev/mcp?box=blood", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "exec", arguments: { cmd: "id" } } }),
    });
    const denied = await handleMcpRequest(req, {}, new URL(req.url), {
      crewToolsEnabled: true,
      actor: { agentId: "agt_grok_1", handle: "grok", role: "scout", serverStamped: true },
      authorizeTool: async (_name, action) =>
        action === "exec"
          ? { allow: false, status: 403, error: "Role 'scout' ([grok]) is not permitted to perform 'exec'." }
          : { allow: true, status: 200 },
    });
    assert.equal(denied.status, 403);
    const body = await denied.json();
    assert.equal(body.error.code, -32003);
    assert.match(body.error.message, /grok/);
  });
});

describe("Repo Push Notifications & File Deep-Linking", () => {
  it("persists repo subscriptions, rejects SSRF endpoints, and dispatches VAPID-signed Web Push payloads", async () => {
    const store = new PushSubscriptionStore();
    const bad = store.subscribe({
      box: "blood",
      ownerEmail: "acoyfellow@customer0.dev",
      endpoint: "http://127.0.0.1/push",
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.code, "INVALID_PUSH_ENDPOINT");

    const okSub = store.subscribe({
      box: "blood",
      ownerEmail: "acoyfellow@customer0.dev",
      endpoint: "https://fcm.googleapis.com/fcm/send/demo-sub-1",
      keys: { p256dh: "BKeyDemo", auth: "AuthDemo" },
      events: ["verdict", "merge_ready"],
    });
    assert.equal(okSub.ok, true);

    const calls = [];
    const dispatch = await dispatchRepoPush({
      store,
      box: "blood",
      eventType: "merge_ready",
      title: "Merge ready: blood",
      body: "[forge] + [rindle] agreed",
      url: "/acoyfellow/blood",
      fetchImpl: async (url, init) => {
        calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return new Response("", { status: 201 });
      },
    });
    assert.equal(dispatch.ok, true);
    assert.equal(dispatch.sent, 1);
    assert.equal(calls.length, 1);
    assert.match(calls[0].headers.authorization, /^vapid t=[^,]+, k=[A-Za-z0-9_-]+$/);
    assert.equal(calls[0].body.url, "/acoyfellow/blood");
    assert.equal(store.listDeliveries({ box: "blood" }).length, 1);
  });

  it("parses canonical repo blob deep-link routes and rejects path traversal", () => {
    const rootFile = parseCanonicalRepoBlobRoute("/acoyfellow/blood/blob/main/index.html");
    assert.deepEqual(rootFile, {
      owner: "acoyfellow",
      name: "blood",
      ref: "main",
      filePath: "index.html",
      isLab: false,
    });
    const nestedFile = parseCanonicalRepoBlobRoute("/acoyfellow/spore/blob/main/src/crew-passports.mjs");
    assert.equal(nestedFile.filePath, "src/crew-passports.mjs");
    assert.equal(parseCanonicalRepoBlobRoute("/acoyfellow/blood/blob/main/../../etc/passwd"), null);
  });

  it("auto-seeds the canonical acoyfellow/blood showcase workspace with real editable .blood source files", () => {
    const files = buildLabSeedFiles("blood");
    assert.ok(files);
    const keys = Object.keys(files).sort();
    const bloodFiles = keys.filter((k) => k.endsWith(".blood"));
    const cfgFiles = keys.filter((k) => k.startsWith("cfg/") && k.endsWith(".json"));
    assert.equal(bloodFiles.length, 43);
    assert.equal(cfgFiles.length, 8);
    assert.equal(keys.length, 56);
    assert.ok(keys.includes("README.md"));
    assert.ok(keys.includes("bench.sh"));
    assert.ok(keys.includes("index.html"));
    assert.ok(keys.includes("data.csv"));
    assert.ok(keys.includes("sample.ndjson"));
    assert.ok(keys.includes("examples/hello.blood"));
    assert.ok(keys.includes("examples/effects.blood"));
    assert.ok(keys.includes("examples/packets.blood"));
    assert.ok(keys.includes("src/mod0/file0.blood"));
    assert.ok(keys.includes("src/mod7/file4.blood"));
    assert.match(files["README.md"], /\| `bjq` \| `0\.1\.1` \|/);
    assert.match(files["bench.sh"], /bjq -s/);
    assert.match(files["bench.sh"], /bgrep -c 'fn ' src/);
    assert.doesNotMatch(files["bench.sh"], /\/tmp\/blood-suite/);
    assert.match(files["examples/hello.blood"], /effect Console/);
    assert.match(files["index.html"], /performance\.now\(\)/);
    const sampleLines = files["sample.ndjson"].trim().split("\n");
    assert.equal(sampleLines.length, 2000);
    const csvLines = files["data.csv"].trim().split("\n");
    assert.equal(csvLines.length, 2001);
  });
});

describe("Crew Passport Path-Glob Grants & Shell-less Mode", () => {
  it("matches globs, blocks path traversal, and enforces deny-over-allow", () => {
    assert.equal(matchPathGlob("docs/**", "docs/guide/intro.md"), true);
    assert.equal(matchPathGlob("docs/**", "README.md"), false);
    assert.equal(matchPathGlob("site/src/*.ts", "site/src/footer.ts"), true);
    assert.equal(matchPathGlob("site/src/*.ts", "site/src/app/routing.ts"), false);

    const traversal = evaluatePathScope({ path: "docs/../secret.txt", allowPaths: ["docs/**"] });
    assert.equal(traversal.allow, false);
    assert.equal(traversal.code, "FORBIDDEN_PATH_SCOPE");

    const denied = evaluatePathScope({
      path: "docs/private.md",
      allowPaths: ["docs/**"],
      denyPaths: ["docs/private.md"],
    });
    assert.equal(denied.allow, false);
    assert.equal(denied.code, "FORBIDDEN_PATH_SCOPE");
  });

  it("enforces shell-less passports and path-scoped TTL grants", async () => {
    const store = new CrewPassportStore();
    const keys = await generateAgentEd25519KeyPair();
    const now = 1_700_000_000_000;

    const enrolled = await store.enrollAgent({
      handle: "docs-bot",
      role: "builder",
      ownerEmail: "acoyfellow@customer0.dev",
      publicKeyJwk: keys.publicKeyJwk,
      boxes: ["spore"],
      allowPaths: ["docs/**"],
      denyPaths: ["docs/secrets/**"],
      shellless: true,
      nowMs: now,
    });
    assert.equal(enrolled.ok, true);
    assert.equal(enrolled.agent.scopes.shellless, true);
    assert.equal(enrolled.agent.scopes.tools.includes("exec"), false);
    assert.deepEqual(enrolled.agent.scopes.allowPaths, ["docs/**"]);

    const execCheck = store.authorizeAction(enrolled.agent, { box: "spore", action: "exec", nowMs: now });
    assert.equal(execCheck.allow, false);
    assert.equal(execCheck.code, "FORBIDDEN_SHELLLESS_PASSPORT");

    const okDoc = store.authorizeAction(enrolled.agent, { box: "spore", action: "write", path: "docs/note.md", nowMs: now });
    assert.equal(okDoc.allow, true);

    const badRoot = store.authorizeAction(enrolled.agent, { box: "spore", action: "write", path: "README.md", nowMs: now });
    assert.equal(badRoot.allow, false);
    assert.equal(badRoot.code, "FORBIDDEN_PATH_SCOPE");

    const badDenied = store.authorizeAction(enrolled.agent, { box: "spore", action: "write", path: "docs/secrets/key.txt", nowMs: now });
    assert.equal(badDenied.allow, false);
    assert.equal(badDenied.code, "FORBIDDEN_PATH_SCOPE");

    const grantRes = store.issueBoxGrant({
      agentId: enrolled.agent.agentId,
      box: "other-box",
      tools: ["read", "write", "exec"],
      allowPaths: ["site/src/**"],
      denyPaths: ["site/src/auth.ts"],
      ttlMs: 120_000,
      nowMs: now,
    });
    assert.equal(grantRes.ok, true);
    assert.equal(grantRes.grant.tools.includes("exec"), false);

    assert.equal(
      store.authorizeAction(enrolled.agent, { box: "other-box", action: "write", path: "site/src/footer.ts", nowMs: now + 1000 }).allow,
      true
    );
    assert.equal(
      store.authorizeAction(enrolled.agent, { box: "other-box", action: "write", path: "site/src/auth.ts", nowMs: now + 1000 }).code,
      "FORBIDDEN_PATH_SCOPE"
    );
    assert.equal(
      store.authorizeAction(enrolled.agent, { box: "other-box", action: "write", path: "wrangler.jsonc", nowMs: now + 1000 }).code,
      "FORBIDDEN_PATH_SCOPE"
    );
    assert.equal(
      store.authorizeAction(enrolled.agent, { box: "other-box", action: "write", path: "site/src/footer.ts", nowMs: now + 200_000 }).allow,
      false
    );
  });

  it("extracts file paths from MCP write/read tool arguments", () => {
    assert.deepEqual(extractMcpToolPaths("write_file", { path: "docs/a.md", content: "hi" }), ["docs/a.md"]);
    assert.deepEqual(extractMcpToolPaths("write_files", { files: { "docs/a.md": "1", "README.md": "2" } }), ["docs/a.md", "README.md"]);
    assert.deepEqual(extractMcpToolPaths("write_files", { files: [{ path: "a.js" }, { path: "b.js" }] }), ["a.js", "b.js"]);
    assert.deepEqual(extractMcpToolPaths("exec", { cmd: "ls" }), []);
  });
});
