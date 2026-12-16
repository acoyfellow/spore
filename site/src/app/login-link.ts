// Keep the complete canonical route, including line anchors, in one OAuth next value.
export function loginHref(loginUrl = '/auth/login', scope = '', current: Pick<Location,'pathname'|'search'|'hash'> | null = typeof location === 'undefined' ? null : location) {
  const next = current ? current.pathname + current.search + current.hash : '/';
  const params = new URLSearchParams({next});
  if (scope) {params.set('scope',scope);}
  return `${loginUrl}?${params}`;
}

export function syncLoginLinks() {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('#btn-header-signin, #btn-dropdown-cf-oauth')) {
    const href = new URL(link.href);
    href.searchParams.set('next',location.pathname+location.search+location.hash);
    link.href = href.href;
  }
}
