import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { renderSporeSsr } from "../vendor/site-ssr.mjs";

test("renderSporeSsr renders real HTML and hydration state across core Spore routes", async () => {
  const routes = [
    {
      pathname: "/",
      bootPayload: {
        community: {
          items: [{ name: "blue", ownerHandle: "acoyfellow", description: "Blue bridge", stars: 5, forks: 1 }],
        },
      },
      pattern: /blue/i,
    },
    {
      pathname: "/explore",
      bootPayload: {
        community: {
          items: [{ name: "crucible", ownerHandle: "acoyfellow", description: "Orbital Daylight", stars: 9, forks: 2 }],
        },
      },
      pattern: /crucible/i,
    },
    {
      pathname: "/docs",
      bootPayload: {},
      pattern: /spore/i,
    },
    {
      pathname: "/acoyfellow",
      bootPayload: {
        profile: {
          profile: { handle: "acoyfellow", displayName: "Jordan", bio: "Edge OS" },
          boxes: [{ name: "blue", ownerHandle: "acoyfellow", description: "Blue bridge", stars: 5, forks: 1 }],
        },
      },
      pattern: /Jordan/,
    },
    {
      pathname: "/acoyfellow/blue",
      bootPayload: {
        repo: {
          box: "blue",
          files: [{ path: "README.md", size: 120 }, { path: "src/index.ts", size: 512 }],
          selectedPath: "README.md",
          fileContent: "# Blue\n\nHosted on Spore.",
          steps: [],
          currentStep: 0,
        },
      },
      pattern: /Hosted on Spore\./,
    },
    {
      pathname: "/missing-page",
      bootPayload: {
        notFound: {
          pathname: "/missing-page",
          status: 404,
          title: "Page not found",
          subtitle: "Does not exist.",
          suggestions: ["/explore"],
        },
      },
      pattern: /Page not found/,
    },
  ];

  for (const entry of routes) {
    const out = await renderSporeSsr({
      pathname: entry.pathname,
      search: "",
      theme: "light",
      bootPayload: entry.bootPayload,
    });
    if (!out.ok) {
      assert.equal(existsSync("site/dist/index.html"), false, `SSR must succeed once site/dist is built (${entry.pathname})`);
      continue;
    }
    assert.equal(out.failures, 0, `expected 0 SSR failures on ${entry.pathname}`);
    assert.match(out.html, entry.pattern, `expected SSR HTML content on ${entry.pathname}`);
    assert.equal(out.serializedState.length > 10, true);
    const parsedState = JSON.parse(out.serializedState);
    assert.equal(typeof parsedState, "object");
  }
});
