export function installPwaViewportHygiene(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {return () => {};}

  const root = document.documentElement;
  const vv = window.visualViewport;

  const sync = () => {
    const rawHeight = vv ? vv.height : 0;
    const height = rawHeight > 0 ? rawHeight : window.innerHeight;
    const offset = vv ? vv.offsetTop : 0;
    root.style.setProperty("--spore-vvh", `${Math.round(height)}px`);
    root.style.setProperty("--spore-vv-offset", `${Math.round(offset)}px`);
  };

  sync();
  window.addEventListener("resize", sync, { passive: true });
  vv?.addEventListener("resize", sync, { passive: true });
  vv?.addEventListener("scroll", sync, { passive: true });

  return () => {
    window.removeEventListener("resize", sync);
    vv?.removeEventListener("resize", sync);
    vv?.removeEventListener("scroll", sync);
    root.style.removeProperty("--spore-vvh");
    root.style.removeProperty("--spore-vv-offset");
  };
}
