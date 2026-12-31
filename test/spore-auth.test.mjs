import assert from "node:assert/strict";
import test from "node:test";
import { request, withSporeAuth } from "../scripts/run-suite-in-spore.mjs";

const LIVE = "https://spore.customer0.dev/apps/acoyfellow/spore/__spore/test";

test("the owner token goes only to the live Spore over https", () => {
  const init = { method: "POST", headers: { "content-type": "application/json" } };
  assert.deepEqual(withSporeAuth(LIVE, init, { SPORE_AUTH_TOKEN: " owner ", SPORE_TOKEN: "other" }), { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer owner" } });
  assert.equal(withSporeAuth(LIVE, {}, { SPORE_TOKEN: "other" }).headers.authorization, "Bearer other");
  for (const url of ["http://spore.customer0.dev/x", "https://spore.customer0.dev:8443/x", "https://spore.customer0.dev.evil.test/x", "https://evil.test/spore.customer0.dev", "https://spore.customer0.dev@evil.test/x", "https://a.spore.customer0.dev/x", "http://localhost:8878/x"]) {
    assert.equal(withSporeAuth(url, init, { SPORE_AUTH_TOKEN: "owner" }), init);
  }
  assert.equal(withSporeAuth(LIVE, init, { SPORE_GIT_TOKEN: "git" }), init);
});

test("a refused request stops at once and says which token is needed", async () => {
  let calls = 0;
  const refuse = async () => {
    calls += 1;
    return Response.json({ error: "Authentication required." }, { status: 401 });
  };
  await assert.rejects(request(refuse, LIVE, {}, async () => {}), /refused access: Authentication required\.\. Set SPORE_AUTH_TOKEN/);
  assert.equal(calls, 1);
  const answers = [() => Response.json({}, { status: 503 }), () => {throw new Error("offline");}, () => Response.json({ ok: 1 })];
  assert.deepEqual(await request(async () => answers.shift()(), LIVE, {}, async () => {}), { ok: 1 });
});
