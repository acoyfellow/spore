import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SwarmFs } from "../src/swarm-fs.mjs";
import { LlmFs } from "../src/llm-fs.mjs";
import { parseCadicalOutput } from "../src/experiments-p4.mjs";

describe("Plan 9 SwarmFs (/mnt/swarm)", () => {
  it("lists, reads, and writes sibling DO files via namespace RPC", async () => {
    const store = new Map([["alpha/hello.txt", new TextEncoder().encode("from-alpha")]]);
    const fakeNs = {
      idFromName: (name) => name,
      get: (name) => ({
        fetch: async (req) => {
          const url = new URL(req.url);
          if (url.pathname === "/files") {
            const files = [];
            for (const [k, v] of store.entries()) {
              if (k.startsWith(`${name}/`)) {
                files.push({ path: k.slice(name.length + 1), size: v.byteLength });
              }
            }
            return Response.json({ files });
          }
          const rel = url.pathname.slice("/files/".length);
          const key = `${name}/${rel}`;
          if (req.method === "PUT") {
            store.set(key, new Uint8Array(await req.arrayBuffer()));
            return new Response("ok");
          }
          const bytes = store.get(key);
          if (!bytes) {return new Response("not found", { status: 404 });}
          return new Response(bytes);
        },
      }),
    };

    const fs = new SwarmFs({ namespace: fakeNs, selfBox: "observer", initialPeers: ["alpha"] });
    const entries = await fs.readdir("/alpha");
    assert.deepEqual(entries, [{ name: "hello.txt", type: "file" }]);

    const h = await fs.open("/alpha/hello.txt", { read: true, write: false, truncate: false, append: false });
    const text = new TextDecoder().decode(h.read(0, 64));
    assert.equal(text, "from-alpha");
  });
});

describe("Plan 9 LlmFs (/mnt/llm)", () => {
  it("invokes host responder when untainted and blocks with EACCES when tainted", async () => {
    let tainted = false;
    const llm = new LlmFs({
      isTainted: () => tainted,
      responder: async (p) => `echo:${p}\n`,
    });

    const w = llm.open("/prompt", { read: true, write: true, truncate: true, append: false });
    await w.write(0, new TextEncoder().encode("hello plan9"));
    await w.close();

    const r = llm.open("/reply", { read: true, write: false, truncate: false, append: false });
    assert.equal(new TextDecoder().decode(r.read(0, 128)), "echo:hello plan9\n");

    tainted = true;
    assert.throws(
      () => llm.open("/prompt", { read: false, write: true, truncate: true, append: false }),
      (err) => err.code === "EACCES"
    );
  });
});

describe("CaDiCaL output parser", () => {
  it("parses SAT counterexamples and UNSAT proofs", () => {
    const sat = parseCadicalOutput("s SATISFIABLE\nv 1 2 3 -4 0\n", { 1: "reads_env", 4: "blocked" });
    assert.equal(sat.verdict, "SAT_COUNTEREXAMPLE_FOUND");
    assert.equal(sat.model.length, 4);
    assert.equal(sat.model[0].value, true);
    assert.equal(sat.model[3].value, false);

    const unsat = parseCadicalOutput("s UNSATISFIABLE\n");
    assert.equal(unsat.verdict, "UNSAT_PROVEN_SAFE");
    assert.equal(unsat.unsat, true);
  });
});
