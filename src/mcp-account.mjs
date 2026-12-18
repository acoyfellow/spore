import { normalizeRuntimeId, listRuntimes } from './runtimes.mjs';
import { sanitizeRegistryBoxName } from './core/primitives.mjs';

const fields = {
  name: {type:'string', pattern:'^[a-z0-9][a-z0-9._-]{0,47}$'},
  runtime: {type:'string', enum:listRuntimes().map(r=>r.id), default:'linux-do'},
  visibility: {type:'string', enum:['private','public'], default:'private'},
  description: {type:'string', maxLength:240},
};
export const accountTools = [
  {name:'create_spore',description:'Create a new repo for the signed-in owner. Private by default. Does not overwrite. Use the returned mcpUrl to edit files.',inputSchema:{type:'object',properties:fields,required:['name'],additionalProperties:false}},
  {name:'list_boxes',description:'List accessible repositories, runtimes, and exact MCP, app, Git and source URLs. Unlike list_spores this lists actual boxes.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
];
export function accountHandler({identity,origin,profile,create,list}) {
  if (!identity?.authenticated || !identity.user?.email || identity.authMode==='crew-passport' || identity.agent) {return null;}
  const describe = box => {
    const {name,ownerHandle,visibility,description,canManage}=box;
    const path = `${encodeURIComponent(ownerHandle)}/${encodeURIComponent(name)}`;
    return {name,ownerHandle,visibility,description,canManage,runtime:box.labTags?.find(t=>t.startsWith('runtime:'))?.slice(8)||'linux-do',
      ...(ownerHandle ? {repoUrl:`${origin}/${path}`,appUrl:`${origin}/apps/${path}/`,gitUrl:`${origin}/${path}.git`,mcpUrl:`${origin}/mcp?owner=${encodeURIComponent(ownerHandle)}&box=${encodeURIComponent(name)}`} : {})};
  };
  return async (name,args) => {
    const isCreate=name==='create_spore';
    if ((!isCreate && name!=='list_boxes') || !args || typeof args!=='object' || Array.isArray(args) || Object.keys(args).some(k=>!isCreate || !Object.hasOwn(fields,k) || typeof args[k]!=='string')) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    const {runtime='linux-do',visibility='private',description=''}=args;
    if (isCreate && (!/^[a-z0-9][a-z0-9._-]{0,47}$/.test(args.name||'') || sanitizeRegistryBoxName(args.name)!==args.name || !fields.visibility.enum.includes(visibility) || normalizeRuntimeId(runtime)!==runtime || description.length>240)) {return {ok:false,code:'INVALID_ARGUMENTS'};}
    // The Git service principal has a synthetic email. Only its server-issued admin subject selects the registered profile.
    const git=identity.authMode==='git-token';
    if (git && (!identity.user.isAdmin || identity.user.sub!=='acoyfellow')) {return {ok:false,code:'INVALID_PRINCIPAL'};}
    const p=await profile(git?'handle':'email',git?identity.user.sub:identity.user.email);
    if (!p?.email || !p.handle || (git?p.handle!==identity.user.sub:p.email.toLowerCase()!==identity.user.email.toLowerCase())) {return {ok:false,code:'REGISTERED_PROFILE_REQUIRED'};}
    const owner={...identity,user:{...identity.user,email:p.email}};
    if (!isCreate) {
      const data=await list(owner);
      return data?.ok ? {ok:true,boxes:data.boxes.map(describe)} : {ok:false,code:'LIST_FAILED'};
    }
    const data=await create(owner,{name:args.name,runtime,visibility,description,image:'blank'});
    if (!data?.ok || !data.box) {return {ok:false,code:data?.code||'CREATE_FAILED'};}
    if (data.box.ownerHandle!==p.handle || data.box.name!==args.name) {return {ok:false,code:'OWNER_ROUTE_MISMATCH'};}
    return {ok:true,created:!data.existed,box:describe(data.box)};
  };
}
