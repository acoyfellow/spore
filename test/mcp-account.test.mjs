import test from 'node:test';
import assert from 'node:assert/strict';
import {accountHandler} from '../src/mcp-account.mjs';
import {handleMcpRequest} from '../src/mcp.mjs';
import {BoxRegistryStore} from '../src/box-registry.mjs';
const origin='https:'+String.fromCharCode(47,47)+'spore.test';
const identity={authenticated:true,user:{email:'owner@example.test',sub:'owner'}};
function setup(auth=identity){
 const registry=new BoxRegistryStore();
 const account=accountHandler({identity:auth,origin,profile:async()=>({handle:'acoyfellow',email:identity.user.email}),
 create:async(user,body)=>{const r=await registry.createBox({...body,identity:user,labTags:['runtime:'+body.runtime]});return {...r,box:{...r.record,ownerHandle:'acoyfellow'}};},
 list:async user=>({ok:true,boxes:registry.listForUser(user).map(r=>({...r,ownerHandle:'acoyfellow'}))})});
 return async(method,name,args={},suffix='')=>{const url=new URL(origin+'/mcp'+suffix);const r=await handleMcpRequest(new Request(url,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{name,arguments:args}})}),{},url,{account});return r.json();};
}
test('account discovery, private default and exact routes; repeated create never changes visibility',async()=>{
 const rpc=setup();assert.deepEqual((await rpc('tools/list')).result.tools.map(t=>t.name),['create_spore','list_boxes','update_spore','exec_spore','delete_spore','board_claim','board_post','board_status']);
 const create=async p=>(await rpc('tools/call','create_spore',{name:'orbit',...p})).result.structuredContent;
 const a=await create({});assert.equal(a.created,true);assert.equal(a.box.mcpUrl,origin+'/mcp?owner=acoyfellow&box=orbit');
 const b=await create({visibility:'public'});assert.equal(b.created,false);assert.equal(b.box.visibility,'private');
 assert.equal((await rpc('tools/call','list_boxes')).result.structuredContent.boxes.length,1);
 assert.ok((await rpc('tools/call','exec')).error);
});
test('compact account discovery and public creation via fixed service identity',async()=>{
 const rpc=setup({authenticated:true,authMode:'git-token',user:{isAdmin:true,sub:'acoyfellow',email:'service@example.test'}});
 assert.equal((await rpc('tools/call','search_tools',{query:'create_spore'},'?mode=compact')).result.structuredContent.matches.length,1);
 const r=await rpc('tools/call','call_tool',{name:'create_spore',arguments:{name:'lab',runtime:'v8-isolate',visibility:'public'}},'?mode=compact');
 assert.equal(r.result.structuredContent.box.visibility,'public');assert.equal(r.result.structuredContent.box.runtime,'v8-isolate');
});
test('reject invalid arguments, owner overrides, scoped credentials and anonymous creation',async()=>{
 const rpc=setup();for(const bad of [{name:'a/b'},{owner:'other'},{visibility:'unknown'},{runtime:'bad'},{name:'x'.repeat(49)}]){assert.equal((await rpc('tools/call','create_spore',{name:'abc',...bad})).result.isError,true);}
 assert.equal(accountHandler({identity:{...identity,authMode:'crew-passport'}}),null);assert.equal(accountHandler({}),null);
 assert.equal((await rpc('tools/call','list_boxes')).result.structuredContent.boxes.length,0);
});

test("accountHandler supports exec_spore and create_spore empty: true", async () => {
  let createdBody = null;
  let execCall = null;
  const h = accountHandler({
    identity: { authenticated: true, authMode: "oauth", user: { email: "jordan@example.com", sub: "u1" } },
    origin: "https://spore.customer0.dev",
    profile: async () => ({ email: "jordan@example.com", handle: "acoyfellow" }),
    create: async (_owner, body) => {
      createdBody = body;
      return { ok: true, existed: false, box: { name: body.name, ownerHandle: "acoyfellow", visibility: body.visibility, description: body.description, canManage: true, labTags: ["runtime:linux-do"] } };
    },
    list: async () => ({ ok: true, boxes: [] }),
    exec: async (_owner, routeOwner, name, payload) => {
      execCall = { routeOwner, name, payload };
      return { ok: true, exitCode: 0, stdout: "ok\n", stderr: "", execMs: 4, bootMs: 0, kernel: { records: 1 }, warden: { stepText: "bash echo ok" } };
    },
  });
  const created = await h("create_spore", { name: "empty-repo", empty: true });
  assert.equal(created.ok, true);
  assert.equal(createdBody.empty, true);
  const badEmpty = await h("create_spore", { name: "empty-repo", empty: "yes" });
  assert.equal(badEmpty.ok, false);
  const ran = await h("exec_spore", { name: "empty-repo", cmd: "echo ok", timeoutMs: 5000 });
  assert.equal(ran.ok, true);
  assert.equal(ran.exitCode, 0);
  assert.equal(ran.kernel, undefined);
  assert.equal(ran.warden, undefined);
  assert.deepEqual(execCall, { routeOwner: "acoyfellow", name: "empty-repo", payload: { cmd: "echo ok", timeoutMs: 5000 } });
  const ranVerbose = await h("exec_spore", { name: "empty-repo", cmd: "echo ok", verbose: true });
  assert.equal(ranVerbose.kernel.records, 1);
  const badExec = await h("exec_spore", { name: "empty-repo", cmd: "   " });
  assert.equal(badExec.ok, false);
});
