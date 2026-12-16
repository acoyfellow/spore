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
