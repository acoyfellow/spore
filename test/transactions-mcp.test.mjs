import assert from "node:assert/strict";
import test from "node:test";
import { MemoryFs } from "../vendor/web.mjs";
import { renderBenchHtml, parallelReadback } from "../src/bench-page.mjs";
import { forkWorkspace, handleMcpRequest, MCP_TOOLS, PREVIEW_MCP_TOOLS } from "../src/mcp.mjs";
import { WorkspaceStore } from "../src/workspace-store.mjs";

function createRichFakeSql() {
  const entries = new Map();
  const steps = [];
  const snapshots = new Map();
  let nextStepId = 1;

  return {
    exec(sql, ...params) {
      const q = sql.trim();
      if (q.startsWith("CREATE TABLE") || q.startsWith("ALTER TABLE")) {return [];}
      if (q.startsWith("SELECT path, kind, mode, data, target FROM workspace_entries")) {
        return [...entries.values()].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
      }
      if (q.startsWith("INSERT OR REPLACE INTO workspace_entries")) {
        const isDir = q.includes("'dir'");
        const isSym = q.includes("'symlink'");
        if (isDir) {
          entries.set(params[0], { path: params[0], kind: "dir", mode: params[1], data: null, target: null, updated_at: params[2] });
        } else if (isSym) {
          entries.set(params[0], { path: params[0], kind: "symlink", mode: params[1], data: null, target: params[2], updated_at: params[3] });
        } else {
          entries.set(params[0], { path: params[0], kind: "file", mode: params[1], data: new Uint8Array(params[2]), target: null, updated_at: params[3] });
        }
        return [];
      }
      if (q.startsWith("DELETE FROM workspace_entries WHERE path = ?")) {
        const [exact, prefix] = params;
        const starts = prefix.slice(0, -1);
        for (const key of [...entries.keys()]) {
          if (key === exact || key.startsWith(starts)) {entries.delete(key);}
        }
        return [];
      }
      if (q === "DELETE FROM workspace_entries") {
        entries.clear();
        return [];
      }
      if (q.startsWith("INSERT INTO workspace_steps")) {
        const row = {
          step: nextStepId++,
          kind: params[0],
          summary: params[1],
          warden_action: params[2],
          created_at: params[3],
          diff_json: params[4],
          kernel_json: params[5] ?? null,
        };
        steps.push(row);
        return [];
      }
      if (q.startsWith("SELECT MAX(step) AS step FROM workspace_steps") || q.startsWith("SELECT COALESCE(MAX(step), 0) AS step FROM workspace_steps")) {
        return [{ step: steps.length ? steps.at(-1).step : 0 }];
      }
      if (q.startsWith("SELECT step FROM workspace_steps WHERE step = ?")) {
        return steps.filter((s) => s.step === params[0]).map((s) => ({ step: s.step }));
      }
      if (q.startsWith("SELECT step, kind, summary, warden_action, created_at, diff_json")) {
        return [...steps].reverse().slice(0, Number(params[0] || 25));
      }
      if (q.startsWith("INSERT OR REPLACE INTO workspace_snapshots")) {
        const key = `${params[0]}:${params[1]}`;
        snapshots.set(key, {
          step: params[0],
          path: params[1],
          kind: params[2],
          mode: params[3],
          data: params[4] ? new Uint8Array(params[4]) : null,
          target: params[5],
        });
        return [];
      }
      if (q.startsWith("SELECT path, kind, mode, data, target FROM workspace_snapshots WHERE step = ?")) {
        return [...snapshots.values()]
          .filter((r) => r.step === params[0])
          .sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
      }
      if (q.startsWith("DELETE FROM workspace_snapshots WHERE step <= ?")) {
        for (const [k, v] of [...snapshots.entries()]) {
          if (v.step <= params[0]) {snapshots.delete(k);}
        }
        return [];
      }
      if (q.startsWith("DELETE FROM workspace_snapshots WHERE step > ?")) {
        for (const [k, v] of [...snapshots.entries()]) {
          if (v.step > params[0]) {snapshots.delete(k);}
        }
        return [];
      }
      if (q.startsWith("DELETE FROM workspace_steps WHERE step <= ?")) {
        for (let i = steps.length - 1; i >= 0; i--) {
          if (steps[i].step <= params[0]) {steps.splice(i, 1);}
        }
        return [];
      }
      if (q.startsWith("DELETE FROM workspace_steps WHERE step > ?")) {
        for (let i = steps.length - 1; i >= 0; i--) {
          if (steps[i].step > params[0]) {steps.splice(i, 1);}
        }
        return [];
      }
      if (q === "DELETE FROM workspace_snapshots") {
        snapshots.clear();
        return [];
      }
      if (q === "DELETE FROM workspace_steps") {
        steps.length = 0;
        return [];
      }
      if (q.startsWith("SELECT path, kind, LENGTH(data)")) {
        return [...entries.values()]
          .sort((a, b) => a.path.localeCompare(b.path))
          .map((r) => ({ path: r.path, kind: r.kind, size: r.data ? r.data.byteLength : 0, updated_at: r.updated_at }));
      }
      if (q.startsWith("SELECT COUNT(*)")) {
        let count = 0;
        let bytes = 0;
        for (const r of entries.values()) {
          if (r.kind === "file") {
            count += 1;
            bytes += r.data ? r.data.byteLength : 0;
          }
        }
        return [{ count, bytes }];
      }
      throw new Error(`Unexpected SQL: ${q}`);
    },
  };
}

test("WorkspaceStore commits steps, computes diffs, rewinds, and restores shadow-runs cleanly", () => {
  const sql = createRichFakeSql();
  const fs = new MemoryFs();
  const store = new WorkspaceStore(sql, fs);

  const b1 = store.captureMap();
  store.putFile("/a.txt", new TextEncoder().encode("v1"));
  const s1 = store.commitStep("write_file", "/a.txt", "ALLOW", b1);
  assert.equal(s1.step, 1);
  assert.deepEqual(s1.diff.added, ["/a.txt"]);

  const b2 = store.captureMap();
  store.putFile("/a.txt", new TextEncoder().encode("v2-longer"));
  store.putFile("/b.txt", new TextEncoder().encode("extra"));
  const s2 = store.commitStep("exec", "mutate", "ALLOW", b2);
  assert.equal(s2.step, 2);
  assert.deepEqual(s2.diff.added, ["/b.txt"]);
  assert.deepEqual(s2.diff.modified, ["/a.txt"]);

  const shadowBefore = store.captureMap();
  store.deletePath("/a.txt");
  store.putFile("/evil.txt", new TextEncoder().encode("nope"));
  const shadowDiff = store.diffMaps(shadowBefore, store.captureMap());
  assert.deepEqual(shadowDiff.added, ["/evil.txt"]);
  assert.deepEqual(shadowDiff.deleted, ["/a.txt"]);
  store.restoreMap(shadowBefore);
  assert.equal(store.readFile("/evil.txt"), null);
  assert.equal(new TextDecoder().decode(store.readFile("/a.txt")), "v2-longer");

  const rw = store.rewindTo(1);
  assert.equal(rw.step, 1);
  assert.equal(new TextDecoder().decode(store.readFile("/a.txt")), "v1");
  assert.equal(store.readFile("/b.txt"), null);
  assert.equal(store.listHistory().length, 1);

  const bundle = store.exportBundle();
  const sql2 = createRichFakeSql();
  const fs2 = new MemoryFs();
  const forked = new WorkspaceStore(sql2, fs2);
  forked.importBundle(bundle, "box-a");
  assert.equal(new TextDecoder().decode(forked.readFile("/a.txt")), "v1");
  assert.equal(forked.listHistory()[0].kind, "fork");
});

test("WorkspaceStore fails closed when rewinding to a pruned step (> 25) without wiping files", () => {
  const sql = createRichFakeSql();
  const fs = new MemoryFs();
  const store = new WorkspaceStore(sql, fs);

  for (let i = 1; i <= 27; i++) {
    const before = store.captureMap();
    store.putFile("/counter.txt", new TextEncoder().encode(String(i)));
    store.commitStep("write_file", `/counter.txt#${i}`, "ALLOW", before);
  }

  assert.throws(() => store.rewindTo(1), /Step 1 not found/);
  assert.throws(() => store.rewindTo(2), /Step 2 not found/);
  assert.equal(new TextDecoder().decode(store.readFile("/counter.txt")), "27");

  const ok = store.rewindTo(3);
  assert.equal(ok.step, 3);
  assert.equal(new TextDecoder().decode(store.readFile("/counter.txt")), "3");
});

test("handleMcpRequest serves initialize, tools/list, and tools/call cleanly", async () => {
  const calls = [];
  const fakeEnv = {
    SPORE: {
      idFromName(name) { return name; },
      get(id) {
        return {
          async fetch(req) {
            const u = new URL(req.url);
            const body = req.method === "POST" || req.method === "PUT" ? await req.text() : null;
            calls.push({ id, method: req.method, path: u.pathname, body });
            if (u.pathname === "/_export") {return Response.json({ step: 2, entries: [] });}
            if (u.pathname === "/_import") {return Response.json({ ok: true, step: 1, files: 0, bytes: 0, exec: {ok:true,stdout:"import command result",exitCode:0} });}
            if (u.pathname === "/exec") {return Response.json({ ok: true, stdout: "hi\n", stderr: "", exitCode: 0, shadow: true, committed: false });}
            if (u.pathname === "/history") {return Response.json({ ok: true, step: 1, history: [] });}
            return Response.json({ ok: true });
          },
        };
      },
    },
  };

  const url = new URL("https://spore.customer0.dev/mcp?box=alpha");
  const getRes = await handleMcpRequest(new Request(url, { method: "GET" }), fakeEnv, url);
  const discovery = await getRes.json();
  assert.equal(discovery.box, "alpha");
  assert.equal(discovery.tools.length, MCP_TOOLS.length);

  const initRes = await handleMcpRequest(
    new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) }),
    fakeEnv,
    url,
  );
  const initBody = await initRes.json();
  assert.equal(initBody.result.serverInfo.name, "spore");

  const listRes = await handleMcpRequest(
    new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) }),
    fakeEnv,
    url,
  );
  const listBody = await listRes.json();
  assert.equal(listBody.result.tools.length, MCP_TOOLS.length + PREVIEW_MCP_TOOLS.length);

  const callRes = await handleMcpRequest(
    new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "exec", arguments: { cmd: "echo hi", shadow: true } } }) }),
    fakeEnv,
    url,
  );
  const callBody = await callRes.json();
  assert.equal(callBody.result.isError, false);
  assert.match(callBody.result.content[0].text, /"shadow": true/);

  const forkRequest=()=>new Request(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'fork',arguments:{to:'beta',cmd:'ls'}}})});
  const denied=await handleMcpRequest(forkRequest(),fakeEnv,url);
  assert.equal((await denied.json()).result.isError,true);
  assert.equal(calls.some(c=>c.path==='/_export'||c.path==='/_import'),false);
  const forkRes=await handleMcpRequest(forkRequest(),fakeEnv,url,{
    onFork:async ({to,cmd})=>({status:200,body:await forkWorkspace(fakeEnv,'alpha',[{box:to,cmd}])}),
  });
  const forkBody = await forkRes.json();
  assert.equal(forkBody.result.isError, false);
  assert.match(forkBody.result.content[0].text, /"box": "beta"/);
  assert.match(forkBody.result.content[0].text, /import command result/);
  assert.deepEqual(calls.filter(c=>c.id==="beta").map(c=>c.path),["/_import"]);
  assert.equal(JSON.parse(calls.find(c=>c.path==="/_import").body).cmd,"ls");
});

test("renderBenchHtml includes live benchmark runner, Obel Mono font, and honest limits", () => {
  const html = renderBenchHtml("https://spore.customer0.dev");
  assert.match(html, /Obel Mono/);
  assert.match(html, /Run live benchmark/);
  assert.match(html, /Where spore loses/);
  assert.match(html, /Cloudflare Sandbox SDK/);
  assert.match(html, /POST https:\/\/spore\.customer0\.dev\/mcp\?box=my-agent/);
});

test('anonymous benchmark checks exact post-rewind contents without calling registered fork or reset',async t=>{
  const html=renderBenchHtml('http://127.0.0.1');
  assert.doesNotMatch(html,/\/api\/(?:fork|reset)\?/);
  assert.match(html,/5 concurrent file reads \(one workspace\)/);
  const urls=new Set();
  let status=200,text='seed\n';
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
    urls.add(url);
    return new Response(url.endsWith('sample=4')?text:'seed\n',{status:url.endsWith('sample=4')?status:200});
  });
  assert.equal((await parallelReadback('','scratch')).verified,5);assert.equal(urls.size,5);
  status=404;await assert.rejects(parallelReadback('','scratch'),/mismatch/);
  status=200;text='mutated\n';await assert.rejects(parallelReadback('','scratch'),/mismatch/);
});
