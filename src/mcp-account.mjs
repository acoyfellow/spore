import { normalizeRuntimeId, listRuntimes } from './runtimes.mjs';
import { sanitizeRegistryBoxName } from './core/primitives.mjs';

const fields = {
  name: {type:'string', pattern:'^[a-z0-9][a-z0-9._-]{0,47}$'},
  runtime: {type:'string', enum:listRuntimes().map(r=>r.id), default:'linux-do'},
  visibility: {type:'string', enum:['private','public'], default:'private'},
  description: {type:'string', maxLength:240},
  empty: {type:'boolean', default:false},
};
const updateFields = {
  name: fields.name,
  visibility: fields.visibility,
  description: fields.description,
};
const execFields = {
  name: fields.name,
  cmd: {type:'string', minLength:1, maxLength:8192},
  timeoutMs: {type:'number', minimum:100, maximum:30000},
  verbose: {type:'boolean', default:false},
};
const boardClaimFields = {
  box: fields.name,
  taskId: {type:"string", pattern:"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$"},
  sessionId: {type:"string", minLength:1, maxLength:128},
  branch: {type:"string", minLength:1, maxLength:64},
};
const boardPostFields = {
  box: fields.name,
  taskId: boardClaimFields.taskId,
  sessionId: boardClaimFields.sessionId,
  status: {type:"string", enum:["checkpoint","done","blocked"]},
  summary: {type:"string", minLength:1, maxLength:4096},
  commitSha: {type:"string", minLength:4, maxLength:64},
  receiptSha256: {type:"string", minLength:8, maxLength:128},
};
const boardStatusFields = {
  box: fields.name,
};
export const accountTools = [
  {name:'create_spore',description:'Create a new repo for the signed-in owner. Private by default. Does not overwrite. Empty by default (0 starter files so git push works cleanly). Pass empty: false to include starter template files. Use the returned mcpUrl to edit files.',inputSchema:{type:'object',properties:fields,required:['name'],additionalProperties:false}},
  {name:'list_boxes',description:'List accessible repositories, runtimes, and exact MCP, app, Git and source URLs. Unlike list_spores this lists actual boxes.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
  {name:'update_spore',description:'Update visibility or description of an existing repo owned by the signed-in owner.',inputSchema:{type:'object',properties:updateFields,required:['name'],additionalProperties:false}},
  {name:'exec_spore',description:'Run a shell or QuickJS command inside an existing repo owned by the signed-in owner. Returns exitCode, stdout, and stderr.',inputSchema:{type:'object',properties:execFields,required:['name','cmd'],additionalProperties:false}},
  {name:'delete_spore',description:'Delete an existing repo owned by the signed-in owner. Requires confirm: true.',inputSchema:{type:'object',properties:{name:fields.name,confirm:{type:'boolean'}},required:['name','confirm'],additionalProperties:false}},
  {name:"board_claim",description:"Atomically claim a swarm task in a Spore git repo (CAS write to board/claims/<taskId>.json).",inputSchema:{type:"object",properties:boardClaimFields,required:["box","taskId","sessionId"],additionalProperties:false}},
  {name:"board_post",description:"Post a swarm task checkpoint, done summary, or blocked status to a Spore git repo.",inputSchema:{type:"object",properties:boardPostFields,required:["box","taskId","sessionId","status","summary"],additionalProperties:false}},
  {name:"board_status",description:"Read a compact <=2KB swarm board status index (counts + per-task summaries) from a Spore git repo.",inputSchema:{type:"object",properties:boardStatusFields,required:["box"],additionalProperties:false}},
];
export function accountHandler({identity,origin,profile,create,list,update,remove,exec,board}) {
  if (!identity?.authenticated || !identity.user?.email || identity.authMode==='crew-passport' || identity.agent) {return null;}
  const describe = box => {
    const {name,ownerHandle,visibility,description,canManage}=box;
    const path = `${encodeURIComponent(ownerHandle)}/${encodeURIComponent(name)}`;
    return {name,ownerHandle,visibility,description,canManage,runtime:box.labTags?.find(t=>t.startsWith('runtime:'))?.slice(8)||'linux-do',
      ...(ownerHandle ? {repoUrl:`${origin}/${path}`,appUrl:`${origin}/apps/${path}/`,gitUrl:`${origin}/${path}.git`,mcpUrl:`${origin}/mcp?owner=${encodeURIComponent(ownerHandle)}&box=${encodeURIComponent(name)}`} : {})};
  };
  return async (name,args) => {
    const isCreate=name==='create_spore';
    const isUpdate=name==='update_spore';
    const isExec=name==='exec_spore';
    const isDelete=name==='delete_spore';
    const isBoardClaim=name==="board_claim";
    const isBoardPost=name==="board_post";
    const isBoardStatus=name==="board_status";
    if (!isCreate && !isUpdate && !isExec && !isDelete && !isBoardClaim && !isBoardPost && !isBoardStatus && name!=="list_boxes") {return {ok:false,code:"INVALID_ARGUMENTS"};}
    if (!args || typeof args!=='object' || Array.isArray(args)) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (name==='list_boxes' && Object.keys(args).length>0) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isCreate && Object.keys(args).some(k=>!Object.hasOwn(fields,k) || (k==='empty' ? typeof args[k]!=='boolean' : typeof args[k]!=='string'))) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isUpdate && Object.keys(args).some(k=>!Object.hasOwn(updateFields,k) || typeof args[k]!=='string')) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isExec && (Object.keys(args).some(k=>!Object.hasOwn(execFields,k)) || typeof args.name!=='string' || typeof args.cmd!=='string' || !args.cmd.trim() || args.cmd.length>8192 || (args.timeoutMs!==undefined && (!Number.isFinite(args.timeoutMs) || args.timeoutMs<100 || args.timeoutMs>30000)) || (args.verbose!==undefined && typeof args.verbose!=='boolean'))) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isDelete && (Object.keys(args).some(k=>k!=='name' && k!=='confirm') || typeof args.name!=='string' || args.confirm!==true)) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isBoardClaim && (Object.keys(args).some(k=>!Object.hasOwn(boardClaimFields,k)) || typeof args.box!=="string" || typeof args.taskId!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(args.taskId) || typeof args.sessionId!=="string" || !args.sessionId.trim() || args.sessionId.length>128 || (args.branch!==undefined && (typeof args.branch!=="string" || !args.branch.trim() || args.branch.length>64)))) {return {ok:false,code:"INVALID_ARGUMENTS"};}
    if (isBoardPost && (Object.keys(args).some(k=>!Object.hasOwn(boardPostFields,k)) || typeof args.box!=="string" || typeof args.taskId!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(args.taskId) || typeof args.sessionId!=="string" || !args.sessionId.trim() || args.sessionId.length>128 || !["checkpoint","done","blocked"].includes(args.status) || typeof args.summary!=="string" || !args.summary.trim() || args.summary.length>4096 || (args.commitSha!==undefined && typeof args.commitSha!=="string") || (args.receiptSha256!==undefined && typeof args.receiptSha256!=="string"))) {return {ok:false,code:"INVALID_ARGUMENTS"};}
    if (isBoardStatus && (Object.keys(args).some(k=>k!=="box") || typeof args.box!=="string")) {return {ok:false,code:"INVALID_ARGUMENTS"};}
    const targetBoxName = isBoardClaim || isBoardPost || isBoardStatus ? args.box : args.name;
    const validTargetBox = typeof targetBoxName==="string" && /^[a-z0-9][a-z0-9._-]{0,47}$/.test(targetBoxName) && sanitizeRegistryBoxName(targetBoxName)===targetBoxName;
    if ((isCreate || isUpdate || isExec || isDelete || isBoardClaim || isBoardPost || isBoardStatus) && !validTargetBox) {return {ok:false,code:"INVALID_ARGUMENTS"};}
    const {runtime='linux-do',visibility='private',description='',empty=true}=args;
    if (isCreate && (!fields.visibility.enum.includes(visibility) || normalizeRuntimeId(runtime)!==runtime || description.length>240)) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    if (isUpdate && ((args.visibility!==undefined && !fields.visibility.enum.includes(args.visibility)) || (args.description!==undefined && args.description.length>240) || (args.visibility===undefined && args.description===undefined))) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    const git=identity.authMode==='git-token';
    if (git && (!identity.user.isAdmin || identity.user.sub!=='acoyfellow')) {return {ok:false,code:'INVALID_PRINCIPAL'};}
    const p=await profile(git?'handle':'email',git?identity.user.sub:identity.user.email);
    if (!p?.email || !p.handle || (git?p.handle!==identity.user.sub:p.email.toLowerCase()!==identity.user.email.toLowerCase())) {return {ok:false,code:'REGISTERED_PROFILE_REQUIRED'};}
    const owner={...identity,user:{...identity.user,email:p.email}};
    if (name==='list_boxes') {
      const data=await list(owner);
      return data?.ok ? {ok:true,boxes:data.boxes.map(describe)} : {ok:false,code:'LIST_FAILED'};
    }
    if (isUpdate) {
      if (typeof update!=='function') {return {ok:false,code:'UPDATE_UNAVAILABLE'};}
      const patch={};
      if (args.visibility!==undefined) {patch.visibility=args.visibility;}
      if (args.description!==undefined) {patch.description=args.description;}
      const data=await update(owner,p.handle,args.name,patch);
      if (!data?.ok || !data.box) {return {ok:false,code:data?.code||'UPDATE_FAILED'};}
      return {ok:true,box:describe(data.box)};
    }
    if (isExec) {
      if (typeof exec!=='function') {return {ok:false,code:'EXEC_UNAVAILABLE'};}
      const data=await exec(owner,p.handle,args.name,{cmd:args.cmd,...(args.timeoutMs!==undefined?{timeoutMs:args.timeoutMs}:{})});
      if (!data?.ok) {return {ok:false,code:data?.code||'EXEC_FAILED',...(data?.error?{error:data.error}:{})};}
      if (args.verbose) {return data;}
      return {ok:true,box:data.box||args.name,ownerHandle:data.ownerHandle||p.handle,exitCode:data.exitCode??0,stdout:data.stdout??'',stderr:data.stderr??'',execMs:data.execMs??0,bootMs:data.bootMs??0};
    }
    if (isDelete) {
      if (typeof remove!=='function') {return {ok:false,code:'DELETE_UNAVAILABLE'};}
      const data=await remove(owner,p.handle,args.name);
      if (!data?.ok) {return {ok:false,code:data?.code||'DELETE_FAILED'};}
      return {ok:true,deleted:true,name:args.name,ownerHandle:p.handle};
    }
    if (isBoardClaim || isBoardPost || isBoardStatus) {
      if (typeof board!=="function") {return {ok:false,code:"BOARD_UNAVAILABLE"};}
      const action = isBoardClaim ? "claim" : isBoardPost ? "post" : "status";
      return await board(owner,p.handle,args.box,action,args);
    }
        const data=await create(owner,{name:args.name,runtime,visibility,description,image:'blank',empty:Boolean(empty)});
    if (!data?.ok || !data.box) {return {ok:false,code:data?.code||'CREATE_FAILED'};}
    if (data.box.ownerHandle!==p.handle || data.box.name!==args.name) {return {ok:false,code:'OWNER_ROUTE_MISMATCH'};}
    return {ok:true,created:!data.existed,box:describe(data.box)};
  };
}
