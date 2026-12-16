import { parseCanonicalProfileRoute } from '../../../shared/canonical-route.mjs';

// Browser-managed document prefetch only. No persistent HTML cache or app execution.
export function installProfileIntent() {
  if (!HTMLScriptElement.supports?.('speculationrules') ||
    (navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData) {return;}
  const requested = new Set<string>();
  let pending: number | undefined;
  const cancel = () => window.clearTimeout(pending);
  const schedule = (e: Event) => {
    const a = e.target instanceof Element && e.target.closest<HTMLAnchorElement>('a[href]');
    if (!a || a.target || a.hasAttribute('download') || a.hasAttribute('data-profile-tab')) {return;}
    const u = new URL(a.href);
    if (u.origin !== location.origin || u.search || u.hash || u.username || u.password ||
      u.pathname === location.pathname || !parseCanonicalProfileRoute(u.pathname)) {return;}
    cancel();
    pending = window.setTimeout(()=>{
      if (requested.size >= 2 || requested.has(u.pathname) || document.hidden || !a.isConnected ||
        a.href !== u.href || !(a.matches(':hover') || a === document.activeElement)) {return;}
      requested.add(u.pathname);
      const rules = document.createElement('script');
      rules.type = 'speculationrules';
      rules.textContent = JSON.stringify({prefetch:[{source:'list',urls:[u.href]}]});
      document.head.append(rules);
    },100);
  };
  document.addEventListener('pointerover',schedule);
  document.addEventListener('focusin',schedule);
  document.addEventListener('pointerout',cancel);
  document.addEventListener('focusout',cancel);
  window.addEventListener('pagehide',cancel);
}
