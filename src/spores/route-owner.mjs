import {mountPath,previewPath} from "../../shared/canonical-route.mjs";
const serviceAccounts = new Map([['acoyfellow', 'acoyfellow@customer0.dev']]);

export function profileServiceAccount(profile) {
  const email = serviceAccounts.get(profile?.handle?.toLowerCase());
  return email && email !== profile.email?.toLowerCase() ? email : '';
}

export function findProfileRepo(registry, profile, name) {
  if (!profile?.email) {return null;}
  const primary = registry.findForOwnerAndName(profile.email, name);
  if (primary) {return primary;}
  const service = profileServiceAccount(profile);
  return service ? registry.findForOwnerAndName(service, name) : null;
}

export async function resolveBranchRoute(route, lookup) {
  const missing = { ok: false, status: 404 };
  const parent = await lookup(route.parent, route.owner);
  if (!parent?.ok) {return missing;}
  const child = await lookup(route.name, route.owner);
  const record = child?.record;
  if (!child?.ok || record?.name !== route.name || !Array.isArray(record.labTags)) {return missing;}
  const parents = record.labTags.filter(tag => tag.startsWith('parent:'));
  if (!record.labTags.includes('cow:branch') || parents.length !== 1 || parents[0] !== `parent:${route.parent}`) {return missing;}
  return child;
}

// Inputs are already authorized. A workspace diff can compare unrelated repos,
// so only construct a nested preview when the actual branch relationship holds.
export async function diffPreviewLinks(base,head) {
  const app = target=>target.ownerHandle && target.record?.name ? mountPath(target.ownerHandle,target.record.name) : null;
  const basePreviewUrl = app(base);
  let headPreviewUrl = app(head);
  if (basePreviewUrl && headPreviewUrl && base.ownerHandle === head.ownerHandle && base.record.name !== head.record.name) {
    const route = {owner:base.ownerHandle,parent:base.record.name,name:head.record.name};
    const branch = await resolveBranchRoute(route,name=>name === route.parent ? base : head);
    if (branch.ok) {headPreviewUrl = previewPath(route.owner,route.parent,route.name);}
  }
  return {basePreviewUrl,headPreviewUrl};
}

// Registry records are authoritative. A bare repository name is never a topic.
export function watchTopic(record) {
  const name=record?.doName;
  if (typeof name!=='string' || !name || name===record.name || name!==name.toLowerCase()) {return null;}
  for (const ch of name) {if (!ch.trim()) {return null;}}
  return name;
}
