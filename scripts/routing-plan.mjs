export const plan=[['check-routing-hydration'],
  ['check-routing-http','default'],
  ['check-vite-routing','vite'],
  ['check-branch-routing','branch'],
  ['check-pwa-routing','branch'],
  ['check-profile-intent','branch'],
  ['check-profile-history','branch'],
  ['check-owner-routing','branch'],
  ['check-social-routing','branch'],
  ['check-fork-routing','branch'],
  ['check-watch-routing','branch'],
  ['check-workspace-drafts','branch'],
  ['check-private-routing','branch'],
  ['check-section-routing','section'],
  ['check-git-routing','git'],
  ['measure-profile-routing','branch']];

export function completeMatrix(checks) {
  return checks.length===plan.length && new Set(plan.map(([label])=>label)).size===plan.length &&
    plan.every(([label],i)=>{
      const check=checks[i];
      return check?.label===label && check.ok===true && check.code===0 && /^[a-f0-9]{64}$/.test(check.sha256);
    });
}
