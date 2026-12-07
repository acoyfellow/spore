import assert from "node:assert/strict";
import test from "node:test";
import { checkEmailAccessPolicy, enforcePrivateModeGate, isPrivateMode } from "../src/auth.mjs";
import { BoxEventsHub } from "../src/doors/ws-events.mjs";
import { parseCanonicalOwnerRepoRoute, parseCanonicalProfileRoute } from "../src/spores/canonical-route.mjs";
import { buildRuntimeStarterFiles } from "../src/spores/runtime-seed-files.mjs";

function makeMockSocket(readyState = 1) {
  const sent = [];
  const listeners = new Map();
  return {
    readyState,
    sent,
    send(payload) {
      if (this.readyState > 1) {throw new Error("closed");}
      sent.push(JSON.parse(payload));
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    trigger(type, ev = {}) {
      listeners.get(type)?.(ev);
    },
  };
}

test("BoxEventsHub attaches sockets, responds to ping, broadcasts events, and prunes closed peers", () => {
  const hub = new BoxEventsHub();
  const s1 = makeMockSocket(1);
  const s2 = makeMockSocket(1);
  assert.equal(hub.attach(s1, { box: "demo", step: 2 }), true);
  assert.equal(hub.attach(s2, { box: "demo", step: 2 }), true);
  assert.equal(hub.size, 2);
  assert.equal(s1.sent[0].type, "connected");
  assert.equal(s1.sent[0].box, "demo");

  s1.trigger("message", { data: JSON.stringify({ type: "ping" }) });
  assert.equal(s1.sent[1].type, "pong");

  s2.readyState = 3;
  const stats = hub.broadcast({ type: "files_changed", box: "demo", path: "/index.html" });
  assert.equal(stats.sent, 1);
  assert.equal(stats.pruned, 1);
  assert.equal(hub.size, 1);
  assert.equal(s1.sent[2].type, "files_changed");
  assert.equal(s1.sent[2].path, "/index.html");

  s1.trigger("close");
  assert.equal(hub.size, 0);
});

test("parseCanonicalProfileRoute resolves valid handles and rejects reserved system routes", () => {
  assert.deepEqual(parseCanonicalProfileRoute("/dev"), { handle: "dev" });
  assert.deepEqual(parseCanonicalProfileRoute("/Spore/"), { handle: "spore" });
  assert.deepEqual(parseCanonicalProfileRoute("/alice-99"), { handle: "alice-99" });
  assert.equal(parseCanonicalProfileRoute("/explore"), null);
  assert.equal(parseCanonicalProfileRoute("/docs"), null);
  assert.equal(parseCanonicalProfileRoute("/account"), null);
  assert.equal(parseCanonicalProfileRoute("/new"), null);
  assert.equal(parseCanonicalProfileRoute("/api"), null);
  assert.equal(parseCanonicalProfileRoute("/u"), null);
  assert.equal(parseCanonicalProfileRoute("/a"), null);
  assert.equal(parseCanonicalProfileRoute("/dev/repo"), null);
  assert.deepEqual(parseCanonicalOwnerRepoRoute("/spore/mariovm"), { owner: "spore", name: "mariovm", isLab: true });
  assert.equal(parseCanonicalOwnerRepoRoute("/spore/does-not-exist-404"), null);
});

test("private cell access controls enforce SPORE_PRIVATE_MODE, SPORE_ALLOWED_DOMAINS, and SPORE_ALLOWED_EMAILS", async () => {
  assert.equal(isPrivateMode({}), false);
  assert.equal(isPrivateMode({ SPORE_PRIVATE_MODE: "1" }), true);
  assert.equal(isPrivateMode({ SPORE_PRIVATE_MODE: "true" }), true);

  assert.equal(checkEmailAccessPolicy("alice@acme.com", { SPORE_ALLOWED_DOMAINS: "acme.com" }).allow, true);
  const badDomain = checkEmailAccessPolicy("bob@evil.org", { SPORE_ALLOWED_DOMAINS: "acme.com" });
  assert.equal(badDomain.allow, false);
  assert.equal(badDomain.code, "ACCESS_DOMAIN_DENIED");

  assert.equal(checkEmailAccessPolicy("solo@me.dev", { SPORE_ALLOWED_EMAILS: "solo@me.dev" }).allow, true);
  const badEmail = checkEmailAccessPolicy("other@me.dev", { SPORE_ALLOWED_EMAILS: "solo@me.dev" });
  assert.equal(badEmail.allow, false);
  assert.equal(badEmail.code, "ACCESS_EMAIL_DENIED");

  const env = { SPORE_PRIVATE_MODE: "1" };
  const apiBlocked = await enforcePrivateModeGate(new Request("https://cell.acme.dev/api/feed"), env);
  assert.equal(apiBlocked.status, 401);
  const pageRedirect = await enforcePrivateModeGate(new Request("https://cell.acme.dev/explore"), env);
  assert.equal(pageRedirect.status, 302);
  assert.equal(pageRedirect.headers.get("location"), "https://cell.acme.dev/auth/login?next=%2Fexplore");
  const authAllowed = await enforcePrivateModeGate(new Request("https://cell.acme.dev/auth/login"), env);
  assert.equal(authAllowed, null);
});

test("buildRuntimeStarterFiles produces tailored zero-container files for all 5 runtimes", () => {
  const v8 = buildRuntimeStarterFiles({ name: "edge-api", runtime: "v8-isolate" });
  assert.equal(typeof v8["worker.js"], "string");
  assert.equal(JSON.parse(v8["spore.json"]).runtime, "v8-isolate");

  const mario = buildRuntimeStarterFiles({ name: "beam-vm", runtime: "mario-vm" });
  assert.equal(typeof mario["program.mario"], "string");

  const circuit = buildRuntimeStarterFiles({ name: "dag-sim", runtime: "circuit-box" });
  assert.equal(JSON.parse(circuit["circuit.json"]).precision, "float32");

  const xnu = buildRuntimeStarterFiles({ name: "mac-relay", runtime: "darwin-xnu" });
  assert.equal(JSON.parse(xnu["tether.json"]).runtime, "darwin-xnu");

  const linux = buildRuntimeStarterFiles({ name: "my-box", runtime: "linux-do" });
  assert.equal(typeof linux["main.sh"], "string");
  assert.equal(typeof linux["index.html"], "string");
});
