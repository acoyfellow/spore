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
