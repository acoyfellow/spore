import assert from "node:assert/strict";
import test from "node:test";
import { isGitSmartHttpPath, resolveIdentity } from "../src/auth.mjs";

const SYNTHETIC_GIT_TOKEN = "spore_git_push_synthetic_test_token_123456";

test("isGitSmartHttpPath allows only Git Smart HTTP routes", () => {
  assert.equal(isGitSmartHttpPath("/acoyfellow/hand.git/info/refs"), true);
  assert.equal(isGitSmartHttpPath("/acoyfellow/hand.git/git-receive-pack"), true);
  assert.equal(isGitSmartHttpPath("/acoyfellow/hand/git-upload-pack"), true);
  assert.equal(isGitSmartHttpPath("/hand.git/info/refs"), true);

  assert.equal(isGitSmartHttpPath("/api/admin/users"), false);
  assert.equal(isGitSmartHttpPath("/api/hacktron/broker/audit"), false);
  assert.equal(isGitSmartHttpPath("/api/account/delete"), false);
  assert.equal(isGitSmartHttpPath("/mcp"), false);
  assert.equal(isGitSmartHttpPath("/acoyfellow/hand.git/../../api/admin"), false);
});

test("SPORE_GIT_PUSH_TOKEN is accepted on Git Smart HTTP routes and DENIED on API/MCP/admin routes", async () => {
  const env = { SPORE_GIT_PUSH_TOKEN: SYNTHETIC_GIT_TOKEN };
  const authHeader = { authorization: `Bearer ${SYNTHETIC_GIT_TOKEN}` };

  const gitPushReq = new Request("https://spore.customer0.dev/acoyfellow/hand.git/git-receive-pack", {
    method: "POST",
    headers: authHeader,
  });
  const gitId = await resolveIdentity(gitPushReq, env);
  assert.equal(gitId.authenticated, true);
  assert.equal(gitId.authMode, "git-token");
  assert.deepEqual(gitId.user?.scopes, ["git:read", "git:write"]);

  const blockedPaths = [
    "https://spore.customer0.dev/api/hacktron/broker/audit",
    "https://spore.customer0.dev/api/admin/overview",
    "https://spore.customer0.dev/api/account/delete",
    "https://spore.customer0.dev/mcp",
  ];
  for (const url of blockedPaths) {
    const id = await resolveIdentity(new Request(url, { headers: authHeader }), env);
    assert.equal(id.authenticated, false, `expected denied for ${url}`);
    assert.equal(id.authMode, "denied", `expected authMode=denied for ${url}`);
    assert.equal(id.accessDenied?.code, "GIT_TOKEN_ROUTE_FORBIDDEN");
    assert.equal(id.user, null);
  }
});
