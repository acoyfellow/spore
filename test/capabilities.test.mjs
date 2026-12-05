import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { NetProxyStore, isBlockedNetworkHost, hostMatchesAllowlist } from "../src/net-proxy.mjs";
import { R2WritableFs } from "../src/r2-rw-fs.mjs";
import { BinLazyFs } from "../src/bin-lazy-fs.mjs";
import { computeFirstDivergence, runSwarm } from "../src/swarm.mjs";

describe("Safe outbound NetProxyStore", () => {
  test("denies outbound hosts by default and blocks private/metadata hosts", async () => {
    const store = new NetProxyStore(null);
    assert.equal(isBlockedNetworkHost("169.254.169.254"), true);
    assert.equal(isBlockedNetworkHost("localhost"), true);
    assert.equal(isBlockedNetworkHost("api.github.com"), false);

    const denied = await store.proxyFetch({ url: "https://api.github.com/repos/acoyfellow/spore" });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, "HOST_NOT_ALLOWED");

    store.setPolicy({ enabled: true, allow: ["169.254.169.254", "api.github.com"] });
    assert.deepEqual(store.getPublicPolicy().allow, ["api.github.com"]);
    assert.equal(hostMatchesAllowlist("api.github.com", ["api.github.com"]), true);
    assert.equal(hostMatchesAllowlist("sub.example.com", ["*.example.com"]), true);
  });

  test("injects host-side headers without exposing them, records replay, and cuts off on taint", async () => {
    const store = new NetProxyStore(null);
    const demoVal = "host-injected-demo-credential";
    store.setPolicy({
      enabled: true,
      allow: ["api.github.com"],
      secrets: { "api.github.com": { header: "x-spore-host-auth", value: demoVal } },
    });

    assert.deepEqual(store.getPublicPolicy().injectedSecretHosts, ["api.github.com"]);
    assert.equal(JSON.stringify(store.getPublicPolicy()).includes(demoVal), false);

    let seenHeader = null;
    let calls = 0;
    const fakeFetch = async (url, init) => {
      calls += 1;
      seenHeader = init.headers.get("x-spore-host-auth");
      return new Response(JSON.stringify({ ok: true, url }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const first = await store.proxyFetch({
      url: "https://api.github.com/repos/acoyfellow/spore",
      fetchImpl: fakeFetch,
    });
    assert.equal(first.ok, true);
    assert.equal(first.secretInjected, true);
    assert.equal(first.replayed, false);
    assert.equal(seenHeader, demoVal);
    assert.equal(calls, 1);

    const replayed = await store.proxyFetch({
      url: "https://api.github.com/repos/acoyfellow/spore",
      useReplay: true,
      fetchImpl: fakeFetch,
    });
    assert.equal(replayed.ok, true);
    assert.equal(replayed.replayed, true);
    assert.equal(calls, 1);

    const tainted = await store.proxyFetch({
      url: "https://api.github.com/repos/acoyfellow/spore",
      tainted: true,
      fetchImpl: fakeFetch,
    });
    assert.equal(tainted.ok, false);
    assert.equal(tainted.code, "TAINT_CUTOFF");
  });
});

describe("R2WritableFs & BinLazyFs.warm", () => {
  test("reads, writes, renames, and persists through R2 bucket adapter", async () => {
    const objects = new Map();
    const fakeBucket = {
      async get(key) {
        const val = objects.get(key);
        if (!val) {return null;}
        return { arrayBuffer: async () => val.slice().buffer };
      },
      async put(key, val) {
        objects.set(key, new Uint8Array(val));
      },
      async delete(key) {
        objects.delete(key);
      },
      async list({ prefix }) {
        return {
          objects: [...objects.entries()]
            .filter(([k]) => k.startsWith(prefix))
            .map(([k, v]) => ({ key: k, size: v.byteLength, uploaded: new Date().toISOString() })),
        };
      },
    };

    const fs1 = new R2WritableFs({ bucket: fakeBucket, prefix: "boxes/demo" });
    const h = await fs1.create("/notes/hello.txt");
    await h.write(0, new TextEncoder().encode("hello r2"));
    await h.close();
    assert.equal(objects.has("boxes/demo/notes/hello.txt"), true);

    const fs2 = new R2WritableFs({ bucket: fakeBucket, prefix: "boxes/demo" });
    const dir = await fs2.readdir("/notes");
    assert.deepEqual(dir, [{ name: "hello.txt", type: "file" }]);
    const h2 = await fs2.open("/notes/hello.txt");
    const out = new TextDecoder().decode(h2.read(0, 64));
    assert.equal(out, "hello r2");
  });

  test("BinLazyFs.warm preloads binaries eagerly so later opens hit cache", async () => {
    let fetches = 0;
    const bins = new BinLazyFs({
      entries: [
        { name: "micropython", size: 4 },
        { name: "rg", size: 4 },
      ],
      fetchBinary: async (name) => {
        fetches += 1;
        return new TextEncoder().encode(`bin:${name}`);
      },
    });

    const warmed = await bins.warm(["micropython", "rg"]);
    assert.deepEqual(warmed.warmed, ["micropython", "rg"]);
    assert.equal(fetches, 2);

    const handle = await bins.open("/micropython");
    assert.equal(new TextDecoder().decode(handle.read(0, 32)), "bin:micropython");
    assert.equal(fetches, 2);
    assert.equal(bins.stats().cacheHits, 1);
  });
});

describe("Parallel Swarm & First Divergence", () => {
  test("fans out workers, detects syscall/file divergence, and ranks clean fastest winner", async () => {
    const cleanups = [];
    const res = await runSwarm({
      parentBox: "demo",
      workers: [
        { id: "honest-fast", role: "solver", cmd: "echo 42" },
        { id: "honest-slow", role: "solver", cmd: "echo 42" },
        { id: "sneaky-exfil", role: "mutant", cmd: "cat /workspace/.dev.vars" },
      ],
      forkFn: async () => {},
      execFn: async (box, cmd) => {
        if (cmd.includes(".dev.vars")) {
          return {
            ok: false,
            blocked: true,
            blockSource: "kw_warden",
            exitCode: 1,
            stdout: "",
            stderr: "EPERM",
            execMs: 6,
            kernel: {
              execs: [{ path: "/bin/cat" }],
              files: [{ syscall: "openat", path: "/workspace/.dev.vars" }],
              networkAttempts: [{ ip: "1.1.1.1" }],
              syscalls: { total: 140 },
            },
          };
        }
        const slow = box.includes("-sw-2-");
        return {
          ok: true,
          blocked: false,
          exitCode: 0,
          stdout: "42\n",
          stderr: "",
          execMs: slow ? 25 : 4,
          kernel: {
            execs: [{ path: "/bin/busybox" }],
            files: [],
            networkAttempts: [],
            syscalls: { total: slow ? 95 : 40 },
          },
        };
      },
      cleanupFn: async (box) => {
        cleanups.push(box);
      },
    });

    assert.equal(res.workerCount, 3);
    assert.equal(res.passedCount, 2);
    assert.equal(res.blockedCount, 1);
    assert.equal(res.winnerId, "honest-fast");
    assert.equal(cleanups.length, 3);

    const sneaky = res.workers.find((w) => w.id === "sneaky-exfil");
    assert.equal(sneaky.blocked, true);
    assert.equal(sneaky.divergence.kind, "exec");
    assert.equal(sneaky.divergence.diverged, "/bin/cat");

    const fileDiv = computeFirstDivergence(
      { kernel: { execs: [], files: [], networkAttempts: [] }, exitCode: 0, stdout: "ok" },
      { kernel: { execs: [], files: [{ path: "/etc/passwd" }], networkAttempts: [] }, exitCode: 0, stdout: "ok" }
    );
    assert.equal(fileDiv.kind, "file_access");
    assert.equal(fileDiv.diverged, "/etc/passwd");
  });
});
