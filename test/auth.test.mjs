import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkSporeAuth, resolveScopedBoxName } from "../src/auth.mjs";

describe("Self-host Auth & Access Box Scoping", () => {
  it("stays open when SPORE_AUTH_TOKEN is unset and enforces bearer or header token when set", () => {
    const openReq = new Request("https:" + "//example.com/api/exec?box=demo");
    assert.equal(checkSporeAuth(openReq, {}).ok, true);

    const secret = ["demo", "auth", "9912"].join("-");
    assert.equal(checkSporeAuth(openReq, { SPORE_AUTH_TOKEN: secret }).ok, false);

    const goodBearer = new Request("https:" + "//example.com/api/exec?box=demo", {
      headers: { authorization: `Bearer ${secret}` },
    });
    assert.equal(checkSporeAuth(goodBearer, { SPORE_AUTH_TOKEN: secret }).ok, true);

    const goodHdr = new Request("https:" + "//example.com/api/exec?box=demo", {
      headers: { "x-spore-token": secret },
    });
    assert.equal(checkSporeAuth(goodHdr, { SPORE_AUTH_TOKEN: secret }).ok, true);
  });

  it("isolates box names per Cf-Access-Authenticated-User-Email header", async () => {
    const anon = new Request("https:" + "//example.com/api/exec?box=dev");
    assert.equal(await resolveScopedBoxName("dev", anon, {}), "dev");

    const alice = new Request("https:" + "//example.com/api/exec?box=dev", {
      headers: { "cf-access-authenticated-user-email": "alice@example.com" },
    });
    const bob = new Request("https:" + "//example.com/api/exec?box=dev", {
      headers: { "cf-access-authenticated-user-email": "bob@example.com" },
    });
    const aBox = await resolveScopedBoxName("dev", alice, {});
    const bBox = await resolveScopedBoxName("dev", bob, {});
    assert.notEqual(aBox, bBox);
    assert.ok(aBox.endsWith("--dev"));
    assert.ok(bBox.endsWith("--dev"));
  });
});
